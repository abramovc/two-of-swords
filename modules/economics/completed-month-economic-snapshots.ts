import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";

export const MANUAL_COMPLETED_MONTH_SNAPSHOT_SOURCE = "manual_operator";

const POSTGRES_BIGINT_MAX = BigInt("9223372036854775807");
const POSTGRES_INTEGER_MAX = 2147483647;
const FIRST_OF_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const SOURCE_KIND_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CompletedMonthEconomicSnapshotDb = Pick<
  ReturnType<typeof getDb>,
  "execute"
>;

export type CompletedMonthEconomicSnapshotActor = {
  organizationId: string;
  userId: string;
};

export type CompletedMonthEconomicSnapshotFacts = {
  completedMonth: string;
  monthlyRecurringRevenueCents: bigint;
  midCount: number;
  grossProcessingVolumeCents: bigint | null;
  sourceKind: string;
};

export type CompletedMonthEconomicSnapshot =
  CompletedMonthEconomicSnapshotFacts & {
    id: string;
    organizationId: string;
    revision: number;
    createdAt: Date;
    updatedAt: Date;
    averageRevenuePerMidCents: bigint | null;
  };

export type DashboardCompletedMonthEconomicSnapshot = {
  organizationId: string;
  completedMonth: string;
  monthlyRecurringRevenueCents: bigint;
  midCount: number;
  grossProcessingVolumeCents: bigint | null;
  averageRevenuePerMidCents: bigint | null;
};

export type CompletedMonthEconomicSnapshotMutationResult =
  | { ok: true; outcome: "created"; revision: 1 }
  | { ok: true; outcome: "corrected" | "unchanged"; revision: number }
  | {
      ok: false;
      error:
        | "not_authorized"
        | "month_not_completed"
        | "already_exists"
        | "not_found";
    }
  | {
      ok: false;
      error: "revision_conflict";
      currentRevision: number;
    };

export class CompletedMonthEconomicSnapshotValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompletedMonthEconomicSnapshotValidationError";
  }
}

function assertUuid(value: string, label: string) {
  if (!UUID_PATTERN.test(value)) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      `${label} must be a UUID.`
    );
  }
}

function assertPostgresMoney(value: bigint, label: string) {
  if (value < BigInt(0) || value > POSTGRES_BIGINT_MAX) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      `${label} must be a non-negative PostgreSQL bigint.`
    );
  }
}

export function validateCompletedMonthEconomicSnapshotFacts(
  facts: CompletedMonthEconomicSnapshotFacts
) {
  if (!FIRST_OF_MONTH_PATTERN.test(facts.completedMonth)) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      "completedMonth must use YYYY-MM-01 first-of-month form."
    );
  }

  assertPostgresMoney(
    facts.monthlyRecurringRevenueCents,
    "monthlyRecurringRevenueCents"
  );

  if (
    !Number.isInteger(facts.midCount) ||
    facts.midCount < 0 ||
    facts.midCount > POSTGRES_INTEGER_MAX
  ) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      "midCount must be a non-negative PostgreSQL integer."
    );
  }

  if (facts.grossProcessingVolumeCents !== null) {
    assertPostgresMoney(
      facts.grossProcessingVolumeCents,
      "grossProcessingVolumeCents"
    );
  }

  if (!SOURCE_KIND_PATTERN.test(facts.sourceKind)) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      "sourceKind must be a lowercase machine identifier up to 64 characters."
    );
  }
}

/** Derives the display-ready nearest cent. Zero MIDs deliberately has no average. */
export function deriveAverageRevenuePerMidCents(
  monthlyRecurringRevenueCents: bigint,
  midCount: number
): bigint | null {
  if (midCount === 0) return null;

  const divisor = BigInt(midCount);
  return (monthlyRecurringRevenueCents + divisor / BigInt(2)) / divisor;
}

type SnapshotRow = {
  id: string;
  organizationId: string;
  completedMonth: string;
  monthlyRecurringRevenueCents: bigint | string;
  midCount: number;
  grossProcessingVolumeCents: bigint | string | null;
  sourceKind: string;
  revision: number;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type DashboardSnapshotRow = Pick<
  SnapshotRow,
  | "organizationId"
  | "completedMonth"
  | "monthlyRecurringRevenueCents"
  | "midCount"
  | "grossProcessingVolumeCents"
>;

function normalizeSnapshotRow(
  row: SnapshotRow
): CompletedMonthEconomicSnapshot {
  const monthlyRecurringRevenueCents = BigInt(
    row.monthlyRecurringRevenueCents
  );

  return {
    id: row.id,
    organizationId: row.organizationId,
    completedMonth: row.completedMonth,
    monthlyRecurringRevenueCents,
    midCount: row.midCount,
    grossProcessingVolumeCents:
      row.grossProcessingVolumeCents === null
        ? null
        : BigInt(row.grossProcessingVolumeCents),
    sourceKind: row.sourceKind,
    revision: row.revision,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    averageRevenuePerMidCents: deriveAverageRevenuePerMidCents(
      monthlyRecurringRevenueCents,
      row.midCount
    )
  };
}

function snapshotColumns() {
  return sql`
    snapshot.id as "id",
    snapshot.organization_id as "organizationId",
    snapshot.completed_month::text as "completedMonth",
    snapshot.monthly_recurring_revenue_cents as "monthlyRecurringRevenueCents",
    snapshot.mid_count as "midCount",
    snapshot.gross_processing_volume_cents as "grossProcessingVolumeCents",
    snapshot.source_kind as "sourceKind",
    snapshot.revision as "revision",
    snapshot.created_at as "createdAt",
    snapshot.updated_at as "updatedAt"
  `;
}

/** Organization-scoped read seam for the eventual Dashboard Chapter 01 consumer. */
export async function listDashboardCompletedMonthEconomicSnapshots(
  db: CompletedMonthEconomicSnapshotDb,
  organizationId: string
): Promise<DashboardCompletedMonthEconomicSnapshot[]> {
  assertUuid(organizationId, "organizationId");
  const rows = await db.execute<DashboardSnapshotRow>(sql`
    select
      snapshot.organization_id as "organizationId",
      snapshot.completed_month::text as "completedMonth",
      snapshot.monthly_recurring_revenue_cents as "monthlyRecurringRevenueCents",
      snapshot.mid_count as "midCount",
      snapshot.gross_processing_volume_cents as "grossProcessingVolumeCents"
    from completed_month_economic_snapshots as snapshot
    where snapshot.organization_id = ${organizationId}
    order by snapshot.completed_month desc
  `);

  return rows.rows.map((row) => {
    const monthlyRecurringRevenueCents = BigInt(
      row.monthlyRecurringRevenueCents
    );
    return {
      organizationId: row.organizationId,
      completedMonth: row.completedMonth,
      monthlyRecurringRevenueCents,
      midCount: row.midCount,
      grossProcessingVolumeCents:
        row.grossProcessingVolumeCents === null
          ? null
          : BigInt(row.grossProcessingVolumeCents),
      averageRevenuePerMidCents: deriveAverageRevenuePerMidCents(
        monthlyRecurringRevenueCents,
        row.midCount
      )
    };
  });
}

/** Full correction/reconciliation record. Do not use as a Dashboard projection. */
export async function getCompletedMonthEconomicSnapshot(
  db: CompletedMonthEconomicSnapshotDb,
  {
    organizationId,
    completedMonth
  }: {
    organizationId: string;
    completedMonth: string;
  }
): Promise<CompletedMonthEconomicSnapshot | null> {
  assertUuid(organizationId, "organizationId");
  if (!FIRST_OF_MONTH_PATTERN.test(completedMonth)) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      "completedMonth must use YYYY-MM-01 first-of-month form."
    );
  }

  const rows = await db.execute<SnapshotRow>(sql`
    select ${snapshotColumns()}
    from completed_month_economic_snapshots as snapshot
    where snapshot.organization_id = ${organizationId}
      and snapshot.completed_month = ${completedMonth}::date
    limit 1
  `);

  const [row] = rows.rows;
  return row ? normalizeSnapshotRow(row) : null;
}

export async function createCompletedMonthEconomicSnapshot(
  db: CompletedMonthEconomicSnapshotDb,
  {
    actor,
    facts
  }: {
    actor: CompletedMonthEconomicSnapshotActor;
    facts: CompletedMonthEconomicSnapshotFacts;
  }
): Promise<CompletedMonthEconomicSnapshotMutationResult> {
  assertUuid(actor.organizationId, "actor.organizationId");
  assertUuid(actor.userId, "actor.userId");
  validateCompletedMonthEconomicSnapshotFacts(facts);

  const rows = await db.execute<{
    authorized: boolean;
    completed: boolean;
    inserted: boolean;
  }>(sql`
    with actor_membership as materialized (
      select membership.user_id
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
        and membership.role = 'admin'
      for update
    ),
    valid_completed_month as materialized (
      select ${facts.completedMonth}::date as completed_month
      where ${facts.completedMonth}::date < date_trunc('month', current_date)::date
    ),
    inserted_snapshot as (
      insert into completed_month_economic_snapshots (
        organization_id,
        completed_month,
        monthly_recurring_revenue_cents,
        mid_count,
        gross_processing_volume_cents,
        source_kind
      )
      select
        ${actor.organizationId},
        valid_completed_month.completed_month,
        ${facts.monthlyRecurringRevenueCents},
        ${facts.midCount},
        ${facts.grossProcessingVolumeCents},
        ${facts.sourceKind}
      from actor_membership
      cross join valid_completed_month
      on conflict (organization_id, completed_month) do nothing
      returning id
    )
    select
      exists (select 1 from actor_membership) as "authorized",
      exists (select 1 from valid_completed_month) as "completed",
      exists (select 1 from inserted_snapshot) as "inserted"
  `);
  const [row] = rows.rows;

  if (!row?.authorized) return { ok: false, error: "not_authorized" };
  if (!row.completed) return { ok: false, error: "month_not_completed" };
  if (!row.inserted) return { ok: false, error: "already_exists" };
  return { ok: true, outcome: "created", revision: 1 };
}

export async function correctCompletedMonthEconomicSnapshot(
  db: CompletedMonthEconomicSnapshotDb,
  {
    actor,
    facts,
    expectedRevision
  }: {
    actor: CompletedMonthEconomicSnapshotActor;
    facts: CompletedMonthEconomicSnapshotFacts;
    expectedRevision: number;
  }
): Promise<CompletedMonthEconomicSnapshotMutationResult> {
  assertUuid(actor.organizationId, "actor.organizationId");
  assertUuid(actor.userId, "actor.userId");
  validateCompletedMonthEconomicSnapshotFacts(facts);

  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new CompletedMonthEconomicSnapshotValidationError(
      "expectedRevision must be a positive integer."
    );
  }

  const now = new Date();
  const rows = await db.execute<{
    authorized: boolean;
    completed: boolean;
    found: boolean;
    currentRevision: number | null;
    changed: boolean;
  }>(sql`
    with actor_membership as materialized (
      select membership.user_id
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
        and membership.role = 'admin'
      for update
    ),
    valid_completed_month as materialized (
      select ${facts.completedMonth}::date as completed_month
      where ${facts.completedMonth}::date < date_trunc('month', current_date)::date
    ),
    scoped_snapshot as materialized (
      select snapshot.id, snapshot.revision
      from completed_month_economic_snapshots as snapshot
      cross join actor_membership
      cross join valid_completed_month
      where snapshot.organization_id = ${actor.organizationId}
        and snapshot.completed_month = valid_completed_month.completed_month
      for update of snapshot
    ),
    eligible_snapshot as materialized (
      select scoped_snapshot.id
      from scoped_snapshot
      where scoped_snapshot.revision = ${expectedRevision}
    ),
    changed_snapshot as (
      update completed_month_economic_snapshots as snapshot
      set
        monthly_recurring_revenue_cents = ${facts.monthlyRecurringRevenueCents},
        mid_count = ${facts.midCount},
        gross_processing_volume_cents = ${facts.grossProcessingVolumeCents},
        source_kind = ${facts.sourceKind},
        revision = snapshot.revision + 1,
        updated_at = ${now}
      from eligible_snapshot
      where snapshot.id = eligible_snapshot.id
        and row(
          snapshot.monthly_recurring_revenue_cents,
          snapshot.mid_count,
          snapshot.gross_processing_volume_cents,
          snapshot.source_kind
        ) is distinct from row(
          ${facts.monthlyRecurringRevenueCents},
          ${facts.midCount},
          ${facts.grossProcessingVolumeCents},
          ${facts.sourceKind}
        )
      returning snapshot.revision
    )
    select
      exists (select 1 from actor_membership) as "authorized",
      exists (select 1 from valid_completed_month) as "completed",
      exists (select 1 from scoped_snapshot) as "found",
      (select revision from scoped_snapshot) as "currentRevision",
      exists (select 1 from changed_snapshot) as "changed"
  `);
  const [row] = rows.rows;

  if (!row?.authorized) return { ok: false, error: "not_authorized" };
  if (!row.completed) return { ok: false, error: "month_not_completed" };
  if (!row.found) return { ok: false, error: "not_found" };
  if (row.currentRevision !== expectedRevision) {
    return {
      ok: false,
      error: "revision_conflict",
      currentRevision: row.currentRevision as number
    };
  }
  if (!row.changed) {
    return { ok: true, outcome: "unchanged", revision: expectedRevision };
  }
  return {
    ok: true,
    outcome: "corrected",
    revision: expectedRevision + 1
  };
}
