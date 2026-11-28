import {
  getFullStandardSetupReadiness,
  type FullStandardSetupBlockerCode,
  type FullStandardSetupReadinessInput,
} from "@/modules/applications/full-standard-setup";
import {
  getFiservPricingContractVersion,
  validateFiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import { isSupportedFiservContractPair } from "@/modules/applications/fiserv-contract-pair";

export type FullStandardCompletionLinkBlockerCode =
  | "legal_business_name_missing"
  | "primary_signer_email_invalid"
  | "application_archived"
  | "application_submitted"
  | "merchant_linked"
  | "public_session_exists"
  | "signing_ceremony_exists"
  | "signing_snapshot_exists"
  | "application_owner_unavailable"
  | "pricing_invalid";

export type FullStandardCompletionLinkReadiness = {
  ready: boolean;
  blockers: Array<{
    code: FullStandardCompletionLinkBlockerCode | FullStandardSetupBlockerCode;
  }>;
};

export type FullStandardCompletionLinkReadinessInput = {
  createdByCallerId?: string | null;
  setup: FullStandardSetupReadinessInput;
  draftData: Record<string, unknown>;
  legalBusinessName: string | null | undefined;
  pricing: {
    pricingMode: string | null;
    selectedPricingTemplateKey: string | null;
    pricingData: Record<string, unknown>;
    modifiedFromTemplate: boolean;
  } | null;
  archivedAt: Date | null;
  status: string;
  merchantId: string | null;
  hasPublicSubmissionSession: boolean;
  hasSigningCeremony: boolean;
  hasSigningInputSnapshot: boolean;
  owner: {
    name: string | null;
    email: string | null;
    membershipActive: boolean;
  } | null;
};

function hasText(value: string | null | undefined) {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidEmail(value: string | null | undefined) {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function hasValidPersistedFiservPricing(
  pricing: FullStandardCompletionLinkReadinessInput["pricing"],
  draftData: Record<string, unknown>,
  requireCurrentPdfContract = false,
) {
  if (
    !pricing ||
    pricing.pricingMode !== "custom" ||
    pricing.selectedPricingTemplateKey !== null ||
    pricing.modifiedFromTemplate !== false ||
    pricing.pricingData.pricingContract === undefined
  ) {
    return false;
  }

  const pricingData = { ...pricing.pricingData };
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

  if (!validated) {
    return false;
  }

  try {
    const fieldContractVersion = getFiservApplicationFieldContractVersion(draftData);
    const pricingContract = getFiservPricingContractVersion(validated.pricingData);
    if (requireCurrentPdfContract) {
      return fieldContractVersion === 3 && pricingContract === "fiserv_v3";
    }
    return isSupportedFiservContractPair({ fieldContractVersion, pricingContract });
  } catch {
    return false;
  }
}

/**
 * Intake access is independent of identity completion. Existing noncanonical
 * callers retain their historical setup validation; issuance still requires v3.
 */
export function getFullStandardCompletionLinkReadiness(
  input: FullStandardCompletionLinkReadinessInput,
): FullStandardCompletionLinkReadiness {
  const deferredIdentity = input.draftData.fiservApplicationFieldContractVersion === 3;
  const deferredBlockers = new Set([
    "primary_signer_not_selected", "primary_signer_incomplete", "signer_is_owner_unspecified",
    "configured_owner_count_missing", "owner_one_initialization_pending",
  ]);
  const blockers = new Set<string>(
    getFullStandardSetupReadiness(input.setup).blockers
      .filter((blocker) => !deferredIdentity || !deferredBlockers.has(blocker.code))
      .map((blocker) => blocker.code),
  );
  if (input.setup.primarySignerScopeInvalid || (input.setup.primarySignerRecipientId && !input.setup.primarySigner)) {
    blockers.add("primary_signer_scope_invalid");
  }

  if (!hasText(input.legalBusinessName)) {
    blockers.add("legal_business_name_missing");
  }

  if (!deferredIdentity && !isValidEmail(input.setup.primarySigner?.email)) {
    blockers.add("primary_signer_email_invalid");
  }

  if (!hasValidPersistedFiservPricing(
    input.pricing,
    input.draftData,
    input.setup.signatureRequired === true,
  )) {
    blockers.add("pricing_invalid");
  }

  if (input.archivedAt) {
    blockers.add("application_archived");
  }
  if (input.status === "submitted") {
    blockers.add("application_submitted");
  }
  if (input.merchantId) {
    blockers.add("merchant_linked");
  }
  if (input.hasPublicSubmissionSession) {
    blockers.add("public_session_exists");
  }
  if (input.hasSigningCeremony) {
    blockers.add("signing_ceremony_exists");
  }
  if (input.hasSigningInputSnapshot) {
    blockers.add("signing_snapshot_exists");
  }
  if (
    !input.createdByCallerId && (
      !input.owner ||
      !input.owner.membershipActive ||
      !hasText(input.owner.name) ||
      !isValidEmail(input.owner.email)
    )
  ) {
    blockers.add("application_owner_unavailable");
  }

  return {
    ready: blockers.size === 0,
    blockers: Array.from(blockers).map((code) => ({
      code: code as FullStandardCompletionLinkBlockerCode | FullStandardSetupBlockerCode,
    })),
  };
}
