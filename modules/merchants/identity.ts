// Identity labels are never a substitute for legal-name or Application prefill facts.
export function merchantDisplayName(merchant: {
  displayName?: string | null;
  dbaName: string | null;
  legalName: string | null;
}): string {
  return merchant.displayName?.trim() || merchant.dbaName?.trim() || merchant.legalName || "Merchant";
}
