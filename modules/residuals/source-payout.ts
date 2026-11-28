/** Original secondary value, never revenue or a manually supplied payout. */
export type SourcePayoutValue = {
  rawAmount: string;
  amount: string | null;
  coordinate: string;
};
export type SourcePayoutEvidence = SourcePayoutValue & {
  field: "Payouts";
  version: "cardconnect-payouts-v1";
  artifactId: string;
  sha256: string;
};
export const SOURCE_PAYOUT_MODE = "source_payout" as const;
export function sourcePayoutLabel(p?: SourcePayoutEvidence | null) {
  return p ? `Source Payouts · ${p.coordinate}` : "Source Payouts unavailable";
}
