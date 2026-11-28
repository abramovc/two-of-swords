/** Author-side synthetic transport / SQL-boundary proof. Never opens a database
 * connection or contacts Middesk. Thread B owns actual transaction/trigger proof. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { openMiddeskSnapshot, initializeMiddeskAcquisition } from "@/modules/opportunities/middesk-snapshot";
import { businessConnections, businessSelection, connectionSelections } from "@/modules/opportunities/middesk-snapshot-query";
import { retrieveEnrichment, enrichmentReference } from "@/modules/opportunities/enrichment-provider";
import type { OpportunityDb } from "@/modules/opportunities/queries";

const dialect = new PgDialect();
function harness(capability: "enrichment" = "enrichment") {
  const id = randomUUID(), businessId = randomUUID(), orderId = randomUUID(), checkId = randomUUID();
  const access = { target: { account: "payline-data", environment: "sandbox" }, executionId: id,
    organizationId: randomUUID(), opportunityId: randomUUID() };
  const authority = { actor: { organizationId: access.organizationId, userId: randomUUID() } };
  const order = { object: "order", id: orderId, business_id: businessId, product: "business_enrichment",
    status: "completed", subproducts: [] };
  const business = { object: "business", id: businessId, external_id: enrichmentReference(id),
    orders: [order], names: [{ name: "Synthetic retained business" }], tin: { tin: "SYNTHETIC_TIN" },
    person: { ssn: "SYNTHETIC_SSN", dob: "SYNTHETIC_DOB" }, futureField: { absentConsumer: [null, false, "", [], {}] }, public_filing: "123456789" };
  const acquisition = { businessId: null as string | null, orderId: null as string | null, restComplete: false,
    progress: {} as { restResponses?: Record<string, string>; business?: boolean; connections?: Record<string, { after: string | null; complete: boolean }> }, queryVersion: 1, status: "pending" };
  const retained: { raw: string | null; query: Record<string, unknown>; path: string }[] = [];
  const calls: { method: string; path: string; after?: string | null }[] = [];
  let owned = true, failConnection: string | undefined, brokenCursor = false, wrongIdentity = false, callsAtLoss = 0;
  const queries: string[] = [];
  const db = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
    const q = dialect.sqlToQuery(statement), text = q.sql; queries.push(text);
    const parameter = (pattern: RegExp) => { const match = text.match(pattern); assert.ok(match, text); return q.params[Number(match[1]) - 1]; };
    if (text.startsWith("select id from opportunity_middesk_acquisitions")) return { rows: [{ id }] };
    // Inspect the guards independently of the synthetic ownership toggle.
    assert.match(text, /execution\.check_id = \$/); assert.match(text, /execution\.next_check_at > clock_timestamp/);
    assert.match(text, /eligible\.linked_application_id is null/); assert.match(text, /acquisition\.organization_id = \$/);
    assert.match(text, /execution\.account = acquisition\.account/);
    if (!owned) return { rows: [] };
    if (text.includes("response.body::text")) {
      const path = parameter(/response\.path = \$(\d+)/);
      const row = retained.findLast(r => r.path === path && r.raw); return { rows: row ? [{ body: row.raw }] : [] };
    }
    if (text.includes('rest_complete as "restComplete"')) return { rows: [structuredClone(acquisition)] };
    if (text.includes("insert into opportunity_middesk_responses")) {
      const match = text.match(/\$(\d+)::jsonb, \$(\d+)::jsonb, \$/); assert.ok(match);
      const query = JSON.parse(String(q.params[Number(match[1]) - 1]));
      const raw = q.params[Number(match[2]) - 1] as string | null;
      const path = q.params.find(v => typeof v === "string" && (v.startsWith("/v1/") || v === "/graphql")) as string;
      retained.push({ query, raw, path }); acquisition.status = "partial";
    }
    if (text.includes("rest_complete = true")) {
      acquisition.businessId = parameter(/business_id = coalesce\(business_id, \$(\d+)/) as string;
      acquisition.orderId = parameter(/order_id = coalesce\(order_id, \$(\d+)/) as string;
      acquisition.restComplete = true;
      Object.assign(acquisition.progress, JSON.parse(String(parameter(/progress = progress \|\| \$(\d+)/))));
    }
    if (/progress = \$/.test(text)) acquisition.progress = JSON.parse(String(parameter(/progress = \$(\d+)/)));
    if (text.includes("status = 'complete', diagnostic = null, completed_at")) acquisition.status = "complete";
    return { rows: [{ id }] };
  } } as unknown as OpportunityDb;
  const request: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname; calls.push({ path, method: init?.method ?? "GET" });
    if (path === "/graphql") {
      const { query, variables } = JSON.parse(String(init?.body));
      const connection = businessConnections.find(c => query.includes(`${c}(first:`));
      calls[calls.length - 1].after = variables.after;
      const identity = { id: wrongIdentity ? randomUUID() : businessId, externalId: business.external_id };
      if (connection && failConnection === connection) return Response.json({ data: { business: { ...identity, [connection]: null } }, errors: [{ message: "Synthetic partial error", path: ["business", connection] }] });
      if (!connection) return Response.json({ data: { business: { ...identity, tin: { value: "SYNTHETIC_GRAPH_TIN" }, extension: [null, {}] } } });
      const next = connection === "registrations" && !variables.after;
      return Response.json({ data: { business: { ...identity, [connection]: { nodes: [{ id: `${connection}:${variables.after ?? "first"}`, future: { noConsumer: true } }],
        pageInfo: { hasNextPage: next, endCursor: next ? brokenCursor ? null : "second" : null, startCursor: null, hasPreviousPage: !!variables.after } } } } });
    }
    if (path.endsWith("/website")) return Response.json({ object: "website", business_id: businessId, submitted: true, url: "https://example.com", status: "online", pages: [{ text: "x".repeat(100_000), url: "https://example.com" }], future: { ssn: "SYNTHETIC_WEBSITE" } });
    return Response.json(path.includes("/orders/") ? order : business);
  };
  const open = (transport = request) => openMiddeskSnapshot({ authority, access, capability, checkId, db, request: transport });
  const retrieve = async () => {
    const snapshot = await open(); assert.ok(snapshot);
    const result = await retrieveEnrichment({ id, businessId, orderId }, snapshot.request, access, snapshot.proven);
    assert.ok(result.evidence);
    assert.ok(!JSON.stringify(result.evidence).includes("SYNTHETIC_TIN"));
    return snapshot;
  };
  return { open, retrieve, retained, calls, queries, acquisition, access, business, businessId, orderId,
    fault: (connection?: string) => { failConnection = connection; }, badCursor: () => { brokenCursor = true; }, wrongIdentity: () => { wrongIdentity = true; },
    revoke: () => { owned = false; callsAtLoss = calls.length; }, callsAtLoss: () => callsAtLoss };
}

async function main() {
  const saved = { ...process.env };
  process.env.VERCEL_ENV = "development";
  for (const product of ["BUSINESS_ENRICHMENT"]) {
    process.env[`MIDDESK_${product}_TEST_KEY`] = "mk_test_synthetic";
    process.env[`MIDDESK_${product}_ACCOUNT`] = "payline-data";
  }
  try {
    const h = harness(); h.fault("people");
    const snapshot = await h.retrieve();
    assert.deepEqual(JSON.parse(h.retained[0].raw!), h.business, "Canonical REST must retain every field before decoder projection");
    await snapshot.finish(); assert.equal(h.acquisition.status, "partial");
    assert.ok(h.retained.some(r => JSON.parse(r.raw!).errors?.length));
    const firstPages = h.retained.filter(r => r.query.connection === "addresses").length;
    h.fault(); const recovered = await h.open(); assert.ok(recovered); await recovered.finish();
    assert.equal(h.acquisition.status, "complete");
    assert.equal(h.retained.filter(r => r.query.connection === "addresses").length, firstPages, "Resume does not discard completed connection progress");
    assert.deepEqual(h.calls.filter(c => c.path === "/graphql" && c.after === "second").length, 1);
    assert.ok(h.calls.every(c => c.method === "GET" || c.path === "/graphql"), "Recovery cannot create a Business or Order");
    assert.ok(h.retained.every(r => !JSON.stringify(r).includes("mk_test_synthetic")));
    const beforeReplay = h.calls.length;
    await h.retrieve(); assert.equal(h.calls.length, beforeReplay, "Projection retry uses sealed REST without new provider operations");

    const partial = harness(); partial.badCursor(); await (await partial.retrieve()).finish();
    assert.equal(partial.acquisition.status, "partial"); assert.notEqual(partial.acquisition.progress.connections?.registrations?.complete, true);
    const wrong = harness(); wrong.wrongIdentity(); await (await wrong.retrieve()).finish(); assert.equal(wrong.acquisition.status, "partial");
    const revoked = harness(); const owned = await revoked.retrieve(); revoked.revoke(); await owned.finish();
    assert.equal(revoked.calls.length, revoked.callsAtLoss(), "Lost ownership prevents further reads at entry");
    await assert.rejects(() => revoked.open(), "Lost ownership must never fall back to an unretained legacy read");

    for (const size of [1_000, 65_000, 242_000]) {
      const sized = harness(); const raw = JSON.stringify({ ...sized.business, longWebsiteText: "z".repeat(size), big: "BIG_NUMBER" }).replace('"BIG_NUMBER"', '900719925474099312345');
      const capture = await sized.open(async () => new Response(raw)); assert.ok(capture);
      await capture.request(`https://api-sandbox.middesk.com/v1/businesses/${sized.businessId}`, { method: "GET" });
      assert.equal(sized.retained[0].raw, raw, "Raw JSON passed intact to JSONB, including large numeric literal");
    }
    const large = harness(); const limited = await large.open(async () => new Response("x".repeat(512 * 1024 + 1))); assert.ok(limited);
    await assert.rejects(() => limited.request(`https://api-sandbox.middesk.com/v1/businesses/${large.businessId}`, { method: "GET" }));
    assert.equal(large.acquisition.status, "partial"); assert.equal(large.retained[0].raw, null);
    assert.match(businessSelection, /tin \{/); assert.match(businessSelection, /dob/);
    assert.match(connectionSelections.people, /kyc/);
    {
      const statement = dialect.sqlToQuery(sql`${initializeMiddeskAcquisition()}`).sql;
      assert.match(statement, /from claimed where send/); assert.doesNotMatch(statement, /update opportunities/);
    }
    console.log("PASS canonical lossless Business REST retention, numeric fidelity, HTTP-200 partial errors, cursor exhaustion/resume, identity rejection, ownership loss, sealed projection retry and measured-size shapes (synthetic SQL boundary; no database/provider calls).");
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message : "Snapshot author QA failed"); process.exitCode = 1; });
