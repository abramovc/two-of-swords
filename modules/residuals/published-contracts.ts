/** Browser-safe publication projections. Never put a ResidualResult in Standard props. */
export type PublishedLine = {
  key: string;
  merchantId: string;
  merchant: string;
  canOpenMerchant: boolean;
  account: string;
  identifier: string | null;
  revenue: string | null;
  rate: string | null;
  basis: string | null;
  amount: string | null;
  excluded: boolean;
  incomplete: boolean;
  kind: "account" | "fixed" | "adjustment";
};
export type PublishedEarningsMonth = {
  month: string;
  revisionId: string;
  revision: number;
  cents: string | null;
  availability: "known" | "partial" | "excluded" | "unavailable";
  unknownCount: number;
  excludedCount: number;
  lines: PublishedLine[];
  earningsIncomplete: boolean;
  corrections: {
    id: string;
    merchantId: string;
    before: string | null;
    after: string | null;
    reason: string | null;
  }[];
};
export type PublishedCompanyMonth = {
  month: string;
  revisionId: string;
  revision: number;
  revenue: string | null;
  earningsCents: string | null;
  businesses: number;
  mids: number;
  gateways: number;
  partial: boolean;
  unknownCount: number;
  excludedCount: number;
  excludedSourceCount: number;
};
export type PublicationRead<T> =
  { ok: true; value: T } | { ok: false; error: "denied" | "unavailable" };
export type PublishedPersonalMonth = Pick<
  PublishedEarningsMonth,
  "month" | "revisionId" | "revision" | "cents" | "availability"
>;
export type PublishedDashboard = {
  residualHistory: PublishedPersonalMonth[];
  latestMonth: string | null;
  company: PublishedCompanyMonth[];
  // Only the signed-in viewer's verified linked payee determines entitlement.
  hasResidualEntitlement: boolean;
  residual: Pick<
    PublishedEarningsMonth,
    "month" | "revisionId" | "revision" | "cents" | "availability"
  > | null;
  manualCompany: {
    completedMonth: string;
    monthlyRecurringRevenueCents: string;
    midCount: number;
    averageRevenuePerMidCents: string | null;
  }[];
  manualEarnings: {
    completedMonth: string;
    totalEarningsCents: string;
    midCount: number;
  }[];
};
