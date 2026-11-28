/** Simulated Production policy on ephemeral SQL only. No network or Production configuration. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { checkBusinessEnrichment, readBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { AutocompletePausedError, autocompleteBusinesses } from "@/modules/opportunities/autocomplete";
import { businessConnections } from "@/modules/opportunities/middesk-snapshot-query";
import { createEnrichment } from "@/modules/opportunities/enrichment-provider";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { activationSql, productionActivationEnabled, executionAllowed, type ProductionCapability } from "@/modules/opportunities/activation";

async function main() {
  assert.ok(process.env.OPPORTUNITY_QA_PGLITE_MODULE?.startsWith("/"));
  const { PGlite } = createRequire(import.meta.url)(process.env.OPPORTUNITY_QA_PGLITE_MODULE!);
  const pg = new PGlite(), dialect = new PgDialect(), prior = { ...process.env }, originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unmocked network forbidden"); };
  const db = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement); return pg.query(q.sql, q.params); } } as OpportunityDb;
  try {
    for (const entry of JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries) await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
    const organizationId = randomUUID(), userId = randomUUID(), actor = { organizationId, userId, name: "Synthetic policy" }, authority = { actor };
    await pg.query("insert into organizations(id,name,slug) values($1,'Synthetic policy',$2)", [organizationId, `qa-${organizationId}`]);
    await pg.query("insert into users(id,email,name) values($1,'policy@example.test','Synthetic policy')", [userId]);
    await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [organizationId,userId]);
    const create = async () => { const result = await createOrRecoverOpportunity({ actor, db, operationId: randomUUID(), intake: {}, correlation: { candidateReference: "synthetic", selectedCandidate: { name: "Synthetic policy", address: "1 Example St, Phoenix, AZ 85001" } } }); assert.ok(result.opportunityId); return result.opportunityId; };
    const row = async (id: string) => (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [id])).rows[0];
    process.env.VERCEL_ENV = "production";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_LIVE_KEY = "mk_live_synthetic";
    process.env.MIDDESK_AUTOCOMPLETE_LIVE_KEY = "pk_live_synthetic";
    delete process.env.OPPORTUNITY_PRODUCTION_STOPPED;
    const flags: ProductionCapability[] = ["autocomplete", "enrichment", "reconciliation"];
    const enable = (cap: ProductionCapability, on = true) => { process.env[`OPPORTUNITY_PRODUCTION_${cap.toUpperCase()}_ENABLED`] = on ? "1" : "0"; };
    const approved = await create(), outside = await create();
    const scope = { expiresAt: new Date(Date.now()+3600000).toISOString(), autocomplete: [{ organizationId,userId,queries:["Synthetic policy"] }], opportunities: [{ organizationId,opportunityId:approved,enrichment:true,reconciliation:true }] };
    const install = () => { process.env.OPPORTUNITY_PRODUCTION_SCOPE = JSON.stringify(scope); };
    let calls = 0;
    const forbidden: typeof fetch = async () => { calls++; throw new Error("Unexpected transport"); };
    process.env.OPPORTUNITY_PRODUCTION_SCOPE = "";
    for (const cap of flags) enable(cap);
    await checkBusinessEnrichment({authority,opportunityId:approved,db,request:forbidden});
    assert.equal(await row(approved), undefined); assert.equal(calls, 0);
    await assert.rejects(reconcileOpportunityProviders({db,request:forbidden}));
    await assert.rejects(autocompleteBusinesses("Synthetic policy",forbidden,actor));
    install(); enable("enrichment",false);
    await checkBusinessEnrichment({authority,opportunityId:approved,db,request:forbidden}); assert.equal(await row(approved), undefined);
    enable("enrichment");
    await checkBusinessEnrichment({authority,opportunityId:outside,db,request:forbidden}); assert.equal(await row(outside), undefined);
    await autocompleteBusinesses("Synthetic policy",async (_url,init) => { assert.equal(new Headers(init?.headers).get("authorization"),"Bearer pk_live_synthetic"); return Response.json({data:[]}); },actor);
    await assert.rejects(autocompleteBusinesses("Different query",forbidden,actor));
    await assert.rejects(autocompleteBusinesses("Synthetic policy",forbidden,{...actor,userId:randomUUID()}));
    const businessId=randomUUID(), orderId=randomUUID(); let reference="", revoke=true;
    const provider: typeof fetch = async (url,init) => {
      calls++; assert.ok(String(url).startsWith("https://api.middesk.com/v1/"));
      assert.equal(new Headers(init?.headers).get("authorization"),"Bearer mk_live_synthetic");
      const order={object:"order",id:orderId,business_id:businessId,product:"business_enrichment",subproducts:[],status:"pending"};
      if(init?.method==="POST") { const body=JSON.parse(String(init.body));reference=body.external_id;assert.deepEqual(body.orders,[{product:"business_enrichment",subproducts:[]}]);if(revoke)enable("enrichment",false); }
      return Response.json(String(url).includes("/orders/")?order:{object:"business",id:businessId,external_id:reference,orders:[order]});
    };
    await checkBusinessEnrichment({authority,opportunityId:approved,db,request:provider});
    let be=await row(approved); assert.equal(calls,1);assert.equal(be.business_id,businessId);assert.equal(be.evidence,null);
    enable("enrichment"); revoke=false;
    await pg.query("update opportunity_business_enrichments set next_check_at=null where opportunity_id=$1",[approved]);
    await checkBusinessEnrichment({authority,opportunityId:approved,db,request:provider});
    assert.equal(calls,3,"Acknowledged creation recovers by exact GET, never POST"); be=await row(approved);
    await createEnrichment(be.id,be.input,forbidden,{organizationId,opportunityId:approved,executionId:be.id,target:{account:"payline-data",environment:"sandbox"}});
    assert.equal(calls,3,"Target mismatch cannot borrow credential");
    await pg.query("update opportunity_business_enrichments set next_check_at=null where opportunity_id=$1",[approved]);
    enable("reconciliation",false); await assert.rejects(reconcileOpportunityProviders({db,request:forbidden}));
    enable("reconciliation"); await reconcileOpportunityProviders({db,request:provider}); assert.equal(calls,5);
    const persisted=await row(approved);
    await getOpportunityForActor(actor,approved,db); await readBusinessEnrichment(actor,approved,db);
    assert.deepEqual(await row(approved),persisted,"Readers are passive");
    scope.expiresAt=new Date(Date.now()-1).toISOString();install();
    assert.equal(executionAllowed("enrichment",{organizationId,opportunityId:approved}),false);
    assert.equal((await db.execute(sql`select ${activationSql("enrichment",sql`${organizationId}::uuid`,sql`${approved}::uuid`)} allowed`)).rows[0].allowed,false);
    // Restore the retained native-writer expiry race. Each real SQL statement
    // is constructed while approved, held across its bound deadline, and then
    // executed unchanged. This is a local substitute for a database lock wait.
    for (const boundary of ["evidence", "values"] as const) {
      const id = await create(), before = (await getOpportunityForActor(actor, id, db))!;
      scope.opportunities = [{ organizationId, opportunityId: id, enrichment: true, reconciliation: true }];
      scope.expiresAt = new Date(Date.now() + 4000).toISOString(); install();
      const deadline = scope.expiresAt, providerBusiness = randomUUID(), providerOrder = randomUUID();
      let held = false, creationPosts = 0, transportCalls = 0, providerReference = "";
      let evidenceBefore: unknown = null, publishedBefore: unknown = null;
      const heldDb = { execute: async (statement: SQL) => {
        const compiled = dialect.sqlToQuery(statement);
        const publication = boundary === "values"
          ? compiled.sql.includes("research_settled_at = clock_timestamp()")
          : compiled.sql.includes("locked as materialized") && compiled.params.some(value =>
            typeof value === "string" && value.includes('"observations"'));
        if (publication) {
          assert.equal(held, false, "Only the first native publication crosses the deadline");
          assert.ok(Date.now() < Date.parse(deadline), "Native publication constructed before expiry");
          assert.ok(compiled.sql.includes("clock_timestamp() <") && compiled.params.includes(deadline),
            "The real writer must carry the original deadline into PostgreSQL");
          const execution = await row(id);
          evidenceBefore = execution.evidence; publishedBefore = execution.published_at;
          held = true;
          await delay(Math.max(0, Date.parse(deadline) - Date.now() + 30));
          const denied = await pg.query(compiled.sql, compiled.params);
          assert.equal(denied.rows.length, 0, "Expired native publication writes no row");
          return denied;
        }
        return pg.query(compiled.sql, compiled.params);
      } } as OpportunityDb;
      const transport: typeof fetch = async (input, init) => {
        const url = new URL(String(input)); transportCalls++;
        assert.equal(url.hostname, "api.middesk.com");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer mk_live_synthetic");
        const order = { object: "order", id: providerOrder, business_id: providerBusiness,
          product: "business_enrichment", subproducts: [], status: "completed" };
        if (url.pathname === "/v1/businesses") {
          assert.equal(init?.method, "POST"); creationPosts++;
          const body = JSON.parse(String(init?.body)); providerReference = body.external_id;
          assert.deepEqual(body.orders, [{ product: "business_enrichment", subproducts: [] }]);
        } else if (url.pathname === "/graphql") {
          assert.equal(init?.method, "POST");
          const { query, variables } = JSON.parse(String(init?.body));
          assert.equal(variables.id, providerBusiness);
          const connection = businessConnections.find(c => query.includes(`${c}(first:`));
          return Response.json({ data: { business: { id: providerBusiness, externalId: providerReference,
            ...(connection ? { [connection]: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } : {}) } } });
        } else {
          assert.equal(init?.method, "GET");
          assert.ok([`/v1/businesses/${providerBusiness}`, `/v1/businesses/${providerBusiness}/orders/${providerOrder}`].includes(url.pathname));
        }
        return Response.json(url.pathname.includes("/orders/") ? order : {
          object: "business", id: providerBusiness, external_id: providerReference, orders: [order],
          names: [{ name: "Expiry Fixture LLC", type: "legal" }],
          // Legal identity is now fixed at creation. Use a supported mutable
          // provider field to keep the expiry/settlement write assertion real.
          formation: { formation_state: "CT", formation_date: "2020-01-01" },
        });
      };
      await checkBusinessEnrichment({ authority, opportunityId: id, db: heldDb, request: transport });
      assert.ok(held, `${boundary} reached the native publication barrier`);
      const expired = await row(id), after = (await getOpportunityForActor(actor, id, db))!;
      assert.deepEqual(expired.evidence, evidenceBefore); assert.deepEqual(expired.published_at, publishedBefore);
      assert.equal(expired.business_id, providerBusiness); assert.equal(expired.order_id, providerOrder);
      assert.equal(creationPosts, 1);
      assert.deepEqual(after.workingState, before.workingState); assert.equal(after.workingRevision, before.workingRevision);
      assert.equal(after.research!.settled, false);
      if (boundary === "evidence") { assert.equal(expired.evidence, null); assert.equal(expired.published_at, null); }
      else { assert.ok(expired.evidence); assert.ok(expired.published_at); }
      assert.equal((await pg.query("select status from opportunity_middesk_acquisitions where id=$1", [expired.id])).rows[0].status, "complete");
      // Fresh approval recovers the same execution and its sealed acquisition.
      // No additional transport, including a second provider creation, is needed.
      scope.expiresAt = new Date(Date.now() + 60000).toISOString(); install();
      await pg.query("update opportunity_business_enrichments set next_check_at=null where opportunity_id=$1", [id]);
      const callsBeforeRecovery = transportCalls;
      const recovery = await reconcileOpportunityProviders({ opportunityId: id, db, request: transport });
      assert.deepEqual(recovery.selected, boundary === "evidence"
        ? { enrichment: 1, publication: 0 } : { enrichment: 0, publication: 1 });
      const recovered = await row(id), settled = (await getOpportunityForActor(actor, id, db))!;
      assert.equal(recovered.id, expired.id); assert.equal(recovered.business_id, providerBusiness); assert.equal(recovered.order_id, providerOrder);
      assert.ok(recovered.published_at); assert.equal(recovered.evidence.canonical.acquisitionId, expired.id);
      assert.equal(settled.research!.settled, true); assert.equal(settled.workingRevision, before.workingRevision + 1);
      const settledFields = parseOpportunityWorkingState(settled.workingState).fields;
      assert.deepEqual(settledFields.business_legal_name, parseOpportunityWorkingState(before.workingState).fields.business_legal_name, "Recovery cannot overwrite fixed legal identity");
      assert.equal(settledFields.state_filed?.current?.value, "CT");
      assert.equal(creationPosts, 1); assert.equal(transportCalls, callsBeforeRecovery);
    }
    console.log("PASS native Business evidence and Working Values/settlement SQL deny expiry after construction, preserve acknowledged resources/state, and recover the exact sealed acquisition under renewed scope without another provider call.");
    delete process.env.OPPORTUNITY_PRODUCTION_SCOPE;
    for(const cap of flags) { enable(cap,false); assert.equal(productionActivationEnabled(cap),true,"Ordinary Business path needs no containment opt-in"); }
    process.env.OPPORTUNITY_PRODUCTION_STOPPED="1";
    for(const cap of flags) assert.equal(productionActivationEnabled(cap),false);
    await assert.rejects(autocompleteBusinesses("Synthetic policy",forbidden,actor),AutocompletePausedError);
    await assert.rejects(reconcileOpportunityProviders({db,request:forbidden}));
    assert.equal(calls,5);
    console.log("PASS simulated policy: malformed/expired/outside scope, per-request revocation, retained acknowledgement, target isolation, reconciliation gate, passive reads, ordinary availability and emergency stop. Local SQL and controlled HTTP only.");
  } finally { globalThis.fetch=originalFetch; process.env=prior; await pg.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
