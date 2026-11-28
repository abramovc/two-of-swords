import { getEffectiveFiservDraftData } from "@/modules/applications/fiserv-draft";
import { InvalidFiservApplicationFieldContractError } from "@/modules/applications/fiserv-field-contract-version";

export const APPLICATION_QUEUE_MISSING_EMAIL_LABEL = "No email yet";

const DISPLAY_PLACEHOLDER_VALUES = new Set(["not filled yet"]);

export type ApplicationQueueMerchantEmail = {
  email: string | null;
  displayEmail: string;
};

export type ResolveApplicationQueueMerchantEmailInput = {
  packetPackage: string | null | undefined;
  draftData: unknown;
  publicSubmissionAutosaveData: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toOptionalEmail(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  if (DISPLAY_PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) {
    return null;
  }

  return trimmed || null;
}

function resolveFiservQueueMerchantEmail({
  draftData,
  publicSubmissionAutosaveData,
}: Pick<
  ResolveApplicationQueueMerchantEmailInput,
  "draftData" | "publicSubmissionAutosaveData"
>) {
  try {
    const effectiveDraft = getEffectiveFiservDraftData({
      draftData,
      autosaveData: publicSubmissionAutosaveData,
    });

    return (
      toOptionalEmail(effectiveDraft.owners[0]?.email) ??
      toOptionalEmail(effectiveDraft.business.email)
    );
  } catch (error) {
    if (error instanceof InvalidFiservApplicationFieldContractError) {
      return null;
    }

    throw error;
  }
}

function resolvePreApplicationQueueMerchantEmail({
  draftData,
  publicSubmissionAutosaveData,
}: Pick<
  ResolveApplicationQueueMerchantEmailInput,
  "draftData" | "publicSubmissionAutosaveData"
>) {
  const persistedDraft = isRecord(draftData) ? draftData : {};
  const persistedOwner = isRecord(persistedDraft.owner)
    ? persistedDraft.owner
    : {};
  const persistedOwnerEmail = toOptionalEmail(persistedOwner.email);

  if (persistedOwnerEmail) {
    return persistedOwnerEmail;
  }

  const autosave = isRecord(publicSubmissionAutosaveData)
    ? publicSubmissionAutosaveData
    : {};
  const autosaveOwners = autosave.owners;
  const autosaveOwner =
    Array.isArray(autosaveOwners) && isRecord(autosaveOwners[0])
      ? autosaveOwners[0]
      : {};

  return toOptionalEmail(autosaveOwner.email);
}

export function resolveApplicationQueueMerchantEmail({
  packetPackage,
  draftData,
  publicSubmissionAutosaveData,
}: ResolveApplicationQueueMerchantEmailInput): ApplicationQueueMerchantEmail {
  let email: string | null = null;

  if (packetPackage === "fiserv") {
    email = resolveFiservQueueMerchantEmail({
      draftData,
      publicSubmissionAutosaveData,
    });
  } else if (packetPackage === "pre_application") {
    email = resolvePreApplicationQueueMerchantEmail({
      draftData,
      publicSubmissionAutosaveData,
    });
  }

  return {
    email,
    displayEmail: email ?? APPLICATION_QUEUE_MISSING_EMAIL_LABEL,
  };
}
