import { sourceReview, type SourceIdentity } from "./other-processors";
import { decisionScope } from "./resolution-contracts";
import type { SourcePayoutEvidence } from "./source-payout";
import {
  add,
  decimal,
  decimalText,
  fromCents,
  multiply,
  roundCents,
  zero,
} from "./decimal";
import {
  effectiveTerm,
  type EconomicsScope,
  type EconomicsTerm,
  type TermValues,
} from "./economics-contracts";
export type CalculationInput = {
  month: string;
  /** Businesses evidenced in this draft, including captured terms without revenue lines. */
  merchantIds?: string[];
  lines: {
    id: string;
    source_id: string;
    coordinate: string;
    adapter_version: string;
    merchant_id: string | null;
    account_id: string | null;
    amount: string | null;
    source_payout?: SourcePayoutEvidence | null;
    sourceIdentity?: SourceIdentity;
    /** Included only by replacement's evidence read, not historical snapshots. */
    sourcePeriod?: unknown;
    disposition: string;
    original_merchant_id?: string | null;
    original_account_id?: string | null;
  }[];
  accounts: { id: string; merchant_id: string; identifier?: string }[];
  scopes: EconomicsScope[];
  /** Payee-free dated treatment in the same immutable terms authority. */
  treatments?: { id: string; merchant_id: string; account_id: string; generation: number }[];
  terms: EconomicsTerm[];
  risk: {
    merchant_id: string;
    risk_tier: string | null;
    source_kind: string;
    source_id: string;
    source_version: string | null;
  }[];
  changes: (TermValues & {
    id: string;
    schedule_id: string;
    intent: string;
    reason?: string;
  })[];
  adjustments: {
    id: string;
    payee_id: string;
    merchant_id: string;
    cents: string;
    reason: string;
  }[];
  decisions: {
    id: string;
    contribution_id: string | null;
    source_id: string | null;
    kind: string;
    reason: string;
    evidence: Record<string, unknown>;
  }[];
};
export type DetailLine = {
  sourcePayout?: SourcePayoutEvidence | null;
  contributionId: string | null;
  merchantId: string;
  accountId: string | null;
  scheduleId: string;
  termVersionId: string | null;
  agreementVersionId: string | null;
  changeId: string | null;
  amount: string | null;
  issue: string | null;
  excluded?: boolean;
  rate: string | null;
  basis: string | null;
  identifier: string | null;
  fixedTerms?: {
    scheduleId: string;
    termVersionId: string | null;
    agreementVersionId: string | null;
    changeId: string | null;
    accountId: string | null;
  }[];
};
/** One resolved component. Missing terms/risk stay unknown; account scope never moves history. */
export function resolveTerms(
  input: CalculationInput,
  scope: EconomicsScope,
): {
  values: TermValues | null;
  termId: string | null;
  agreementId: string | null;
  changeId: string | null;
} {
  const term = effectiveTerm(input.terms, scope.id, input.month),
    change = input.changes.find((c) => c.schedule_id === scope.id);
  let values: TermValues | null = change ?? term;
  let agreementId: string | null = null;
  if (values?.mode === "follow") {
    const inherited = scope.agreement_schedule_id
      ? effectiveTerm(input.terms, scope.agreement_schedule_id, input.month)
      : null;
    values = inherited;
    agreementId = inherited?.id ?? null;
  }
  return {
    values,
    termId: term?.id ?? null,
    agreementId,
    changeId: change?.id ?? null,
  };
}
export function calculateResiduals(input: CalculationInput) {
  const recipients = new Map<
    string,
    {
      total: ReturnType<typeof zero>;
      known: number;
      unknown: number;
      excluded: number;
      lines: DetailLine[];
      adjustments: CalculationInput["adjustments"];
    }
  >();
  const get = (id: string) => {
    if (!recipients.has(id))
      recipients.set(id, {
        total: zero(),
        known: 0,
        unknown: 0,
        excluded: 0,
        lines: [],
        adjustments: [],
      });
    return recipients.get(id)!;
  };
  const current = new Map(input.accounts.map((a) => [a.id, a.merchant_id]));
  const active = input.scopes.filter(
    (s) =>
      s.merchant_id &&
      (!s.account_id || current.get(s.account_id) === s.merchant_id) &&
      (effectiveTerm(input.terms, s.id, input.month) ||
        input.changes.some((c) => c.schedule_id === s.id)),
  );
  let revenue = zero(),
    unknownRevenue = 0;
  const issues: { contributionId: string | null; reason: string }[] = [];
  const selectedFixed = new Set<string>();
  const contributions: {
    id: string;
    sourceId: string;
    coordinate: string;
    adapterVersion: string;
    amount: string | null;
    originalAmount: string | null;
    included: boolean;
    allocationExcluded: boolean;
    noResidual: boolean;
    /** Calculated for this contribution only; never a recurring financial disposition. */
    zeroIncomeWithoutTerms?: true;
    decisionIds: string[];
    treatmentScheduleId?: string | null;
    treatmentTermId?: string | null;
    companyRetained?: boolean;
    sourceTreatment?: { policy: string; retained: boolean; duplicate: boolean; pending: boolean };
  }[] = [];
  const sourcePolicies = new Map(input.lines.map(line =>
    [line.id, sourceReview(line, input.lines, input.decisions)] as const));
  for (const line of input.lines) {
    const decisions = input.decisions.filter(
      (d) =>
        d.contribution_id === line.id ||
        (!d.contribution_id && d.source_id === line.source_id),
    );
    const sourcePolicy=sourcePolicies.get(line.id);
    const renewed = decisions.filter(d => d.evidence.replacementReview);
    for (const d of renewed) issues.push({contributionId:line.id,reason:
      decisionScope(d) === "identity" ? "Account association requires review" :
      decisionScope(d) === "revenue" ? "Revenue decision requires review after replacement" :
      "Allocation decision requires review after replacement"});
    const policyHeld=!!sourcePolicy && (!sourcePolicy.valid || sourcePolicy.pending || sourcePolicy.invalidReview);
    const explicitlyExcluded=line.disposition==='excluded' || decisions.some(d=>d.kind==='exclude'&&decisionScope(d)==='revenue');
    if (sourcePolicy && !explicitlyExcluded) {
      if (!sourcePolicy.valid) issues.push({contributionId:line.id,reason:"Unsupported Other processors policy"});
      if (sourcePolicy.pending || sourcePolicy.invalidReview) issues.push({contributionId:line.id,reason:"Possible source overlap requires review"});
      if (!line.account_id || !line.merchant_id || current.get(line.account_id)!==line.merchant_id) issues.push({contributionId:line.id,reason:"Account association requires review"});
    }
    const excluded = policyHeld || !!sourcePolicy?.duplicate ||
      line.disposition === "excluded" ||
      decisions.some(
        (d) => d.kind === "exclude" && decisionScope(d) === "revenue",
      );
    const allocationExcluded = decisions.some(
      (d) => d.kind === "exclude" && decisionScope(d) === "allocation",
    );
    // Apply account-over-Merchant precedence once for both conflict detection
    // and actual allocation. Superseded broad rights are not payable conflicts.
    const candidates = active.filter(
      (s) =>
        s.merchant_id === line.merchant_id &&
        (!s.account_id || s.account_id === line.account_id),
    );
    const byComponent = new Map<string, EconomicsScope[]>();
    for (const s of candidates) {
      const key = `${s.payee_id}:${s.component}`;
      byComponent.set(key, [...(byComponent.get(key) ?? []), s]);
    }
    const selectedComponents = [...byComponent.values()].map((scopes) => {
      const specific = scopes.filter(
        (s) => s.account_id === line.account_id && s.account_id !== null,
      );
      return specific.length ? specific : scopes.filter((s) => s.account_id === null);
    });
    const treatment = input.treatments?.find(t => t.account_id === line.account_id && t.merchant_id === line.merchant_id && current.get(t.account_id) === t.merchant_id);
    const treatmentTerm = treatment ? effectiveTerm(input.terms,treatment.id,input.month) : null;
    const retained = treatmentTerm?.mode === "no_residual";
    // Never erase a valid recipient, business-month fixed amount or adjustment.
    // A contradictory company treatment is an explicit blocking issue, while
    // recipient calculations remain visible for reconciliation.
    const treatmentConflict = retained && (selectedComponents.some(scopes => scopes.length !== 1 || resolveTerms(input, scopes[0]).values?.mode !== "no_residual")
      || input.adjustments.some(a => a.merchant_id === line.merchant_id));
    if (treatmentConflict) issues.push({contributionId:line.id,reason:"Company retention conflicts with recipient terms or adjustments"});
    const companyRetained = retained && !treatmentConflict;
    const noResidual = !!sourcePolicy?.retained || companyRetained || decisions.some((d) => d.kind === "no_residual");
    // Explicit amount decisions are immutable records; ambiguity is unresolved, never last-row wins.
    const supplied = decisions.filter((d) => d.kind === "amount");
    const amount =
      renewed.some(d => decisionScope(d) === "revenue") ? null :
      supplied.length === 1 && typeof supplied[0].evidence.amount === "string"
        ? supplied[0].evidence.amount
        : supplied.length > 0
          ? null
          : line.amount;
    const zeroIncomeWithoutTerms =
      !noResidual && !excluded && !allocationExcluded && !byComponent.size &&
      !!line.account_id && !!line.merchant_id &&
      current.get(line.account_id) === line.merchant_id &&
      amount !== null && decimal(amount).units === BigInt(0) &&
      // A supplied payout may be independent of income. Keep its unresolved
      // allocation visible rather than infer a recipient or waive an obligation.
      (!line.source_payout || (line.source_payout.amount !== null &&
        decimal(line.source_payout.amount).units === BigInt(0)));
    contributions.push({
      id: line.id,
      sourceId: line.source_id,
      coordinate: line.coordinate,
      adapterVersion: line.adapter_version,
      amount,
      originalAmount: line.amount,
      included: !excluded,
      allocationExcluded,
      noResidual,
      ...(zeroIncomeWithoutTerms ? { zeroIncomeWithoutTerms: true as const } : {}),
      decisionIds: decisions.map((d) => d.id),
      treatmentScheduleId: treatment?.id ?? null,
      treatmentTermId: treatmentTerm?.id ?? null,
      companyRetained,
      ...(sourcePolicy ? {sourceTreatment:{policy:sourcePolicy.other ? line.sourceIdentity!.other?.policy ?? "unsupported" : "source-overlap-v1",retained:sourcePolicy.retained,duplicate:sourcePolicy.duplicate,pending:policyHeld}}:{}),
    });
    if (!excluded) {
      if (amount === null) unknownRevenue++;
      else revenue = add(revenue, decimal(amount));
    }

    if (
      !line.merchant_id ||
      (line.account_id && current.get(line.account_id) !== line.merchant_id)
    ) {
      if (!excluded && !allocationExcluded && !noResidual)
        issues.push({
          contributionId: line.id,
          reason: "Account association requires review",
        });
      continue;
    }
    if (noResidual) continue;
    if (!byComponent.size && !excluded && !allocationExcluded && !zeroIncomeWithoutTerms)
      issues.push({ contributionId: line.id, reason: "No applicable terms" });
    for (const selected of selectedComponents) {
      if (selected.length !== 1) {
        if (!excluded && !allocationExcluded)
          issues.push({
            contributionId: line.id,
            reason: "Ambiguous term scope",
          });
        continue;
      }
      const scope = selected[0],
        resolved = resolveTerms(input, scope),
        v = resolved.values,
        recipient = get(scope.payee_id);
      if (v?.mode === "fixed") {
        selectedFixed.add(scope.id);
        continue;
      } // Business-month amount is handled separately below.
      let value: string | null = null,
        issue: string | null = null,
        appliedRate: string | null = null;
      if (excluded || allocationExcluded) issue = "Excluded this month";
      else if (v?.mode === "no_residual") value = "0";
      else if (!v) issue = "Applicable agreement is Not set";
      else if (v.mode === "source_payout") {
        const evidence = line.source_payout;
        // Held, duplicate and source-retained contributions cannot compete for a
        // payout. Preserve ambiguity rejection among the remaining payable rows.
        const candidates = input.lines.filter(l => {
          if (l.account_id !== line.account_id) return false;
          const policy = sourcePolicies.get(l.id);
          return !policy || (policy.valid && !policy.pending && !policy.invalidReview &&
            !policy.duplicate && !policy.retained);
        });
        if (candidates.length !== 1) issue = "Source Payouts account has multiple contributions";
        else if (!evidence || evidence.field !== "Payouts" || evidence.version !== "cardconnect-payouts-v1" || !/^[a-f0-9]{64}$/.test(evidence.sha256)) issue = "Original source Payouts is unavailable";
        else if (evidence.amount === null) issue = "Original source Payouts is unknown";
        else value = decimalText(decimal(evidence.amount));
      }
      else if (amount === null) issue = "Source amount is unknown";
      else {
        const risk = input.risk.find((r) => r.merchant_id === line.merchant_id);
        const rate =
          v.mode === "percent"
            ? v.rate
            : v.mode === "risk_rates"
              ? risk?.risk_tier === "low"
                ? v.low_rate
                : risk?.risk_tier === "moderate"
                  ? v.moderate_rate
                  : risk?.risk_tier === "high"
                    ? v.high_rate
                    : null
              : null;
        appliedRate = rate;
        if (rate === null) issue = "Applicable risk or rate is unknown";
        else value = decimalText(multiply(decimal(amount), decimal(rate)));
      }
      if (excluded || allocationExcluded) recipient.excluded++;
      else if (value === null) {
        recipient.unknown++;
        issues.push({ contributionId: line.id, reason: issue! });
      } else {
        recipient.known++;
        recipient.total = add(recipient.total, decimal(value));
      }
      recipient.lines.push({
        contributionId: line.id,
        merchantId: line.merchant_id,
        accountId: line.account_id,
        scheduleId: scope.id,
        termVersionId: resolved.termId,
        agreementVersionId: resolved.agreementId,
        changeId: resolved.changeId,
        amount: value,
        issue,
        excluded: excluded || allocationExcluded,
        rate: appliedRate,
        basis: v?.mode === "source_payout" ? "source_payout" : v?.basis ?? null,
        ...(v?.mode === "source_payout" ? { sourcePayout: line.source_payout ?? null } : {}),
        identifier:
          input.accounts.find((a) => a.id === line.account_id)?.identifier ??
          null,
      });
    }
  }
  // Fixed amounts are independent of the number of processor/gateway financial lines.
  const evidenced = new Set(
    input.merchantIds ??
      input.lines.flatMap((l) => (l.merchant_id ? [l.merchant_id] : [])),
  );
  // Business-month eligibility is independent of which accounts supplied lines.
  // Resolve all current scopes of evidenced businesses, never unrelated Merchants.
  for (const scope of active.filter((s) => evidenced.has(s.merchant_id!))) {
    const accounts = input.accounts.filter(
      (a) => a.merchant_id === scope.merchant_id,
    );
    const applicable =
      scope.account_id !== null ||
      !accounts.length ||
      accounts.some(
        (a) =>
          !active.some(
            (s) =>
              s.merchant_id === scope.merchant_id &&
              s.payee_id === scope.payee_id &&
              s.component === scope.component &&
              s.account_id === a.id,
          ),
      );
    if (applicable && resolveTerms(input, scope).values?.mode === "fixed")
      selectedFixed.add(scope.id);
  }
  const fixedGroups = new Map<string, EconomicsScope[]>();
  for (const scope of active.filter((s) => selectedFixed.has(s.id))) {
    const key = `${scope.payee_id}:${scope.merchant_id}`;
    fixedGroups.set(key, [...(fixedGroups.get(key) ?? []), scope]);
  }
  for (const scopes of fixedGroups.values()) {
    const scope = scopes[0],
      resolved = scopes.map((s) => ({ scope: s, ...resolveTerms(input, s) }));
    const amounts = new Set(resolved.map((r) => r.values!.monthly_cents));
    const r = get(scope.payee_id);
    const conflict = amounts.size !== 1;
    const covered = input.lines.filter(
      (l) =>
        l.merchant_id === scope.merchant_id &&
        scopes.some((s) => !s.account_id || s.account_id === l.account_id),
    );
    const coverage = contributions.filter((c) =>
      covered.some((l) => l.id === c.id),
    );
    const withheld =
      coverage.length > 0 &&
      coverage.every(
        (c) => !c.included || c.allocationExcluded || c.noResidual,
      );
    if (withheld && coverage.every((c) => c.noResidual && c.included)) continue;
    const value =
      conflict || withheld
        ? null
        : decimalText(fromCents(resolved[0].values!.monthly_cents!));
    if (withheld) r.excluded++;
    else if (value === null) {
      r.unknown++;
      issues.push({
        contributionId: null,
        reason: "Conflicting business monthly amounts",
      });
    } else {
      r.total = add(r.total, decimal(value));
      r.known++;
    }
    if (!input.lines.some((l) => l.merchant_id === scope.merchant_id))
      issues.push({
        contributionId: null,
        reason:
          "Business monthly amount is known; source revenue coverage requires review",
      });
    r.lines.push({
      contributionId: null,
      merchantId: scope.merchant_id!,
      accountId: null,
      scheduleId: scope.id,
      termVersionId: resolved[0].termId,
      agreementVersionId: resolved[0].agreementId,
      changeId: resolved[0].changeId,
      amount: value,
      issue: withheld
        ? "Excluded this month"
        : conflict
          ? "Conflicting business monthly amounts"
          : null,
      excluded: withheld,
      rate: null,
      basis: "business_month",
      identifier: null,
      fixedTerms: resolved.map((r) => ({
        scheduleId: r.scope.id,
        termVersionId: r.termId,
        agreementVersionId: r.agreementId,
        changeId: r.changeId,
        accountId: r.scope.account_id,
      })),
    });
  }
  for (const a of input.adjustments) {
    const r = get(a.payee_id);
    r.total = add(r.total, fromCents(a.cents));
    r.known++;
    r.adjustments.push(a);
  }
  const results = [...recipients]
    .filter(([, r]) => r.known > 0 || r.unknown > 0 || r.excluded > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([payeeId, r]) => ({
      payeeId,
      preciseAmount: r.known ? decimalText(r.total) : null,
      availability:
        r.unknown || r.excluded
          ? r.known
            ? ("partial" as const)
            : r.excluded && !r.unknown
              ? ("excluded" as const)
              : ("unavailable" as const)
          : ("known" as const),
      detail: {
        lines: r.lines,
        adjustments: r.adjustments,
        unknownCount: r.unknown,
        excludedCount: r.excluded,
      },
    }));
  for (const r of results) {
    if (r.preciseAmount !== null) {
      const cents = BigInt(roundCents(decimal(r.preciseAmount)));
      if (
        cents > BigInt("9223372036854775807") ||
        cents < BigInt("-9223372036854775808")
      )
        throw new Error("Recipient amount exceeds supported storage range");
    }
  }
  const rounded = results.reduce(
    (sum, r) =>
      sum +
      (r.preciseAmount === null
        ? BigInt(0)
        : BigInt(roundCents(decimal(r.preciseAmount)))),
    BigInt(0),
  );
  const raw = results.reduce(
    (sum, r) =>
      r.preciseAmount === null ? sum : add(sum, decimal(r.preciseAmount)),
    zero(),
  );
  return {
    recipients: results,
    summary: {
      reportingMonth: input.month,
      knownRevenue: decimalText(revenue),
      knownRevenueCount: contributions.filter(
        (c) => c.included && c.amount !== null,
      ).length,
      unknownRevenueCount: unknownRevenue,
      earningsCents: rounded.toString(),
      unroundedKnownEarnings: decimalText(raw),
      partial:
        issues.length > 0 ||
        unknownRevenue > 0 ||
        contributions.some((c) => !c.included || c.allocationExcluded),
      knownEarningsCents: results.some((r) => r.preciseAmount !== null)
        ? rounded.toString()
        : contributions.length > 0 &&
            contributions.every(
              (c) => c.included && (c.noResidual || c.zeroIncomeWithoutTerms) && c.amount !== null,
            )
          ? "0"
          : null,
      issues,
      contributions,
      rounding: "Recipient-month half-up; total sums rounded recipients",
      riskSources: input.risk,
    },
  };
}
