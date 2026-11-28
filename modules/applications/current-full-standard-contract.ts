import { CURRENT_FISERV_APPLICATION_FIELD_CONTRACT_VERSION } from "@/modules/applications/fiserv-field-contract-version";
import { CURRENT_FISERV_PRICING_CONTRACT, FOUR_MODEL_PRICING_REVISION } from "@/modules/pricing/fiserv-v2-pricing-contract";

export const CURRENT_FULL_STANDARD_CONTRACT = {
  fieldContractVersion: CURRENT_FISERV_APPLICATION_FIELD_CONTRACT_VERSION,
  pricingContract: CURRENT_FISERV_PRICING_CONTRACT,
  pricingRevision: FOUR_MODEL_PRICING_REVISION,
} as const;
