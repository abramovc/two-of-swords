import { config } from "dotenv";
import { sql } from "drizzle-orm";

config({ path: ".env.local", override: false });

import { getDb } from "@/db/client";
import {
  CompletedMonthEconomicSnapshotValidationError,
  MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE,
  correctCompletedMonthEconomicSnapshot,
  createCompletedMonthEconomicSnapshot,
  deriveAverageRevenuePerMidCents,
  getCompletedMonthEconomicSnapshot,
  validateCompletedMonthEconomicSnapshotFacts,
  type CompletedMonthEconomicSnapshot
} from "@/modules/economics/completed-month-economic-snapshots";

type Action = "create" | "correct";

class OperatorUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperatorUsageError";
  }
}

type Options = {
  action: Action;
  organizationId: string;
  actorUserId: string;
  completedMonth: string;
  monthlyRecurringRevenueCents: bigint;
  midCount: number;
  grossProcessingVolumeCents: bigint | null;
  expectedRevision: number | null;
  expectedProjectId: string;
  expectedBranchId: string;
  expectedDatabaseName: string;
  apply: boolean;
};

const USAGE = `Usage:
  npm run ops:completed-month-economic-snapshot -- \\
    --action create|correct \\
    --organization-id <uuid> \\
    --actor-user-id <uuid> \\
    --month YYYY-MM-01 \\
    --mrr-cents <non-negative integer> \\
    --mid-count <non-negative integer> \\
    [--gpv-cents <non-negative integer>] \\
    [--expected-revision <positive integer>] \\
    --expected-project-id <neon-project-id> \\
    --expected-branch-id <neon-branch-id> \\
    --expected-database-name <database> \\
    [--apply]

Dry-run is the default. --expected-revision is required only for correct.
The source is fixed to manual_operator. Never retry an ambiguous --apply run
until the persisted snapshot has been reconciled.`;

function parseInteger(value: string | undefined, label: string) {
  if (!value || !/^\d+$/.test(value)) {
    throw new OperatorUsageError(`${label} must be a non-negative integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new OperatorUsageError(
      `${label} is outside the JavaScript safe integer range.`
    );
  }
  return parsed;
}

function parseBigInt(value: string | undefined, label: string) {
  if (!value || !/^\d+$/.test(value)) {
    throw new OperatorUsageError(`${label} must be a non-negative integer.`);
  }
  return BigInt(value);
}

function parseOptions(arguments_: string[]): Options {
  const values = new Map<string, string>();
  let apply = false;

  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--help") {
      console.log(USAGE);
      process.exit(0);
    }
    if (argument === "--apply") {
      apply = true;
      continue;
    }
    if (!argument?.startsWith("--")) {
      throw new OperatorUsageError(
        `Unexpected argument: ${argument ?? "<missing>"}`
      );
    }
    const value = arguments_[index + 1];
    if (!value || value.startsWith("--")) {
      throw new OperatorUsageError(`Missing value for ${argument}.`);
    }
    if (values.has(argument)) {
      throw new OperatorUsageError(`Duplicate argument: ${argument}.`);
    }
    values.set(argument, value);
    index += 1;
  }

  const take = (name: string) => {
    const value = values.get(name);
    if (!value) throw new OperatorUsageError(`${name} is required.`);
    values.delete(name);
    return value;
  };
  const action = take("--action");
  if (action !== "create" && action !== "correct") {
    throw new OperatorUsageError("--action must be create or correct.");
  }

  const expectedRevisionValue = values.get("--expected-revision");
  values.delete("--expected-revision");
  if (action === "correct" && !expectedRevisionValue) {
    throw new OperatorUsageError(
      "--expected-revision is required for correct."
    );
  }
  if (action === "create" && expectedRevisionValue) {
    throw new OperatorUsageError(
      "--expected-revision is not allowed for create."
    );
  }

  const gpvValue = values.get("--gpv-cents");
  values.delete("--gpv-cents");
  const options: Options = {
    action,
    organizationId: take("--organization-id"),
    actorUserId: take("--actor-user-id"),
    completedMonth: take("--month"),
    monthlyRecurringRevenueCents: parseBigInt(
      take("--mrr-cents"),
      "--mrr-cents"
    ),
    midCount: parseInteger(take("--mid-count"), "--mid-count"),
    grossProcessingVolumeCents:
      gpvValue === undefined ? null : parseBigInt(gpvValue, "--gpv-cents"),
    expectedRevision:
      expectedRevisionValue === undefined
        ? null
        : parseInteger(expectedRevisionValue, "--expected-revision"),
    expectedProjectId: take("--expected-project-id"),
    expectedBranchId: take("--expected-branch-id"),
    expectedDatabaseName: take("--expected-database-name"),
    apply
  };

  if (values.size > 0) {
    throw new OperatorUsageError(
      `Unknown argument: ${values.keys().next().value}`
    );
  }
  if (options.expectedRevision === 0) {
    throw new OperatorUsageError("--expected-revision must be positive.");
  }

  return options;
}

function snapshotForOutput(snapshot: CompletedMonthEconomicSnapshot | null) {
  if (!snapshot) return null;

  return {
    id: snapshot.id,
    organizationId: snapshot.organizationId,
    completedMonth: snapshot.completedMonth,
    monthlyRecurringRevenueCents:
      snapshot.monthlyRecurringRevenueCents.toString(),
    midCount: snapshot.midCount,
    grossProcessingVolumeCents:
      snapshot.grossProcessingVolumeCents?.toString() ?? null,
    averageRevenuePerMidCents:
      snapshot.averageRevenuePerMidCents?.toString() ?? null,
    sourceKind: snapshot.sourceKind,
    revision: snapshot.revision,
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString()
  };
}

async function verifyTargetAndActor(
  options: Options
): Promise<{ actorAuthorized: boolean; currentMonth: string }> {
  const db = getDb();
  const rows = await db.execute<{
    projectId: string | null;
    branchId: string | null;
    databaseName: string;
    currentMonth: string;
    actorAuthorized: boolean;
  }>(sql`
    select
      current_setting('neon.project_id', true) as "projectId",
      current_setting('neon.branch_id', true) as "branchId",
      current_database() as "databaseName",
      date_trunc('month', current_date)::date::text as "currentMonth",
      exists (
        select 1
        from organization_memberships as membership
        where membership.organization_id = ${options.organizationId}
          and membership.user_id = ${options.actorUserId}
          and membership.status = 'active'
          and membership.role = 'admin'
      ) as "actorAuthorized"
  `);
  const [actual] = rows.rows;

  if (
    !actual ||
    actual.projectId !== options.expectedProjectId ||
    actual.branchId !== options.expectedBranchId ||
    actual.databaseName !== options.expectedDatabaseName
  ) {
    throw new OperatorUsageError(
      "Database target does not match all expected selectors."
    );
  }

  return {
    actorAuthorized: actual.actorAuthorized,
    currentMonth: actual.currentMonth
  };
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const db = getDb();
  const facts = {
    completedMonth: options.completedMonth,
    monthlyRecurringRevenueCents: options.monthlyRecurringRevenueCents,
    midCount: options.midCount,
    grossProcessingVolumeCents: options.grossProcessingVolumeCents,
    sourceKind: MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE
  };
  validateCompletedMonthEconomicSnapshotFacts(facts);
  const preflight = await verifyTargetAndActor(options);
  if (!preflight.actorAuthorized) {
    throw new OperatorUsageError(
      "Actor is not an active Admin in the specified organization."
    );
  }
  if (facts.completedMonth >= preflight.currentMonth) {
    throw new OperatorUsageError("The specified month is not completed.");
  }
  const before = await getCompletedMonthEconomicSnapshot(db, {
    organizationId: options.organizationId,
    completedMonth: options.completedMonth
  });

  console.log(
    JSON.stringify(
      {
        mode: options.apply ? "apply" : "dry-run",
        action: options.action,
        target: {
          projectId: options.expectedProjectId,
          branchId: options.expectedBranchId,
          databaseName: options.expectedDatabaseName
        },
        actor: {
          organizationId: options.organizationId,
          userId: options.actorUserId,
          activeAdmin: preflight.actorAuthorized
        },
        currentMonth: preflight.currentMonth,
        proposed: {
          ...facts,
          monthlyRecurringRevenueCents:
            facts.monthlyRecurringRevenueCents.toString(),
          grossProcessingVolumeCents:
            facts.grossProcessingVolumeCents?.toString() ?? null,
          averageRevenuePerMidCents:
            deriveAverageRevenuePerMidCents(
              facts.monthlyRecurringRevenueCents,
              facts.midCount
            )?.toString() ?? null,
          expectedRevision: options.expectedRevision
        },
        persistedBefore: snapshotForOutput(before)
      },
      null,
      2
    )
  );

  if (!options.apply) {
    console.log("Dry-run only; no database write was attempted.");
    return;
  }

  let mutationAttempted = false;
  try {
    mutationAttempted = true;
    const result =
      options.action === "create"
        ? await createCompletedMonthEconomicSnapshot(db, {
            actor: {
              organizationId: options.organizationId,
              userId: options.actorUserId
            },
            facts
          })
        : await correctCompletedMonthEconomicSnapshot(db, {
            actor: {
              organizationId: options.organizationId,
              userId: options.actorUserId
            },
            facts,
            expectedRevision: options.expectedRevision as number
          });

    const after = await getCompletedMonthEconomicSnapshot(db, {
      organizationId: options.organizationId,
      completedMonth: options.completedMonth
    });
    console.log(
      JSON.stringify(
        { mutationResult: result, persistedAfter: snapshotForOutput(after) },
        null,
        2
      )
    );
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    if (!mutationAttempted) throw error;

    try {
      const reconciled = await getCompletedMonthEconomicSnapshot(db, {
        organizationId: options.organizationId,
        completedMonth: options.completedMonth
      });
      console.error(
        JSON.stringify(
          {
            error: "ambiguous_mutation_outcome",
            persistedState: snapshotForOutput(reconciled),
            nextStep:
              "Reconcile this persisted state against the intended action. Do not retry automatically."
          },
          null,
          2
        )
      );
    } catch {
      console.error(
        JSON.stringify(
          {
            error: "ambiguous_mutation_outcome_unreconciled",
            nextStep:
              "Restore read access and reconcile persisted state before any retry."
          },
          null,
          2
        )
      );
    }
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof CompletedMonthEconomicSnapshotValidationError ||
    error instanceof OperatorUsageError
      ? error.message
      : "Operator preflight failed without attempting a database mutation.";
  console.error(message);
  console.error(USAGE);
  process.exitCode = 1;
});
