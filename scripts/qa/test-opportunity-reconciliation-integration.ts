/** Controlled provider responses; native Business claims/publication on approved Development.
 * Set OPPORTUNITY_QA_PGLITE_MODULE for the explicitly local author substitute. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { neonConfig } from "@neondatabase/serverless";
import { sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { checkBusinessEnrichment, readBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { readReportedEvidence } from "@/modules/opportunities/reported-evidence-read";
import type { EvidenceGroup } from "@/modules/opportunities/reported-evidence";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { publishAvailableOpportunityValues } from "@/modules/opportunities/working-publication";
import { writeOpportunityField } from "@/modules/opportunities/working-write";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { materializeOpportunity } from "@/modules/opportunities/materialization";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { businessConnections } from "@/modules/opportunities/middesk-snapshot-query";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

async function main() {
  const prior={...process.env}, originalFetch=globalThis.fetch, local=process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  const organizationId=randomUUID(),userId=randomUUID(),actor={organizationId,userId,name:"QA 807"},authority={actor};
  const failures: unknown[]=[];
  let close=async()=>{}, cleanup=async()=>{};
  try {
    let db: OpportunityDb, databaseUrl: string | undefined, databaseEndpoint: string | undefined;
    assert.equal(neonConfig.fetchFunction,undefined,"Unexpected Neon fetch override");
    if(local) {
      assert.ok(local.startsWith("/"));
      const {PGlite}=createRequire(import.meta.url)(local), pg=new PGlite(), dialect=new PgDialect();
      close=()=>pg.close();
      for(const entry of JSON.parse(readFileSync("db/migrations/meta/_journal.json","utf8")).entries) await pg.exec("BEGIN;"+readFileSync(`db/migrations/${entry.tag}.sql`,"utf8")+"COMMIT;");
      db={execute:async(statement:SQL)=>{const q=dialect.sqlToQuery(statement);return pg.query(q.sql,q.params);}} as OpportunityDb;
    } else {
      config({path:".env.local",quiet:true});
      assert.notEqual(process.env.VERCEL_ENV,"production");
      ({databaseUrl}=await verifyFullStandardSetupIntegrationTarget({...process.env,FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:process.env.DATABASE_URL}));
      const target=new URL(databaseUrl), endpoint=neonConfig.fetchEndpoint;
      databaseEndpoint=typeof endpoint==="function"?endpoint(target.hostname,target.port||5432,{jwtAuth:false}):endpoint;
      db=getDb(); // Target verifier must succeed before fixture writes.
    }
    // Only the exact verified Neon HTTP transport may leave the process.
    // In local mode there is no allowed network endpoint.
    globalThis.fetch=async(input,init)=>{
      const url=input instanceof Request?input.url:String(input);
      const method=init?.method??(input instanceof Request?input.method:"GET");
      const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
      if(databaseUrl && url===databaseEndpoint && method==="POST" && headers.get("Neon-Connection-String")===databaseUrl) {
        return originalFetch(input,{...init,redirect:"error"});
      }
      throw new Error("Unmocked network forbidden");
    };
    cleanup=async()=>{
      const acquisitionIds=(await db.execute<{id:string}>(sql`select id from opportunity_middesk_acquisitions where organization_id=${organizationId}::uuid`)).rows.map(row=>row.id);
      for(const statement of [
        sql`delete from opportunities where organization_id=${organizationId}::uuid`,
        sql`delete from applications where organization_id=${organizationId}::uuid`,
        sql`delete from organization_memberships where organization_id=${organizationId}::uuid`,
        sql`delete from opportunity_intake_callers where organization_id=${organizationId}::uuid`,
        sql`delete from organizations where id=${organizationId}::uuid`,
        sql`delete from users where id=${userId}::uuid`,
      ]) {
        try { await db.execute(statement); } catch(error) { failures.push(error); }
      }
      const residue = await db.execute(sql`select
        (select count(*) from opportunities where organization_id=${organizationId}::uuid) +
        (select count(*) from applications where organization_id=${organizationId}::uuid) +
        (select count(*) from opportunity_business_enrichments where organization_id=${organizationId}::uuid) +
        (select count(*) from opportunity_middesk_acquisitions where organization_id=${organizationId}::uuid) +
        (select count(*) from opportunity_middesk_responses where acquisition_id=any(array[${sql.join(acquisitionIds.map(id=>sql`${id}::uuid`),sql`, `)}]::uuid[])) +
        (select count(*) from organization_memberships where organization_id=${organizationId}::uuid) +
        (select count(*) from organizations where id=${organizationId}::uuid) +
        (select count(*) from users where id=${userId}::uuid) as count`);
      assert.equal(Number(residue.rows[0].count), 0, "Zero scoped fixture residue");
    };
    process.env.VERCEL_ENV="development";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT="payline-data";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY="mk_test_synthetic";
    assert.equal((await db.execute(sql`select id from organizations where id=${organizationId}::uuid`)).rows.length, 0);
    await db.execute(sql`insert into organizations(id,name,slug) values(${organizationId}::uuid,'QA 807',${organizationId})`);
    await db.execute(sql`insert into users(id,email,name) values(${userId}::uuid,${`qa807-${userId}@example.test`},'QA 807')`);
    await db.execute(sql`insert into organization_memberships(organization_id,user_id,role,status) values(${organizationId}::uuid,${userId}::uuid,'admin','active')`);
    const create=async()=>{const r=await createOrRecoverOpportunity({actor,db,operationId:randomUUID(),intake:{},correlation:{candidateReference:"synthetic",selectedCandidate:{name:"Synthetic Business",address:"1 Example St, Dover, DE 19901"}}});assert.ok(r.opportunityId);return r.opportunityId;};
    const resources=new Map<string,{id:string;external_id:string;orders:Record<string,unknown>[]}>();
    let posts=0,gets=0,completed=false;
    let evidenceFields: Record<string, unknown> = {};
    let graphqlFailure: false | "all" | "business" = false;
    let filingNodes: unknown[] = [];
    const request:typeof fetch=async(input,init)=>{
      const url=new URL(String(input));assert.equal(url.hostname,"api-sandbox.middesk.com");
      if(url.pathname==="/v1/businesses") {
        posts++;const body=JSON.parse(String(init?.body));assert.deepEqual(body.orders,[{product:"business_enrichment",subproducts:[]}]);
        const id=randomUUID(),business={object:"business",id,external_id:body.external_id,orders:[{object:"order",id:randomUUID(),business_id:id,...body.orders[0]}]};
        resources.set(id,business);return Response.json(business);
      }
      gets++;
      if(url.pathname==="/graphql") {
        const {query,variables}=JSON.parse(String(init?.body)),business=resources.get(variables.id)!;
        if (graphqlFailure === "all" || graphqlFailure === "business" && query.includes("SnapshotBusiness")) return Response.json({ errors: [{ message: "Invalid selection on PolicyResultConnection" }] });
        const connection=businessConnections.find(c=>query.includes(`${c}(first:`));
        return Response.json({data:{business:{id:business.id,externalId:business.external_id,...(connection?{[connection]:{nodes:connection === "registrations" ? filingNodes : [],pageInfo:{hasNextPage:false,endCursor:null}}}:{})}}});
      }
      const business=resources.get(url.pathname.split("/businesses/")[1]?.split("/")[0])!;assert.ok(business);
      const orders=business.orders.map(o=>({...o,status:completed?"completed":"pending"}));
      // A DBA remains publishable after the 843 creation-time legal-name lock;
      // keep the recovery test's one real Working Value revision assertion.
      return Response.json(url.pathname.includes("/orders/")?orders[0]:{...business,orders,names:[{name:"Resolved Business LLC",type:"legal"},{name:"Resolved DBA",type:"dba"}],...evidenceFields});
    };
    const id=await create();
    const row=async()=> (await db.execute(sql`select * from opportunity_business_enrichments where opportunity_id=${id}::uuid`)).rows[0];
    const due=()=>db.execute(sql`update opportunity_business_enrichments set next_check_at=null where opportunity_id=${id}::uuid`);
    const reconcile=(connection=db)=>reconcileOpportunityProviders({opportunityId:id,db:connection,request});
    await checkBusinessEnrichment({authority,opportunityId:id,db,request});assert.equal(posts,1);assert.equal((await row()).outcome,"pending");
    assert.deepEqual((await reconcile()).selected,{enrichment:0,publication:0});
    await due();
    let arrivals=0,release!:()=>void;const barrier=new Promise<void>(r=>{release=r;});
    const overlapping={execute:async(q:SQL)=>{
      if(new PgDialect().sqlToQuery(q).sql.includes("claim as materialized")) { if(++arrivals===2)release();await Promise.race([barrier,new Promise((_,reject)=>setTimeout(()=>reject(new Error("Missing competing claim")),10000).unref())]); }
      return db.execute(q);
    }} as OpportunityDb;
    const before=gets;const races=await Promise.all([reconcile(overlapping),reconcile(overlapping)]);
    assert.ok(races.every(r=>r.selected.enrichment===1));assert.equal(gets-before,2);assert.equal(posts,1);
    completed=true;await due();let interrupted=false;
    const fault={execute:async(q:SQL)=>{
      if(new PgDialect().sqlToQuery(q).sql.includes("research_settled_at = clock_timestamp()")){interrupted=true;throw new Error("Controlled publication failure");}
      return db.execute(q);
    }} as OpportunityDb;
    await reconcile(fault);assert.ok(interrupted);assert.ok((await row()).published_at);
    assert.equal((await getOpportunityForActor(actor,id,db))!.research!.settled,false);
    const calls=[posts,gets];delete process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY;
    assert.equal((await reconcile()).selected.publication,1);
    const settled=(await getOpportunityForActor(actor,id,db))!;assert.equal(settled.research!.settled,true);assert.equal(settled.workingRevision,1);
    assert.deepEqual([posts,gets],calls);assert.deepEqual((await reconcile()).selected,{enrichment:0,publication:0});
    // Revocation between selection and claim blocks the real execution writer.
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY="mk_test_synthetic";completed=false;
    const revoked=await create();await checkBusinessEnrichment({authority,opportunityId:revoked,db,request});
    await db.execute(sql`update opportunity_business_enrichments set next_check_at=null where opportunity_id=${revoked}::uuid`);
    const persisted=(await db.execute(sql`select * from opportunity_business_enrichments where opportunity_id=${revoked}::uuid`)).rows;const callCount=[posts,gets];
    const revoke={execute:async(q:SQL)=>{
      if(new PgDialect().sqlToQuery(q).sql.includes("claim as materialized")) await db.execute(sql`update organization_memberships set status='disabled' where organization_id=${organizationId}::uuid`);
      return db.execute(q);
    }} as OpportunityDb;
    assert.equal((await reconcileOpportunityProviders({opportunityId:revoked,db:revoke,request})).selected.enrichment,1);
    assert.deepEqual((await db.execute(sql`select * from opportunity_business_enrichments where opportunity_id=${revoked}::uuid`)).rows,persisted);assert.deepEqual([posts,gets],callCount);
    assert.equal((await db.execute(sql`select status from organization_memberships where organization_id=${organizationId}::uuid`)).rows[0].status,"disabled");
    await db.execute(sql`update organization_memberships set status='active' where organization_id=${organizationId}::uuid`);
    completed=true;
    // 851: actual canonical retention -> publication -> durable Working Values.
    // Controlled provider transport; Unicode also exercises real Development handoff.
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY="mk_test_synthetic";
    const activity="Useful activity ".repeat(140).slice(0,2001), manager={id:"manager-851",name:"Alex Sample",titles:[{title:"Manager"}]};
    for (const scenario of ["useful", "protected", "ambiguous", "unicode"] as const) {
      const reported = scenario === "protected" ? `${activity} 123-45-6789` : scenario === "unicode" ? "A".repeat(1999)+"😀" : activity;
      const expectedActivity = scenario === "protected" ? undefined : scenario === "unicode" ? "A".repeat(1999) : activity.slice(0,2000).trim();
      evidenceFields = { people: scenario === "ambiguous" ? [manager, { ...manager, id:"competing-851",name:"Sam Other" }] : [manager],
        website: { url:"https://example.test",description:"W".repeat(2001) },
        industry_classification: { status:"completed",categories:[{name:reported}] }, tin:{tin:"851_PROTECTED_CANARY"} };
      const opportunityId=await create();
      const before=(await getOpportunityForActor(actor,opportunityId,db))!;
      assert.equal(before.research!.settled,false);
      assert.equal(parseOpportunityWorkingState(before.workingState).fields.products_services_sold,undefined);
      await checkBusinessEnrichment({authority,opportunityId,db,request});
      const after=(await getOpportunityForActor(actor,opportunityId,db))!, fields=parseOpportunityWorkingState(after.workingState).fields;
      assert.equal(after.research!.settled,true);
      assert.equal(after.workingRevision,before.workingRevision+1);
      assert.equal(fields.products_services_sold?.current.value,expectedActivity);
      assert.equal(fields.owner_first_name?.current.value,"Alex");
      assert.equal(fields.owner_title?.current.value,"Manager");
      assert.equal(fields.owner_ownership_pct,undefined);assert.equal(fields.has_additional_owners_25_pct,undefined);
      assert.ok(!JSON.stringify(after.workingState).includes("123-45-6789"));assert.ok(!JSON.stringify(after.workingState).includes("851_PROTECTED_CANARY"));
      const canonical=await db.execute<{id:string;body:Record<string,unknown>}>(sql`select r.id,r.body from opportunity_middesk_responses r
        join opportunity_middesk_acquisitions a on a.id=r.acquisition_id where a.opportunity_id=${opportunityId}::uuid and r.surface='rest'`);
      assert.ok(canonical.rows.some(r=>JSON.stringify(r.body).includes(reported)),"Canonical activity is unchanged");
      assert.ok(canonical.rows.some(r=>JSON.stringify(r.body).includes("851_PROTECTED_CANARY")),"Privacy projection does not redact canonical storage");
      if (scenario!=="protected") assert.ok(fields.products_services_sold!.current.businessSupport!.responseIds.every(id=>canonical.rows.some(r=>r.id===id)));
      const execution=await db.execute(sql`select outcome,evidence from opportunity_business_enrichments where opportunity_id=${opportunityId}::uuid`);
      assert.equal(execution.rows[0].outcome,"completed","852: display-only text loss does not change acquisition outcome");
      assert.ok(!JSON.stringify(execution.rows[0].evidence).includes("851_PROTECTED_CANARY"));
      assert.ok(!JSON.stringify(execution.rows[0].evidence).includes("123-45-6789"));
      const count:number[]=[posts,gets];assert.equal(await publishAvailableOpportunityValues({authority,opportunityId,db}),true);
      const retried=(await getOpportunityForActor(actor,opportunityId,db))!;
      assert.equal(retried.workingRevision,after.workingRevision);assert.deepEqual(retried.workingState,after.workingState);assert.deepEqual([posts,gets],count);
      const unchanged=(await getOpportunityForActor(actor,id,db))!;
      assert.equal(unchanged.workingRevision,settled.workingRevision);assert.deepEqual(unchanged.workingState,settled.workingState);
      if (scenario === "unicode" && !local) {
        // getDb is the same verified Development client; the local SQL-only
        // substitute has no Application batch writer and does not claim handoff.
        const handoff = await materializeOpportunity({actor,opportunityId,expectedWorkingRevision:after.workingRevision});
        assert.equal(handoff.kind,"linked");
        assert.ok(handoff.kind === "linked");
        const application = (await db.execute<{draft:unknown}>(sql`select draft_data as draft from applications where id=${handoff.application.id}::uuid and organization_id=${organizationId}::uuid`)).rows[0];
        assert.equal(getFiservDraftData(application.draft).business.productsServicesSold,expectedActivity);
        const frozen = (await getOpportunityForActor(actor,opportunityId,db))!;
        assert.equal(frozen.linkedApplicationId,handoff.application.id);
        assert.deepEqual(frozen.workingState,after.workingState);
      }
    }

    // 966: native creation -> retained evidence -> publication -> edit -> handoff.
    // The unmarked fixture matches the actual pre-966 persisted shape, including
    // an unsettled record: settlement alone is not the prospective boundary.
    const oldId = await create();
    await db.execute(sql`update opportunities set working_state = working_state - 'ownerDefaultsVersion' where id=${oldId}::uuid`);
    evidenceFields = { people: [{ id: "agent-966", name: "Alex Sample", titles: [{ title: "Registered Agent" }] }] };
    await checkBusinessEnrichment({ authority, opportunityId: oldId, db, request });
    const old = (await getOpportunityForActor(actor, oldId, db))!;
    assert.equal(parseOpportunityWorkingState(old.workingState).ownerDefaultsVersion, undefined);
    assert.equal(parseOpportunityWorkingState(old.workingState).fields.owner_first_name, undefined);
    const oldSnapshot = JSON.stringify(old.workingState);
    for (const scenario of ["agent", "partial", "multiple", "human-race", "anonymous", "compound", "oversized"] as const) {
      evidenceFields = { people: [{ id: "person-966", ...(scenario === "partial" ? { first_name: "Alex" } : { name: "Alex M. Sample" }),
        titles: [{ title: "Registered Agent" }, ...(scenario === "multiple" ? [{ title: "Director" }] : [])] }] };
      if (scenario === "anonymous") evidenceFields = { people: [{ titles: [{ title: "Registered Agent" }] }] };
      if (scenario === "compound") evidenceFields = { people: [{ id: "person-966", name: "Alex van Sample", first_name: "Alex", last_name: "van Sample", titles: [{ title: "Registered Agent" }] }] };
      if (scenario === "oversized") evidenceFields = { people: [{ id: "person-966", name: "Alex M. Sample", titles: [{ title: "A".repeat(1500) }, { title: "B".repeat(1500) }] }] };
      const opportunityId = await create();
      assert.equal(parseOpportunityWorkingState((await getOpportunityForActor(actor, opportunityId, db))!.workingState).ownerDefaultsVersion, 2);
      let intervened = false;
      const publicationDb = scenario === "human-race" ? { execute: async (statement: SQL) => {
        if (!intervened && new PgDialect().sqlToQuery(statement).sql.includes("research_settled_at = clock_timestamp()")) {
          intervened = true;
          const current = (await getOpportunityForActor(actor, opportunityId, db))!;
          const edit = await writeOpportunityField({ actor, opportunityId, db, input: { fieldId: "owner_first_name", kind: "edit", value: "", expectedRevision: current.workingRevision, operationId: randomUUID() } });
          assert.equal(edit.ok, true, "Independent human commit between publication read and CAS");
        }
        return db.execute(statement);
      } } as OpportunityDb : db;
      await checkBusinessEnrichment({ authority, opportunityId, db: publicationDb, request });
      const mapped = (await getOpportunityForActor(actor, opportunityId, db))!;
      const fields = parseOpportunityWorkingState(mapped.workingState).fields;
      assert.equal(mapped.research!.settled, true);
      if (scenario === "human-race") {
        assert.equal(intervened, true);
        assert.equal(fields.owner_first_name?.current.value, null);
        assert.equal(fields.owner_last_name, undefined);
        assert.equal(fields.owner_title, undefined);
      } else {
        assert.equal(fields.owner_first_name?.current.value, scenario === "anonymous" ? undefined : ["partial", "compound"].includes(scenario) ? "Alex" : "Alex M.");
        assert.equal(fields.owner_last_name?.current.value, ["partial", "anonymous"].includes(scenario) ? undefined : scenario === "compound" ? "van Sample" : "Sample");
        assert.equal(fields.owner_title?.current.value, scenario === "oversized" ? undefined : scenario === "multiple" ? "Director; Registered Agent" : "Registered Agent");
        const supported = scenario === "oversized" ? fields.owner_first_name : fields.owner_title;
        assert.ok(supported?.current.businessSupport?.responseIds.length);
        assert.deepEqual(supported?.current.businessSupport?.qualifications, ["Ownership unconfirmed"]);
        assert.equal(fields.owner_ownership_pct, undefined);
        if (!local) {
          const handoff = await materializeOpportunity({ actor, opportunityId, expectedWorkingRevision: mapped.workingRevision });
          assert.equal(handoff.kind, "linked"); assert.ok(handoff.kind === "linked");
          const application = (await db.execute<{ draft: { owners: { firstName?: string; lastName?: string; title?: string }[] } }>(sql`select draft_data as draft from applications where id=${handoff.application.id}::uuid`)).rows[0];
          assert.equal(application.draft.owners[0].firstName || undefined, fields.owner_first_name?.current.value);
          assert.equal(application.draft.owners[0].lastName || undefined, fields.owner_last_name?.current.value);
          assert.equal(application.draft.owners[0].title || undefined, fields.owner_title?.current.value);
          const frozen = (await getOpportunityForActor(actor, opportunityId, db))!;
          assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId, db }), false);
          const retry = await materializeOpportunity({ actor, opportunityId, expectedWorkingRevision: frozen.workingRevision });
          assert.deepEqual(retry, handoff);
          assert.deepEqual((await getOpportunityForActor(actor, opportunityId, db))!.workingState, frozen.workingState);
          assert.deepEqual((await db.execute(sql`select draft_data as draft from applications where id=${handoff.application.id}::uuid`)).rows[0], application);
        }
      }
      assert.equal(JSON.stringify((await getOpportunityForActor(actor, oldId, db))!.workingState), oldSnapshot, "Existing settled record unchanged by new mapping and handoff");
    }
    console.log("PASS 966 native durable mapping, partial/multiple titles, human CAS winner, legacy pending/settled boundary and unchanged Application retry.");

    // 970: unchanged v2 queries fail in the Business selection, after retained
    // REST People and registration pagination. Exercise both actual creators.
    const callerId = randomUUID(), machine = { callerId, clerkOrganizationId: `org_qa970${randomUUID().replaceAll("-", "")}` };
    await db.execute(sql`insert into opportunity_intake_callers(id,organization_id,clerk_organization_id,source,enabled) values(${callerId}::uuid,${organizationId}::uuid,${machine.clerkOrganizationId},'payline_website',true)`);
    graphqlFailure = "business";
    for (const mode of ["manual", "api"]) for (const scenario of ["surname-first", "explicit-first", "explicit-last", "empty-agent", "competing", "malformed", "multiple", "reverse", "company-first", "company-only"]) {
      const name = scenario === "surname-first" ? "SAMPLE ALEX B" : scenario === "company-only" ? "Example Agent INC" : "Alex B. Sample";
      evidenceFields = { people: [{ name, ...(scenario === "explicit-first" ? { first_name: "Alex" } : scenario === "explicit-last" ? { last_name: "Sample" } : {}), titles: [{ title: "REGISTERED AGENT" }] }] };
      if (["multiple", "reverse", "company-first"].includes(scenario)) {
        const first = { name: "Alex B. Sample", titles: [{ title: "REGISTERED AGENT" }] }, second = { name: "Sam Other", titles: [{ title: "UBO" }] };
        evidenceFields = { people: scenario === "reverse" ? [second, first] : scenario === "company-first" ? [{ name: "Example Agent INC" }, first, second] : [first, second] };
      }
      filingNodes = [{ id: "synthetic-filing", state: "FL", source: "http://search.sunbiz.org/Inquiry/CorporationSearch/ByName",
        officers: ["surname-first", "explicit-first", "explicit-last"].includes(scenario) ? [{ name, roles: ["AUTHORIZED MEMBER"] }] : scenario === "competing" ? [{ name: "Sam Other", roles: ["AUTHORIZED MEMBER"] }] : [],
        registeredAgent: scenario === "malformed" ? { address: "1 Example Street" } : {} }];
      let opportunityId: string;
      if (mode === "manual") opportunityId = await create();
      else {
        const created = await createOrRecoverApiOpportunity({ machine, db, input: { submissionId: randomUUID(), intake: {}, autocomplete: { candidateReference: "synthetic", selectedCandidate: { name: "Synthetic Business", address: "1 Example St, Dover, DE 19901" } } } });
        assert.ok(created.ok); opportunityId = created.opportunityId;
      }
      await checkBusinessEnrichment({ authority: mode === "manual" ? authority : { machine }, opportunityId, db, request });
      const row = (await getOpportunityForActor(actor, opportunityId, db))!, fields = parseOpportunityWorkingState(row.workingState).fields;
      const usable = scenario !== "company-only";
      assert.equal(row.research!.settled, true);
      assert.deepEqual([fields.owner_first_name?.current.value, fields.owner_last_name?.current.value, fields.owner_title?.current.value],
        usable ? scenario === "reverse" ? ["Sam", "Other", "UBO"] : [scenario === "surname-first" ? "ALEX B" : "Alex B.", scenario === "surname-first" ? "SAMPLE" : "Sample", "REGISTERED AGENT"] : [undefined, undefined, undefined], `${mode}/${scenario}`);
      const retained = (await db.execute<{ evidence: { canonical: { status: string; queryVersion: number } } }>(sql`select evidence from opportunity_business_enrichments where opportunity_id=${opportunityId}::uuid`)).rows[0].evidence;
      assert.equal(retained.canonical.status, "partial"); assert.equal(retained.canonical.queryVersion, 2);
      await publishAvailableOpportunityValues({ authority, opportunityId, db });
      assert.deepEqual((await getOpportunityForActor(actor, opportunityId, db))!.workingState, row.workingState, "Settled publication stays one-shot");
      if (usable && !local) {
        const handoff = await materializeOpportunity({ actor, opportunityId, expectedWorkingRevision: row.workingRevision });
        assert.equal(handoff.kind, "linked"); assert.ok(handoff.kind === "linked");
        const application = (await db.execute<{ draft: { owners: { firstName?: string; lastName?: string; title?: string }[] } }>(sql`select draft_data as draft from applications where id=${handoff.application.id}::uuid`)).rows[0];
        assert.deepEqual([application.draft.owners[0].firstName, application.draft.owners[0].lastName, application.draft.owners[0].title], [fields.owner_first_name?.current.value, fields.owner_last_name?.current.value, fields.owner_title?.current.value]);
        assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId, db }), false);
        assert.deepEqual((await db.execute(sql`select draft_data as draft from applications where id=${handoff.application.id}::uuid`)).rows[0], application);
      }
    }
    graphqlFailure = false; filingNodes = [];
    console.log("PASS 970 manual/API creation -> retained partial v2 evidence -> Owner publication, source-aware middle initials, empty-agent/competing/company controls, settlement and Application freeze");

    // 852: exercise the actual retained acquisition -> classification -> guarded
    // publication writer, with no live provider requests. Each defect is placed
    // where a bounded projection could hide it. Existing 851 assertions above
    // continue to prove its accepted Working Value behavior, unchanged.
    const names = Array.from({ length: 210 }, (_, i) => ({ name: `Reported name ${i}`, type: "dba" }));
    const cases: { name: string; fields: Record<string, unknown>; outcome: string; partial?: boolean; emptyDisplay?: boolean; byteLimit?: boolean; displayGroup?: EvidenceGroup; incompleteGroup?: EvidenceGroup }[] = [
      { name: "observation and per-kind caps", fields: { names }, outcome: "completed" },
      { name: "only usable text omitted", fields: { names: [{ name: "N".repeat(3001) }] }, outcome: "completed", emptyDisplay: true },
      { name: "only usable filing number omitted", fields: { registrations: [{ file_number: "F".repeat(161) }] }, outcome: "completed", displayGroup: "registrations" },
      { name: "long person report", fields: { people: [{ name: "N".repeat(3001), titles: [{ title: "Manager" }] }] }, outcome: "completed", displayGroup: "people" },
      { name: "late malformed address label", fields: { addresses: [{ full_address: "1 Synthetic Ave", labels: [...Array(30).fill("business"), 42] }] }, outcome: "partial", incompleteGroup: "addresses" },
      { name: "late malformed source label", fields: { names: [{ name: "Synthetic", sources: [{ id: "sos", type: "registry", metadata: { labels: [...Array(30).fill("business"), 42] } }] }] }, outcome: "partial", incompleteGroup: "people" },
      { name: "late malformed contact", fields: { people: [{ name: "Alex Sample", email_addresses: [...Array(30).fill({ email: "qa@example.test" }), { email: 42 }] }] }, outcome: "partial", incompleteGroup: "people" },
      { name: "nested caps", fields: { people: [{ ...manager, titles: Array.from({ length: 30 }, () => ({ title: "Manager" })) }] }, outcome: "completed" },
      { name: "byte cap", fields: { names: names.slice(0, 100).map(n => ({ ...n, sources: [{ id: "registry", type: "sos", metadata: { labels: Array.from({ length: 20 }, () => "L".repeat(140)) } }] })) }, outcome: "completed", byteLimit: true },
      { name: "late malformed name", fields: { names: [...names, { name: 42 }] }, outcome: "partial" },
      { name: "unidentified person", fields: { people: [{}] }, outcome: "partial", emptyDisplay: true },
      { name: "late malformed nested title", fields: { people: [{ ...manager, titles: [...Array.from({ length: 30 }, () => ({ title: "Manager" })), { title: 42 }] }] }, outcome: "partial" },
      { name: "malformed website text", fields: { names: [{ name: "Synthetic" }], website: { url: "https://example.test", description: 42 } }, outcome: "completed" },
      { name: "unavailable website", fields: { names: [{ name: "Synthetic" }], website: { status: "unavailable" } }, outcome: "completed" },
      { name: "unfinished classification", fields: { industry_classification: { status: "pending", categories: [] } }, outcome: "partial" },
      { name: "genuine empty", fields: {}, outcome: "no_result", emptyDisplay: true },
      { name: "interrupted with evidence", fields: { names: names.slice(0, 1) }, outcome: "partial", partial: true },
      { name: "interrupted without evidence", fields: {}, outcome: "partial", partial: true, emptyDisplay: true },
    ];
    for (const scenario of cases) {
      evidenceFields = { names: [], ...scenario.fields };
      graphqlFailure = scenario.partial ? "all" : false;
      const opportunityId = await create();
      assert.equal((await getOpportunityForActor(actor, opportunityId, db))!.research!.settled, false);
      await checkBusinessEnrichment({ authority, opportunityId, db, request });
      const execution = (await db.execute<{ outcome: string; evidence: { observations: unknown[]; limitations: string[]; canonical: { status: string } }; published_at: unknown }>(sql`
        select outcome, evidence, published_at from opportunity_business_enrichments where opportunity_id=${opportunityId}::uuid`)).rows[0];
      assert.equal(execution.outcome, scenario.outcome, scenario.name);
      assert.ok(execution.published_at, scenario.name);
      assert.equal(execution.evidence.canonical.status, scenario.partial ? "partial" : "complete", scenario.name);
      assert.ok(execution.evidence.observations.length <= 200);
      assert.ok(Buffer.byteLength(JSON.stringify(execution.evidence)) <= 240 * 1024);
      if (scenario.emptyDisplay) assert.equal(execution.evidence.observations.length, 0, scenario.name);
      if (scenario.byteLimit) {
        assert.ok(execution.evidence.observations.length < 100, "Byte trimming, below the observation/per-kind caps");
        assert.ok(execution.evidence.limitations.includes("Observation limit reached"));
      }
      const view = await readBusinessEnrichment(actor, opportunityId, db);
      assert.equal(view.outcome, scenario.outcome);
      assert.ok(!JSON.stringify(view).includes("canonical"));
      if (scenario.displayGroup || scenario.incompleteGroup) {
        const reports = (await readReportedEvidence(actor, opportunityId, db))!;
        if (scenario.displayGroup) {
          assert.match(reports.groups[scenario.displayGroup].notice, /for display/, scenario.name);
          assert.doesNotMatch(reports.groups[scenario.displayGroup].notice, /incomplete|malformed/, scenario.name);
        }
        if (scenario.incompleteGroup) assert.match(reports.groups[scenario.incompleteGroup].notice, /incomplete/, scenario.name);
        assert.ok(!JSON.stringify(reports).includes("N".repeat(3001)));
      }
      const after = (await getOpportunityForActor(actor, opportunityId, db))!;
      assert.equal(after.research!.settled, true, scenario.name);
      const count: number[] = [posts, gets];
      assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId, db }), true);
      const retry = (await getOpportunityForActor(actor, opportunityId, db))!;
      assert.equal(retry.workingRevision, after.workingRevision);
      assert.deepEqual(retry.workingState, after.workingState);
      assert.deepEqual([posts, gets], count);
    }

  } catch(error) {
    failures.push(error);
  } finally {
    try { await cleanup(); } catch(error) { failures.push(error); }
    globalThis.fetch=originalFetch;process.env=prior;
    try { await close(); } catch(error) { failures.push(error); }
  }
  if(failures.length===1) throw failures[0];
  if(failures.length>1) throw new AggregateError(failures,"Reconciliation QA and cleanup failures");
  console.log(`PASS ${local?"local substitute (no handoff)":"approved Development including Unicode Application handoff"}: native Business claims/recovery, retained 851 values/privacy, 852 pre-display classification and incomplete/empty outcomes, idempotent settlement and zero scoped residue.`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
