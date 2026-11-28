import "server-only";
import { earningLineIncomplete } from "./completeness";
import {
  projectMonth,
  readMerchantCorrectionMonths,
  type MerchantCorrectionMonth,
} from "./merchant-correction-queries";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { BonusActor } from "@/modules/bonuses/contracts";
import { verifiedBonusUserSql } from "@/modules/bonuses/identity";
import { uuid } from "@/modules/merchants/accounts";
import { readFrozenPublishedRevision } from "./published-authority";
import type { ResidualResult } from "./results-contracts";
import type {
  PublicationRead,
  PublishedDashboard,
  PublishedCompanyMonth,
  PublishedEarningsMonth,
  PublishedLine,
} from "./published-contracts";
import { population, totalEarnings } from "./results-presentation";
import { decimalText, fromCents } from "./decimal";
import { overviewWindow } from "./overview-format";
import { standardOverviewMonth } from "./overview-projection";
import { previousCalendarMonth, projectStandardMonth } from "./standard-month";
import { validMonth } from "./intake-contracts";

class Denied extends Error {}
/** Authenticated self only. Both comparison slots share the publication/identity snapshot. */
export async function readMyPublishedMonth(
  db: Database,
  actor: BonusActor,
  month: string,
) {
  if (!validMonth(month))
    return { ok: false as const, error: "denied" as const };
  return snapshot(db, actor, async ({ payeeId }) => {
    const previous = previousCalendarMonth(month);
    const pointers = (
      await db.query<{ month: string; id: string }>(
        `select reporting_month::text as month,published_revision_id as id from residual_months
       where organization_id=$1 and reporting_month=any($2::date[]) and published_revision_id is not null`,
        [actor.organizationId, [month, previous]],
      )
    ).rows;
    const visible = await visibleMerchantIds(db, actor);
    const read = async (id: string) => {
      const pointer = pointers.find((p) => p.month === id);
      const result = pointer
        ? await readFrozenPublishedRevision(
            db,
            actor.organizationId,
            pointer.id,
          )
        : null;
      if (pointer && (!result || result.month !== id))
        throw new Error("Published authority unavailable");
      return projectStandardMonth(id, result, payeeId, visible);
    };
    return { month: await read(month), previous: await read(previous) };
  });
}
/** Row locks keep identity/role/link revocation from racing the returned projection.
 * Repeatable Read keeps pointers, packages and historical precedence coherent. */
async function snapshot<T>(
  db: Database,
  actor: BonusActor,
  run: (scope: { admin: boolean; payeeId: string | null }) => Promise<T>,
): Promise<PublicationRead<T>> {
  try {
    await db.query("begin isolation level repeatable read");
    const member = (
      await db.query<{ role: string }>(
        `select m.role from users u join organization_memberships m on m.user_id=u.id
      where m.organization_id=$1 and m.user_id=$2 and u.clerk_user_id=$3 and ${verifiedBonusUserSql} for share of m,u`,
        [actor.organizationId, actor.userId, actor.clerkUserId],
      )
    ).rows[0];
    if (!member) throw new Denied();
    const payee = (
      await db.query<{ id: string }>(
        `select id from earnings_payees where organization_id=$1 and user_id=$2 and user_link_evidence is not null for share`,
        [actor.organizationId, actor.userId],
      )
    ).rows[0];
    const value = await run({
      admin: member.role === "admin",
      payeeId: payee?.id ?? null,
    });
    await db.query("commit");
    return { ok: true, value };
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    return {
      ok: false,
      error: error instanceof Denied ? "denied" : "unavailable",
    };
  }
}
async function published(db: Database, org: string) {
  const pointers = (
    await db.query<{ id: string }>(
      `select published_revision_id as id from residual_months where organization_id=$1 and published_revision_id is not null order by reporting_month desc`,
      [org],
    )
  ).rows;
  const results: ResidualResult[] = [];
  for (const p of pointers) {
    const result = await readFrozenPublishedRevision(db, org, p.id);
    if (!result) throw new Error("Published authority unavailable");
    results.push(result);
  }
  return results;
}
export async function visibleMerchantIds(db: Database, actor: Pick<BonusActor, "organizationId" | "userId">) {
  return new Set(
    (
      await db.query<{ id: string }>(
        `select merchant.id from merchants merchant join organization_memberships m on m.organization_id=merchant.organization_id and m.user_id=$2 and m.status='active'
    where merchant.organization_id=$1 and (m.role='admin' or merchant.owner_user_id=$2 or merchant.assignee_user_id=$2 or exists(select 1 from applications a where a.organization_id=merchant.organization_id and a.merchant_id=merchant.id and a.archived_at is null and (a.owner_user_id=$2 or a.assignee_user_id=$2)))`,
        [actor.organizationId, actor.userId],
      )
    ).rows.map((r) => r.id),
  );
}
/** Projection only: recipient cents are read, never summed from account displays. */
export function projectPublishedEarnings(
  r: ResidualResult,
  payeeId: string,
  visible: Set<string>,
): PublishedEarningsMonth | null {
  const p = r.recipients.find((p) => p.payeeId === payeeId);
  if (!p) return null;
  const merchant = (id: string) =>
    r.merchants.find((m) => m.id === id)?.name ?? "Merchant unavailable";
  const lines: PublishedLine[] = p.detail.lines.map((l, i) => {
    const source = r.evidence.find((e) => e.id === l.contributionId);
    const contribution = r.summary.contributions.find(
      (c) => c.id === l.contributionId,
    );
    return {
      key: `${payeeId}:${i}`,
      merchantId: l.merchantId,
      merchant: merchant(l.merchantId),
      canOpenMerchant: visible.has(l.merchantId),
      account: source
        ? `${source.provider} ${source.accountKind}`
        : l.contributionId
          ? "Account unavailable"
          : "Monthly amount",
      identifier: source?.identifier ?? l.identifier,
      revenue: contribution?.included ? contribution.amount : null,
      rate: l.rate,
      basis: l.basis,
      amount: l.amount,
      excluded: !!l.excluded,
      incomplete: earningLineIncomplete(r, l),
      kind: l.contributionId ? "account" : "fixed",
    };
  });
  for (const a of p.detail.adjustments)
    lines.push({
      key: a.id,
      merchantId: a.merchant_id,
      merchant: merchant(a.merchant_id),
      canOpenMerchant: visible.has(a.merchant_id),
      account: "Earnings adjustment",
      identifier: null,
      revenue: null,
      rate: null,
      basis: "This month only",
      amount: decimalText(fromCents(a.cents)),
      excluded: false,
      incomplete: false,
      kind: "adjustment",
    });
  return {
    month: r.month,
    revisionId: r.revisionId,
    revision: r.revision,
    cents: p.roundedCents,
    availability: p.availability,
    unknownCount: p.detail.unknownCount,
    excludedCount: p.detail.excludedCount,
    lines,
    earningsIncomplete: lines.some((l) => l.incomplete),
    corrections: r.history
      .filter(
        (h) =>
          h.operation === "stageMerchantCorrection" &&
          h.input.payeeId === payeeId &&
          typeof h.input.merchantId === "string",
      )
      .map((h) => ({
        id: h.id,
        merchantId: String(h.input.merchantId),
        before: typeof h.result.before === "string" ? h.result.before : null,
        after: typeof h.result.after === "string" ? h.result.after : null,
        reason: h.reason,
      })),
  };
}
export function projectPublishedCompany(
  r: ResidualResult,
): PublishedCompanyMonth {
  // Exactly the package population: selected evidence including exclusions.
  const count = population(r);
  return {
    month: r.month,
    revisionId: r.revisionId,
    revision: r.revision,
    revenue: r.summary.knownRevenueCount ? r.summary.knownRevenue : null,
    earningsCents:
      totalEarnings(r) === null ? null : r.summary.knownEarningsCents,
    businesses: count.merchants,
    mids: count.mids,
    gateways: count.gateways,
    partial: r.readiness.partial,
    unknownCount: r.summary.unknownRevenueCount,
    excludedSourceCount: r.sources.filter((s) => s.disposition === "excluded")
      .length,
    excludedCount: r.summary.contributions.filter(
      (c) => !c.included || c.allocationExcluded,
    ).length,
  };
}
export async function readPublishedPartner(
  db: Database,
  actor: BonusActor,
  id: string,
): Promise<PublicationRead<PublishedEarningsMonth[]>> {
  if (!uuid(id)) return { ok: false, error: "denied" };
  return snapshot(db, actor, async ({ admin, payeeId }) => {
    if (!admin && payeeId !== id) throw new Denied();
    if (
      !(
        await db.query(
          `select 1 from earnings_payees where id=$1 and organization_id=$2 for share`,
          [id, actor.organizationId],
        )
      ).rows.length
    )
      throw new Denied();
    const visible = await visibleMerchantIds(db, actor);
    return (await published(db, actor.organizationId)).flatMap((r) => {
      const m = projectPublishedEarnings(r, id, visible);
      return m ? [m] : [];
    });
  });
}
export async function readPublishedDashboard(
  db: Database,
  actor: BonusActor,
): Promise<PublicationRead<PublishedDashboard>> {
  return snapshot(db, actor, async ({ admin, payeeId }) => {
    const results =
      admin || payeeId ? await published(db, actor.organizationId) : [];
    const org = actor.organizationId;
    const manualCompany = admin
      ? (
          await db.query<PublishedDashboard["manualCompany"][number]>(
            `select s.completed_month::text as "completedMonth",s.monthly_recurring_revenue_cents::text as "monthlyRecurringRevenueCents",s.mid_count as "midCount",case when s.mid_count=0 then null else round(s.monthly_recurring_revenue_cents::numeric/s.mid_count)::text end as "averageRevenuePerMidCents" from completed_month_economic_snapshots s
      where s.organization_id=$1 and s.completed_month<date_trunc('month',current_date)::date and not exists(select 1 from residual_history_supersessions h join residual_months m on m.id=h.month_id and m.organization_id=h.organization_id where h.organization_id=s.organization_id and m.reporting_month=s.completed_month and h.user_id is null) order by s.completed_month desc limit 6`,
            [org],
          )
        ).rows
      : [];
    const manualEarnings = !admin
      ? (
          await db.query<PublishedDashboard["manualEarnings"][number]>(
            `select s.completed_month::text as "completedMonth",s.total_earnings_cents::text as "totalEarningsCents",s.mid_count as "midCount" from user_monthly_earnings_snapshots s
      where s.organization_id=$1 and s.user_id=$2 and s.completed_month<date_trunc('month',current_date)::date and not exists(select 1 from residual_history_supersessions h join residual_months m on m.id=h.month_id and m.organization_id=h.organization_id where h.organization_id=s.organization_id and m.reporting_month=s.completed_month and h.user_id=s.user_id) order by s.completed_month desc limit 6`,
            [org, actor.userId],
          )
        ).rows
      : [];
    const own =
      !admin && payeeId && results[0]
        ? projectPublishedEarnings(results[0], payeeId, new Set())
        : null;
    const residualHistory =
      !admin && payeeId
        ? results
            .flatMap((r) => {
              // An unsuperseded mixed historical total wins that month's history slot.
              if (manualEarnings.some((m) => m.completedMonth === r.month))
                return [];
              const p = r.recipients.find((p) => p.payeeId === payeeId);
              return p
                ? [
                    {
                      month: r.month,
                      revisionId: r.revisionId,
                      revision: r.revision,
                      cents: p.roundedCents,
                      availability: p.availability,
                    },
                  ]
                : [];
            })
            .slice(0, 6)
        : [];
    return {
      residualHistory,
      latestMonth: results[0]?.month ?? null,
      company: admin ? results.map(projectPublishedCompany) : [],
      hasResidualEntitlement: !admin && !!payeeId,
      residual: own
        ? {
            month: own.month,
            revisionId: own.revisionId,
            revision: own.revision,
            cents: own.cents,
            availability: own.availability,
          }
        : null,
      manualCompany,
      manualEarnings,
    };
  });
}

/** Earnings never grant Merchant access; repeat the canonical visibility predicate. */
export async function readPublishedMerchant(
  db: Database,
  actor: BonusActor,
  id: string,
): Promise<PublicationRead<MerchantCorrectionMonth[]>> {
  if (!uuid(id)) return { ok: false, error: "denied" };
  return snapshot(db, actor, async ({ admin, payeeId }) => {
    if (!(await visibleMerchantIds(db, actor)).has(id)) throw new Denied();
    if (admin) {
      await published(db, actor.organizationId); // Fail unavailable before any legacy reconstruction fallback.
      return (await readMerchantCorrectionMonths(db, actor, id, true)) ?? [];
    }
    if (!payeeId) return [];
    return (await published(db, actor.organizationId)).flatMap((r) => {
      const own = r.recipients.filter((p) => p.payeeId === payeeId);
      const lineIds = new Set(
        own.flatMap((p) =>
          p.detail.lines
            .filter((l) => l.merchantId === id)
            .map((l) => l.contributionId),
        ),
      );
      const adjustments = r.inputs.adjustments.filter(
        (a) => a.payee_id === payeeId && a.merchant_id === id,
      );
      if (!lineIds.size && !adjustments.length) return [];
      // Project on the server before serialization. No hidden raw company data in props.
      const scoped: ResidualResult = {
        ...r,
        recipients: own,
        evidence: r.evidence.filter((e) => lineIds.has(e.id)),
        sources: [],
        partners: r.partners.filter((p) => p.id === payeeId),
        inputs: { ...r.inputs, adjustments },
        history: r.history.filter((h) => h.input.payeeId === payeeId),
      };
      return [
        {
          ...projectMonth(scoped, id),
          revenue: null,
          self: true,
          editing: null,
          stagedRevision: null,
        },
      ];
    });
  });
}

/** No subject parameter: authenticated self only, including the existing direct route. */
export async function readMyPublishedEarnings(db: Database, actor: BonusActor) {
  return snapshot(db, actor, async ({ payeeId }) => {
    if (!payeeId)
      return { partnerId: "self", months: [] as PublishedEarningsMonth[] };
    const visible = await visibleMerchantIds(db, actor);
    return {
      partnerId: payeeId,
      months: (await published(db, actor.organizationId)).flatMap((r) => {
        const month = projectPublishedEarnings(r, payeeId, visible);
        return month ? [month] : [];
      }),
    };
  });
}

/** Self-only overview: resolve verified payee once, then project frozen packages before serialization. */
export async function readMyResidualOverview(db: Database, actor: BonusActor) {
  return snapshot(db, actor, async ({ payeeId }) => {
    const clock = (
      await db.query<{ month: string }>(
        `select to_char(current_timestamp at time zone 'America/Phoenix','YYYY-MM') as month`,
      )
    ).rows[0].month;
    const window = overviewWindow(clock);
    const pointers = payeeId
      ? (
          await db.query<{ month: string; id: string }>(
            `select reporting_month::text as month,published_revision_id as id from residual_months
       where organization_id=$1 and reporting_month >= $2::date and reporting_month <= $3::date and published_revision_id is not null`,
            [actor.organizationId, window[0], window[5]],
          )
        ).rows
      : [];
    const months = [];
    for (const id of window) {
      const pointer = pointers.find((p) => p.month === id);
      const result = pointer
        ? await readFrozenPublishedRevision(
            db,
            actor.organizationId,
            pointer.id,
          )
        : null;
      if (pointer && !result)
        throw new Error("Published authority unavailable");
      months.push(standardOverviewMonth(id, result, payeeId));
    }
    return months;
  });
}
