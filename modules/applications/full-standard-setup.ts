import {
  getPackagePolicyByRuntimeKey,
  isRuntimePacketPackageKey,
} from "@/modules/package-policy";

export type FullStandardSetupBlockerCode =
  | "packet_setup_missing"
  | "full_standard_setup_unsupported"
  | "signature_policy_unspecified"
  | "primary_signer_not_selected"
  | "primary_signer_scope_invalid"
  | "primary_signer_incomplete"
  | "signer_is_owner_unspecified"
  | "signer_is_owner_not_enabled"
  | "configured_owner_count_missing"
  | "configured_owner_count_invalid"
  | "owner_one_initialization_pending";

export type FullStandardSetupReadiness = {
  ready: boolean;
  blockers: Array<{
    code: FullStandardSetupBlockerCode;
    messageKey: string;
  }>;
};

export type FullStandardSetupReadinessInput = {
  hasPacketSetup: boolean;
  packetPackage: string | null | undefined;
  signatureRequired: boolean | null | undefined;
  primarySignerRecipientId: string | null | undefined;
  primarySigner: {
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  primarySignerScopeInvalid: boolean;
  signerIsOwner: boolean | null | undefined;
  configuredOwnerCount: number | null | undefined;
  ownerOneInitializedAt: Date | null | undefined;
};

export function isFullStandardSetupComplete({
  readiness,
  legalBusinessName,
}: {
  readiness: FullStandardSetupReadiness;
  legalBusinessName: string | null | undefined;
}) {
  return readiness.ready && hasText(legalBusinessName);
}

const blockerMessageKeys: Record<FullStandardSetupBlockerCode, string> = {
  packet_setup_missing: "full_standard_setup.packet_setup_missing",
  full_standard_setup_unsupported: "full_standard_setup.unsupported",
  signature_policy_unspecified: "full_standard_setup.signature_policy_unspecified",
  primary_signer_not_selected:
    "full_standard_setup.primary_signer_not_selected",
  primary_signer_scope_invalid:
    "full_standard_setup.primary_signer_scope_invalid",
  primary_signer_incomplete: "full_standard_setup.primary_signer_incomplete",
  signer_is_owner_unspecified:
    "full_standard_setup.signer_is_owner_unspecified",
  signer_is_owner_not_enabled:
    "full_standard_setup.signer_is_owner_not_enabled",
  configured_owner_count_missing:
    "full_standard_setup.configured_owner_count_missing",
  configured_owner_count_invalid:
    "full_standard_setup.configured_owner_count_invalid",
  owner_one_initialization_pending:
    "full_standard_setup.owner_one_initialization_pending",
};

function hasText(value: string | null | undefined) {
  return typeof value === "string" && value.trim().length > 0;
}

function getFullStandardSetupPolicy(packetPackage: string | null | undefined) {
  if (!packetPackage || !isRuntimePacketPackageKey(packetPackage)) {
    return null;
  }

  return getPackagePolicyByRuntimeKey(packetPackage).fullStandardSetup ?? null;
}

export function getFullStandardSetupReadiness(
  input: FullStandardSetupReadinessInput,
): FullStandardSetupReadiness {
  const blockers: FullStandardSetupBlockerCode[] = [];
  const addBlocker = (code: FullStandardSetupBlockerCode) => {
    if (!blockers.includes(code)) {
      blockers.push(code);
    }
  };

  if (!input.hasPacketSetup) {
    addBlocker("packet_setup_missing");
  }

  const policy = getFullStandardSetupPolicy(input.packetPackage);

  if (!policy) {
    addBlocker("full_standard_setup_unsupported");
  }

  if (input.signatureRequired === null || input.signatureRequired === undefined) {
    addBlocker("signature_policy_unspecified");
  }

  if (!input.primarySignerRecipientId) {
    addBlocker("primary_signer_not_selected");
  } else if (input.primarySignerScopeInvalid) {
    addBlocker("primary_signer_scope_invalid");
  } else if (!input.primarySigner) {
    addBlocker("primary_signer_not_selected");
  } else {
    if (
      !hasText(input.primarySigner.firstName) ||
      !hasText(input.primarySigner.lastName) ||
      !hasText(input.primarySigner.email)
    ) {
      addBlocker("primary_signer_incomplete");
    }
  }

  if (input.signerIsOwner === null || input.signerIsOwner === undefined) {
    addBlocker("signer_is_owner_unspecified");
  } else if (input.signerIsOwner !== true) {
    addBlocker("signer_is_owner_not_enabled");
  }

  if (input.configuredOwnerCount === null || input.configuredOwnerCount === undefined) {
    addBlocker("configured_owner_count_missing");
  } else if (input.configuredOwnerCount !== 1) {
    addBlocker("configured_owner_count_invalid");
  }

  if (input.signerIsOwner === true && !input.ownerOneInitializedAt) {
    addBlocker("owner_one_initialization_pending");
  }

  return {
    ready: blockers.length === 0,
    blockers: blockers.map((code) => ({
      code,
      messageKey: blockerMessageKeys[code],
    })),
  };
}
