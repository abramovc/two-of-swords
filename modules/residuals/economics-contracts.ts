import { uuid } from "@/modules/merchants/accounts";
export type TermValues = {
  mode:
    | "percent"
    | "risk_rates"
    | "fixed"
    | "follow"
    | "no_residual"
    | "source_payout";
  basis: "payline_top_line" | "business_month" | "none";
  rate: string | null;
  low_rate: string | null;
  moderate_rate: string | null;
  high_rate: string | null;
  monthly_cents: string | null;
};
export type EconomicsTerm = TermValues & {
  id: string;
  schedule_id: string;
  generation: number;
  effective_month: string;
  cancelled: boolean;
  actor: string;
  reason: string;
  created_at?: string;
  replaces_term_version_id?: string | null;
  cancellation?: { reason: string; actor: string; at: string } | null;
};
export type EconomicsScope = {
  id: string;
  payee_id: string;
  name: string;
  component: string;
  merchant_id: string | null;
  account_id: string | null;
  agreement_schedule_id: string | null;
  generation: number;
};
export type AllocationRow = { payeeId: string } & (
  | { rate: string; retain?: never }
  | { rate?: never; retain: { id: string; generation: number }[] }
);
export type EconomicsMutation = { requestId: string } & (
  | {
      operation: "initializeMerchantTerms";
      merchantId: string;
      accountId: string | null;
      payeeId: string;
      expectedGeneration: 0;
      entries: { effectiveMonth: string; terms: TermValues }[];
      reason: string;
    }
  | {
      operation: "saveMerchantTerms";
      merchantId: string;
      accountId: string | null;
      payeeId: string;
      expectedGeneration: number;
      /** Explicit current account inventory and override vector for the All accounts command. */
      allAccounts?: {
        ids: string[];
        scopes: {
          id: string;
          generation: number;
          predecessor: string | null;
        }[];
      };
      effectiveMonth: string;
      replacesTermVersionId: string | null;
      terms: TermValues;
      reason: string;
    }
  | {
      operation: "saveDraftAllocation";
      expectedDependencyDigest: string;
      revisionId: string;
      expectedGeneration: number;
      merchantId: string;
      intent: "month_only" | "recurring";
      rows: AllocationRow[];
      reason: string;
      action: "replace" | "remove" | "reconfirm" | "current";
    }
);
export const validMonth = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(s);
export const validRate = (s: unknown): s is string =>
  typeof s === "string" && /^(0(\.\d{1,40})?|1(\.0{1,40})?)$/.test(s);
export function validTerms(t: TermValues): boolean {
  if (
    !t ||
    !["percent", "risk_rates", "fixed", "follow", "no_residual"].includes(
      t.mode,
    )
  )
    return false;
  const rates = [t.rate, t.low_rate, t.moderate_rate, t.high_rate];
  if (t.mode === "percent")
    return (
      t.basis === "payline_top_line" &&
      validRate(t.rate) &&
      rates.slice(1).every((x) => x === null) &&
      t.monthly_cents === null
    );
  if (t.mode === "risk_rates")
    return (
      t.basis === "payline_top_line" &&
      t.rate === null &&
      rates.slice(1).every(validRate) &&
      t.monthly_cents === null
    );
  if (t.mode === "fixed")
    return (
      t.basis === "business_month" &&
      rates.every((x) => x === null) &&
      typeof t.monthly_cents === "string" &&
      /^-?\d{1,18}$/.test(t.monthly_cents)
    );
  return (
    t.basis === "none" &&
    rates.every((x) => x === null) &&
    t.monthly_cents === null
  );
}
/** Source replacement is deliberately unavailable to recurring/global terms. */
export function validMonthOnlyTerms(t: TermValues): boolean {
  return (
    validTerms(t) ||
    (!!t &&
      t.mode === "source_payout" &&
      t.basis === "none" &&
      [t.rate, t.low_rate, t.moderate_rate, t.high_rate, t.monthly_cents].every(
        (v) => v === null,
      ))
  );
}
export function validEconomicsMutation(i: EconomicsMutation): boolean {
  if (
    !i ||
    !uuid(i.requestId) ||
    !uuid(i.merchantId) ||
    !Number.isSafeInteger(i.expectedGeneration) ||
    i.expectedGeneration < 0 ||
    typeof i.reason !== "string" ||
    !i.reason.trim() ||
    i.reason.length > 2000
  )
    return false;
  if (i.operation === "initializeMerchantTerms")
    return (
      (i.accountId === null || uuid(i.accountId)) &&
      uuid(i.payeeId) &&
      i.expectedGeneration === 0 &&
      Array.isArray(i.entries) &&
      i.entries.length > 0 &&
      i.entries.length <= 12 &&
      i.entries.every(
        (entry, index) =>
          !!entry &&
          validMonth(entry.effectiveMonth) &&
          validTerms(entry.terms) &&
          entry.terms.mode !== "fixed" &&
          (index === 0 ||
            i.entries[index - 1].effectiveMonth < entry.effectiveMonth),
      )
    );
  if (i.operation === "saveMerchantTerms")
    return (
      uuid(i.payeeId) &&
      (i.accountId === null || uuid(i.accountId)) &&
      validMonth(i.effectiveMonth) &&
      (i.replacesTermVersionId === null || uuid(i.replacesTermVersionId)) &&
      (!i.allAccounts ||
        (i.accountId === null &&
          Array.isArray(i.allAccounts.ids) &&
          i.allAccounts.ids.every(uuid) &&
          new Set(i.allAccounts.ids).size === i.allAccounts.ids.length &&
          Array.isArray(i.allAccounts.scopes) &&
          i.allAccounts.scopes.every(
            (s) =>
              uuid(s.id) &&
              Number.isSafeInteger(s.generation) &&
              s.generation >= 0 &&
              (s.predecessor === null || uuid(s.predecessor)),
          ) &&
          new Set(i.allAccounts.scopes.map((s) => s.id)).size ===
            i.allAccounts.scopes.length)) &&
      validTerms(i.terms) &&
      (i.terms.mode !== "fixed" || i.accountId === null)
    );
  return (
    i.operation === "saveDraftAllocation" &&
    typeof i.expectedDependencyDigest === "string" &&
    /^[a-f0-9]{64}$/.test(i.expectedDependencyDigest) &&
    uuid(i.revisionId) &&
    ["month_only", "recurring"].includes(i.intent) &&
    ["replace", "remove", "reconfirm", "current"].includes(i.action) &&
    Array.isArray(i.rows) &&
    i.rows.length <= 100 &&
    i.rows.every(
      (r) =>
        uuid(r.payeeId) &&
        (r.retain === undefined
          ? validRate(r.rate)
          : r.rate === undefined &&
            Array.isArray(r.retain) &&
            r.retain.length > 0 &&
            r.retain.every(
              (s) =>
                uuid(s.id) &&
                Number.isSafeInteger(s.generation) &&
                s.generation >= 0,
            ) &&
            new Set(r.retain.map((s) => s.id)).size === r.retain.length),
    ) &&
    new Set(i.rows.map((r) => r.payeeId)).size === i.rows.length
  );
}
export const emptyTerms = (mode: "follow" | "no_residual"): TermValues => ({
  mode,
  basis: "none",
  rate: null,
  low_rate: null,
  moderate_rate: null,
  high_rate: null,
  monthly_cents: null,
});
export function effectiveTerm(
  terms: EconomicsTerm[],
  scheduleId: string,
  month: string,
): EconomicsTerm | null {
  const boundaries = new Map<string, EconomicsTerm>();
  for (const t of terms)
    if (
      t.schedule_id === scheduleId &&
      t.effective_month <= month &&
      (!boundaries.has(t.effective_month) ||
        boundaries.get(t.effective_month)!.generation < t.generation)
    )
      boundaries.set(t.effective_month, t);
  return (
    [...boundaries.values()]
      .filter((t) => !t.cancelled)
      .sort((a, b) => b.effective_month.localeCompare(a.effective_month))[0] ??
    null
  );
}
export type MerchantEconomicsView = {
  treatments?: {
    id: string;
    account_id: string;
    generation: number;
    terms: EconomicsTerm[];
    timelineDigest?: string;
  }[];
  merchantId: string;
  name: string;
  month: string;
  admin: boolean;
  ownPayeeId: string | null;
  accounts: {
    id: string;
    provider: string;
    kind: string;
    identifier: string;
  }[];
  partners: { id: string; name: string; kind: string }[];
  scopes: EconomicsScope[];
  /** Empty scopes eligible for a first continuing term; monthly proposals stay separate. */
  initializableScopeIds?: string[];
  terms: EconomicsTerm[];
  risk: { risk_tier: string | null; source_kind: string } | null;
  recorded: {
    id: string;
    month: string;
    partnerId: string;
    kind: string;
    terms: { lookupId: string; share: string | null }[];
  }[];
};
