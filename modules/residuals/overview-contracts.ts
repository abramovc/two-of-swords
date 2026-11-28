/** Browser-safe aggregates. No recipient, Merchant, account or raw evidence IDs. */
export type MetricCompleteness = { partial: boolean; reasons: string[] };
export type OverviewMeasure = "revenue" | "earnings" | "profit" | "accounts";
export type AdminCompleteness = Record<
  OverviewMeasure | "merchants" | "processorAccounts" | "gatewayAccounts" | "revenuePerMerchant" | "revenueBands" | "monthlyAmounts",
  MetricCompleteness
>;
export type OverviewSource = {
  id: string;
  name: string;
  kind: "processor" | "gateway";
  revenue: string | null;
  earnings: string | null;
  profit?: string | null;
  accounts: number | null;
  unavailable?: "Awaiting file" | "Excluded" | "Not available";
  partial: boolean;
  revenueIncomplete: boolean;
  earningsIncomplete: boolean;
  unknownCount: number;
  excludedCount: number;
  /** Admin presentation only; never changes saved financial or approval state. */
  completeness?: Pick<AdminCompleteness, OverviewMeasure>;
};
export type OverviewTotals = {
  revenue: string | null;
  earnings: string | null;
  merchants: number | null;
  accounts: number | null;
  processorAccounts: number | null;
  gatewayAccounts: number | null;
  monthlyAmounts: string | null;
  hasMonthlyAmounts: boolean;
  monthlyAmountsIncomplete: boolean;
  partial: boolean;
  revenueIncomplete: boolean;
  earningsIncomplete: boolean;
  unknownCount: number;
  excludedCount: number;
  sources: OverviewSource[];
};
export type StandardOverviewMonth = OverviewTotals & {
  id: string;
  published: boolean;
  hasRecipient: boolean;
};
export type AdminOverviewMonth = OverviewTotals & {
  completeness: AdminCompleteness;
  id: string;
  status: "approved" | "reopened" | "draft" | "not-started";
  current: boolean;
  received: number;
  expected: number;
  excludedSources: number;
  profit: string | null;
  revenuePerMerchant: string | null;
  above: number | null;
  zero: number | null;
  below: number | null;
  unknownMerchants: number | null;
  excludedMerchants: number | null;
  unresolvedAccounts: number;
};
