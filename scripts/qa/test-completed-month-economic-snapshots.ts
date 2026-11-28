import assert from "node:assert/strict";

import {
  CompletedMonthEconomicSnapshotValidationError,
  correctCompletedMonthEconomicSnapshot,
  createCompletedMonthEconomicSnapshot,
  deriveAverageRevenuePerMidCents,
  getCompletedMonthEconomicSnapshot,
  listDashboardCompletedMonthEconomicSnapshots,
  validateCompletedMonthEconomicSnapshotFacts,
  type CompletedMonthEconomicSnapshotDb
} from "@/modules/economics/completed-month-economic-snapshots";

const organizationId = "10000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const facts = {
  completedMonth: "2026-01-01",
  monthlyRecurringRevenueCents: BigInt(10001),
  midCount: 4,
  grossProcessingVolumeCents: null,
  sourceKind: "manual_operator"
};

function dbReturning<T extends object>(row: T): CompletedMonthEconomicSnapshotDb {
  return {
    execute: async () => ({ rows: [row] })
  } as unknown as CompletedMonthEconomicSnapshotDb;
}

async function main() {
  assert.equal(deriveAverageRevenuePerMidCents(BigInt(10001), 4), BigInt(2500));
  assert.equal(deriveAverageRevenuePerMidCents(BigInt(10002), 4), BigInt(2501));
  assert.equal(deriveAverageRevenuePerMidCents(BigInt(0), 0), null);
  assert.doesNotThrow(() => validateCompletedMonthEconomicSnapshotFacts(facts));
  assert.doesNotThrow(() =>
    validateCompletedMonthEconomicSnapshotFacts({
      ...facts,
      monthlyRecurringRevenueCents: BigInt("9223372036854775807"),
      midCount: 2147483647,
      grossProcessingVolumeCents: BigInt(0)
    })
  );

  for (const invalidFacts of [
    { ...facts, completedMonth: "2026-01-02" },
    { ...facts, monthlyRecurringRevenueCents: BigInt(-1) },
    {
      ...facts,
      monthlyRecurringRevenueCents: BigInt("9223372036854775808")
    },
    { ...facts, midCount: -1 },
    { ...facts, midCount: 1.5 },
    { ...facts, midCount: 2147483648 },
    { ...facts, grossProcessingVolumeCents: BigInt(-1) },
    { ...facts, sourceKind: "Manual Operator" }
  ]) {
    assert.throws(
      () => validateCompletedMonthEconomicSnapshotFacts(invalidFacts),
      CompletedMonthEconomicSnapshotValidationError
    );
  }

  const actor = { organizationId, userId };

  assert.deepEqual(
    await createCompletedMonthEconomicSnapshot(
      dbReturning({ authorized: true, completed: true, inserted: true }),
      { actor, facts }
    ),
    { ok: true, outcome: "created", revision: 1 }
  );
  assert.deepEqual(
    await createCompletedMonthEconomicSnapshot(
      dbReturning({ authorized: true, completed: true, inserted: false }),
      { actor, facts }
    ),
    { ok: false, error: "already_exists" }
  );
  assert.deepEqual(
    await createCompletedMonthEconomicSnapshot(
      dbReturning({ authorized: false, completed: true, inserted: false }),
      { actor, facts }
    ),
    { ok: false, error: "not_authorized" }
  );
  assert.deepEqual(
    await createCompletedMonthEconomicSnapshot(
      dbReturning({ authorized: true, completed: false, inserted: false }),
      { actor, facts }
    ),
    { ok: false, error: "month_not_completed" }
  );

  assert.deepEqual(
    await correctCompletedMonthEconomicSnapshot(
      dbReturning({
        authorized: true,
        completed: true,
        found: true,
        currentRevision: 2,
        changed: true
      }),
      { actor, facts, expectedRevision: 2 }
    ),
    { ok: true, outcome: "corrected", revision: 3 }
  );
  assert.deepEqual(
    await correctCompletedMonthEconomicSnapshot(
      dbReturning({
        authorized: true,
        completed: true,
        found: true,
        currentRevision: 2,
        changed: false
      }),
      { actor, facts, expectedRevision: 2 }
    ),
    { ok: true, outcome: "unchanged", revision: 2 }
  );
  assert.deepEqual(
    await correctCompletedMonthEconomicSnapshot(
      dbReturning({
        authorized: true,
        completed: true,
        found: true,
        currentRevision: 3,
        changed: false
      }),
      { actor, facts, expectedRevision: 2 }
    ),
    { ok: false, error: "revision_conflict", currentRevision: 3 }
  );
  assert.deepEqual(
    await correctCompletedMonthEconomicSnapshot(
      dbReturning({
        authorized: true,
        completed: true,
        found: false,
        currentRevision: null,
        changed: false
      }),
      { actor, facts, expectedRevision: 1 }
    ),
    { ok: false, error: "not_found" }
  );

  const read = await getCompletedMonthEconomicSnapshot(
    dbReturning({
      id: "10000000-0000-4000-8000-000000000003",
      organizationId,
      completedMonth: "2026-01-01",
      monthlyRecurringRevenueCents: "10002",
      midCount: 4,
      grossProcessingVolumeCents: null,
      sourceKind: "manual_operator",
      revision: 1,
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z"
    }),
    { organizationId, completedMonth: "2026-01-01" }
  );
  assert.ok(read);
  assert.equal(read.monthlyRecurringRevenueCents, BigInt(10002));
  assert.equal(read.averageRevenuePerMidCents, BigInt(2501));
  assert.equal(read.grossProcessingVolumeCents, null);

  const zeroRead = await getCompletedMonthEconomicSnapshot(
    dbReturning({
      id: "10000000-0000-4000-8000-000000000004",
      organizationId,
      completedMonth: "2026-02-01",
      monthlyRecurringRevenueCents: "0",
      midCount: 0,
      grossProcessingVolumeCents: "0",
      sourceKind: "manual_operator",
      revision: 1,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z"
    }),
    { organizationId, completedMonth: "2026-02-01" }
  );
  assert.ok(zeroRead);
  assert.equal(zeroRead.monthlyRecurringRevenueCents, BigInt(0));
  assert.equal(zeroRead.grossProcessingVolumeCents, BigInt(0));
  assert.equal(zeroRead.averageRevenuePerMidCents, null);

  const [dashboardSnapshot] = await listDashboardCompletedMonthEconomicSnapshots(
    dbReturning({
      id: "operator-only-id",
      organizationId,
      completedMonth: "2026-02-01",
      monthlyRecurringRevenueCents: "0",
      midCount: 0,
      grossProcessingVolumeCents: null,
      sourceKind: "operator-only-source",
      revision: 99,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z"
    }),
    organizationId
  );
  assert.ok(dashboardSnapshot);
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

  console.log("Completed-month economic snapshot unit tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
