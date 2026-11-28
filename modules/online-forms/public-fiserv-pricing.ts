import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import {
  getFiservPublicPricingDisclosure,
  getFiservPricingContractVersion,
  getFiservPricingRevision,
  getFiservPricingModes,
  getFiservCorePricingFields,
  getFiservAdvancedPricingFields,
  type FiservPublicPricingDisclosure,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

/** Browser pricing payloads contain disclosed amounts only, never internal setup. */
export function getMerchantFiservPricingData(data: Record<string, unknown> | null | undefined) {
  if (!data) return null;
  try {
    const contract = getFiservPricingContractVersion(data);
    const revision = getFiservPricingRevision(data);
    const mode = getFiservPricingModes(revision).find((item) => item.key === data.fiservPricingMode);
    if (!mode) return null;
    const fields = [...getFiservCorePricingFields(mode.key, revision), ...getFiservAdvancedPricingFields(contract)];
    return {
      pricingContract: contract,
      ...(revision ? { pricingRevision: revision } : {}),
      fiservPricingMode: mode.key,
      ...Object.fromEntries(fields.map(({ key }) => [key, typeof data[key] === "string" ? data[key] : null])),
    };
  } catch {
    return null;
  }
}

type EffectivePublicFiservPricingInput = {
  applicationPricingData?: Record<string, unknown> | null;
  formSnapshot?: unknown;
  liveFormPricingData?: Record<string, unknown> | null;
  hasCurrentSession: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getFiservPricingDataFromSnapshot(formSnapshot: unknown) {
  if (!isRecord(formSnapshot)) {
    return null;
  }

  const pricingSource = isRecord(formSnapshot.pricing)
    ? formSnapshot.pricing
    : formSnapshot;

  return isRecord(pricingSource.pricingData)
    ? pricingSource.pricingData
    : null;
}

function getValidFiservPricingDisclosure(
  pricingData: Record<string, unknown> | null | undefined,
): FiservPublicPricingDisclosure | null {
  return getFiservPublicPricingDisclosure(pricingData);
}

export function getEffectivePublicFiservPricingDisclosure({
  applicationPricingData,
  formSnapshot,
  liveFormPricingData,
  hasCurrentSession,
}: EffectivePublicFiservPricingInput): FiservPublicPricingDisclosure | null {
  const applicationDisclosure =
    getValidFiservPricingDisclosure(applicationPricingData);

  if (applicationDisclosure) {
    return applicationDisclosure;
  }

  if (getFiservApplicationFieldContractVersion(formSnapshot) === 3) return null;

  const snapshotDisclosure = getValidFiservPricingDisclosure(
    getFiservPricingDataFromSnapshot(formSnapshot),
  );

  if (snapshotDisclosure || hasCurrentSession) {
    return snapshotDisclosure;
  }

  return getValidFiservPricingDisclosure(liveFormPricingData);
}
