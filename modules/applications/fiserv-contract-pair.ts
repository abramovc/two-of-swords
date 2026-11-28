import type { FiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import {
  FISERV_V2_PRICING_CONTRACT,
  FISERV_V3_PRICING_CONTRACT,
  type FiservPricingContract,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

export class InvalidFiservContractPairError extends Error {
  constructor(message = "The Fiserv field and pricing contracts do not match.") {
    super(message);
    this.name = "InvalidFiservContractPairError";
  }
}

export function isSupportedFiservContractPair({
  fieldContractVersion,
  pricingContract,
}: {
  fieldContractVersion: FiservApplicationFieldContractVersion;
  pricingContract: FiservPricingContract;
}) {
  return fieldContractVersion === 3
    ? pricingContract === FISERV_V3_PRICING_CONTRACT
    : pricingContract === FISERV_V2_PRICING_CONTRACT;
}

export function assertSupportedFiservContractPair(
  input: Parameters<typeof isSupportedFiservContractPair>[0],
) {
  if (!isSupportedFiservContractPair(input)) {
    throw new InvalidFiservContractPairError();
  }

  return input;
}
