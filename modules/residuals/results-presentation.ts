import { revenueIncomplete, earningLineIncomplete, settledScope } from "./completeness";
import type { ResidualResult, ResultEvidence } from "./results-contracts";
import {
  add,
  decimal,
  decimalText,
  fromCents,
  zero,
  formatUsd,
  asPercent,
} from "./decimal";
import { resolveTerms } from "./calculator";
import { effectiveTerm, type EconomicsScope } from "./economics-contracts";
export const usd = (v: string | null | undefined) =>
  v == null ? "Not available" : formatUsd(v);
export const sum = (values: (string | null)[]) => {
  const known = values.filter((x): x is string => x !== null);
  return known.length
    ? decimalText(known.map(decimal).reduce(add, zero()))
    : null;
};
export const difference = (a: string | null, b: string | null) =>
  a === null || b === null
    ? null
    : decimalText(
        add(decimal(a), decimal(b.startsWith("-") ? b.slice(1) : `-${b}`)),
      );
export const compare = (a: string | null, b: string | null) => {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  const d = decimal(difference(a, b)!);
  return d.units < BigInt(0) ? -1 : d.units > BigInt(0) ? 1 : 0;
};
export function accountKey(l: ResultEvidence) {
  return (
    l.accountId ??
    `${l.provider}:${l.rawIdentifiers.identifiers?.[0]?.namespace}:${l.identifier}`
  );
}
export function population(r: ResidualResult, lines = r.evidence) {
  const ids = new Map(lines.map((l) => [accountKey(l), l.accountKind]));
  return {
    mids: [...ids.values()].filter((k) => k === "processor").length,
    gateways: [...ids.values()].filter((k) => k === "gateway").length,
    merchants: new Set(
      lines.flatMap((l) => (l.merchantId ? [l.merchantId] : [])),
    ).size,
  };
}
/** A known monthly payout can still require source coverage review, not payout setup. */
export const isMonthlySourceCoverageIssue = (
  issue: ResidualResult["summary"]["issues"][number],
) =>
  issue.contributionId === null &&
  issue.reason === "Business monthly amount is known; source revenue coverage requires review";

export function monthlySourceCoverageMerchants(r: ResidualResult): (string | null)[] {
  if (!r.summary.issues.some(isMonthlySourceCoverageIssue)) return [];
  const merchants = [
    ...new Set(
      r.recipients.flatMap((p) => p.detail.lines)
        .filter((l) => l.contributionId === null && l.basis === "business_month" &&
          !r.evidence.some((e) => e.merchantId === l.merchantId))
        .map((l) => l.merchantId),
    ),
  ];
  // Retain the genuine obligation even if an older snapshot lacks its detail.
  return merchants.length ? merchants : [null];
}
export function revenueFor(r: ResidualResult, lines: ResultEvidence[]) {
  const selected = r.summary.contributions.filter(
    (c) => c.included && lines.some((l) => l.id === c.id),
  );
  return {
    value: sum(selected.map((c) => c.amount)),
    partial:
      revenueIncomplete(lines.map((l) => r.summary.contributions.find((c) => c.id === l.id))),
  };
}
export function earningsFor(
  r: ResidualResult,
  lines: ResultEvidence[],
  merchantId: string | null,
  partner = "all",
  includeAdjustments = true,
) {
  const details = r.recipients
    .filter((p) => partner === "all" || p.payeeId === partner)
    .flatMap((p) => p.detail.lines)
    .filter((d) =>
      d.contributionId
        ? lines.some((l) => l.id === d.contributionId)
        : includeAdjustments && d.merchantId === merchantId,
    );
  const adjustments = includeAdjustments
    ? r.inputs.adjustments.filter(
        (a) =>
          a.merchant_id === merchantId &&
          (partner === "all" || a.payee_id === partner),
      )
    : [];
  const amounts = [
    ...details.map((d) => d.amount),
    ...adjustments.map((a) => decimalText(fromCents(a.cents))),
  ];
  const noResidual =
    lines.length > 0 &&
    lines.every((l) =>
      r.summary.contributions.some(
        (c) => c.id === l.id && c.included && c.noResidual,
      ),
    );
  const calculatedZero =
    !amounts.length && lines.length > 0 &&
    lines.every((l) => r.summary.contributions.some(
      (c) => c.id === l.id && c.included && !c.allocationExcluded &&
        (c.noResidual || c.zeroIncomeWithoutTerms),
    ));
  return {
    value: sum(amounts) ?? (noResidual || calculatedZero ? "0" : null),
    partial:
      details.some((d) => earningLineIncomplete(r, d)) ||
      lines.some((l) =>
        (!settledScope(r, r.summary.contributions.find((c) => c.id === l.id)) && r.summary.issues.some((i) => i.contributionId === l.id)),
      ) ||
      lines.some((l) =>
        r.summary.contributions.some(
          (c) => c.id === l.id && c.allocationExcluded && c.amount === null && !c.noResidual,
        ),
      ),
  };
}
export function needsAttention(
  r: ResidualResult,
  lines: ResultEvidence[],
  merchantId: string,
) {
  return (
    lines.some(
      (l) =>
        r.summary.issues.some((i) => i.contributionId === l.id) ||
        r.summary.contributions.some(
          (c) => c.id === l.id && c.included && c.amount === null,
        ),
    ) ||
    r.termConflicts.includes(merchantId) ||
    !!r.reviewRequired?.includes(merchantId) ||
    r.recipients.some((p) =>
      p.detail.lines.some(
        (l) =>
          l.merchantId === merchantId &&
          !l.contributionId &&
          (l.issue ||
            !r.inputs.lines.some(
              (source) => source.merchant_id === merchantId,
            )) &&
          !l.excluded,
      ),
    )
  );
}
export function totalEarnings(r: ResidualResult | null) {
  if (!r) return null;
  return r.current
    ? (sum(
        r.recipients.map((p) =>
          p.roundedCents === null
            ? null
            : decimalText(fromCents(p.roundedCents)),
        ),
      ) ?? (r.summary.knownEarningsCents === "0" ? "0" : null))
    : r.summary.knownEarningsCents == null
      ? null
      : decimalText(fromCents(r.summary.knownEarningsCents));
}
export function termsLabel(r: ResidualResult, merchantId: string) {
  return (
    r.inputs.scopes
      .filter((s) => s.merchant_id === merchantId)
      .map((s) => {
        const t = resolveTerms(r.inputs, s).values;
        const p =
          r.partners.find((p) => p.id === s.payee_id)?.name ?? "Partner";
        return `${p}: ${!t ? "Not set" : t.mode === "source_payout" ? "Source Payouts · this month only" : t.mode === "percent" ? `${asPercent(t.rate!)}%` : t.mode === "fixed" ? `${usd(decimalText(fromCents(t.monthly_cents!)))} per month` : t.mode === "risk_rates" ? "Risk-based rates" : t.mode === "no_residual" ? "Explicit no residual" : "Not set"}`;
      })
      .join(" · ") || null
  );
}

/** Disclosure for the account being linked, using the calculator's dated,
 * per-recipient/component account-over-Merchant precedence. Null is a new
 * account, so only Merchant defaults apply. The drawer's broad summary is separate. */
export function accountTermsLabel(
  r: Pick<ResidualResult, "inputs" | "partners">,
  merchantId: string,
  accountId: string | null,
) {
  const input = r.inputs;
  const groups = new Map<string, EconomicsScope[]>();
  for (const scope of input.scopes) {
    if (
      scope.merchant_id !== merchantId ||
      (scope.account_id !== null && scope.account_id !== accountId) ||
      (!effectiveTerm(input.terms, scope.id, input.month) &&
        !input.changes.some((c) => c.schedule_id === scope.id))
    )
      continue;
    const key = `${scope.payee_id}:${scope.component}`;
    groups.set(key, [...(groups.get(key) ?? []), scope]);
  }
  const selected = [...groups.values()].map((scopes) => {
    const specific = scopes.filter((s) => s.account_id !== null);
    return specific.length ? specific : scopes;
  });
  const risk = input.risk.find((r) => r.merchant_id === merchantId)?.risk_tier;
  const labels = selected.map((scopes) => {
    const partner =
      r.partners.find((p) => p.id === scopes[0].payee_id)?.name ?? "Partner";
    if (scopes.length !== 1) return `${partner}: Ambiguous account terms`;
    const terms = resolveTerms(input, scopes[0]).values;
    let label = "Not set";
    if (terms?.mode === "percent") label = `${asPercent(terms.rate!)}%`;
    if (terms?.mode === "risk_rates") {
      const rate =
        risk === "low"
          ? terms.low_rate
          : risk === "moderate"
            ? terms.moderate_rate
            : risk === "high"
              ? terms.high_rate
              : null;
      label =
        rate === null
          ? "Risk-based rates · Risk or rate not set"
          : `${asPercent(rate)}% (${risk === "low" ? "Low" : risk === "moderate" ? "Moderate" : "High"} Risk)`;
    }
    if (terms?.mode === "fixed")
      label = `${usd(decimalText(fromCents(terms.monthly_cents!)))} per month`;
    if (terms?.mode === "source_payout")
      label = "Source Payouts · this month only";
    if (terms?.mode === "no_residual") label = "Explicit no residual";
    return `${partner}: ${label}`;
  });
  const treatment = input.treatments?.find(
    (t) => t.merchant_id === merchantId && t.account_id === accountId,
  );
  if (
    treatment &&
    effectiveTerm(input.terms, treatment.id, input.month)?.mode ===
      "no_residual"
  ) {
    const conflict =
      selected.some(
        (scopes) =>
          scopes.length !== 1 ||
          resolveTerms(input, scopes[0]).values?.mode !== "no_residual",
      ) || input.adjustments.some((a) => a.merchant_id === merchantId);
    labels.unshift(
      conflict
        ? "Company retention conflicts with recipient terms or adjustments"
        : "Company retained · No downstream residual",
    );
  }
  return labels.join(" · ") || null;
}
