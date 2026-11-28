/** Actual Development handler/writer and handoff, without provider side effects.
 * Auth transport is controlled; synthetic caller and operator routing use
 * the real stored authorization and default runtime policy. Requires FULL_STANDARD_SETUP_INTEGRATION_ALLOW=1. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import { handleOpportunityIntake } from "@/modules/opportunities/api-handler";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { writeOpportunityOperation } from "@/modules/opportunities/operational-write";
import { materializeOpportunity } from "@/modules/opportunities/materialization";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { cleanupSyntheticDisableEvents } from "./cleanup-synthetic-disable-events";

config({ path: ".env.local", quiet: true });
async function main() {
  assert.notEqual(process.env.VERCEL_ENV, "production");
  await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const db = getDb(), run = randomUUID(), foreignOrg = randomUUID();
  const organizationId = randomUUID();
  const machine = { callerId: randomUUID(), clerkOrganizationId: "org_syntheticDevelopment" };
  const target = randomUUID(), admin = randomUUID(), other = randomUUID(), foreign = randomUUID();
  const otherCaller = randomUUID(), foreignCaller = randomUUID();
  const actor = { organizationId, userId: admin }, email = "intake-owner@example.test";
  const users = sql`array[${target}::uuid,${admin}::uuid,${other}::uuid,${foreign}::uuid]`;
  const callers = sql`array[${machine.callerId}::uuid,${otherCaller}::uuid,${foreignCaller}::uuid]`;
  const submissionIds: string[] = [];
  const manifest = `/tmp/10n896-${run}.json`;
  const save = () => writeFileSync(manifest, JSON.stringify({ run, organizationId, foreignOrg,
    users: [target, admin, other, foreign], callers: [otherCaller, foreignCaller], submissionIds }), { mode: 0o600 });
  const scoped = sql`upstream_autocomplete->>'candidateReference' like ${`qa896-${run}-%`}`;
  const snapshot = async () => (await db.execute(sql`select
    (select md5(string_agg(md5(to_jsonb(o)::text),',' order by id)) from opportunities o where not coalesce(${scoped},false)) as opportunities,
    (select md5(string_agg(md5(to_jsonb(a)::text),',' order by id)) from applications a where created_by_user_id <> ${admin}::uuid) as applications`)).rows;
  assert.equal((await db.execute(sql`select id from users where lower(trim(email))=${email}`)).rows.length, 0, "Do not alter any existing configured assignee identity");
  const baseline = await snapshot();
  const payload = () => {
    const submissionId = randomUUID(); submissionIds.push(submissionId); save();
    return { submissionId, autocomplete: { candidateReference: `qa896-${run}-${submissionId}`,
      selectedCandidate: { name: "Synthetic 896 Business", address: "1 Example St, Phoenix, AZ 85001" } } };
  };
  const row = async (id: string) => (await db.execute<Record<string, unknown>>(sql`select * from opportunities where id=${id}::uuid`)).rows[0];
  const create = (input: unknown, options: Partial<Parameters<typeof createOrRecoverApiOpportunity>[0]> = {}) =>
    createOrRecoverApiOpportunity({ machine, input, db, ...options });
  const api = (input: unknown) => handleOpportunityIntake(new Request("https://example.test/api/opportunities/intake", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }), { authenticate: async () => ({ isAuthenticated: true, tokenType: "api_key", subject: machine.clerkOrganizationId,
    scopes: ["opportunities:intake"], claims: { tennickelsIntakeCallerId: machine.callerId } }),
    create: args => createOrRecoverApiOpportunity({ ...args, db }) });
  const expectCreated = async (input: unknown, expected: string | null, options: Parameters<typeof create>[1] = {}) => {
    const r = await create(input, options); assert.ok(r.ok, "Intake must succeed");
    assert.equal(r.disposition, "created");
    const persisted = await row(r.opportunityId);
    assert.equal(persisted.owner_user_id, expected); assert.equal(persisted.assignee_user_id, expected);
    assert.equal(persisted.source, "payline_website"); assert.equal(persisted.created_by_user_id, null);
    return r.opportunityId;
  };
  const reassign = async (id: string, kind: "owner" | "assignee", userId: string | null) => {
    const before = await row(id);
    assert.deepEqual(await writeOpportunityOperation({ actor, opportunityId: id, db,
      input: { expectedRevision: before.operational_revision, change: { kind, userId } } }), { ok: true, changed: true });
  };
  const handoff = async (id: string, owner: string, assignee: string) => {
    const before = await row(id);
    const r = await materializeOpportunity({ actor, opportunityId: id, expectedWorkingRevision: Number(before.working_revision), db });
    assert.equal(r.kind, "linked", "Actual Application foundation must commit");
    if (r.kind !== "linked") throw new Error("Handoff failed");
    assert.deepEqual((await db.execute(sql`select owner_user_id,assignee_user_id from applications where id=${r.application.id}::uuid`)).rows,
      [{ owner_user_id: owner, assignee_user_id: assignee }]);
    assert.deepEqual(await materializeOpportunity({ actor, opportunityId: id, expectedWorkingRevision: Number(before.working_revision), db }), r);
    return r.application.id;
  };
  save();
  try {
    await db.execute(sql`insert into organizations(id,name,slug) values(${organizationId}::uuid,'Synthetic intake workspace',${`qa896-own-${run}`})`);
    await db.execute(sql`insert into opportunity_intake_callers(id,organization_id,clerk_organization_id,source,enabled) values(${machine.callerId}::uuid,${organizationId}::uuid,${machine.clerkOrganizationId},'payline_website',true)`);
    process.env.OPPORTUNITY_INTAKE_ORGANIZATION_ID=organizationId;
    process.env.OPPORTUNITY_INTAKE_CALLER_ID=machine.callerId;
    process.env.OPPORTUNITY_INTAKE_CLERK_ORGANIZATION_ID=machine.clerkOrganizationId;
    process.env.OPPORTUNITY_INTAKE_ASSIGNEE_EMAIL=email;
    // Synthetic enabled isolated caller, default runtime policy, no configured assignee fixture.
    const absentInput = payload(), response = await api(absentInput);
    assert.equal(response.status, 201);
    const absentId = (await response.json()).opportunityId as string;
    const absent = await row(absentId);
    assert.equal(absent.owner_user_id, null); assert.equal(absent.assignee_user_id, null);
    assert.equal((await api({ ...payload(), ownerUserId: target })).status, 400);

    await db.execute(sql`insert into organizations(id,name,slug) values(${foreignOrg}::uuid,'QA 896 foreign',${`qa896-${run}`})`);
    for (const id of [target, admin, other, foreign]) {
      await db.execute(sql`insert into users(id,email,name) values(${id}::uuid,${id === target ? email : `qa896-${id}@example.test`},${`QA 896 ${run}`})`);
      await db.execute(sql`insert into organization_memberships(organization_id,user_id,status,role)
        values(${id === foreign ? foreignOrg : organizationId}::uuid,${id}::uuid,'active',${id === admin ? "admin" : "standard"})`);
    }
    for (const id of [otherCaller, foreignCaller]) await db.execute(sql`insert into opportunity_intake_callers(id,organization_id,clerk_organization_id,source,enabled)
      values(${id}::uuid,${id === foreignCaller ? foreignOrg : organizationId}::uuid,${machine.clerkOrganizationId},'payline_website',true)`);
    // Matching identity in another tenant, or with no tenant membership, falls back.
    await db.execute(sql`delete from organization_memberships where user_id=${target}::uuid`);
    await expectCreated(payload(), null);
    await db.execute(sql`insert into organization_memberships(organization_id,user_id,status,role) values(${foreignOrg}::uuid,${target}::uuid,'active','standard')`);
    await expectCreated(payload(), null);
    await db.execute(sql`insert into organization_memberships(organization_id,user_id,status,role) values(${organizationId}::uuid,${target}::uuid,'active','standard')`);
    const eligibleInput = payload(), eligibleId = await expectCreated(eligibleInput, target);
    assert.equal(await getOpportunityForActor({ organizationId: foreignOrg, userId: foreign }, eligibleId, db), null);
    const deniedEdit = await writeOpportunityOperation({ actor: { organizationId, userId: target }, opportunityId: eligibleId, db,
      input: { expectedRevision: 0, change: { kind: "owner", userId: other } } });
    assert.equal(deniedEdit.ok, false, "Standard owner cannot reassign");
    for (const status of ["disabled", "invited"] as const) {
      await db.execute(sql`update organization_memberships set status=${status} where organization_id=${organizationId}::uuid and user_id=${target}::uuid`);
      await expectCreated(payload(), null);
      const before = await row(eligibleId); await create(eligibleInput); assert.deepEqual(await row(eligibleId), before);
    }
    await db.execute(sql`update organization_memberships set status='active' where organization_id=${organizationId}::uuid and user_id=${target}::uuid`);
    await handoff(eligibleId, target, target);
    let before = await row(eligibleId);
    assert.equal((await api(eligibleInput)).status, 200); assert.deepEqual(await row(eligibleId), before);
    // A receipt created before configured assignee existed remains unassigned after eligibility appears.
    assert.equal((await api(absentInput)).status, 200); assert.deepEqual(await row(absentId), absent);
    await handoff(absentId, admin, admin);

    const splitInput = payload(), splitId = await expectCreated(splitInput, target);
    await reassign(splitId, "owner", other);
    assert.equal((await row(splitId)).assignee_user_id, target);
    await reassign(splitId, "assignee", admin);
    before = await row(splitId);
    assert.ok((await create(splitInput)).ok); assert.deepEqual(await row(splitId), before);
    assert.deepEqual(await create({ ...splitInput, intake: { business_email: "different@example.test" } }), { ok: false, error: "conflict" });
    assert.deepEqual(await row(splitId), before);
    const app = await handoff(splitId, other, admin);
    await reassign(splitId, "owner", target);
    assert.equal((await db.execute(sql`select owner_user_id from applications where id=${app}::uuid`)).rows[0].owner_user_id, other);

    const clearInput = payload(), clearId = await expectCreated(clearInput, target);
    await reassign(clearId, "owner", null);
    before = await row(clearId); await create(clearInput); assert.deepEqual(await row(clearId), before);
    await handoff(clearId, admin, target);
    await expectCreated(payload(), null, { machine: { ...machine, callerId: otherCaller } });
    await expectCreated(payload(), null, { machine: { ...machine, callerId: foreignCaller } });
    assert.deepEqual(await create(payload(), { machine: { ...machine, clerkOrganizationId: "org_wrong" } }), { ok: false, error: "denied" });

    let calls = 0;
    const lostDb = { execute: async (...args: Parameters<typeof db.execute>) => {
      const result = await db.execute(...args); if (++calls === 1) throw new Error("Synthetic lost acknowledgment"); return result;
    } } as OpportunityDb;
    const lostInput = payload(), lost = await create(lostInput, { db: lostDb });
    assert.ok(lost.ok && lost.disposition === "recovered");
    assert.equal((await db.execute(sql`select id from opportunities where start_operation_id=${lostInput.submissionId}::uuid`)).rows.length, 1);
    const archiveInput = payload(), archiveId = await expectCreated(archiveInput, target);
    assert.deepEqual(await writeOpportunityOperation({ actor, opportunityId: archiveId, db, input: { expectedRevision: 0, change: { kind: "archive" } } }), { ok: true, changed: true });
    before = await row(archiveId); await create(archiveInput); assert.deepEqual(await row(archiveId), before);
    const manualOperationId = randomUUID(); submissionIds.push(manualOperationId); save();
    const manual = await createOrRecoverOpportunity({ actor, operationId: manualOperationId, intake: {}, db });
    assert.ok(manual.opportunityId);
    const manualRow = await row(manual.opportunityId);
    assert.equal(manualRow.owner_user_id, admin); assert.equal(manualRow.assignee_user_id, admin);
    assert.equal(manualRow.source, "internal_manual");
    await db.execute(sql`delete from opportunities where id=${manual.opportunityId}::uuid`);
    assert.deepEqual(await snapshot(), baseline, "Existing Opportunity/Application state unchanged");
    console.log("PASS: synthetic isolated caller fallback, local-ID eligibility, route/writer errors, independent edits, retries/lost response, historical fallback preservation, archive, inheritance, other callers/manual and tenant isolation.");
  } finally {
    const ownedUsers = (await db.execute<{ id: string }>(sql`select id from users where id=any(${users})`)).rows.map(row => row.id);
    await cleanupSyntheticDisableEvents({ databaseUrl: process.env.DATABASE_URL!, kind: "website-intake", run, userIds: ownedUsers });
    const intents = sql`array[${sql.join(submissionIds.map(id => sql`${id}::uuid`), sql`, `)}]::uuid[]`;
    await db.execute(sql`delete from opportunities where start_operation_id=any(${intents}) and (created_by_intake_caller_id=${machine.callerId}::uuid or created_by_intake_caller_id=any(${callers}) or created_by_user_id=${admin}::uuid)`);
    await db.execute(sql`delete from applications where created_by_user_id=${admin}::uuid`);
    await db.execute(sql`delete from opportunity_intake_callers where id=any(${callers})`);
    await db.execute(sql`delete from organization_memberships where user_id=any(${users})`);
    await db.execute(sql`delete from organizations where id in (${foreignOrg}::uuid,${organizationId}::uuid)`);
    await db.execute(sql`delete from users where id=any(${users})`);
    const residue = await db.execute(sql`select
      (select count(*) from opportunities where start_operation_id=any(${intents})) +
      (select count(*) from applications where created_by_user_id=${admin}::uuid) +
      (select count(*) from opportunity_intake_callers where id=any(${callers})) +
      (select count(*) from organization_memberships where user_id=any(${users})) +
      (select count(*) from organizations where id=${foreignOrg}::uuid) +
      (select count(*) from users where id=any(${users})) as count`);
    assert.equal(Number(residue.rows[0].count), 0); assert.deepEqual(await snapshot(), baseline);
    unlinkSync(manifest);
    console.log("PASS: complete scoped cleanup and unchanged historical Opportunity/Application hashes.");
  }
}
void main().catch(error => {
  // Never print driver errors or connection data. Assertion diagnostics are scoped synthetic values.
  if (error instanceof assert.AssertionError) console.error(error.message, error.stack?.split("\n").slice(1,3).join("\n"));
  else {
    const failure = error as { name?: string; code?: string; constraint?: string; cause?: { code?: string; constraint?: string }; stack?: string };
    console.error("10N-896 integration failed:", failure.name, failure.code ?? failure.cause?.code,
      failure.constraint ?? failure.cause?.constraint, failure.stack?.split("\n").filter(line => /^\s+at /.test(line)).slice(0,4).join("\n"));
  }
  process.exitCode = 1;
});
