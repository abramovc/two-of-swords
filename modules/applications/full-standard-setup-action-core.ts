import { randomUUID } from "crypto";

import type { AppContext } from "@/lib/visibility";
import { assertActiveApplicationForMutation } from "@/lib/visibility";
import { getFullStandardSetupReadModel } from "@/modules/applications/full-standard-setup-read-model";
import {
  getFullStandardSetupReadiness,
  type FullStandardSetupReadiness,
} from "@/modules/applications/full-standard-setup";
import { persistFullStandardPacketSetup } from "@/modules/applications/full-standard-setup-write";
import { getSafeFullStandardSetupPersistenceDiagnostic } from "@/modules/applications/full-standard-setup-diagnostics";
import { getDb } from "@/db/client";

export type SaveFullStandardPacketSetupResult = {
  error: string | null;
  fieldErrors: Partial<
    Record<
      | "legalBusinessName"
      | "primaryOwnerFirstName"
      | "primaryOwnerLastName"
      | "primaryOwnerEmail",
      string
    >
  >;
  readiness: FullStandardSetupReadiness | null;
};

export type SaveFullStandardPacketSetupInput = {
  applicationId: string;
  legalBusinessName: string;
  primaryOwnerFirstName: string;
  primaryOwnerLastName: string;
  primaryOwnerEmail: string;
};

type SaveFullStandardPacketSetupDependencies = {
  getCurrentAppContext: () => Promise<AppContext>;
  revalidatePath: (path: string) => void;
};

const unavailableError = "Full Standard packet setup is not available for this application.";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * Shared by the server action and focused integration coverage. The injected
 * context reader leaves Clerk at the action edge while retaining the actual
 * Application authorization query and persistence ordering.
 */
export async function saveFullStandardPacketSetupActionCore(
  input: SaveFullStandardPacketSetupInput,
  dependencies: SaveFullStandardPacketSetupDependencies,
): Promise<SaveFullStandardPacketSetupResult> {
  const fieldErrors: SaveFullStandardPacketSetupResult["fieldErrors"] = {};
  const legalBusinessName = input.legalBusinessName.trim();
  const primaryOwnerFirstName = input.primaryOwnerFirstName.trim();
  const primaryOwnerLastName = input.primaryOwnerLastName.trim();
  const primaryOwnerEmail = input.primaryOwnerEmail.trim();

  if (!legalBusinessName) {
    fieldErrors.legalBusinessName = "Legal business name is required.";
  }
  if (!primaryOwnerFirstName) {
    fieldErrors.primaryOwnerFirstName = "First name is required.";
  }
  if (!primaryOwnerLastName) {
    fieldErrors.primaryOwnerLastName = "Last name is required.";
  }
  if (!primaryOwnerEmail) {
    fieldErrors.primaryOwnerEmail = "Primary owner email is required.";
  } else if (!isValidEmail(primaryOwnerEmail)) {
    fieldErrors.primaryOwnerEmail = "Enter a valid email address.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { error: null, fieldErrors, readiness: null };
  }

  const appContext = await dependencies.getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId: input.applicationId,
  });

  if (!activeApplication.ok) {
    return { error: unavailableError, fieldErrors: {}, readiness: null };
  }

  // This is the same lifecycle boundary that controls whether the card is
  // rendered. It deliberately does not re-check the creation pilot allowlist.
  const eligibility = await getFullStandardSetupReadModel({
    applicationId: input.applicationId,
    appContext,
  });

  if (!eligibility) {
    return { error: unavailableError, fieldErrors: {}, readiness: null };
  }

  let persistedSetup;
  try {
    persistedSetup = await persistFullStandardPacketSetup(getDb(), {
      applicationId: input.applicationId,
      organizationId: appContext.organization.id,
      recipientId: randomUUID(),
      expectedSigningAuthority: eligibility.signingWriteAuthority,
      legalBusinessName,
      primaryOwnerFirstName,
      primaryOwnerLastName,
      primaryOwnerEmail,
    });
  } catch (error) {
    console.error("Full Standard packet setup persistence failed", {
      operation: "save_full_standard_packet_setup",
      phase: "persist_setup",
      applicationId: input.applicationId,
      ...getSafeFullStandardSetupPersistenceDiagnostic(error),
    });
    return {
      error: "Full Standard packet setup could not be saved.",
      fieldErrors: {},
      readiness: null,
    };
  }

  if (!persistedSetup.ok) {
    return { error: unavailableError, fieldErrors: {}, readiness: null };
  }

  const readiness = getFullStandardSetupReadiness({
    hasPacketSetup: true,
    packetPackage: persistedSetup.packetPackage,
    signatureRequired: persistedSetup.signatureRequired,
    primarySignerRecipientId: persistedSetup.primarySigner.id,
    primarySigner: persistedSetup.primarySigner,
    primarySignerScopeInvalid: false,
    signerIsOwner: persistedSetup.signerIsOwner,
    configuredOwnerCount: persistedSetup.configuredOwnerCount,
    ownerOneInitializedAt: persistedSetup.ownerOneInitializedAt,
  });

  dependencies.revalidatePath("/");
  dependencies.revalidatePath("/dashboard/applications");
  dependencies.revalidatePath("/applications");
  dependencies.revalidatePath(`/dashboard/applications/${input.applicationId}`);
  dependencies.revalidatePath(`/applications/${input.applicationId}`);

  return { error: null, fieldErrors: {}, readiness };
}
