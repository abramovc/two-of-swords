import "server-only";

import { sql } from "drizzle-orm";
import type { getDb } from "@/db/client";

export const MANUAL_EARNINGS_SOURCE = "manual_operator";
export type EarningsDb = Pick<ReturnType<typeof getDb>, "execute">;
export type EarningsSubject = { organizationId: string; userId: string };
export type EarningsFacts = {
  completedMonth: string;
  totalEarningsCents: bigint;
  midCount: number;
};
export type DashboardEarningsMonth = EarningsFacts;
export type EarningsSnapshot = EarningsFacts & EarningsSubject & {
  id: string;
  sourceKind: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
};
type SnapshotRow = Omit<EarningsSnapshot, "totalEarningsCents" | "createdAt" | "updatedAt"> & {
  totalEarningsCents: string | bigint;
  createdAt: string | Date;
  updatedAt: string | Date;
};
type MutationResult =
  | { ok: true; outcome: "created" | "corrected" | "unchanged"; revision: number }
  | { ok: false; error: "not_authorized" | "subject_not_found" | "month_not_completed" | "already_exists" | "not_found" }
  | { ok: false; error: "revision_conflict"; currentRevision: number };

export class EarningsValidationError extends Error {}
const MONTH = /^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/;

export function validateEarningsSubject(subject: EarningsSubject) {
  for (const value of [subject.organizationId, subject.userId]) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
      throw new EarningsValidationError("Organization and user must be local UUIDs.");
    }
  }
}

function validateMonth(month: string) {
  if (!MONTH.test(month)) throw new EarningsValidationError("Month must use YYYY-MM-01 form.");
}

export function validateEarningsFacts(facts: EarningsFacts) {
  validateMonth(facts.completedMonth);
  if (typeof facts.totalEarningsCents !== "bigint" || facts.totalEarningsCents < BigInt(0) || facts.totalEarningsCents > BigInt("9223372036854775807")) {
    throw new EarningsValidationError("Earnings must be nonnegative PostgreSQL bigint cents.");
  }
  if (!Number.isInteger(facts.midCount) || facts.midCount < 0 || facts.midCount > 2147483647) {
    throw new EarningsValidationError("MIDs must be a nonnegative PostgreSQL integer.");
  }
}

/** Server-only self-scope: callers supply identity from authenticated app context. */
export async function listDashboardUserMonthlyEarnings(
  db: EarningsDb, subject: EarningsSubject
): Promise<DashboardEarningsMonth[]> {
  validateEarningsSubject(subject);
  const result = await db.execute<{
    completedMonth: string; totalEarningsCents: string; midCount: number;
  }>(sql`
    select completed_month::text as "completedMonth",
      total_earnings_cents as "totalEarningsCents", mid_count as "midCount"
    from user_monthly_earnings_snapshots
    where organization_id = ${subject.organizationId} and user_id = ${subject.userId}
      and completed_month < date_trunc('month', current_date)::date
    order by completed_month desc limit 6
  `);
  return result.rows.map((row) => ({
    completedMonth: row.completedMonth,
    totalEarningsCents: BigInt(row.totalEarningsCents),
    midCount: row.midCount
  }));
}

/** Operator reconciliation only; never expose provenance/revision in Dashboard props. */
export async function getUserMonthlyEarningsSnapshot(
  db: EarningsDb, subject: EarningsSubject, completedMonth: string
): Promise<EarningsSnapshot | null> {
  validateEarningsSubject(subject);
  validateMonth(completedMonth);
  const result = await db.execute<SnapshotRow>(sql`
    select id, organization_id as "organizationId", user_id as "userId",
      completed_month::text as "completedMonth", total_earnings_cents as "totalEarningsCents",
      mid_count as "midCount", source_kind as "sourceKind", revision,
      created_at as "createdAt", updated_at as "updatedAt"
    from user_monthly_earnings_snapshots
    where organization_id = ${subject.organizationId} and user_id = ${subject.userId}
      and completed_month = ${completedMonth}::date
  `);
  const row = result.rows[0];
  return row ? { ...row, totalEarningsCents: BigInt(row.totalEarningsCents),
    createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt) } : null;
}

type WriteInput = { actor: EarningsSubject; subjectUserId: string; facts: EarningsFacts };

function validateWrite({ actor, subjectUserId, facts }: WriteInput) {
  validateEarningsSubject(actor);
  validateEarningsSubject({ organizationId: actor.organizationId, userId: subjectUserId });
  validateEarningsFacts(facts);
}

// Both mutations use the same authority locks and completed-period boundary.
function writeAuthority({ actor, subjectUserId, facts }: WriteInput) {
  return sql`
    actor_membership as materialized (
      select user_id from organization_memberships
      where organization_id = ${actor.organizationId} and user_id = ${actor.userId}
        and status = 'active' and role = 'admin'
      for update
    ),
    subject_membership as materialized (
      select user_id from organization_memberships
      where organization_id = ${actor.organizationId} and user_id = ${subjectUserId}
        and exists (select 1 from actor_membership)
      for key share
    ),
    completed_period as materialized (
      select ${facts.completedMonth}::date as month
      where ${facts.completedMonth}::date < date_trunc('month', current_date)::date
    )
  `;
}

type AuthorityResult = { authorized: boolean; subjectExists: boolean; completed: boolean };
function authorityError(row: AuthorityResult | undefined): MutationResult | null {
  if (!row?.authorized) return { ok: false, error: "not_authorized" };
  if (!row.subjectExists) return { ok: false, error: "subject_not_found" };
  if (!row.completed) return { ok: false, error: "month_not_completed" };
  return null;
}

export async function createUserMonthlyEarningsSnapshot(
  db: EarningsDb, input: WriteInput
): Promise<MutationResult> {
  validateWrite(input);
  const { actor, facts } = input;
  const result = await db.execute<AuthorityResult & { inserted: boolean }>(sql`
    with ${writeAuthority(input)}, inserted as (
      insert into user_monthly_earnings_snapshots
        (organization_id, user_id, completed_month, total_earnings_cents, mid_count, source_kind)
      select ${actor.organizationId}, subject_membership.user_id, completed_period.month,
        ${facts.totalEarningsCents}, ${facts.midCount}, ${MANUAL_EARNINGS_SOURCE}
      from subject_membership cross join completed_period
      on conflict (organization_id, user_id, completed_month) do nothing returning id
    )
    select exists (select 1 from actor_membership) as "authorized",
      exists (select 1 from subject_membership) as "subjectExists",
      exists (select 1 from completed_period) as "completed",
      exists (select 1 from inserted) as "inserted"
  `);
  const row = result.rows[0];
  const error = authorityError(row);
  if (error) return error;
  return row.inserted ? { ok: true, outcome: "created", revision: 1 }
    : { ok: false, error: "already_exists" };
}

export async function correctUserMonthlyEarningsSnapshot(
  db: EarningsDb, input: WriteInput & { expectedRevision: number }
): Promise<MutationResult> {
  validateWrite(input);
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1 || input.expectedRevision >= 2147483647) {
    throw new EarningsValidationError("Expected revision must be a positive, incrementable PostgreSQL integer.");
  }
  const { actor, subjectUserId, facts, expectedRevision } = input;
  const result = await db.execute<AuthorityResult & {
    found: boolean; currentRevision: number; changed: boolean;
  }>(sql`
    with ${writeAuthority(input)}, scoped as materialized (
      select snapshot.id, snapshot.revision from user_monthly_earnings_snapshots snapshot
      cross join subject_membership cross join completed_period
      where snapshot.organization_id = ${actor.organizationId} and snapshot.user_id = ${subjectUserId}
        and snapshot.completed_month = completed_period.month
      for update of snapshot
    ), changed as (
      update user_monthly_earnings_snapshots snapshot
      set total_earnings_cents = ${facts.totalEarningsCents}, mid_count = ${facts.midCount},
        source_kind = ${MANUAL_EARNINGS_SOURCE}, revision = snapshot.revision + 1, updated_at = now()
      from scoped
      where snapshot.id = scoped.id and scoped.revision = ${expectedRevision}
        and row(snapshot.total_earnings_cents, snapshot.mid_count, snapshot.source_kind)
          is distinct from row(${facts.totalEarningsCents}::bigint, ${facts.midCount}::integer, ${MANUAL_EARNINGS_SOURCE}::text)
      returning snapshot.revision
    )
    select exists (select 1 from actor_membership) as "authorized",
      exists (select 1 from subject_membership) as "subjectExists",
      exists (select 1 from completed_period) as "completed",
      exists (select 1 from scoped) as "found",
      (select revision from scoped) as "currentRevision",
      exists (select 1 from changed) as "changed"
  `);
  const row = result.rows[0];
  const error = authorityError(row);
  if (error) return error;
  if (!row.found) return { ok: false, error: "not_found" };
  if (row.currentRevision !== expectedRevision) return { ok: false, error: "revision_conflict", currentRevision: row.currentRevision };
  return { ok: true, outcome: row.changed ? "corrected" : "unchanged", revision: expectedRevision + (row.changed ? 1 : 0) };
}
