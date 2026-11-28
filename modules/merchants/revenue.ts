import {
  calculatePaymentProcessingEconomics,
  type PaymentProcessingEconomicsInput,
} from "./payment-processing-economics-v1";

export type MerchantRevenue = {
  revenueKind: "est" | "none";
  estimatedMonthlyRecurringRevenueCents: string | null;
  revenueDisplay: string;
  revenueBasis: string;
};

function formatCents(cents: bigint) {
  return `$${new Intl.NumberFormat("en-US").format(cents / BigInt(100))}.${
    (cents % BigInt(100)).toString().padStart(2, "0")
  }`;
}

/** Present only the product's saved promotion economics, never Application drafts. */
export function merchantRevenue(
  profile: PaymentProcessingEconomicsInput | null,
): MerchantRevenue {
  const calculation = profile && calculatePaymentProcessingEconomics(profile);
  if (!calculation?.ok) {
    return {
      revenueKind: "none",
      estimatedMonthlyRecurringRevenueCents: null,
      revenueDisplay: "Not available",
      revenueBasis: "Promotion economics are not available.",
    };
  }

  const cents = calculation.economics.estimatedMonthlyRecurringRevenueCents;
  return {
    revenueKind: "est",
    estimatedMonthlyRecurringRevenueCents: cents.toString(),
    revenueDisplay: `${formatCents(cents)}/mo`,
    revenueBasis: `From ${formatCents(calculation.profile.approvedMonthlyProcessingVolumeCents)} approved monthly volume at promotion.`,
  };
}
