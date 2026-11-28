import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { organizations, users, organizationMemberships, userMonthlyEarningsSnapshots } from "@/db/schema";
import {
  createUserMonthlyEarningsSnapshot as create,
  correctUserMonthlyEarningsSnapshot as correct,
  getUserMonthlyEarningsSnapshot as read,
  listDashboardUserMonthlyEarnings as history
} from "@/modules/economics/user-monthly-earnings-snapshots";
import { verifyFullStandardSetupIntegrationTarget, describeFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", override: false });

async function main() {
  // Nothing mutates until the live connection matches the existing Development allowlist.
  const verified = await verifyFullStandardSetupIntegrationTarget();
  console.log(describeFullStandardSetupIntegrationTarget(verified.target));
  process.env.DATABASE_URL = verified.databaseUrl;
  const db = getDb();
  const state = (await db.execute<{ tableName: string | null; currentMonth: string }>(sql`
    select to_regclass('public.user_monthly_earnings_snapshots')::text as "tableName",
      date_trunc('month', current_date)::date::text as "currentMonth"
  `)).rows[0];
  assert.equal(state.tableName, "user_monthly_earnings_snapshots", "Apply the reviewed migration through the migration workflow first.");
  const month = (offset: number) => {
    const date = new Date(`${state.currentMonth}T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - offset);
    return date.toISOString().slice(0, 10);
  };
  const orgA = randomUUID(), orgB = randomUUID();
  const adminA = randomUUID(), adminB = randomUUID(), disabled = randomUUID();
  const userA = randomUUID(), userB = randomUUID();
  const orgIds = [orgA, orgB], userIds = [adminA, adminB, disabled, userA, userB];
  const actor = { organizationId: orgA, userId: adminA };
  const subject = { organizationId: orgA, userId: userA };
  const otherUser = { organizationId: orgA, userId: userB };
  const otherOrg = { organizationId: orgB, userId: userA };
  const facts = { completedMonth: month(1), totalEarningsCents: BigInt(12345), midCount: 0 };
  const input = { actor, subjectUserId: userA, facts };
  const residue = async () => (await db.execute<{ count: string }>(sql`
    select (
      (select count(*) from user_monthly_earnings_snapshots where organization_id in (${orgA}, ${orgB})) +
      (select count(*) from organization_memberships where organization_id in (${orgA}, ${orgB})) +
      (select count(*) from organizations where id in (${orgA}, ${orgB})) +
      (select count(*) from users where id in (${adminA}, ${adminB}, ${disabled}, ${userA}, ${userB}))
    )::text as count
  `)).rows[0].count;
  assert.equal(await residue(), "0");
  try {
    await db.insert(organizations).values(orgIds.map((id, index) => ({ id, name: `Earnings QA ${index}`, slug: `earnings-qa-${id}` })));
    await db.insert(users).values(userIds.map(id => ({ id, email: `earnings-${id}@example.test`, name: "Synthetic earnings QA" })));
    await db.insert(organizationMemberships).values([
      { ...actor, role: "admin", status: "active" },
      { organizationId: orgB, userId: adminB, role: "admin", status: "active" },
      { organizationId: orgA, userId: disabled, role: "admin", status: "disabled" },
      { ...subject, role: "standard", status: "active" },
      { ...otherUser, role: "standard", status: "active" },
      { ...otherOrg, role: "standard", status: "active" }
    ]);
    assert.deepEqual(await history(db, subject), []);
    for (const userId of [userA, disabled, adminB]) {
      assert.deepEqual(await create(db, { ...input, actor: { ...actor, userId } }), { ok: false, error: "not_authorized" });
    }
    assert.deepEqual(await create(db, { ...input, subjectUserId: adminB }), { ok: false, error: "subject_not_found" });
    assert.deepEqual(await create(db, { ...input, facts: { ...facts, completedMonth: month(0) } }), { ok: false, error: "month_not_completed" });
    assert.equal(await read(db, subject, month(1)), null);
    assert.deepEqual(await create(db, input), { ok: true, outcome: "created", revision: 1 });
    const before = await read(db, subject, month(1));
    assert.equal(before?.totalEarningsCents, facts.totalEarningsCents);
    assert.equal(before?.midCount, 0); // Positive earnings never require a positive MID count.
    assert.deepEqual(await create(db, { ...input, facts: { ...facts, midCount: 8 } }), { ok: false, error: "already_exists" });
    assert.deepEqual(await read(db, subject, month(1)), before);
    assert.deepEqual(await correct(db, { ...input, expectedRevision: 1 }), { ok: true, outcome: "unchanged", revision: 1 });
    assert.deepEqual(await read(db, subject, month(1)), before); // Includes timestamps/source/revision.

    // Independent user and organization controls, including the SAME local user in two organizations.
    await create(db, { ...input, subjectUserId: userB, facts: { ...facts, totalEarningsCents: BigInt(8765), midCount: 2 } });
    await create(db, { ...input, actor: { organizationId: orgB, userId: adminB }, facts: { ...facts, totalEarningsCents: BigInt(6543), midCount: 9 } });
    const otherUserBefore = await read(db, otherUser, month(1));
    const otherOrgBefore = await read(db, otherOrg, month(1));
    assert.ok(otherUserBefore);
    assert.ok(otherOrgBefore);
    const corrected = { ...input, facts: { ...facts, totalEarningsCents: BigInt(0), midCount: 4 }, expectedRevision: 1 };
    assert.deepEqual(await correct(db, corrected), { ok: true, outcome: "corrected", revision: 2 });
    assert.deepEqual(await correct(db, { ...input, expectedRevision: 1 }), { ok: false, error: "revision_conflict", currentRevision: 2 });
    const after = await read(db, subject, month(1));
    assert.equal(after?.totalEarningsCents, BigInt(0));
    assert.equal(after?.midCount, 4); // Zero earnings never erase independent MIDs.
    assert.equal(after?.id, before?.id);
    assert.equal(after?.revision, 2);
    assert.equal(after?.sourceKind, "manual_operator");
    assert.deepEqual(await read(db, otherUser, month(1)), otherUserBefore);
    assert.deepEqual(await read(db, otherOrg, month(1)), otherOrgBefore);
    assert.deepEqual(await correct(db, { ...input, actor: { ...actor, userId: userA }, expectedRevision: 2 }), { ok: false, error: "not_authorized" });
    assert.deepEqual(await correct(db, { ...input, facts: { ...facts, completedMonth: month(2) }, expectedRevision: 1 }), { ok: false, error: "not_found" });
    assert.equal(await read(db, subject, month(2)), null);
    for (const offset of [3, 4, 5, 6, 7, 8]) {
      assert.deepEqual(await create(db, { ...input, facts: { completedMonth: month(offset), totalEarningsCents: BigInt(0), midCount: 0 } }), { ok: true, outcome: "created", revision: 1 });
    }
    const projected = await history(db, subject);
    assert.deepEqual(projected.map(row => row.completedMonth), [1, 3, 4, 5, 6, 7].map(month));
    assert.equal(projected[0].totalEarningsCents, BigInt(0));
    assert.equal(projected[0].midCount, 4);
    assert.deepEqual(Object.keys(projected[0]).sort(), ["completedMonth", "midCount", "totalEarningsCents"]);
    assert.equal((await history(db, otherUser))[0].totalEarningsCents, BigInt(8765));
    assert.equal((await history(db, otherOrg))[0].totalEarningsCents, BigInt(6543));
    console.log("Real create/correct/read assertions passed; no-op, conflicts, explicit zero, missing periods, user/org controls.");
  } finally {
    await db.delete(userMonthlyEarningsSnapshots).where(inArray(userMonthlyEarningsSnapshots.organizationId, orgIds));
    await db.delete(organizationMemberships).where(inArray(organizationMemberships.organizationId, orgIds));
    await db.delete(organizations).where(inArray(organizations.id, orgIds));
    await db.delete(users).where(inArray(users.id, userIds));
    assert.equal(await residue(), "0");
    console.log("Synthetic earnings QA residue: 0.");
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
