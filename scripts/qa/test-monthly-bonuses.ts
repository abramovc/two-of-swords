/** Actual 944 writer/readers in a rollback fixture; independent commit/race proof is B-owned. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, reconcileResidualMutation } from "@/modules/residuals/foundation";
import { readBonusEditor, readLatestPublishedBonus } from "@/modules/bonuses/queries";
import { parseBonusCents, formatBonusCents, validBonusCommand, validBonusEligibilityCommand, type BonusCommand, type BonusEligibilityCommand } from "@/modules/bonuses/contracts";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
config({ path: ".env.local", quiet: true });
async function main() {
  assert.equal(parseBonusCents(""), null); assert.equal(parseBonusCents("  "), null);
  assert.equal(parseBonusCents("0"), "0"); assert.equal(parseBonusCents("1,250.01"), "125001");
  assert.equal(parseBonusCents("1.001"), null); assert.equal(parseBonusCents("-1"), null);
  assert.equal(formatBonusCents("999999999999999999"), "$9,999,999,999,999,999.99");
  assert.equal(formatBonusCents("-25"), "-$0.25");
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const pool = new Pool({ connectionString: target.databaseUrl, max: 1 });
  const c = await pool.connect(); let open = false;
  const db: Database = { async query<R extends QueryResultRow>(text: string, values?: unknown[]) {
    if (text === "begin") { assert.equal(open, false); open = true; return c.query<R>("savepoint bonus_operation"); }
    if (text === "commit") { open = false; return c.query<R>("release savepoint bonus_operation"); }
    if (text === "rollback") { if (open) { await c.query("rollback to savepoint bonus_operation"); open = false; return c.query<R>("release savepoint bonus_operation"); } return { rows: [] as R[], rowCount: 0 }; }
    return c.query<R>(text, values);
  } };
  const org = randomUUID(), admin = randomUUID(), subject = randomUUID(), other = randomUUID(), unbound = randomUUID();
  const actorFor = (userId: string) => ({ organizationId: org, userId, clerkUserId: `user_944_${userId}` });
  const actor = actorFor(admin);
  const cmd: BonusCommand = { operation: "saveBonus", requestId: randomUUID(), userId: subject, month: "2026-11-01", expectedRevision: 0, cents: "80000" };
  assert.ok(validBonusCommand(cmd));
  const baseline = async () => (await c.query(`select (select count(*) from user_bonus_revisions)::text as bonuses,(select count(*) from residual_mutation_receipts)::text as receipts,(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from user_monthly_earnings_snapshots t) as manual,(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from residual_months t) as months,(select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from completed_month_economic_snapshots t) as company`)).rows[0];
  try {
    const identity = (await c.query(`select current_database() as db,current_setting('neon.project_id') as project,current_setting('neon.branch_id') as branch`)).rows[0];
    assert.deepEqual(identity, { db: "neondb", project: target.target.projectId, branch: target.target.branchId });
    await c.query("begin isolation level repeatable read"); const before = await baseline();
    await c.query("insert into organizations(id,name,slug) values($1,'944 QA',$2)", [org, `944-${org}`]);
    for (const id of [admin, subject, other, unbound]) {
      await c.query("insert into users(id,email,name,clerk_user_id) values($1,$2,'944 synthetic',$3)", [id, `944-${id}@example.test`, id === unbound ? null : `user_944_${id}`]);
      await c.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,'active')", [org, id, id === admin ? "admin" : "standard"]);
    }
    assert.deepEqual(await readLatestPublishedBonus(db, actorFor(subject)), { ok: true, value: null });
    assert.deepEqual(await runResidualMutation(db, { ...actor, clerkUserId: undefined }, cmd), { ok: false, error: "denied" });
    assert.deepEqual(await runResidualMutation(db, actorFor(subject), cmd), { ok: false, error: "denied" });
    for (const userId of [unbound, randomUUID()]) assert.deepEqual(await runResidualMutation(db, actor, { ...cmd, userId }), { ok: false, error: "denied" });
    // Default false excludes verified users; direct requests and forged revisions
    // cannot bypass the persisted-state eligibility decision.
    assert.deepEqual(await readBonusEditor(db, actor, cmd.month), {ok:true,value:{month:cmd.month,users:[]}});
    for (const expectedRevision of [0, 1, 500]) assert.deepEqual(await runResidualMutation(db, actor, {...cmd,expectedRevision}), {ok:false,error:"denied"});
    const grant: BonusEligibilityCommand = {operation:"setBonusEligibility",requestId:randomUUID(),userId:subject,expectedClerkUserId:actorFor(subject).clerkUserId,expectedEligible:false,eligible:true,reason:"963 synthetic grant"};
    assert.ok(validBonusEligibilityCommand(grant));
    assert.equal(validBonusEligibilityCommand({...grant,reason:" "}), false);
    assert.deepEqual(await runResidualMutation(db, actorFor(subject), grant), {ok:false,error:"denied"});
    const granted = await runResidualMutation(db, actor, grant); assert.ok(granted.ok);
    assert.deepEqual(granted.value.before,{eligible:false});
    assert.deepEqual(granted.value.after,{eligible:true});
    assert.deepEqual(await runResidualMutation(db, actor, grant), granted);
    assert.deepEqual(await reconcileResidualMutation(db, actor, grant.requestId, grant), granted);
    assert.deepEqual(await runResidualMutation(db, actor, {...grant,requestId:randomUUID()}),{ok:false,error:"conflict"});
    const first = await runResidualMutation(db, actor, cmd); assert.ok(first.ok);
    assert.equal(first.value.before, null);
    assert.deepEqual(await runResidualMutation(db, actor, cmd), first);
    assert.deepEqual(await reconcileResidualMutation(db, actor, cmd.requestId, cmd), first);
    assert.deepEqual(await runResidualMutation(db, actor, { ...cmd, cents: "90000" }), { ok: false, error: "conflict" });
    assert.deepEqual(await runResidualMutation(db, actor, { ...cmd, requestId: randomUUID() }), { ok: false, error: "conflict" });
    const correction = await runResidualMutation(db, actor, { ...cmd, requestId: randomUUID(), expectedRevision: 1, cents: "0" }); assert.ok(correction.ok);
    assert.equal((correction.value.before as { cents: string }).cents, "80000");
    assert.equal((correction.value.after as { cents: string }).cents, "0");
    const older = await runResidualMutation(db, actor, { ...cmd, requestId: randomUUID(), month: "2026-10-01", cents: "125000" }); assert.ok(older.ok);
    const removal: BonusEligibilityCommand = {...grant,requestId:randomUUID(),expectedEligible:true,eligible:false,reason:"963 synthetic removal"};
    const removed = await runResidualMutation(db, actor, removal); assert.ok(removed.ok);
    assert.deepEqual(await runResidualMutation(db, actor, removal),removed);
    // Earlier successful grant replays its receipt without regranting.
    assert.deepEqual(await runResidualMutation(db, actor, grant),granted);
    assert.deepEqual(await runResidualMutation(db, actor, cmd),first);
    assert.deepEqual(await reconcileResidualMutation(db, actor, cmd.requestId, cmd),first);
    assert.deepEqual(await runResidualMutation(db, actor, {...cmd,requestId:randomUUID(),month:"2026-09-01",expectedRevision:9}),{ok:false,error:"denied"});
    assert.deepEqual(await readBonusEditor(db,actor,"2026-09-01"),{ok:true,value:{month:"2026-09-01",users:[]}});
    const priorCorrection = await runResidualMutation(db,actor,{...cmd,requestId:randomUUID(),month:"2026-10-01",expectedRevision:1,cents:"500"}); assert.ok(priorCorrection.ok);
    const priorEditor = await readBonusEditor(db,actor,"2026-10-01"); assert.ok(priorEditor.ok);
    assert.equal(priorEditor.value.users.length,1);
    assert.equal(priorEditor.value.users[0].revisions[0].cents,"500");
    const latest = await readLatestPublishedBonus(db, actorFor(subject)); assert.ok(latest.ok);
    assert.equal(latest.value?.month, "2026-11-01"); assert.equal(latest.value?.cents, "0");
    assert.deepEqual(await readLatestPublishedBonus(db, actorFor(other)), { ok: true, value: null });
    const editor = await readBonusEditor(db, actor, cmd.month); assert.ok(editor.ok);
    assert.deepEqual(editor.value.users.find(u => u.id === subject)?.revisions.map(r => [r.revision,r.beforeCents,r.cents]), [[2,"80000","0"],[1,null,"80000"]]);
    assert.equal(editor.value.users.some(u => u.id === unbound), false);
    assert.deepEqual(await readBonusEditor(db, actorFor(subject), cmd.month), { ok: false, error: "denied" });
    await c.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [org, subject]);
    assert.deepEqual(await runResidualMutation(db, actor, { ...cmd, requestId: randomUUID(), expectedRevision: 2 }), { ok: false, error: "denied" });
    assert.deepEqual(await readLatestPublishedBonus(db, actorFor(subject)), { ok: false, error: "denied" });
    assert.deepEqual(await reconcileResidualMutation(db, actor, cmd.requestId, cmd), { ok: false, error: "denied" });
    // Captured request identity must not inherit a later non-null Clerk binding.
    await c.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2", [org, subject]);
    await c.query("update users set clerk_user_id=$2 where id=$1", [admin, `user_944_rebound_${admin}`]);
    assert.deepEqual(await readBonusEditor(db, actor, cmd.month), { ok: false, error: "denied" });
    assert.deepEqual(await readLatestPublishedBonus(db, actor), { ok: false, error: "denied" });
    assert.deepEqual(await runResidualMutation(db, actor, { ...cmd, userId: other, requestId: randomUUID() }), { ok: false, error: "denied" });
    assert.deepEqual(await reconcileResidualMutation(db, actor, cmd.requestId, cmd), { ok: false, error: "denied" });
    const after = await baseline(); assert.equal(after.manual,before.manual); assert.equal(after.months,before.months); assert.equal(after.company,before.company);
    await c.query("rollback");
    assert.equal((await c.query("select count(*)::int as n from users where id=any($1::uuid[])", [[admin,subject,other,unbound]])).rows[0].n, 0);
    console.log("PASS actual bonus writer/readers: verified identity, denial, revision conflicts, same-request receipt, before/after history, independent latest month, explicit zero, other-user isolation, disabled membership and stale/missing authenticated binding; unchanged manual/residual/company state; rollback and zero fixture residue. No real-commit race claim.");
  } finally { await c.query("rollback").catch(() => undefined); c.release(); await pool.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
