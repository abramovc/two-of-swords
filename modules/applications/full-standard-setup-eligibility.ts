import {
  getFiservPricingContractVersion,
  validateFiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import { isSupportedFiservContractPair } from "@/modules/applications/fiserv-contract-pair";

export type FullStandardSetupLifecycleEligibilityInput = {
  archivedAt: Date | null;
  status: string;
  merchantId: string | null;
  packetPackage: string | null;
  signatureRequired: boolean | null;
  draftData: Record<string, unknown>;
  pricing: {
    pricingMode: string | null;
    selectedPricingTemplateKey: string | null;
    pricingData: Record<string, unknown>;
    modifiedFromTemplate: boolean;
  } | null;
  hasIndividualPacketCompletionLink: boolean;
  hasPublicSubmissionSession: boolean;
  hasPublicPacketProgress: boolean;
};

/**
 * The durable Full Standard draft cohort. Creation eligibility is intentionally
 * not part of this check: a draft stays configurable after it has been created.
 */
export function isFullStandardSetupLifecycleEligible(
  input: FullStandardSetupLifecycleEligibilityInput,
) {
  if (
    input.archivedAt !== null ||
    input.status === "submitted" ||
    input.merchantId !== null ||
    input.packetPackage !== "fiserv" ||
    typeof input.signatureRequired !== "boolean" ||
    input.hasIndividualPacketCompletionLink ||
    input.hasPublicSubmissionSession ||
    input.hasPublicPacketProgress ||
    !input.pricing
  ) {
    return false;
  }

  if (
    input.pricing.pricingMode !== "custom" ||
    input.pricing.selectedPricingTemplateKey !== null ||
    input.pricing.modifiedFromTemplate !== false ||
    input.pricing.pricingData.pricingContract === undefined
  ) {
    return false;
  }

  const pricingData = { ...input.pricing.pricingData };
  delete pricingData.fiservPricingModeLabel;
  delete pricingData.coreFieldKeys;
  delete pricingData.advancedFieldKeys;
  delete pricingData.fieldUnits;
  delete pricingData.fieldLabels;

  const validated = validateFiservPricingPayload({
    pricingMode: "custom",
    selectedPricingTemplateKey: null,
    pricingData: pricingData as Record<string, string | null>,
    modifiedFromTemplate: false,
  }).pricing;
  if (!validated) return false;

  try {
    const fieldContractVersion = getFiservApplicationFieldContractVersion(
      input.draftData,
    );
    const pricingContract = getFiservPricingContractVersion(validated.pricingData);
    if (input.signatureRequired) {
      return fieldContractVersion === 3 && pricingContract === "fiserv_v3";
    }
    return isSupportedFiservContractPair({ fieldContractVersion, pricingContract });
  } catch {
    return false;
  }
}
