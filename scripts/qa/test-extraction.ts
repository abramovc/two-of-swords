import { seedSampleData } from "../setup/sample-data";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PgDialect } from "drizzle-orm/pg-core";
import { bootstrap, validateBootstrapInput } from "../setup/bootstrap";
import { appContextLookupQuery, type AppContextLookup, type ClerkUserIdentity } from "@/lib/read-only-app-context";
import { resolveFirstLoginAppContext } from "@/lib/first-login";
import { getOperationalEmailConfig } from "@/lib/email/config";
import { snapshotToken } from "@/modules/software-intelligence/snapshot-storage.server";
import { getFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import type { SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";

async function main() {
  // In-memory PostgreSQL substitute: no network, source env file or external credentials.
  const db = new PGlite();
  try {
    const journal=JSON.parse(readFileSync("db/migrations/meta/_journal.json","utf8"));
    await db.exec("create schema drizzle; create table drizzle.__drizzle_migrations(id serial primary key,hash text not null,created_at bigint)");
    for (const entry of journal.entries) {
      const sql=readFileSync(`db/migrations/${entry.tag}.sql`,"utf8");
      try {
        await db.exec("begin");
        await db.exec(sql);
        await db.query("insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)",
          [createHash("sha256").update(sql).digest("hex"),entry.when]);
        await db.exec("commit");
      } catch(error) { console.error("Migration failed:",entry.tag);throw error; }
    }
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from users")).rows[0].n,0);
    assert.equal((await db.query<{ n: number }>("select count(*)::int n from organizations")).rows[0].n,0);
    const client = { async query<T extends Record<string,unknown>>(text: string, params?: unknown[]) {
      const result=await db.query<T>(text,params);return { rows:result.rows,rowCount:result.affectedRows ?? result.rows.length };
    } };
    const input={email:"  ADMIN@EXAMPLE.TEST ",name:"Example Administrator",organizationName:"Synthetic Workspace"};
    assert.throws(()=>validateBootstrapInput({...input,email:"invalid"}));
    assert.equal((await bootstrap(client as Parameters<typeof bootstrap>[0],input)).status,"created");
    const state=async()=> (await db.query("select to_jsonb(u) as u,to_jsonb(m) as m from users u join organization_memberships m on m.user_id=u.id")).rows;
    const before=await state();
    assert.equal((await bootstrap(client as Parameters<typeof bootstrap>[0],input)).status,"existing");
    assert.deepEqual(await state(),before,"Repeat bootstrap performs no identity, role or capability mutation");
    await assert.rejects(bootstrap(client as Parameters<typeof bootstrap>[0],{...input,email:"other@example.test"}));
    assert.deepEqual(await state(),before,"Bootstrap cannot grant another administrator");
    const identity:ClerkUserIdentity={id:"user_syntheticAdmin",fullName:"Example Administrator",emailAddresses:[{emailAddress:"admin@example.test",verification:{status:"verified"}}]};
    const lookup=async(user=identity)=>{
      const q=new PgDialect().sqlToQuery(appContextLookupQuery(user));
      return (await client.query<AppContextLookup>(q.sql,q.params)).rows[0]??null;
    };
    await assert.rejects(seedSampleData(client as Parameters<typeof seedSampleData>[0], input.email));
    const pending=await lookup();assert.ok(pending);assert.equal(pending.membershipStatus,"invited");
    assert.equal(await lookup({...identity,emailAddresses:[{emailAddress:"admin@example.test",verification:{status:"unverified"}}]}),null);
    const active=await resolveFirstLoginAppContext({clerkUser:identity,expectedContext:pending,database:client,readCommitted:lookup});
    assert.ok(active);assert.equal(active.membershipStatus,"active");assert.equal(active.userClerkUserId,identity.id);
    assert.equal(active.membershipCanRevealSensitiveData,false);
    assert.equal((await db.query<{ v:boolean }>("select can_approve_residuals v from organization_memberships")).rows[0].v,false);
    assert.equal(await lookup({...identity,id:"user_wrongIdentity"}),null,"Different Clerk identity cannot adopt bound email");
    await seedSampleData(client as Parameters<typeof seedSampleData>[0], input.email);
    await seedSampleData(client as Parameters<typeof seedSampleData>[0], input.email);
    assert.equal((await db.query<{n:number}>("select count(*)::int n from merchants")).rows[0].n,2,"Optional samples are repeatable after verified admin login");
    const callerId=randomUUID(), otherCaller=randomUUID();
    const machine={callerId,clerkOrganizationId:"org_synthetic"};
    for (const id of [callerId,otherCaller]) await db.query(
      "insert into opportunity_intake_callers(id,organization_id,clerk_organization_id,enabled) values($1,$2,$3,true)",
      [id,active.organizationId,machine.clerkOrganizationId]);
    const opportunityDb={async execute(query: SQL) {
      const q=new PgDialect().sqlToQuery(query);return db.query(q.sql,q.params);
    }} as unknown as OpportunityDb;
    const payload=()=>({submissionId:randomUUID(),autocomplete:{candidateReference:"synthetic-bootstrap",selectedCandidate:{name:"Synthetic Orchard",address:"1 Example Street"}}});
    const create=async(caller=machine)=>{
      const result=await createOrRecoverApiOpportunity({machine:caller,input:payload(),db:opportunityDb});
      assert.ok(result.ok);return (await db.query<{owner_user_id:string|null;assignee_user_id:string|null}>(
        "select owner_user_id,assignee_user_id from opportunities where id=$1",[result.opportunityId])).rows[0];
    };
    assert.equal((await create()).owner_user_id,null,"No configuration silently selects a staff identity");
    process.env.OPPORTUNITY_INTAKE_ORGANIZATION_ID=active.organizationId;
    process.env.OPPORTUNITY_INTAKE_CALLER_ID=callerId;
    process.env.OPPORTUNITY_INTAKE_CLERK_ORGANIZATION_ID=machine.clerkOrganizationId;
    process.env.OPPORTUNITY_INTAKE_ASSIGNEE_EMAIL=active.userEmail;
    assert.deepEqual(await create(),{owner_user_id:active.userId,assignee_user_id:active.userId});
    assert.equal((await create({...machine,callerId:otherCaller})).owner_user_id,null,"Another caller cannot inherit configured responsibility");
    process.env.OPPORTUNITY_INTAKE_ORGANIZATION_ID=randomUUID();
    assert.equal((await create()).owner_user_id,null,"Organization mismatch cannot assign a foreign member");
    await db.query("delete from opportunities");
    await db.query("delete from opportunity_intake_callers");
    for (const key of ["OPPORTUNITY_INTAKE_ORGANIZATION_ID","OPPORTUNITY_INTAKE_CALLER_ID","OPPORTUNITY_INTAKE_CLERK_ORGANIZATION_ID","OPPORTUNITY_INTAKE_ASSIGNEE_EMAIL"]) delete process.env[key];
    await db.query("update organization_memberships set status='disabled'");
    const disabled=await state();
    await assert.rejects(bootstrap(client as Parameters<typeof bootstrap>[0],input));
    assert.deepEqual(await state(),disabled,"Bootstrap cannot reactivate disabled access");
    const protectedObjects=await db.query<{ n:number }>("select count(*)::int n from pg_trigger where not tgisinternal");
    assert.ok(protectedObjects.rows[0].n>30,"Custom SQL triggers survive replay");
    assert.equal((await db.query<{ n:number }>("select count(*)::int n from drizzle.__drizzle_migrations")).rows[0].n,journal.entries.length);
    assert.equal(getOperationalEmailConfig().ok,false,"Missing mail configuration cannot send");
    assert.throws(()=>getFullStandardSetupIntegrationTarget({FULL_STANDARD_SETUP_INTEGRATION_ALLOW:"1",FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:"postgres://synthetic:synthetic@ep-example.neon.tech/neondb"}));
    process.env.BLOB_READ_WRITE_TOKEN="vercel_blob_rw_syntheticstore_fixture";
    process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT="otherstore";
    assert.throws(()=>snapshotToken({environment:"development",organizationId:"synthetic"}));
    process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT="syntheticstore";
    assert.equal(snapshotToken({environment:"development",organizationId:"synthetic"}),process.env.BLOB_READ_WRITE_TOKEN);
    delete process.env.BLOB_READ_WRITE_TOKEN;delete process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT;
    console.log(`PASS ${journal.entries.length} migrations on empty in-memory PostgreSQL, custom triggers, bootstrap repeat/refusal, actual first-login writer, denied identities, capability defaults, optional samples, tenant/caller routing, missing config and Blob target guards.`);
    console.log("LIMIT: PGlite is not independent-session Neon concurrency or live Clerk/browser/service proof.");
  } finally {await db.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
