import type { FiservDraftData } from "./fiserv-draft";
import { formatFiservPricingValue } from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  getFiservFieldLabel,
  getFiservFieldOptionLabel,
} from "./fiserv-v2-field-contract";

/** The two current-v3 Review surfaces share this explicit processing projection. */
export function getFiservV3ProcessingReviewRows(draft: FiservDraftData) {
  const p = draft.processing;
  const row = (id: string, value: string) => ({
    label: getFiservFieldLabel(id, 3),
    value,
  });
  return [
    row(
      "card_acceptance_method",
      getFiservFieldOptionLabel(
        "card_acceptance_method",
        p.cardAcceptanceMethod,
        3,
      ),
    ),
    row(
      "gross_monthly_sales_volume",
      formatFiservPricingValue({
        value: p.grossMonthlySalesVolume,
        unit: "currency",
        emptyLabel: "",
      }),
    ),
    row(
      "processing_average_ticket",
      formatFiservPricingValue({
        value: p.averageTicket,
        unit: "currency",
        emptyLabel: "",
      }),
    ),
    row(
      "highest_ticket_amount",
      formatFiservPricingValue({
        value: p.highestTicketAmount,
        unit: "currency",
        emptyLabel: "",
      }),
    ),
    row(
      "currently_processing_credit_cards",
      p.currentlyProcessesCreditCards === null
        ? ""
        : p.currentlyProcessesCreditCards
          ? "Yes"
          : "No",
    ),
    ...(p.currentlyProcessesCreditCards === true
      ? [row("current_processor", p.currentProcessor)]
      : []),
    row(
      "transaction_to_delivery_timeframe",
      getFiservFieldOptionLabel(
        "transaction_to_delivery_timeframe",
        p.averageTransactionToDeliveryTimeframe,
        3,
      ),
    ),
    row(
      "refund_policy_type",
      getFiservFieldOptionLabel("refund_policy_type", p.refundPolicyType, 3),
    ),
  ].filter((row) => row.value);
}

export function getFiservV3ProcessingReviewSummary(
  rows: { label: string; value: string }[],
) {
  const value = (id: string) =>
    rows.find((row) => row.label === getFiservFieldLabel(id, 3))?.value ?? "";
  return (
    [
      value("card_acceptance_method"),
      ...(
        [
          ["gross_monthly_sales_volume", "monthly sales"],
          ["processing_average_ticket", "average ticket"],
          ["highest_ticket_amount", "highest ticket"],
        ] as const
      ).map(([id, context]) => (value(id) ? `${value(id)} ${context}` : "")),
    ]
      .filter(Boolean)
      .join(" · ") || "Ready to review"
  );
}
