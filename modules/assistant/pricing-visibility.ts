export type AssistantMerchantPublicPricingVisibilityState =
  | "visible"
  | "hidden"
  | "not_applicable"
  | "unknown";

export const assistantMerchantPublicPricingVisibilityStates = [
  "visible",
  "hidden",
  "not_applicable",
  "unknown"
] as const satisfies readonly AssistantMerchantPublicPricingVisibilityState[];

export type AssistantPricingConfigurationState =
  | "configured"
  | "missing"
  | "not_required"
  | "unknown";

export type AssistantMerchantPublicPricingVisibility = {
  surface: "merchant_public_review";
  state: AssistantMerchantPublicPricingVisibilityState;
  label: string;
  explanation: string;
};

type PricingVisibilityInput = {
  packageKey: string | null | undefined;
  pricingState: AssistantPricingConfigurationState;
};

const merchantPublicReviewSurface =
  "merchant_public_review" satisfies AssistantMerchantPublicPricingVisibility["surface"];

export function getAssistantMerchantPublicPricingVisibility({
  packageKey,
  pricingState
}: PricingVisibilityInput): AssistantMerchantPublicPricingVisibility {
  if (packageKey === "fiserv") {
    return {
      surface: merchantPublicReviewSurface,
      state: "hidden",
      label: "Pricing is hidden on merchant public review.",
      explanation:
        "Current Full Standard/Fiserv public Review does not show pricing before submit. Internal Two of Swords pricing may still be configured and reviewed internally."
    };
  }

  if (pricingState === "not_required") {
    return {
      surface: merchantPublicReviewSurface,
      state: "not_applicable",
      label: "No merchant public pricing review applies.",
      explanation:
        "Assistant-safe context does not represent this package as requiring a merchant public pricing review."
    };
  }

  return {
    surface: merchantPublicReviewSurface,
    state: "unknown",
    label: "Merchant public pricing visibility is unknown.",
    explanation:
      "Assistant-safe context does not explicitly represent whether pricing appears on merchant public Review. Do not infer merchant visibility from internal pricing configuration."
  };
}
