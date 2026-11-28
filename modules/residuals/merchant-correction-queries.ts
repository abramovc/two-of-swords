import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import type { ResidualResult } from "./results-contracts";
import { readMonthResults } from "./results-queries";
import { earningsFor, revenueFor, usd } from "./results-presentation";
import { asPercent, decimalText, fromCents } from "./decimal";

export type MerchantCorrectionMonth = ReturnType<typeof projectMonth> & {
  self?: boolean;
  editing: null | {
    revisionId: string;
    expectedGeneration: number;
    calculationRequestId: string | null;
    dependencyDigest: string;
    current: boolean;
    recipients: {
      id: string;
      name: string;
      current: string | null;
      partial: boolean;
    }[];
  };
  stagedRevision: number | null;
};
export function projectMonth(r: ResidualResult, merchantId: string) {
  const evidence = r.evidence.filter((l) => l.merchantId === merchantId);
  const revenue = revenueFor(r, evidence),
    earnings = earningsFor(r, evidence, merchantId);
  const seen = new Set<string>();
  const lines = r.recipients.flatMap((p) =>
    p.detail.lines
      .filter((l) => l.merchantId === merchantId)
      .map((l, i) => {
        const source = evidence.find((e) => e.id === l.contributionId);
        const contribution = r.summary.contributions.find(
          (c) => c.id === l.contributionId,
        );
        const repeated = !!l.contributionId && seen.has(l.contributionId);
        if (l.contributionId) seen.add(l.contributionId);
        return {
          id: `${p.payeeId}:${l.scheduleId}:${l.contributionId ?? i}`,
          title: source
            ? `${source.provider} ${source.accountKind}`
            : "Monthly amount",
          identifier: source?.identifier ?? null,
          note: l.contributionId ? null : "Once per business",
          revenue: contribution?.included ? contribution.amount : null,
          repeated,
          partner: p.name,
          rate:
            l.rate === null
              ? l.contributionId
                ? "Not available"
                : "Fixed"
              : `${asPercent(l.rate)}%`,
          earnings: l.amount,
          excluded: !!l.excluded,
        };
      }),
  );
  for (const a of r.inputs.adjustments.filter(
    (a) => a.merchant_id === merchantId,
  ))
    lines.push({
      id: a.id,
      title: "Earnings adjustment",
      identifier: null,
      note: "This month only",
      revenue: null,
      repeated: false,
      partner: r.partners.find((p) => p.id === a.payee_id)?.name ?? "Partner",
      rate: "—",
      earnings: decimalText(fromCents(a.cents)),
      excluded: false,
    });
  const history = r.history
    .filter(
      (h) =>
        h.input.merchantId === merchantId || h.result.merchantId === merchantId,
    )
    .map((h) => ({
      id: h.id,
      actor: h.actor,
      at: h.at,
      reason: h.reason,
      text:
        h.operation === "adjustment" ||
        h.operation === "stageMerchantCorrection"
          ? `${r.partners.find((p) => p.id === h.input.payeeId)?.name ?? "Partner"}: ${h.operation === "stageMerchantCorrection" ? `${usd(typeof h.result.before === "string" ? h.result.before : null)} → ${usd(typeof h.result.after === "string" ? h.result.after : null)} · ` : ""}${usd(decimalText(fromCents(String(h.input.cents))))} additive earnings adjustment · this month only`
          : h.operation === "saveDraftAllocation"
            ? "Reporting-month allocation changed"
            : "Monthly resolution",
    }));
  const ids = new Set(evidence.map((l) => l.sourceId));
  return {
    revisionId: r.revisionId,
    month: r.month,
    revision: r.revision,
    status: r.status,
    current: r.current,
    revenue: revenue.value,
    earnings: earnings.value,
    partial: revenue.partial || earnings.partial,
    revenueIncomplete: revenue.partial,
    earningsIncomplete: earnings.partial,
    lines,
    history,
    sources: r.sources
      .filter((s) => ids.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.filename ?? `${s.provider} · ${s.reportScope}`,
        disposition: s.disposition,
        reason: s.reason,
      })),
  };
}
/** Admin-only correction entry. Published rows use the frozen approved result;
 * pending edits have a separate explicit revision note and month destination. */
export async function readMerchantCorrectionMonths(
  db: Database,
  actor: ResidualActor,
  merchantId: string,
  withinTransaction = false,
): Promise<MerchantCorrectionMonth[] | null> {
  if (
    !(
      await db.query(
        `select 1 from merchants m join organization_memberships a on a.organization_id=m.organization_id where m.id=$1 and m.organization_id=$2 and a.user_id=$3 and a.role='admin' and a.status='active'`,
        [merchantId, actor.organizationId, actor.userId],
      )
    ).rows.length
  )
    return null;
  const months = (
    await db.query<{ month: string }>(
      `select distinct m.reporting_month::text as month from residual_months m join residual_revisions r on r.month_id=m.id where m.organization_id=$1 and (r.status='draft' or r.id=m.published_revision_id) and (
    exists(select 1 from residual_contributions c where c.revision_id=r.id and c.merchant_id=$2) or
    exists(select 1 from residual_adjustments a where a.revision_id=r.id and a.merchant_id=$2) or
    exists(select 1 from residual_recipient_results p cross join lateral jsonb_array_elements(p.detail->'lines') l where p.revision_id=r.id and l->>'merchantId'=$2::text)) order by month desc`,
      [actor.organizationId, merchantId],
    )
  ).rows;
  const output: MerchantCorrectionMonth[] = [];
  for (const { month } of months) {
    const results = await readMonthResults(db, actor, month, withinTransaction);
    const editing = results?.draft ?? results?.published,
      display = results?.published ?? results?.draft;
    if (!editing || !display) continue;
    const evidence = editing.evidence.filter(
      (l) => l.merchantId === merchantId,
    );
    const ids = new Set([
      ...editing.inputs.scopes
        .filter((s) => s.merchant_id === merchantId)
        .map((s) => s.payee_id),
      ...editing.recipients
        .filter((p) => p.detail.lines.some((l) => l.merchantId === merchantId))
        .map((p) => p.payeeId),
    ]);
    const pending = results?.draft?.history.some(
      (h) =>
        h.input.merchantId === merchantId || h.result.merchantId === merchantId,
    );
    output.push({
      ...projectMonth(display, merchantId),
      stagedRevision: pending ? results!.draft!.revision : null,
      editing: {
        revisionId: editing.revisionId,
        expectedGeneration: editing.generation,
        calculationRequestId: editing.calculationRequestId,
        dependencyDigest: editing.dependencyDigest,
        current: editing.current,
        recipients: editing.partners
          .filter((p) => ids.has(p.id))
          .map((p) => {
            const a = earningsFor(editing, evidence, merchantId, p.id);
            return {
              id: p.id,
              name: p.name,
              current: a.value,
              partial: a.partial || !editing.current,
            };
          }),
      },
    });
  }
  return output;
}
