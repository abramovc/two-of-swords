import assert from "node:assert/strict";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  createUserMonthlyEarningsSnapshot, correctUserMonthlyEarningsSnapshot,
  listDashboardUserMonthlyEarnings, validateEarningsFacts, type EarningsDb
} from "@/modules/economics/user-monthly-earnings-snapshots";

const actor = { organizationId: "10000000-0000-4000-8000-000000000001", userId: "10000000-0000-4000-8000-000000000002" };
const subjectUserId = "10000000-0000-4000-8000-000000000003";
const facts = { completedMonth: "2025-12-01", totalEarningsCents: BigInt(125025), midCount: 0 };
const input = { actor, subjectUserId, facts };
const dialect = new PgDialect();
let lastQuery: ReturnType<PgDialect["sqlToQuery"]>;
function returning(row: object): EarningsDb {
  return { execute: async (query: SQL) => {
    lastQuery = dialect.sqlToQuery(query);
    return { rows: [row] };
  } } as unknown as EarningsDb;
}

async function main() {
  // Independent values: positive earnings/zero MIDs and zero earnings/positive MIDs.
  validateEarningsFacts(facts);
  validateEarningsFacts({ ...facts, totalEarningsCents: BigInt(0), midCount: 12 });
  for (const invalid of [
    { ...facts, totalEarningsCents: BigInt(-1) },
    { ...facts, totalEarningsCents: BigInt("9223372036854775808") },
    { ...facts, midCount: -1 }, { ...facts, midCount: 1.2 },
    { ...facts, midCount: 2147483648 }, { ...facts, completedMonth: "2025-12-02" },
    { ...facts, completedMonth: "0000-01-01" }, { ...facts, completedMonth: "2025-13-01" }
  ]) assert.throws(() => validateEarningsFacts(invalid));

  const good = { authorized: true, subjectExists: true, completed: true };
  assert.deepEqual(await createUserMonthlyEarningsSnapshot(returning({ ...good, inserted: true }), input),
    { ok: true, outcome: "created", revision: 1 });
  // SQL assertions supplement result handling; they do not prove DB isolation.
  assert.match(lastQuery!.sql, /on conflict \(organization_id, user_id, completed_month\) do nothing/);
  assert.ok(lastQuery!.params.includes(actor.userId));
  assert.ok(lastQuery!.params.includes(subjectUserId));
  for (const [override, error] of [
    [{ authorized: false }, "not_authorized"], [{ subjectExists: false }, "subject_not_found"],
    [{ completed: false }, "month_not_completed"], [{ inserted: false }, "already_exists"]
  ] as const) assert.deepEqual(await createUserMonthlyEarningsSnapshot(returning({ ...good, inserted: true, ...override }), input), { ok: false, error });

  for (const changed of [true, false]) {
    assert.deepEqual(await correctUserMonthlyEarningsSnapshot(returning({ ...good, found: true, currentRevision: 2, changed }), { ...input, expectedRevision: 2 }),
      { ok: true, outcome: changed ? "corrected" : "unchanged", revision: changed ? 3 : 2 });
  }
  assert.deepEqual(await correctUserMonthlyEarningsSnapshot(returning({ ...good, found: true, currentRevision: 3, changed: false }), { ...input, expectedRevision: 2 }),
    { ok: false, error: "revision_conflict", currentRevision: 3 });
  assert.deepEqual(await correctUserMonthlyEarningsSnapshot(returning({ ...good, found: false }), { ...input, expectedRevision: 2 }),
    { ok: false, error: "not_found" });
  await assert.rejects(() => correctUserMonthlyEarningsSnapshot(returning(good), { ...input, expectedRevision: 0 }));
  const periods = await listDashboardUserMonthlyEarnings(returning({
    ...facts, totalEarningsCents: "0", id: "operator-only", revision: 42, sourceKind: "manual_operator"
  }), { organizationId: actor.organizationId, userId: subjectUserId });
  assert.deepEqual(periods, [{ ...facts, totalEarningsCents: BigInt(0) }]);
  assert.match(lastQuery!.sql, /where organization_id = \$1 and user_id = \$2/);
  assert.deepEqual(lastQuery!.params, [actor.organizationId, subjectUserId]);
  assert.match(lastQuery!.sql, /order by completed_month desc limit 6/);
  console.log("Monthly earnings validation, SQL scope, projection and result handling passed (mocked DB).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
