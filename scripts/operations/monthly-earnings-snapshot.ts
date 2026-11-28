import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  EarningsValidationError,
  validateEarningsFacts,
  validateEarningsSubject,
  createUserMonthlyEarningsSnapshot,
  correctUserMonthlyEarningsSnapshot,
  getUserMonthlyEarningsSnapshot
} from "@/modules/economics/user-monthly-earnings-snapshots";

config({ path: ".env.local", override: false });

const USAGE = `Usage: npm run ops:monthly-earnings-snapshot --
  --action create|correct --organization-id <uuid>
  --actor-user-id <uuid> --subject-user-id <uuid> --month YYYY-MM-01
  --earnings-cents <nonnegative integer> --mid-count <nonnegative integer>
  [--expected-revision <positive integer>]
  --expected-project-id <project> --expected-branch-id <branch>
  --expected-database-name <database> [--apply]
Dry-run by default. Correction requires the exact expected revision.
The source is manual_operator. After an ambiguous apply, reconcile before retry.`;

class UsageError extends Error {}
function options(args: string[]) {
  const values = new Map<string, string>();
  let apply = false;
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === "--apply" && !apply) { apply = true; continue; }
    if (!key.startsWith("--") || values.has(key) || !args[i + 1] || args[i + 1].startsWith("--")) {
      throw new UsageError("Invalid or duplicate operator argument.");
    }
    values.set(key, args[++i]);
  }
  const take = (key: string) => {
    const value = values.get(key);
    if (!value) throw new UsageError(`${key} is required.`);
    values.delete(key);
    return value;
  };
  const integer = (value: string) => {
    if (!/^\d+$/.test(value)) throw new UsageError("Amounts and counts must be nonnegative integers.");
    return BigInt(value);
  };
  const action = take("--action");
  if (action !== "create" && action !== "correct") throw new UsageError("Action must be create or correct.");
  const organizationId = take("--organization-id");
  const actor = { organizationId, userId: take("--actor-user-id") };
  const subject = { organizationId, userId: take("--subject-user-id") };
  const facts = {
    completedMonth: take("--month"),
    totalEarningsCents: integer(take("--earnings-cents")),
    midCount: Number(integer(take("--mid-count")))
  };
  const expectedRevision = action === "correct" ? Number(integer(take("--expected-revision"))) : null;
  if (expectedRevision !== null && (!Number.isInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= 2147483647)) {
    throw new UsageError("Expected revision must be a positive, incrementable PostgreSQL integer.");
  }
  const target = {
    projectId: take("--expected-project-id"),
    branchId: take("--expected-branch-id"),
    databaseName: take("--expected-database-name")
  };
  if (values.size) throw new UsageError(`Unknown argument: ${values.keys().next().value}`);
  validateEarningsSubject(actor);
  validateEarningsSubject(subject);
  validateEarningsFacts(facts);
  return { action, actor, subject, facts, expectedRevision, target, apply };
}

const print = (value: unknown) => console.log(JSON.stringify(value,
  (_, entry) => typeof entry === "bigint" ? entry.toString() : entry, 2));

async function main() {
  if (process.argv.slice(2).includes("--help")) { console.log(USAGE); return; }
  const input = options(process.argv.slice(2));
  const db = getDb();
  const preflight = await db.execute<{
    projectId: string; branchId: string; databaseName: string;
    currentMonth: string; authorized: boolean; subjectExists: boolean;
  }>(sql`
    select current_setting('neon.project_id', true) as "projectId",
      current_setting('neon.branch_id', true) as "branchId",
      current_database() as "databaseName",
      date_trunc('month', current_date)::date::text as "currentMonth",
      exists (select 1 from organization_memberships
        where organization_id = ${input.actor.organizationId} and user_id = ${input.actor.userId}
          and role = 'admin' and status = 'active') as "authorized",
      exists (select 1 from organization_memberships
        where organization_id = ${input.subject.organizationId} and user_id = ${input.subject.userId}) as "subjectExists"
  `);
  const actual = preflight.rows[0];
  if (!actual || actual.projectId !== input.target.projectId || actual.branchId !== input.target.branchId || actual.databaseName !== input.target.databaseName) {
    throw new UsageError("Database target does not match all expected selectors.");
  }
  if (!actual.authorized) throw new UsageError("Actor is not an active Admin in the specified organization.");
  if (!actual.subjectExists) throw new UsageError("Subject is not a member of the specified organization.");
  if (input.facts.completedMonth >= actual.currentMonth) throw new UsageError("The specified month is not completed.");
  const read = () => getUserMonthlyEarningsSnapshot(db, input.subject, input.facts.completedMonth);
  const before = await read();
  print({ ...input, mode: input.apply ? "apply" : "dry-run", persistedBefore: before });
  // Dry-run is a real preflight, including create/correct conflict checks.
  if (input.action === "create" && before) throw new UsageError("Snapshot already exists; use an explicit correction.");
  if (input.action === "correct" && (!before || before.revision !== input.expectedRevision)) {
    throw new UsageError("Snapshot missing or expected revision conflicts.");
  }
  if (!input.apply) { console.log("Dry-run only; no write attempted."); return; }
  try {
    const write = { actor: input.actor, subjectUserId: input.subject.userId, facts: input.facts };
    const result = input.action === "create"
      ? await createUserMonthlyEarningsSnapshot(db, write)
      : await correctUserMonthlyEarningsSnapshot(db, { ...write, expectedRevision: input.expectedRevision! });
    print({ mutationResult: result, persistedAfter: await read() });
    if (!result.ok) process.exitCode = 1;
  } catch {
    try {
      print({ error: "ambiguous_mutation_outcome", persistedState: await read(),
        nextStep: "Reconcile this user/month against the intended action. Do not retry automatically." });
    } catch {
      print({ error: "ambiguous_mutation_outcome_unreconciled",
        nextStep: "Restore read access and reconcile persisted state before retry." });
    }
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof UsageError || error instanceof EarningsValidationError
    ? error.message : "Operator preflight failed without attempting a mutation.");
  console.error(USAGE);
  process.exitCode = 1;
});
