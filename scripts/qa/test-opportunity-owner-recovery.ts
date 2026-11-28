/** Native prior-version replay and repair. Default requires canonical Development;
 * OPPORTUNITY_QA_PGLITE_MODULE selects an explicitly local author substitute. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import { recoverOpportunityOwner } from "@/modules/opportunities/owner-recovery";
import { writeOpportunityField } from "@/modules/opportunities/working-write";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

async function main() {
  const fixture = JSON.parse(readFileSync("scripts/qa/fixtures/prior-snapshot-v2/v2-policy.json", "utf8"));
  assert.equal(fixture.base, "prior-snapshot-v2");
  const prior = { ...process.env }, originalFetch = globalThis.fetch, local = process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  let close = async () => {}, db: OpportunityDb;
  const dialect = new PgDialect();
  if (local) {
    const { PGlite } = createRequire(import.meta.url)(local); const pg = new PGlite(); close = () => pg.close();
    for (const e of JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries) await pg.exec(readFileSync(`db/migrations/${e.tag}.sql`, "utf8"));
    const constraint = (await pg.query("select pg_get_constraintdef(oid) as definition from pg_constraint where conname='opportunity_middesk_state_check'")).rows[0].definition;
    assert.match(constraint, /ARRAY\[1, 2\]/); assert.doesNotMatch(constraint, /ARRAY\[1, 2, 3\]/);
    db = { execute: async (s: SQL) => { const q = dialect.sqlToQuery(s); return pg.query(q.sql, q.params); } } as OpportunityDb;
  } else {
    config({ path: ".env.local", quiet: true }); assert.notEqual(process.env.VERCEL_ENV, "production");
    await verifyFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL }); db = getDb();
    const identity = (await db.execute(sql`select current_database() as database, current_setting('neon.project_id',true) as project, current_setting('neon.branch_id',true) as branch`)).rows[0];
    assert.deepEqual(identity, { database: "neondb", project: process.env.QA_NEON_PROJECT_ID, branch: process.env.QA_NEON_BRANCH_ID });
  }
  // Rebind fixture identities only, never selection/response/progress shapes.
  const ids = new Map<string,string>();
  const remap = (s: string) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, id => {
    if (!ids.has(id)) ids.set(id, randomUUID()); return ids.get(id)!;
  });
  const f = JSON.parse(remap(JSON.stringify(fixture))), actor = { ...f.actor, name: "Synthetic reviewer" }, opportunityId = f.opportunityId, executionId = f.executionId;
  const query = (text: string, params: unknown[]) => db.execute(sql.join(text.split(/\$(\d+)/).map((p,i) => i % 2 ? sql`${params[Number(p)-1]}` : sql.raw(p)), sql``));
  try {
    process.env.VERCEL_ENV = "development";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
    process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
    globalThis.fetch = async (input, init) => {
      if (new URL(input instanceof Request ? input.url : String(input)).hostname.includes("middesk")) throw new Error("Provider requests forbidden");
      return originalFetch(input, init);
    };
    const clocks = new Map<unknown,unknown>();
    for (const statement of f.statements) {
      let text = statement.sql;
      if (text.includes("insert into opportunities (")) text = text.replace("select gen_random_uuid(), organization_id", `select '${opportunityId}'::uuid, organization_id`);
      if (text.includes("insert into opportunity_business_enrichments (organization_id")) text = text.replace("(organization_id, opportunity_id, account", "(id, organization_id, opportunity_id, account").replace("select organization_id, id,", `select '${executionId}'::uuid, organization_id, id,`);
      const result = await query(text, statement.params.map((p: unknown) => clocks.get(p) ?? p));
      for (const [index, row] of (statement.bindings ?? []).entries()) for (const [key,value] of Object.entries(row))
        if (value && result.rows[index]?.[key]) clocks.set(value, result.rows[index][key]);
    }
    const state = async () => (await db.execute<{working_state:unknown; working_revision:number; research_settled_at:unknown; evidence:unknown; published_at:unknown}>(sql`
      select o.working_state,o.working_revision,o.research_settled_at,be.evidence,be.published_at from opportunities o
      join opportunity_business_enrichments be on be.opportunity_id=o.id where o.id=${opportunityId}::uuid`)).rows[0];
    const baseline = await state(); assert.ok(baseline.research_settled_at && baseline.published_at);
    assert.equal(parseOpportunityWorkingState(baseline.working_state).fields.owner_first_name, undefined);
    const input = { actor, opportunityId, executionId, db };
    assert.equal((await recoverOpportunityOwner({ ...input, actor: { ...actor, organizationId: randomUUID() } })).status, "unresolved");
    const preview = await recoverOpportunityOwner(input); assert.equal(preview.status,"preview");
    if (preview.status !== "preview") throw new Error("Preview required");
    assert.deepEqual(preview.changes.map(c=>c.after),["Alex","Sample","Registered Agent"]);
    assert.ok(preview.changes.every(c=>c.provenance?.responseIds?.length));
    assert.deepEqual(await state(),baseline,"Default preview is read-only");
    const edited = await writeOpportunityField({ actor, opportunityId, input: { operationId:randomUUID(), fieldId: "owner_title", kind:"edit", value:"Human title", expectedRevision:baseline.working_revision }, db });
    assert.equal(edited.ok,true);
    assert.equal((await recoverOpportunityOwner({...input, mode:"apply",expectedPreview:preview.preview})).status,"unresolved","Human write invalidates preview");
    const refreshed = await recoverOpportunityOwner(input); assert.equal(refreshed.status,"preview");
    if(refreshed.status!=="preview") throw new Error("Preview required");
    assert.deepEqual(refreshed.changes.map(c=>c.field),["owner_first_name","owner_last_name"]);
    const applied = await recoverOpportunityOwner({...input,mode:"apply",expectedPreview:refreshed.preview}); assert.equal(applied.status,"applied");
    const after = await state(), working = parseOpportunityWorkingState(after.working_state);
    assert.equal(working.fields.owner_first_name?.current.value,"Alex"); assert.equal(working.fields.owner_title?.current.value,"Human title");
    assert.deepEqual([after.evidence,after.published_at,after.research_settled_at],[baseline.evidence,baseline.published_at,baseline.research_settled_at]);
    assert.equal((await recoverOpportunityOwner({...input,mode:"apply",expectedPreview:refreshed.preview})).status,"unresolved");
    assert.deepEqual(await state(),after,"Lost apply acknowledgement/repeat cannot add a revision");
    const cleared = await writeOpportunityField({actor,opportunityId,input:{operationId:randomUUID(),fieldId:"owner_first_name",kind:"edit",value:"",expectedRevision:after.working_revision},db});assert.equal(cleared.ok,true);
    const clearedState = await state(); assert.equal((await recoverOpportunityOwner(input)).status,"unresolved"); assert.deepEqual(await state(),clearedState);
    await db.execute(sql`update opportunities set archived_at=clock_timestamp() where id=${opportunityId}::uuid`);
    assert.equal((await recoverOpportunityOwner(input)).status,"unresolved");
    console.log(`PASS 970 native v2 settled failure replay, retained-only recovery, read-only preview, provenance, human edit/clear, CAS, repeat and archive (${local?"ephemeral substitute":"canonical Development"})`);
  } finally {
    await db.execute(sql`delete from opportunities where organization_id=${actor.organizationId}::uuid`);
    await db.execute(sql`delete from organization_memberships where organization_id=${actor.organizationId}::uuid`);
    await db.execute(sql`delete from organizations where id=${actor.organizationId}::uuid`);
    await db.execute(sql`delete from users where id=${actor.userId}::uuid`);
    const residue = (await db.execute(sql`select (select count(*) from opportunities where organization_id=${actor.organizationId}::uuid) +
      (select count(*) from opportunity_business_enrichments where organization_id=${actor.organizationId}::uuid) +
      (select count(*) from opportunity_middesk_acquisitions where organization_id=${actor.organizationId}::uuid) +
      (select count(*) from opportunity_middesk_responses where acquisition_id=${executionId}::uuid) +
      (select count(*) from organizations where id=${actor.organizationId}::uuid) + (select count(*) from users where id=${actor.userId}::uuid) as n`)).rows[0];
    assert.equal(Number(residue.n),0,"Zero scoped residue"); await close();
    globalThis.fetch = originalFetch;
    for(const k of Object.keys(process.env))if(!(k in prior))delete process.env[k];Object.assign(process.env,prior);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
