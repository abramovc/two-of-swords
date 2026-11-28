import type { ResidualResult, ResultEvidence } from "./results-contracts";
import type {
  AdminCompleteness,
  AdminOverviewMonth,
  MetricCompleteness,
  OverviewTotals,
  StandardOverviewMonth,
} from "./overview-contracts";
import {
  accountKey,
  difference,
  population,
  sum,
  totalEarnings,
  isMonthlySourceCoverageIssue,
  monthlySourceCoverageMerchants,
} from "./results-presentation";
import { decimal, decimalText, fromCents } from "./decimal";
import { CATALOG } from "./intake-contracts";
import type { OverviewSource } from "./overview-contracts";
import { revenuePerMerchant } from "./overview-format";

import { settledDuplicate, revenueIncomplete, earningLineIncomplete, settledScope } from "./completeness";
const qualification = (reasons: string[], partial = reasons.length > 0): MetricCompleteness =>
  ({ partial, reasons: [...new Set(reasons)] });
const combine = (...values: MetricCompleteness[]) => qualification(
  values.flatMap((v) => v.reasons), values.some((v) => v.partial),
);
const counted = (n: number, one: string, many: string) => n ? [`${n} ${n === 1 ? one : many}`] : [];

/** Display qualifications from actual dependencies, never the month-wide readiness flag. */
export function adminCompleteness(
  r: ResidualResult,
  evidence: ResultEvidence[] = r.evidence,
  sources = r.sources.filter((s) => s.role === "revenue"),
  includeMonthly = true,
): AdminCompleteness {
  const ids = new Set(evidence.map((e) => e.id));
  const cs = r.summary.contributions.filter((c) => ids.has(c.id));
  const byId = new Map(cs.map((c) => [c.id, c]));
  const missingFiles = sources.filter((s) => s.disposition !== "ready" && s.disposition !== "excluded");
  const coverage = qualification(counted(missingFiles.length, "expected file needs attention", "expected files need attention"));
  const monthlyCoverage = qualification(counted(
    includeMonthly ? monthlySourceCoverageMerchants(r).length : 0,
    "Merchant needs source revenue coverage review", "Merchants need source revenue coverage review",
  ));
  const missing = cs.filter((c) => c.included && c.amount === null).length;
  const excluded = cs.filter((c) => !c.included && !settledDuplicate(c) && !c.sourceTreatment?.pending);
  const excludedUnknown = excluded.filter((c) => c.amount === null).length;
  const pendingSources = new Set(cs.filter((c) => c.sourceTreatment?.pending).map((c) => c.id));
  const revenue = combine(coverage, monthlyCoverage, qualification([
    ...counted(missing, "amount missing", "amounts missing"),
    ...counted(excludedUnknown, "excluded amount remains unknown", "excluded amounts remain unknown"),
    ...counted(pendingSources.size, "source contribution needs review", "source contributions need review"),
  ]));
  // A recorded known exclusion qualifies scope; it does not establish missing money.
  revenue.reasons.push(...counted(excluded.length - excludedUnknown, "recorded revenue exclusion", "recorded revenue exclusions"));
  const payoutLines = r.recipients.flatMap((p) => p.detail.lines).filter((l) =>
    l.contributionId ? ids.has(l.contributionId) && !settledDuplicate(byId.get(l.contributionId)!) : includeMonthly,
  );
  const payoutGaps = new Set<string>(), payoutExclusions = new Set<string>(), setupGaps = new Set<string>();
  for (const l of payoutLines) {
    const key = l.contributionId ?? `monthly:${l.merchantId}`;
    if (l.excluded) payoutExclusions.add(key);
    if (earningLineIncomplete(r, l)) payoutGaps.add(key);
  }
  for (const c of cs) if (c.allocationExcluded) {
    payoutExclusions.add(c.id);
    if (c.amount === null && !c.noResidual) payoutGaps.add(c.id);
  }
  for (const issue of r.summary.issues) {
    if (!(issue.contributionId ? ids.has(issue.contributionId) : includeMonthly)) continue;
    if (isMonthlySourceCoverageIssue(issue)) continue;
    const contribution = issue.contributionId ? byId.get(issue.contributionId) : undefined;
    if (settledScope(r, contribution)) continue;
    const key = issue.contributionId ?? "monthly:issue";
    if (issue.reason === "Source amount is unknown") payoutGaps.add(key);
    else if (!pendingSources.has(key)) setupGaps.add(key);
  }
  const earnings = combine(coverage, qualification([
    ...counted(payoutGaps.size, "Partner amount unknown", "Partner amounts unknown"),
    ...counted(setupGaps.size, "earnings item needs setup review", "earnings items need setup review"),
    ...counted(pendingSources.size, "source contribution needs review", "source contributions need review"),
  ]));
  earnings.reasons.push(...counted(payoutExclusions.size, "recorded payout exclusion", "recorded payout exclusions"));
  const unresolved = new Set(evidence.filter((e) => !e.merchantId && !settledScope(r, byId.get(e.id))).map(accountKey)).size;
  const merchants = combine(coverage, monthlyCoverage, qualification(counted(unresolved, "account needs a Merchant", "accounts need a Merchant")));
  const monthly = payoutLines.filter((l) => !l.contributionId && earningLineIncomplete(r, l));
  const countCoverage = (kind: ResultEvidence["accountKind"]) => qualification(counted(
    missingFiles.filter((s) => {
      const c = CATALOG.find((c) => c.provider === s.provider);
      return (c?.id === "authnet" || c?.id === "nmi" ? "gateway" : "processor") === kind;
    }).length, "expected file needs attention", "expected files need attention",
  ));
  return {
    revenue, earnings, profit: combine(revenue, earnings), merchants,
    accounts: combine(coverage, monthlyCoverage),
    processorAccounts: combine(countCoverage("processor"), monthlyCoverage),
    gatewayAccounts: combine(countCoverage("gateway"), monthlyCoverage),
    revenuePerMerchant: combine(revenue, merchants), revenueBands: combine(revenue, merchants),
    monthlyAmounts: qualification(counted(monthly.length, "monthly amount unresolved or excluded", "monthly amounts unresolved or excluded")),
  };
}

const emptyCompleteness = (): AdminCompleteness => ({
  revenue: qualification([]), earnings: qualification([]), profit: qualification([]),
  merchants: qualification([]), accounts: qualification([]), processorAccounts: qualification([]),
  gatewayAccounts: qualification([]), revenuePerMerchant: qualification([]), revenueBands: qualification([]), monthlyAmounts: qualification([]),
});

const empty = (): OverviewTotals => ({
  revenue: null,
  earnings: null,
  merchants: null,
  accounts: null,
  processorAccounts: null,
  gatewayAccounts: null,
  monthlyAmounts: null,
  hasMonthlyAmounts: false,
  monthlyAmountsIncomplete: false,
  partial: false,
  revenueIncomplete: false,
  earningsIncomplete: false,
  unknownCount: 0,
  excludedCount: 0,
  sources: [],
});

/** Scope before aggregation. Distinct evidence IDs prevent multi-component/recipient revenue duplication. */
function totals(r: ResidualResult, payeeId?: string): OverviewTotals {
  const recipients =
    payeeId === undefined
      ? r.recipients
      : r.recipients.filter((p) => p.payeeId === payeeId);
  const lines = recipients.flatMap((p) => p.detail.lines);
  const ids = new Set(
    lines.flatMap((l) => (l.contributionId ? [l.contributionId] : [])),
  );
  const evidence = r.evidence.filter(
    (e) => payeeId === undefined || ids.has(e.id),
  );
  const evidenceIds = new Set(evidence.map((e) => e.id));
  const contributions = r.summary.contributions.filter((c) =>
    evidenceIds.has(c.id),
  );
  const adjustments = recipients.flatMap((p) => p.detail.adjustments);
  const fixed = lines.filter((l) => !l.contributionId);
  const counts = population(r, evidence);
  const partial =
    (payeeId === undefined && r.readiness.partial) ||
    recipients.some(
      (p) => p.detail.unknownCount > 0 || p.detail.excludedCount > 0,
    ) ||
    contributions.some(
      (c) => !c.included || c.amount === null || c.allocationExcluded,
    );
  const sourceKeys = [
    ...new Set(evidence.map((e) => `${e.accountKind}:${e.provider}`)),
  ].sort();
  const sources: OverviewSource[] = sourceKeys.map((id) => {
    const ev = evidence.filter((e) => `${e.accountKind}:${e.provider}` === id);
    const sourceIds = new Set(ev.map((e) => e.id));
    const cs = contributions.filter((c) => sourceIds.has(c.id));
    const ls = lines.filter(
      (l) => l.contributionId !== null && sourceIds.has(l.contributionId),
    );
    const revenue = sum(cs.filter((c) => c.included).map((c) => c.amount));
    const earningContributions = payeeId === undefined ? cs.filter((c) => !settledDuplicate(c)) : cs;
    const earnings =
      sum(ls.filter((l) => !l.excluded).map((l) => l.amount)) ??
      (earningContributions.length > 0 && earningContributions.every((c) =>
        c.noResidual || (payeeId === undefined && c.zeroIncomeWithoutTerms)) ? "0" : null);
    return {
      id,
      name: ev[0].provider,
      kind: ev[0].accountKind,
      revenue,
      earnings,
      revenueIncomplete: revenueIncomplete(cs),
      earningsIncomplete: ls.some((l) => earningLineIncomplete(r, l)),
      ...(payeeId === undefined
        ? { profit: difference(revenue, earnings) }
        : {}),
      accounts: new Set(ev.map(accountKey)).size,
      unknownCount: ls.filter((l) => !l.excluded && l.amount === null).length,
      excludedCount: ls.filter((l) => l.excluded).length,
      ...(payeeId === undefined ? { completeness: adminCompleteness(r, ev,
        r.sources.filter((s) => s.role === "revenue" &&
          (s.provider === ev[0].provider || ev.some((e) => e.sourceId === s.id))), false) } : {}),
      partial:
        cs.some(
          (c) => !c.included || c.amount === null || c.allocationExcluded,
        ) || ls.some((l) => l.excluded || l.amount === null),
    };
  });
  if (payeeId === undefined) {
    // Only Admin sees intake inventory. Kind follows the canonical catalog mapping
    // used by results-queries; never infer a recipient's missing source from drafts.
    for (const source of r.sources.filter((s) => s.role === "revenue")) {
      const catalog = CATALOG.find((c) => c.provider === source.provider);
      if (!catalog) continue;
      const kind =
        catalog.id === "authnet" || catalog.id === "nmi"
          ? "gateway"
          : "processor";
      const id = `${kind}:${source.provider}`;
      const existing = sources.find((s) => s.id === id);
      if (existing) {
        if (source.disposition !== "ready") existing.partial = true;
        continue;
      }
      sources.push({
        id,
        name: source.provider,
        kind,
        revenue: null,
        earnings: null,
        profit: null,
        accounts: null,
        unknownCount: 0,
        excludedCount: 0,
        completeness: adminCompleteness(r, [], r.sources.filter((s) => s.role === "revenue" && s.provider === source.provider), false),
        partial: source.disposition !== "ready",
        revenueIncomplete: source.disposition !== "ready" && source.disposition !== "excluded",
        earningsIncomplete: source.disposition !== "ready" && source.disposition !== "excluded",
        unavailable:
          source.disposition === "awaiting"
            ? "Awaiting file"
            : source.disposition === "excluded"
              ? "Excluded"
              : "Not available",
      });
    }
    sources.sort((a, b) => a.id.localeCompare(b.id));
  }
  const earnings =
    payeeId === undefined
      ? totalEarnings(r)
      : recipients[0]?.roundedCents == null
        ? null
        : decimalText(fromCents(recipients[0].roundedCents));
  return {
    revenue:
      payeeId === undefined
        ? r.summary.knownRevenueCount
          ? r.summary.knownRevenue
          : null
        : sum(contributions.filter((c) => c.included).map((c) => c.amount)),
    earnings,
    merchants:
      payeeId === undefined
        ? counts.merchants
        : new Set([
            ...lines.map((l) => l.merchantId),
            ...adjustments.map((a) => a.merchant_id),
          ]).size,
    accounts: counts.mids + counts.gateways,
    processorAccounts: counts.mids,
    gatewayAccounts: counts.gateways,
    monthlyAmounts: sum([
      ...fixed.filter((l) => !l.excluded).map((l) => l.amount),
      ...adjustments.map((a) => decimalText(fromCents(a.cents))),
    ]),
    hasMonthlyAmounts: fixed.length + adjustments.length > 0,
    monthlyAmountsIncomplete: fixed.some((l) => earningLineIncomplete(r, l)),
    revenueIncomplete: revenueIncomplete(contributions),
    earningsIncomplete: lines.some((l) => earningLineIncomplete(r, l)),
    unknownCount: recipients.reduce((n, p) => n + p.detail.unknownCount, 0),
    excludedCount: recipients.reduce((n, p) => n + p.detail.excludedCount, 0),
    partial,
    sources,
  };
}
export function standardOverviewMonth(
  id: string,
  r: ResidualResult | null,
  payeeId: string | null,
): StandardOverviewMonth {
  const hasRecipient =
    !!payeeId && !!r?.recipients.some((p) => p.payeeId === payeeId);
  return {
    ...(r && hasRecipient ? totals(r, payeeId!) : empty()),
    id,
    published: !!r,
    hasRecipient,
  };
}
export function adminOverviewMonth(
  id: string,
  published: ResidualResult | null,
  draft: ResidualResult | null,
): AdminOverviewMonth {
  // Published authority wins even while a newer draft exists; stale draft previews are not totals.
  const r = published ?? draft;
  const available = !!r && (r.status === "approved" || r.current);
  const values = available ? totals(r) : empty();
  let above = 0,
    atZero = 0,
    below = 0,
    unknownMerchants = 0,
    excludedMerchants = 0;
  if (available) {
    for (const merchant of new Set(
      r.evidence.flatMap((e) => (e.merchantId ? [e.merchantId] : [])),
    )) {
      const evidence = r.evidence.filter((e) => e.merchantId === merchant);
      const cs = evidence.map((e) =>
        r.summary.contributions.find((c) => c.id === e.id),
      );
      if (cs.some((c) => !c || (c.included && c.amount === null) || c.sourceTreatment?.pending)) {
        unknownMerchants++;
        continue;
      }
      if (cs.some((c) => c && !c.included && !settledDuplicate(c))) {
        excludedMerchants++;
        continue;
      }
      const value = sum(cs.filter((c) => c?.included).map((c) => c!.amount));
      if (value === null) {
        // Settled duplicates do not establish either included revenue or a revenue gap.
        continue;
      }
      const sign = decimal(value).units;
      if (sign > 0) above++;
      else if (sign < 0) below++;
      else atZero++;
    }
  }
  return {
    ...values,
    completeness: available ? adminCompleteness(r) : emptyCompleteness(),
    id,
    status: published
      ? draft
        ? "reopened"
        : "approved"
      : draft
        ? "draft"
        : "not-started",
    current: available,
    received: r?.readiness.received ?? 0,
    expected: r?.readiness.expected ?? 0,
    excludedSources: r?.sources.filter((s) => s.role === "revenue" && s.disposition === "excluded").length ?? 0,
    profit: difference(values.revenue, values.earnings),
    revenuePerMerchant: revenuePerMerchant(
      values.revenue,
      values.merchants ?? 0,
    ),
    above: available ? above : null,
    zero: available ? atZero : null,
    below: available ? below : null,
    unknownMerchants: available ? unknownMerchants : null,
    excludedMerchants: available ? excludedMerchants : null,
    unresolvedAccounts: available
      ? new Set(r.evidence.filter((e) => !e.merchantId).map(accountKey)).size
      : 0,
  };
}
