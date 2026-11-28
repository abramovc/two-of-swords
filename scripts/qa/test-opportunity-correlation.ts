import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { autocompleteBusinesses, autocompleteQuery } from "@/modules/opportunities/autocomplete";
import { correlatedOpportunityName, opportunityCorrelation, readBusinessCorrelation } from "@/modules/opportunities/correlation";
import { parseApiIntake } from "@/modules/opportunities/api-intake";
import { readOpportunityStartIntent } from "@/components/opportunities/start-intent";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { annotateCorrelations, type OpportunityDb } from "@/modules/opportunities/queries";

async function main() {
  const selection = { candidateReference: "synthetic-candidate", selectedCandidate: { name: "Synthetic LLC", address: "123 Example St" } };
  const canary = { tin: { malformed: true }, owners: [{ ssn: "excluded" }], website: "excluded.test" };
  assert.deepEqual(readBusinessCorrelation({ ...selection, ...canary, selectedCandidate: { ...selection.selectedCandidate, ...canary } }), selection);
  assert.equal(readBusinessCorrelation({ candidateReference: "candidate" }), null);
  const upstream = parseApiIntake({ submissionId: randomUUID(), autocomplete: selection })!;
  const before = JSON.stringify(upstream);
  assert.deepEqual(opportunityCorrelation(upstream.autocomplete, null), selection);
  assert.deepEqual(opportunityCorrelation(null, selection), selection);
  assert.deepEqual(opportunityCorrelation(selection, { ...selection, candidateReference: "other" }), selection);
  assert.equal(JSON.stringify(upstream), before, "Reading must not rewrite the upstream replay receipt");
  assert.equal(correlatedOpportunityName("", false, selection), selection.selectedCandidate.name);
  assert.equal(correlatedOpportunityName("Human value", true, selection), "Human value");
  assert.equal(correlatedOpportunityName("", true, selection), "Opportunity", "Human clear must not revive provider name");
  const intent = { operationId: randomUUID(), intake: {}, correlation: selection };
  assert.deepEqual(readOpportunityStartIntent(JSON.stringify(intent))?.correlation, selection);
  assert.throws(() => readOpportunityStartIntent(JSON.stringify({ ...intent, correlation: { candidateReference: "broken" } })));
  assert.equal(readOpportunityStartIntent(JSON.stringify({ operationId: intent.operationId, intake: {} }))?.correlation, undefined);
  assert.equal(autocompleteQuery("ab"), null);
  assert.equal(autocompleteQuery("a".repeat(2001)), null);
  assert.equal(autocompleteQuery(" abc "), "abc");
  const oldKey = process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY, oldEnv = process.env.VERCEL_ENV;
  try {
    process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY = "pk_test_synthetic";
    process.env.VERCEL_ENV = "development";
    let calls = 0;
    const native: typeof fetch = async (url, options) => {
      calls++;
      assert.equal(url, "https://api-sandbox.middesk.com/v1/identities/autocomplete");
      assert.equal(options?.method, "POST");
      assert.equal(options?.cache, "no-store");
      assert.ok(options?.signal);
      assert.deepEqual(JSON.parse(String(options?.body)), { name: "Synthetic" });
      return Response.json({ data: [{ id: selection.candidateReference, names: [{ name: "DBA", type: "dba" }, { name: selection.selectedCandidate.name, type: "legal" }], addresses: [{ full_address: selection.selectedCandidate.address }], ...canary }] });
    };
    assert.deepEqual(await autocompleteBusinesses("Synthetic", native), [selection]);
    assert.equal(calls, 1);
    const candidate = { id: selection.candidateReference, names: [{ name: selection.selectedCandidate.name, type: "legal" }], addresses: [{ full_address: selection.selectedCandidate.address }] };
    assert.deepEqual(await autocompleteBusinesses("Synthetic", async () => Response.json({ data: [candidate, candidate, { ...candidate, id: "distinct-same-name" }] })),
      [selection, { ...selection, candidateReference: "distinct-same-name" }], "Provider duplicates collapse by candidate identity; distinct same-name businesses remain");
    assert.deepEqual(await autocompleteBusinesses("Synthetic", async () => Response.json({ data: [] })), []);
    for (const status of [401, 422, 429, 500]) await assert.rejects(autocompleteBusinesses("Synthetic", async () => new Response(null, { status })));
    for (const data of [{}, { data: [{}] }, { data: "invalid" }]) await assert.rejects(autocompleteBusinesses("Synthetic", async () => Response.json(data)));
    await assert.rejects(autocompleteBusinesses("Synthetic", async () => new Response("x".repeat(128 * 1024 + 1))));
    await assert.rejects(autocompleteBusinesses("Synthetic", async () => { throw new Error("Synthetic network failure"); }));
    process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY = "pk_live_synthetic";
    await assert.rejects(autocompleteBusinesses("Synthetic", native));
    process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY = "pk_test_synthetic";
    process.env.VERCEL_ENV = "production";
    await assert.rejects(autocompleteBusinesses("Synthetic", native));
    assert.equal(calls, 1, "Live key and Production guards prevent any outgoing request");
  } finally {
    if (oldKey === undefined) delete process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY; else process.env.MIDDESK_AUTOCOMPLETE_TEST_KEY = oldKey;
    if (oldEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = oldEnv;
  }
  const actor = { organizationId: randomUUID(), userId: randomUUID() };
  const row = { id: randomUUID(), upstream: selection, internal: null, owner: "Synthetic", opened: "Sep 26, 2026" };
  const db = (rows: unknown[]) => ({ execute: async () => ({ rows }) }) as unknown as OpportunityDb;
  assert.equal((await annotateCorrelations(actor, [selection], db([row])))[0].existing?.id, row.id);
  const secondId = randomUUID();
  assert.deepEqual((await annotateCorrelations(actor, [selection], db([row, { ...row, id: secondId }]))).map((m) => m.existing?.id), [row.id, secondId], "Multiple local matches remain explicit choices, never an arbitrary Open target or another Start");
  assert.equal((await annotateCorrelations(actor, [selection], db([{ ...row, upstream: { ...selection, candidateReference: "different" } }])))[0].existing, undefined, "Same name is not identity");
  const deniedDb = { execute: async () => { throw new Error("Invalid input must not reach SQL"); } } as unknown as OpportunityDb;
  assert.equal((await createOrRecoverOpportunity({ actor, operationId: intent.operationId, intake: {}, correlation: {}, db: deniedDb })).error, "invalid");
  console.log("Correlation projection, legacy receipt compatibility, provider contract/failure/size bounds and Test-only guards passed. SQL authorization/durability remain integration proof.");
}
main().catch(() => { console.error("Correlation contract test failed"); process.exitCode = 1; });
