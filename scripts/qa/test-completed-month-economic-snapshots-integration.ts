import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { inArray, sql } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  completedMonthEconomicSnapshots,
  organizationMemberships,
  organizations,
  users
} from "@/db/schema";
import {
  MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE,
  correctCompletedMonthEconomicSnapshot,
  createCompletedMonthEconomicSnapshot,
  getCompletedMonthEconomicSnapshot,
  listDashboardCompletedMonthEconomicSnapshots
} from "@/modules/economics/completed-month-economic-snapshots";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const adminAId = randomUUID();
const standardAId = randomUUID();
const inactiveAdminAId = randomUUID();
const adminBId = randomUUID();
const organizationIds = [organizationAId, organizationBId];
const userIds = [adminAId, standardAId, inactiveAdminAId, adminBId];

function monthBefore(completedMonth: string, months: number) {
  const date = new Date(`${completedMonth}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 8) + "01";
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Completed-month snapshot integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );

  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();
  const migrationState = await db.execute<{
    snapshotsTable: string | null;
    currentMonth: string;
  }>(sql`
    select
      to_regclass('public.completed_month_economic_snapshots')::text as "snapshotsTable",
      date_trunc('month', current_date)::date::text as "currentMonth"
  `);
  const state = migrationState.rows[0];
  assert.equal(state?.snapshotsTable, "completed_month_economic_snapshots");
  assert.ok(state?.currentMonth);
  const monthA = monthBefore(state.currentMonth, 2);
  const monthB = monthBefore(state.currentMonth, 1);

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Completed Month Snapshot QA A",
        slug: `completed-month-snapshot-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: "Completed Month Snapshot QA B",
        slug: `completed-month-snapshot-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values([
      {
        id: adminAId,
        email: `completed-month-admin-a-${runId}@example.test`,
        name: "Completed Month Admin A"
      },
      {
        id: standardAId,
        email: `completed-month-standard-a-${runId}@example.test`,
        name: "Completed Month Standard A"
      },
      {
        id: inactiveAdminAId,
        email: `completed-month-inactive-a-${runId}@example.test`,
        name: "Completed Month Inactive Admin A"
      },
      {
        id: adminBId,
        email: `completed-month-admin-b-${runId}@example.test`,
        name: "Completed Month Admin B"
      }
    ]);
    await db.insert(organizationMemberships).values([
      {
        organizationId: organizationAId,
        userId: adminAId,
        role: "admin",
        status: "active"
      },
      {
        organizationId: organizationAId,
        userId: standardAId,
        role: "standard",
        status: "active"
      },
      {
        organizationId: organizationAId,
        userId: inactiveAdminAId,
        role: "admin",
        status: "disabled"
      },
      {
        organizationId: organizationBId,
        userId: adminBId,
        role: "admin",
        status: "active"
      }
    ]);

    const factsA = {
      completedMonth: monthA,
      monthlyRecurringRevenueCents: BigInt(123456),
      midCount: 7,
      grossProcessingVolumeCents: null,
      sourceKind: MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE
    };
    const actorA = { organizationId: organizationAId, userId: adminAId };

    for (const actor of [
      { organizationId: organizationAId, userId: standardAId },
      { organizationId: organizationAId, userId: inactiveAdminAId },
      { organizationId: organizationAId, userId: adminBId }
    ]) {
      assert.deepEqual(
        await createCompletedMonthEconomicSnapshot(db, { actor, facts: factsA }),
        { ok: false, error: "not_authorized" }
      );
    }

    const concurrentCreates = await Promise.all([
      createCompletedMonthEconomicSnapshot(db, { actor: actorA, facts: factsA }),
      createCompletedMonthEconomicSnapshot(db, { actor: actorA, facts: factsA })
    ]);
    assert.equal(
      concurrentCreates.filter(
        (result) => result.ok && result.outcome === "created"
      ).length,
      1
    );
    assert.equal(
      concurrentCreates.filter(
        (result) => !result.ok && result.error === "already_exists"
      ).length,
      1
    );

    const created = await getCompletedMonthEconomicSnapshot(db, {
      organizationId: organizationAId,
      completedMonth: monthA
    });
    assert.ok(created);
    assert.equal(created.grossProcessingVolumeCents, null);
    assert.equal(created.revision, 1);
    assert.equal(
      await getCompletedMonthEconomicSnapshot(db, {
        organizationId: organizationBId,
        completedMonth: monthA
      }),
      null
    );

    const beforeNoOpUpdatedAt = created.updatedAt.getTime();
    assert.deepEqual(
      await correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: factsA,
        expectedRevision: 1
      }),
      { ok: true, outcome: "unchanged", revision: 1 }
    );
    const afterNoOp = await getCompletedMonthEconomicSnapshot(db, {
      organizationId: organizationAId,
      completedMonth: monthA
    });
    assert.equal(afterNoOp?.updatedAt.getTime(), beforeNoOpUpdatedAt);

    const correctionA = {
      ...factsA,
      monthlyRecurringRevenueCents: BigInt(123457),
      grossProcessingVolumeCents: BigInt(0)
    };
    assert.deepEqual(
      await correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: correctionA,
        expectedRevision: 1
      }),
      { ok: true, outcome: "corrected", revision: 2 }
    );
    assert.deepEqual(
      await correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: { ...correctionA, midCount: 8 },
        expectedRevision: 1
      }),
      { ok: false, error: "revision_conflict", currentRevision: 2 }
    );

    const concurrentCorrections = await Promise.all([
      correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: { ...correctionA, midCount: 8 },
        expectedRevision: 2
      }),
      correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: { ...correctionA, midCount: 9 },
        expectedRevision: 2
      })
    ]);
    assert.equal(
      concurrentCorrections.filter(
        (result) => result.ok && result.outcome === "corrected"
      ).length,
      1
    );
    assert.equal(
      concurrentCorrections.filter(
        (result) => !result.ok && result.error === "revision_conflict"
      ).length,
      1
    );

    const zeroFacts = {
      completedMonth: monthB,
      monthlyRecurringRevenueCents: BigInt(0),
      midCount: 0,
      grossProcessingVolumeCents: null,
      sourceKind: MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE
    };
    assert.deepEqual(
      await createCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: zeroFacts
      }),
      { ok: true, outcome: "created", revision: 1 }
    );
    const zeroSnapshot = await getCompletedMonthEconomicSnapshot(db, {
      organizationId: organizationAId,
      completedMonth: monthB
    });
    assert.ok(zeroSnapshot);
    assert.equal(zeroSnapshot.monthlyRecurringRevenueCents, BigInt(0));
    assert.equal(zeroSnapshot.averageRevenuePerMidCents, null);
    assert.equal(
      await getCompletedMonthEconomicSnapshot(db, {
        organizationId: organizationAId,
        completedMonth: monthBefore(state.currentMonth, 3)
      }),
      null
    );

    assert.deepEqual(
      await createCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: { ...zeroFacts, completedMonth: state.currentMonth }
      }),
      { ok: false, error: "month_not_completed" }
    );
    assert.deepEqual(
      await correctCompletedMonthEconomicSnapshot(db, {
        actor: actorA,
        facts: {
          ...zeroFacts,
          completedMonth: monthBefore(state.currentMonth, 4)
        },
        expectedRevision: 1
      }),
      { ok: false, error: "not_found" }
    );

    const organizationAHistory = await listDashboardCompletedMonthEconomicSnapshots(
      db,
      organizationAId
    );
    assert.equal(organizationAHistory.length, 2);
    for (const dashboardSnapshot of organizationAHistory) {
      assert.deepEqual(Object.keys(dashboardSnapshot).sort(), [
        "averageRevenuePerMidCents",
        "completedMonth",
        "grossProcessingVolumeCents",
        "midCount",
        "monthlyRecurringRevenueCents",
        "organizationId"
      ]);
      assert.equal("id" in dashboardSnapshot, false);
      assert.equal("sourceKind" in dashboardSnapshot, false);
      assert.equal("revision" in dashboardSnapshot, false);
      assert.equal("createdAt" in dashboardSnapshot, false);
      assert.equal("updatedAt" in dashboardSnapshot, false);
    }
    assert.deepEqual(
      organizationAHistory.map((snapshot) => snapshot.completedMonth),
      [monthB, monthA]
    );
    assert.deepEqual(
      await listDashboardCompletedMonthEconomicSnapshots(db, organizationBId),
      []
    );
  } finally {
    await db
      .delete(completedMonthEconomicSnapshots)
      .where(inArray(completedMonthEconomicSnapshots.organizationId, organizationIds));
    await db
      .delete(organizationMemberships)
      .where(inArray(organizationMemberships.organizationId, organizationIds));
    await db.delete(organizations).where(inArray(organizations.id, organizationIds));
    await db.delete(users).where(inArray(users.id, userIds));

    const residue = await db.execute<{ count: string }>(sql`
      select count(*)::text as "count"
      from completed_month_economic_snapshots
      where organization_id in (${organizationAId}, ${organizationBId})
    `);
    assert.equal(residue.rows[0]?.count, "0");
  }

  console.log("Completed-month economic snapshot integration tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
