import {
  calculateResiduals,
  resolveTerms,
  type CalculationInput,
} from "./calculator";
import { sourceTreatmentLabel } from "./other-processors";
import { replacementPeriodAuthority } from "./replacement-decisions";
import { add, decimal, decimalText } from "./decimal";
import type {
  ReplacementComparison,
  ReplacementLine,
} from "./replacement-contracts";
const difference = (after: string | null, before: string | null) => {
  if (after === null || before === null) return null;
  const b = decimal(before);
  return decimalText(add(decimal(after), { ...b, units: -b.units }));
};
// Keep provenance in disclosure, but compare a multiset of financial/association/
// term evidence. Moving a source row never changes an account by itself.
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
};
const semanticLines = (lines: ReplacementLine[], input: CalculationInput) =>
  lines
    .map(({ contributionId, coordinate: _coordinate, terms, sourcePeriod, ...line }) => {
      void _coordinate;
      return canonical({ ...line,
        sourcePeriod: replacementPeriodAuthority(sourcePeriod,input.lines.find(l => l.id === contributionId)?.sourceIdentity?.family),
        terms: (terms ?? []).map(canonical).sort() });
    })
    .sort()
    .join("\n");
function explain(
  input: CalculationInput,
  calculation: ReturnType<typeof calculateResiduals>,
  lines: ReplacementLine[],
): ReplacementLine[] {
  return lines.map((line) => {
    // Group and explain the same reviewed association used by the calculator.
    // The original normalization may predate a valid manual link; identifiers,
    // coordinate and source period remain the retained original evidence.
    const effective = input.lines.find(l => l.id === line.contributionId);
    if (effective) line = {...line, accountId:effective.account_id, merchantId:effective.merchant_id};
    const terms = calculation.recipients.flatMap((recipient) =>
      recipient.detail.lines
        .filter(
          (detail) =>
            detail.contributionId === line.contributionId ||
            (detail.basis === "business_month" &&
              detail.merchantId === line.merchantId),
        )
        .flatMap((detail) =>
          (detail.fixedTerms ?? [detail]).map((term) => {
            const scope = input.scopes.find((s) => s.id === term.scheduleId)!;
            const resolved = resolveTerms(input, scope),
              v = resolved.values;
            // Only the calculator-selected component is explained. Fixed terms are
            // contextual business-month evidence, never another per-row entitlement.
            return {
              recipientId: recipient.payeeId,
              recipientName: scope.name,
              component: scope.component,
              scheduleId: scope.id,
              termVersionId: term.termVersionId,
              agreementVersionId: term.agreementVersionId,
              changeId: term.changeId,
              effectiveMonth: term.changeId
                ? input.month
                : (input.terms.find((t) => t.id === term.termVersionId)
                    ?.effective_month ?? null),
              values: v
                ? {
                    mode: v.mode,
                    basis: v.basis,
                    rate: v.rate,
                    low_rate: v.low_rate,
                    moderate_rate: v.moderate_rate,
                    high_rate: v.high_rate,
                    monthly_cents: v.monthly_cents,
                  }
                : null,
              appliedRate: detail.rate,
              riskTier:
                input.risk.find((r) => r.merchant_id === line.merchantId)
                  ?.risk_tier ?? null,
              knownEarnings: detail.amount,
              issue: detail.issue,
            };
          }),
        ),
    );
    const contribution = calculation.summary.contributions.find(
      (c) => c.id === line.contributionId,
    );
    const calculationIssues = [...(line.calculationIssues ?? []), ...calculation.summary.issues
      .filter((i) => i.contributionId === line.contributionId)
      .map((i) => i.reason)];
    if (contribution?.sourceTreatment) calculationIssues.push(sourceTreatmentLabel(contribution.sourceTreatment));
    if (contribution && !contribution.included)
      calculationIssues.push("Excluded from included revenue and earnings");
    if (
      input.decisions.some(
        (d) =>
          d.kind === "no_residual" &&
          (d.contribution_id === line.contributionId ||
            (!d.contribution_id && d.source_id === contribution?.sourceId)),
      )
    )
      calculationIssues.push("Explicit no downstream residual decision");
    return { ...line, terms, calculationIssues: [...new Set(calculationIssues)] };
  });
}
/** Whole-month calculations, never isolated-file earnings or rounded account sums. */
export function compareReplacement(
  beforeInput: CalculationInput,
  afterInput: CalculationInput,
  beforeLines: ReplacementLine[],
  afterLines: ReplacementLine[],
  unknownInputs: boolean,
): Omit<
  ReplacementComparison,
  "candidateId" | "preparationId" | "generation" | "oldFile" | "newFile"
> {
  const before = calculateResiduals(beforeInput),
    after = calculateResiduals(afterInput);
  const revenue = (c: typeof before) =>
    c.summary.unknownRevenueCount &&
    !c.summary.contributions.some((l) => l.included && l.amount !== null)
      ? null
      : c.summary.knownRevenue;
  const earnings = (c: typeof before) =>
    c.summary.partial && c.recipients.every((r) => r.preciseAmount === null)
      ? null
      : c.summary.earningsCents;
  const groups = (lines: ReplacementLine[]) => {
    const result = new Map<string, ReplacementLine[]>();
    lines.forEach((line, i) => {
      const raw = line.identifiers[0];
      const key = line.accountId
        ? `Account ${line.accountId}`
        : raw?.value
          ? `${raw.namespace}: ${raw.value}`
          : `Unidentified row ${i + 1}`;
      result.set(key, [...(result.get(key) ?? []), line]);
    });
    return result;
  };
  const old = groups(explain(beforeInput, before, beforeLines)),
    next = groups(explain(afterInput, after, afterLines));
  const rows = [...new Set([...old.keys(), ...next.keys()])]
    .sort()
    .map((identity) => {
      const a = old.get(identity) ?? [],
        b = next.get(identity) ?? [];
      return {
        identity,
        state: !a.length
          ? ("added" as const)
          : !b.length
            ? ("removed" as const)
            : semanticLines(a,beforeInput) === semanticLines(b,afterInput)
              ? ("unchanged" as const)
              : ("changed" as const),
        before: a,
        after: b,
      };
    });
  const beforeEarningsCents = earnings(before),
    afterEarningsCents = earnings(after);
  return {
    beforeRevenue: revenue(before),
    afterRevenue: revenue(after),
    revenueDelta: difference(revenue(after), revenue(before)),
    beforeEarningsCents,
    afterEarningsCents,
    earningsDeltaCents:
      beforeEarningsCents === null || afterEarningsCents === null
        ? null
        : (BigInt(afterEarningsCents) - BigInt(beforeEarningsCents)).toString(),
    unknownRevenue:
      unknownInputs ||
      before.summary.unknownRevenueCount > 0 ||
      after.summary.unknownRevenueCount > 0,
    unknownEarnings:
      unknownInputs || before.summary.partial || after.summary.partial,
    added: rows.filter(
      (r) => r.state === "added" && !r.identity.startsWith("Unidentified row "),
    ).length,
    removed: rows.filter(
      (r) =>
        r.state === "removed" && !r.identity.startsWith("Unidentified row "),
    ).length,
    changed: rows.filter(
      (r) =>
        r.state === "changed" && !r.identity.startsWith("Unidentified row "),
    ).length,
    unidentified: rows.filter((r) => r.identity.startsWith("Unidentified row "))
      .length,
    rows,
  };
}
