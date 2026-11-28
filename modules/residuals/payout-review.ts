import type { ResidualResult, ResultCalculation } from "./results-contracts";
import { sum } from "./results-presentation";
import { decimalText, fromCents, asPercent } from "./decimal";
const basisLabel = (basis: string | null) =>
  ({
    payline_top_line: "Two of Swords revenue",
    business_month: "Monthly amount",
    source_payout: "Source-stated payout",
    none: "No percentage rate",
  })[basis ?? ""] ?? "Rate unavailable";
export type PayoutReviewLine = {
  payeeId: string;
  rates: string[];
  amount: string | null;
  incomplete: boolean;
};
/** Account components and monthly adjustments are included once; no new financial calculation. */
export function payoutReviewLines(
  recipients: ResultCalculation["recipients"],
  merchantId: string,
): PayoutReviewLine[] {
  return recipients
    .flatMap((p) => {
      const lines = p.detail.lines.filter((l) => l.merchantId === merchantId),
        adjustments = p.detail.adjustments.filter(
          (a) => a.merchant_id === merchantId,
        );
      if (!lines.length && !adjustments.length) return [];
      return [
        {
          payeeId: p.payeeId,
          rates: [
            ...new Set(
              lines.map((l) =>
                l.rate === null
                  ? basisLabel(l.basis)
                  : `${asPercent(l.rate)}% · ${basisLabel(l.basis)}`,
              ),
            ),
          ].sort(),
          amount: sum([
            ...lines.filter((l) => !l.excluded).map((l) => l.amount),
            ...adjustments.map((a) => decimalText(fromCents(a.cents))),
          ]),
          incomplete: lines.some((l) => l.excluded || l.amount === null),
        },
      ];
    })
    .sort((a, b) => a.payeeId.localeCompare(b.payeeId));
}
export type PayoutReview = {
  merchantId: string;
  beforeAt: string | null;
  before: PayoutReviewLine[] | null;
  after: PayoutReviewLine[];
};
export function payoutReviews(
  r: Pick<ResidualResult, "recipients">,
  merchants: string[],
  snapshots: { at: string; recipients: ResultCalculation["recipients"] }[],
): PayoutReview[] {
  return merchants.map((merchantId) => {
    const after = payoutReviewLines(r.recipients, merchantId);
    const prior = snapshots[0];
    return {
      merchantId,
      beforeAt: prior?.at ?? null,
      before: prior ? payoutReviewLines(prior.recipients, merchantId) : null,
      after,
    };
  });
}
