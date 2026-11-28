import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import { createEnrichment, retrieveEnrichment, enrichmentReference } from "@/modules/opportunities/enrichment-provider";
import { handleOpportunityIntake } from "@/modules/opportunities/api-handler";
import { OPPORTUNITY_INTAKE_SCOPE } from "@/modules/opportunities/api-intake";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { checkBusinessEnrichment } from "@/modules/opportunities/enrichment";
import type { OpportunityDb } from "@/modules/opportunities/queries";

async function main() {
  const original = { key: process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY, account: process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT, env: process.env.VERCEL_ENV };
  process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
  process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
  process.env.VERCEL_ENV = "development";
  try {
    const id = randomUUID(), businessId = randomUUID(), orderId = randomUUID();
    const input = { candidateReference: "candidate-only", name: "Synthetic business", address: "1 Example St, Phoenix, AZ 85001" };
    const reference = enrichmentReference(id);
    const order = { object: "order", id: orderId, business_id: businessId, product: "business_enrichment", subproducts: [], status: "completed" };
    const canary = "EXCLUDED_PROVIDER_TAX_CANARY";
    const business = { object: "business", id: businessId, external_id: reference, orders: [order],
      tin: { tin: canary }, signal: { tin: canary }, submitted: { tin: { malformed: canary } },
      names: [{ id: "name1", name: "Synthetic business", type: "legal", submitted: false, tin: canary,
        sources: [{ id: "filing1", type: "registration", metadata: { state: "AZ", tin: canary, secret: canary } }] }],
      formation: { entity_type: "LLC", formation_date: "2020-01-01" },
      addresses: [{ city: "Phoenix", state: "AZ", postal_code: "85001" }, "malformed"],
      people: [{ name: "Synthetic officer", titles: [{ title: "Registered agent", tin: canary }], ssn: canary, dateOfBirth: canary }],
      registrations: [{ file_number: "PUBLIC-FILING-1", state: "AZ", status: "active", registration_date: "2020-01-01" }],
      website: { url: "https://example.com", title: "Synthetic", tin: canary },
      industry_classification: { status: "completed", categories: [{ name: "Retail", naics_codes: ["44"], mcc_codes: ["5999"] }] },
    };
    const boundaryCanaries = structuredClone(business);
    Object.assign(boundaryCanaries.names[0], { taxId: canary, taxpayer_id: canary, employer_tin: { value: canary } });
    Object.assign(boundaryCanaries.names[0].sources[0].metadata, { taxIdentificationNumber: canary });
    let posts = 0;
    const provider: typeof fetch = async (url, options) => {
      assert.ok(String(url).startsWith("https://api-sandbox.middesk.com/v1/"));
      assert.equal(options?.cache, "no-store"); assert.equal(options?.redirect, "error"); assert.ok(options?.signal);
      if (options?.method === "POST") {
        posts++; assert.deepEqual(JSON.parse(String(options.body)), { name: input.name, addresses: [{ full_address: input.address }],
          external_id: reference, unique_external_id: reference, orders: [{ product: "business_enrichment", subproducts: [] }] });
        return Response.json(business, { status: 201 });
      }
      return Response.json(String(url).endsWith(`/orders/${orderId}`) ? order : business);
    };
    assert.deepEqual(await createEnrichment(id, input, provider), { businessId, orderId, diagnostic: "pending" });

    const result = await retrieveEnrichment({ id, businessId, orderId }, provider);
    assert.equal(result.diagnostic, "retrieved"); assert.equal(result.evidence?.observations.length, 7);
    assert.ok(result.evidence?.limitations.length);
    assert.ok(!JSON.stringify(result).includes(canary));
    assert.deepEqual(result.evidence?.observations[0].sources, [{ id: "filing1", type: "registration", state: "AZ" }]);
    const withoutTin = structuredClone(business); delete (withoutTin as { tin?: unknown }).tin;
    const noTin: typeof fetch = async (url) => Response.json(String(url).endsWith(`/orders/${orderId}`) ? order : withoutTin);
    assert.deepEqual((await retrieveEnrichment({ id, businessId, orderId }, noTin)).evidence, result.evidence, "TIN must not affect evidence or limitations");
    const nested: typeof fetch = async (url) => Response.json(String(url).endsWith(`/orders/${orderId}`) ? order : boundaryCanaries);
    assert.deepEqual((await retrieveEnrichment({ id, businessId, orderId }, nested)).evidence, result.evidence);
    const projected = readEnrichmentEvidence({ ...result.evidence, tin: canary, observations: [
      ...(result.evidence?.observations ?? []), { kind: "person", attributes: { name: "Synthetic officer", tin: canary, date_of_birth: canary }, sources: [] },
    ] });
    assert.ok(!JSON.stringify(projected).includes(canary));
    for (const status of [400, 401, 403, 422, 429, 500, 503]) {
      const r = await createEnrichment(id, input, async () => new Response(canary, { status }));
      assert.equal(r.diagnostic, status < 500 ? "request_rejected" : "identity_unconfirmed");
      assert.ok(!JSON.stringify(r).includes(canary));
    }
    assert.equal((await createEnrichment(id, input, async () => { throw new Error(canary); })).diagnostic, "transport_unconfirmed");
    assert.equal((await createEnrichment(id, input, async () => new Response('{"tin":'))).diagnostic, "transport_unconfirmed");
    assert.deepEqual(await createEnrichment(id, input, async () => Response.json({ ...business, orders: "malformed", tin: canary })),
      { businessId, orderId: undefined, diagnostic: "pending" }, "Safe Business identity survives malformed Order siblings");
    assert.equal((await createEnrichment(id, input, async () => Response.json({ ...business, external_id: "wrong" }))).businessId, undefined);
    for (const status of ["pending", "created", "rejected", "audited", "approved", "surprise"]) {
      const r = await retrieveEnrichment({ id, businessId, orderId }, async (url) => Response.json(String(url).endsWith(`/orders/${orderId}`) ? { ...order, status } : business));
      assert.equal(r.evidence, undefined);
      assert.equal(r.diagnostic, ["pending", "created"].includes(status) ? "pending" : status === "rejected" ? "rejected" : "unexpected_status");
    }
    for (const badOrder of [{ ...order, business_id: randomUUID() }, { ...order, product: "website" }, { ...order, subproducts: ["web_analysis"] }, { ...order, subproducts: undefined }]) {
      const r = await retrieveEnrichment({ id, businessId, orderId }, async (url) => Response.json(String(url).endsWith(`/orders/${orderId}`) ? badOrder : business));
      assert.equal(r.evidence, undefined);
    }
    assert.equal((await retrieveEnrichment({ id, businessId: null, orderId: null, recoveryBusinessId: businessId }, provider)).diagnostic, "retrieved");
    for (const external_id of [undefined, "different"]) {
      const r = await retrieveEnrichment({ id, businessId: null, orderId: null, recoveryBusinessId: businessId }, async () => Response.json({ ...business, external_id }));
      assert.equal(r.businessId, undefined); assert.equal(r.evidence, undefined);
    }
    // Nine-digit runs are valid inside UUIDs/references, but never rescue a
    // forbidden field or free-form tax-number-shaped observation.
    const numericId = "abcdefff-abcd-4abc-8abc-abc123456789";
    const numericBusinessId = "bbcdefff-abcd-4abc-8abc-abc123456789";
    const numericOrderId = "cbcdefff-abcd-4abc-8abc-abc123456789";
    const numericReference = enrichmentReference(numericId);
    const numericOrder = { ...order, id: numericOrderId, business_id: numericBusinessId };
    const numericBusiness = { object: "business", id: numericBusinessId,
      external_id: numericReference, unique_external_id: numericReference, orders: [numericOrder], tin: numericId,
      names: [{ id: numericId, name: "Safe sibling", sources: [{ id: numericOrderId, type: "registration", metadata: { tin: numericId } }] },
        { name: "Tax number 123456789", tin: { id: numericBusinessId } }] };
    const numericProvider: typeof fetch = async (url) => Response.json(String(url).includes("/orders/") ? numericOrder : numericBusiness);
    assert.deepEqual(await createEnrichment(numericId, input, numericProvider), { businessId: numericBusinessId, orderId: numericOrderId, diagnostic: "pending" });
    const numericResult = await retrieveEnrichment({ id: numericId, businessId: null, orderId: null, recoveryBusinessId: numericBusinessId }, numericProvider);
    assert.equal(numericResult.diagnostic, "retrieved");
    assert.equal(numericResult.evidence?.observations.length, 1);
    assert.equal(numericResult.evidence?.observations[0].providerId, numericId);
    assert.equal(numericResult.evidence?.observations[0].sources[0].id, numericOrderId);
    assert.deepEqual(readEnrichmentEvidence(numericResult.evidence), numericResult.evidence);
    assert.ok(!JSON.stringify(numericResult.evidence).includes("tin"));
    const numericMismatch = await createEnrichment(id, input, numericProvider);
    assert.equal(numericMismatch.businessId, undefined, "Preserved reference must still match this exact execution");
    let gets = 0;
    assert.equal((await retrieveEnrichment({ id, businessId: null, orderId: null }, async () => { gets++; throw new Error(); })).diagnostic, "identity_unconfirmed");
    assert.equal(gets, 0);
    const large = await retrieveEnrichment({ id, businessId, orderId }, async () => new Response("x".repeat(512 * 1024 + 1)));
    assert.equal(large.diagnostic, "transport_unconfirmed");
    process.env.VERCEL_ENV = "production";
    await createEnrichment(id, input, provider); assert.equal(posts, 1);
    process.env.VERCEL_ENV = "development"; process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_live_synthetic";
    await createEnrichment(id, input, provider); assert.equal(posts, 1);
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";

    // Native service fault injection: a committed claim whose response is lost
    // never reaches POST. SQL mechanics remain independent-session DB proof.
    const dialect = new PgDialect(); let calls = 0;
    const authority = { actor: { organizationId: randomUUID(), userId: randomUUID() } };
    const context = { upstream: null, internal: { candidateReference: input.candidateReference, selectedCandidate: { name: input.name, address: input.address } } };
    const lostClaim = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const query = dialect.sqlToQuery(statement).sql; calls++;
      if (query.includes('returning') && query.includes('claim.send')) throw new Error("Claim response lost");
      return { rows: calls === 1 ? [context] : [] };
    } } as unknown as OpportunityDb;
    await checkBusinessEnrichment({ authority, opportunityId: randomUUID(), db: lostClaim, request: provider });
    assert.equal(posts, 1); assert.equal(calls, 4);
    const recovered = { id, organizationId: authority.actor.organizationId, account: "payline-data", environment: "sandbox", input, startedAt: new Date().toISOString(), businessId: null, orderId: null,
      outcome: "uncertain", evidence: null, checkedAt: null, send: false, checkId: randomUUID() };
    calls = 0;
    const uncertain = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const query = dialect.sqlToQuery(statement).sql; calls++;
      return { rows: query.includes('claim.send') ? [recovered] : calls === 1 ? [context] : [{ id }] };
    } } as unknown as OpportunityDb;
    await checkBusinessEnrichment({ authority, opportunityId: randomUUID(), db: uncertain, request: provider });
    assert.equal(posts, 1, "Previously claimed unknown work cannot recreate the provider Business or Order");
    let recoveryInserts = 0;
    const emptyRecovery = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const query = dialect.sqlToQuery(statement).sql;
      if (query.includes("insert into opportunity_business_enrichments")) recoveryInserts++;
      return { rows: query.includes("upstream_autocomplete") ? [context] : [] };
    } } as unknown as OpportunityDb;
    await checkBusinessEnrichment({ authority, opportunityId: randomUUID(), recoveryBusinessId: businessId, db: emptyRecovery, request: provider });
    assert.equal(recoveryInserts, 0); assert.equal(posts, 1, "Operator recovery cannot reserve or start new provider work");
    const opportunityId = randomUUID(), submissionId = randomUUID();
    const receipt = await handleOpportunityIntake(new Request("https://example.test/api/opportunities/intake", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ submissionId }),
    }), {
      authenticate: async () => ({ isAuthenticated: true, tokenType: "api_key", subject: "org_synthetic768",
        scopes: [OPPORTUNITY_INTAKE_SCOPE], claims: { tennickelsIntakeCallerId: randomUUID() } }),
      create: async () => ({ ok: true, disposition: "created", submissionId, opportunityId }),
      onCreated: () => { throw new Error("Scheduling unavailable"); },
    });
    assert.equal(receipt.status, 201);
    assert.deepEqual(await receipt.json(), { submissionId, opportunityId, disposition: "created" });
    console.log("Enrichment adapter and native-service fault contracts passed; connected concurrency, migration and Preview remain Thread B proof.");
  } finally {
    for (const [key, value] of Object.entries({ MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY: original.key, MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT: original.account, VERCEL_ENV: original.env })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}
main().catch((error) => { console.error(error instanceof assert.AssertionError ? error.message : "Enrichment contract failed"); process.exitCode = 1; });
