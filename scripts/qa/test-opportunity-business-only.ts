/** Thread A native-writer proof on ephemeral SQL and controlled transports.
 * No DATABASE_URL, provider network, shared migration, or deployment. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { ModuleKind, transpileModule } from "typescript";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { checkBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { writeOpportunityField } from "@/modules/opportunities/working-write";
import { publishAvailableOpportunityValues } from "@/modules/opportunities/working-publication";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { materializeOpportunity } from "@/modules/opportunities/materialization";
import { businessConnections } from "@/modules/opportunities/middesk-snapshot-query";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { researchPresentation } from "@/modules/opportunities/research";

async function main() {
  assert.ok(process.env.OPPORTUNITY_QA_PGLITE_MODULE?.startsWith("/"));
  const { PGlite } = createRequire(import.meta.url)(process.env.OPPORTUNITY_QA_PGLITE_MODULE!);
  const pg = new PGlite(), dialect = new PgDialect(), prior = { ...process.env }, originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unmocked network forbidden"); };
  const db = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement); return pg.query(q.sql, q.params); } } as OpportunityDb;
  try {
    process.env.VERCEL_ENV = "development";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
    // Former toggles cannot select a second lifecycle.
    process.env.OPPORTUNITY_AI_ENABLED = "1";
    process.env.OPPORTUNITY_PRODUCTION_WEBSITE_ENABLED = "1";
    process.env.OPPORTUNITY_BUSINESS_ONLY_SCOPE = "malformed-retired-flag";
    const entries = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries;
    assert.equal(entries.at(-1).tag, "0064_opportunity_website_editing");
    for (const entry of entries.slice(0, -2)) await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
    const org = randomUUID(), user = randomUUID(), actor = { organizationId: org, userId: user, name: "Synthetic 807" }, authority = { actor };
    await pg.query("insert into organizations(id,name,slug) values($1,'Synthetic 807',$2)", [org, `qa807-${org}`]);
    await pg.query("insert into users(id,clerk_user_id,email,name) values($1,$2,'qa807@example.test','Synthetic 807')", [user, `user_${user}`]);
    await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [org, user]);
    const correlation = { candidateReference: "synthetic", selectedCandidate: { name: "Synthetic 807", address: "1 Example St, Dover, DE 19901" } };
    const create = async () => { const operationId = randomUUID(); const result = await createOrRecoverOpportunity({ actor, operationId, intake: {}, correlation, db }); assert.ok(result.opportunityId); return result.opportunityId; };
    const old = await create(), migration = readFileSync("db/migrations/0063_opportunity_business_only.sql", "utf8");
    await assert.rejects(pg.exec("BEGIN;" + migration + "COMMIT;"), /separately authorized/);
    await pg.exec("ROLLBACK");
    assert.equal((await pg.query("select count(*)::int n from opportunities where id=$1", [old])).rows[0].n, 1, "Migration never cleans existing data");
    // Only this test's ephemeral fixture is removed, never shared/Production data.
    await pg.query("delete from opportunities where id=$1", [old]);
    await pg.exec("BEGIN;" + migration + "COMMIT;");
    await pg.exec(readFileSync("db/migrations/0064_opportunity_website_editing.sql", "utf8"));
    assert.equal((await pg.query("select count(*)::int n from pg_class where relname in ('opportunity_inference_runs','opportunity_website_analyses')")).rows[0].n, 0);
    assert.equal((await pg.query("select count(*)::int n from information_schema.columns where table_name='opportunities' and column_name in ('inference_revision','website_authority')")).rows[0].n, 0);
    assert.equal((await pg.query("select count(*)::int n from pg_proc where proname like 'opportunity_inference_%' or proname like 'opportunity_website_%' or proname='opportunity_latch_research'")).rows[0].n, 0);
    await assert.rejects(pg.query("insert into opportunities(organization_id,created_by_user_id,owner_user_id,source,start_operation_id,research_settled_at) values($1,$2,$2,'manual',$3,clock_timestamp())", [org,user,randomUUID()]), /must begin unsettled/);
    const read = async (id: string) => (await getOpportunityForActor(actor, id, db))!;
    const save = async (id: string, fieldId: string, value: string) => {
      const record = await read(id);
      return writeOpportunityField({ actor, opportunityId: id, db, input: { kind: "edit", fieldId, value, operationId: randomUUID(), expectedRevision: record.workingRevision } });
    };
    const row = async (id: string) => (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [id])).rows[0];
    let posts = 0, reads = 0, empty = false, rejected = false, highCardinality = false;
    let addressCase: Record<string, unknown>[] | undefined;
    const resources = new Map<string, { id: string; external_id: string; orders: Record<string, unknown>[] }>();
    const transport: typeof fetch = async (input, init) => {
      const url = new URL(String(input)); assert.equal(url.hostname, "api-sandbox.middesk.com");
      if (url.pathname === "/v1/businesses") {
        assert.equal(init?.method, "POST"); posts++;
        const body = JSON.parse(String(init?.body)); assert.equal(body.orders.length, 1); assert.equal(body.orders[0].product, "business_enrichment");
        if (rejected) return new Response(null, { status: 422 });
        const id = randomUUID(), business = { object: "business", id, external_id: body.external_id,
          orders: [{ object: "order", id: randomUUID(), business_id: id, ...body.orders[0], status: "completed" }] };
        resources.set(id, business); return Response.json(business);
      }
      reads++;
      if (url.pathname === "/graphql") {
        const { query, variables } = JSON.parse(String(init?.body)), business = resources.get(variables.id)!;
        const connection = businessConnections.find(c => query.includes(`${c}(first:`));
        return Response.json({ data: { business: { id: business.id, externalId: business.external_id,
          ...(connection ? { [connection]: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } : {}) } } });
      }
      const business = resources.get(url.pathname.split("/businesses/")[1]?.split("/")[0])!; assert.ok(business);
      return Response.json(url.pathname.includes("/orders/") ? business.orders[0] : { ...business, object: "business",
        ...(empty ? {} : { names: [{ name: "Resolved 807 LLC", type: "legal" }], formation: { entity_type: "LLC", formation_state: "DE", formation_date: "2020-01-02" }, website: { url: "https://resolved.example" }, ...(addressCase ? { addresses: addressCase } : {}), ...(highCardinality ? {
          addresses: Array.from({ length: 220 }, (_, i) => ({ full_address: `${i + 2} Evidence St, Dover, DE 19901` })),
          industry_classification: { status: "completed", categories: [{ name: "Activity A" }, { name: "Activity B" }] },
          tin: { tin: "PROTECTED_CANARY" },
        } : {}) }) });
    };
    const run = (id: string, connection = db) => checkBusinessEnrichment({ authority, opportunityId: id, db: connection, request: transport });
    const id = await create(); assert.equal(researchPresentation((await read(id)).research!).ready, false);
    const initial = (await read(id)).workingState as { fields: Record<string, { current: { value: unknown; evidence: string[] } }> };
    assert.equal(initial.fields.business_legal_name.current.value, correlation.selectedCandidate.name);
    assert.equal(initial.fields.legal_address.current.value, "1 Example St");
    assert.deepEqual(initial.fields.legal_address.current.evidence, ["Middesk Autocomplete"]);
    assert.ok(!(await save(id, "business_legal_name", "Before enrichment")).ok);
    // Real manual action body: scheduling must have only one Business target.
    const tasks: string[] = [], action: { startOpportunityAction?: (input: unknown) => Promise<unknown> } = {};
    const dependencies = { getCurrentAppContext: async () => ({ organization: { id: org }, user: { id: user } }),
      createOrRecoverOpportunity: (input: Parameters<typeof createOrRecoverOpportunity>[0]) => createOrRecoverOpportunity({ ...input, db }),
      scheduleBusinessEnrichment: (input: { opportunityId: string }) => tasks.push(input.opportunityId) };
    new Function("require", "exports", transpileModule(readFileSync("modules/opportunities/actions.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText)(
      () => new Proxy(dependencies, { get: (target, key) => Reflect.get(target, key) ?? (() => { throw new Error(`Unexpected start dependency ${String(key)}`); }) }), action);
    await action.startOpportunityAction!({ operationId: randomUUID(), intake: {}, correlation }); assert.equal(tasks.length, 1);
    // API route dispatch uses its actual onCreated callback and real API receipt writer.
    const caller = randomUUID(), machine = { callerId: caller, clerkOrganizationId: "org_synthetic807" };
    await pg.query("insert into opportunity_intake_callers(id,organization_id,clerk_organization_id,enabled) values($1,$2,$3,true)", [caller, org, machine.clerkOrganizationId]);
    const api = await createOrRecoverApiOpportunity({ machine, input: { submissionId: randomUUID(), intake: {}, autocomplete: correlation }, db }); assert.ok(api.ok);
    const route: { POST?: (request: Request) => Promise<Response> } = {};
    new Function("require", "exports", transpileModule(readFileSync("app/api/opportunities/intake/route.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText)(
      (name: string) => name.endsWith("/enrichment-schedule") ? { scheduleBusinessEnrichment: (input: { opportunityId: string }) => tasks.push(input.opportunityId) }
        : name.endsWith("/api-handler") ? { handleOpportunityIntake: async (_request: Request, options: { onCreated: (machine: unknown, id: string) => void }) => { options.onCreated(machine, api.opportunityId); return new Response(null, { status: 201 }); } }
          : { auth: () => { throw new Error("Controlled handler only"); } }, route);
    assert.equal((await route.POST!(new Request("https://example.test"))).status, 201); assert.equal(tasks.length, 2);
    await checkBusinessEnrichment({ authority: { machine }, opportunityId: api.opportunityId, db, request: transport }); assert.equal((await read(api.opportunityId)).research!.settled, true);
    await run(id);
    highCardinality = true;
    const large = await create(); await run(large); highCardinality = false;
    const largeRecord = await read(large), largeFields = (largeRecord.workingState as { fields: Record<string, { current: { value: unknown } }> }).fields;
    assert.equal(largeRecord.research!.settled, true);
    assert.equal(largeFields.products_services_sold.current.value, "Activity A; Activity B", "Resolve activities beyond 200 display observations");
    assert.equal(largeFields.business_website.current.value, "resolved.example");
    assert.equal(largeFields.legal_address.current.value, "1 Example St", "Conflicting evidence preserves selected address");
    assert.equal(largeFields.business_legal_name.current.value, "Synthetic 807");
    assert.ok((await row(large)).evidence.limitations.includes("Observation limit reached"));
    assert.ok(!JSON.stringify(largeRecord.workingState).includes("PROTECTED_CANARY"));
    // 843 B address corrections through canonical retention and the native SQL
    // publisher, with no shared database or real provider traffic.
    const echoAddress = { full_address: "1 Echo St, Dover, DE 19901", submitted: true, labels: ["primary"] };
    const operatingAddress = { id: "same-address-id", full_address: "2 Operating St, Dover, DE 19901", labels: ["principal"] };
    const agentAddress = { id: "same-address-id", full_address: "1 Agent St, Dover, DE 19901", is_registered_agent: true };
    const separateAddress = { id: "separate-address-id", full_address: "3 Separate St, Dover, DE 19901", labels: ["physical"] };
    for (const [addresses, physical] of [
      [[echoAddress], undefined],
      [[agentAddress, operatingAddress], undefined],
      [[operatingAddress, agentAddress], undefined],
      [[{ id: "same-address-id", is_registered_agent: true }, operatingAddress], undefined],
      [[operatingAddress], "2 Operating St"],
      [[agentAddress, operatingAddress, separateAddress], "3 Separate St"],
    ] as const) {
      addressCase = [...addresses];
      const addressId = await create(); await run(addressId);
      const addressRecord = await read(addressId), addressFields = parseOpportunityWorkingState(addressRecord.workingState).fields;
      assert.equal(addressRecord.research!.settled, true);
      assert.equal(addressFields.business_address?.current.value, physical);
      for (const component of ["business_city", "business_state", "business_zip"] as const)
        assert.equal(addressFields[component]?.current.value, physical ? { business_city: "Dover", business_state: "DE", business_zip: "19901" }[component] : undefined);
      assert.equal(addressFields.legal_address?.current.value, "1 Example St", "Selected legal address remains visible despite physical-role limits");
      assert.equal(addressFields.business_legal_name?.current.value, "Synthetic 807");
      assert.equal(addressFields.business_website?.current.value, "resolved.example", "Address conflict does not cancel unrelated useful evidence");
    }
    addressCase = undefined;
    const done = await read(id); assert.equal(done.research!.settled, true); assert.equal(done.workingRevision, 1);
    const fields = (done.workingState as { fields: Record<string, { current: { value: unknown }; history: unknown[]; decision: unknown }> }).fields;
    assert.equal(fields.business_legal_name.current.value, "Synthetic 807"); assert.equal(fields.business_website.current.value, "resolved.example");
    assert.ok(Object.values(fields).every(f => f.history.length === 0 && f.decision === null));
    const requestsBeforeEdits = [posts, reads];
    assert.ok(!(await save(id, "business_legal_name", "Different LLC")).ok); assert.ok((await save(id, "business_website", "")).ok);
    assert.ok((await save(id, "business_website", "corrected.example")).ok);
    const noWebsiteRequest = { kind: "no_website", fieldId: "business_website", operationId: randomUUID(), expectedRevision: (await read(id)).workingRevision };
    assert.ok((await writeOpportunityField({ actor, opportunityId: id, input: noWebsiteRequest, db })).ok);
    assert.ok((await writeOpportunityField({ actor, opportunityId: id, input: noWebsiteRequest, db })).ok, "Retry recovers the same clear");
    assert.equal(parseOpportunityWorkingState((await read(id)).workingState).fields.business_website?.decision?.kind, "no_website");
    assert.deepEqual([posts, reads], requestsBeforeEdits, "Website correction schedules no research");
    await assert.rejects(pg.query("update opportunities set research_settled_at=null where id=$1", [id]));
    await assert.rejects(pg.query("update opportunities set working_state=jsonb_set(working_state,'{fields,business_legal_name,current,value}','\"other.example\"') where id=$1", [id]));
    assert.ok((await save(id, "business_dba", "Human DBA")).ok);
    const settled = await read(id), calls = [posts, reads];
    assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId: id, db }), true);
    assert.deepEqual((await read(id)).workingState, settled.workingState);
    assert.deepEqual((await reconcileOpportunityProviders({ opportunityId: id, db, request: transport })).selected, { enrichment: 0, publication: 0 });
    assert.deepEqual([posts, reads], calls);
    empty = true;
    const noChange = await create(); await run(noChange); const noValues = await read(noChange);
    assert.equal(noValues.research!.settled, true); assert.equal(noValues.workingRevision, 0); assert.equal((noValues.workingState as { fields: typeof fields }).fields.business_legal_name.current.value, "Synthetic 807");
    assert.ok((await save(noChange, "business_website", "late.example")).ok);
    // A Website save read before a zero-change settlement remains valid at the
    // SQL boundary. Legal Business Name remains protected independently.
    const sameRevision = await create(); let settledDuringSave = false;
    const identityRaceDb = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement);
      if (q.sql.includes("changed as (") && !settledDuringSave) { settledDuringSave = true; await run(sameRevision); }
      return pg.query(q.sql, q.params);
    } } as OpportunityDb;
    const identityRace = await writeOpportunityField({ actor, opportunityId: sameRevision, db: identityRaceDb,
      input: { kind: "edit", fieldId: "business_website", value: "too-late.example", operationId: randomUUID(), expectedRevision: 0 } });
    assert.ok(settledDuringSave && identityRace.ok); assert.equal((await read(sameRevision)).workingRevision, 1);
    assert.equal(((await read(sameRevision)).workingState as { fields: typeof fields }).fields.business_website.current.value, "too-late.example");
    empty = false; rejected = true;
    const failed = await create(); await run(failed); assert.equal((await read(failed)).research!.settled, true); assert.equal((await read(failed)).workingRevision, 0);
    await assert.rejects(pg.query("update opportunity_business_enrichments set outcome='uncertain' where opportunity_id=$1", [failed]), /Settled Business outcome/);
    rejected = false;
    const human = await create(); assert.ok((await save(human, "business_website", "")).ok); assert.ok((await save(human, "state_filed", "AZ")).ok);
    await run(human); const humanFields = (await read(human)).workingState as typeof done.workingState;
    assert.equal((humanFields as { fields: typeof fields }).fields.business_website.current.value, null);
    assert.equal((humanFields as { fields: typeof fields }).fields.state_filed.current.value, "AZ");
    // Failure before publication write vs committed-but-response-lost publication.
    for (const committed of [false, true]) {
      const interrupted = await create(); let injected = false;
      const faultDb = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement);
        if (q.sql.includes("research_settled_at = clock_timestamp()") && !injected) { injected = true; if (committed) await pg.query(q.sql, q.params); throw new Error("Synthetic publication interruption"); }
        return pg.query(q.sql, q.params);
      } } as OpportunityDb;
      await run(interrupted, faultDb); assert.ok(injected);
      assert.equal((await read(interrupted)).research!.settled, committed);
      const execution = await row(interrupted);
      assert.equal((await pg.query("select status from opportunity_middesk_acquisitions where id=$1", [execution.id])).rows[0].status, "complete");
      const beforeRecovery = [posts, reads];
      // Recovery must be independent of both provider configuration and signals.
      delete process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY;
      await reconcileOpportunityProviders({ opportunityId: interrupted, db, request: async () => { throw new Error("Publication recovery called provider"); } });
      assert.equal((await read(interrupted)).research!.settled, true); assert.equal((await read(interrupted)).workingRevision, 1);
      assert.deepEqual([posts, reads], beforeRecovery); process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
    }
    // Controlled interleave: real human writer wins between evaluation and CAS.
    const raced = await create(); let edited = false;
    const racedDb = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement);
      if (q.sql.includes("research_settled_at = clock_timestamp()") && !edited) { edited = true; assert.ok((await save(raced, "business_website", "human.example")).ok); }
      return pg.query(q.sql, q.params);
    } } as OpportunityDb;
    await run(raced, racedDb); assert.ok(edited); assert.equal((await read(raced)).research!.settled, true);
    assert.equal(((await read(raced)).workingState as { fields: typeof fields }).fields.business_website.current.value, "human.example");
    assert.equal(await publishAvailableOpportunityValues({ authority: { actor: { ...actor, organizationId: randomUUID() } }, opportunityId: raced, db }), false);
    // Match Neon's lazy execute/batch contract using a single local transaction.
    const handoffDb = {
      execute: (statement: SQL) => ({ statement, then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => db.execute(statement).then(resolve, reject) }),
      batch: (queries: { statement: SQL }[]) => pg.transaction(async (tx: typeof pg) => {
        const results = []; for (const { statement } of queries) { const q = dialect.sqlToQuery(statement); results.push(await tx.query(q.sql, q.params)); } return results;
      }),
    } as unknown as NonNullable<Parameters<typeof materializeOpportunity>[0]['db']>;
    const staleHandoff = await materializeOpportunity({ actor, opportunityId: id, expectedWorkingRevision: 0, db: handoffDb }); assert.equal(staleHandoff.kind, "changed");
    const current = await read(id); const handoff = await materializeOpportunity({ actor, opportunityId: id, expectedWorkingRevision: current.workingRevision, db: handoffDb });
    assert.equal(handoff.kind, "linked");
    assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId: id, db }), false);
    const linked = await read(id); assert.deepEqual(linked.workingState, current.workingState);
    console.log("PASS 807: migration halt/empty-schema contraction; actual creation dispatch and Business writers; publication before identity lock; no-change/failure settlement; human clears/CAS; completed-acquisition recovery without credentials/provider calls; lost commit acknowledgement; handoff and tenant fences. Ephemeral SQL, controlled interleaves only.");
  } finally { globalThis.fetch = originalFetch; process.env = prior; await pg.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
