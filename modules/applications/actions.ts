"use server";
import type { NoteMention } from "@/modules/notes/mentions";

import { rejectLegacyNewWork } from "@/modules/applications/legacy-new-work";
import { acquireApplicationSignature } from "./signature-acquisition";
import { isDeepStrictEqual } from "node:util";
import {
  getApplicationCurrentAnswers,
  hasApplicationCurrentAnswers,
  updateApplicationCurrentAnswerRows,
} from "./fiserv-current-answers";
import { formatOperationalTimestamp } from "@/lib/datetime";
import { writeApplicationNote } from "./notes";
import {
  and,
  eq,
  isNull,
} from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import {
  applicationPacketSetups,
  applicationPricing,
  applications,
  merchants,
  type PublicSubmissionOwnerIdentityFieldKey,
} from "@/db/schema";
import { getCurrentAppContext } from "@/lib/app-context";
import {
  assertActiveApplicationForMutation,
  getActiveApplicationMutationWhere,
  isAdmin,
} from "@/lib/visibility";
import {
  getStandardPreApplicationAutosaveData,
  type StandardPreApplicationDraftData,
} from "@/modules/applications/standard-pre-application-draft";
import { type FiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  getStandardPublicFields,
  getStandardDraftPathStringValue,
  type StandardPublicSection,
} from "@/modules/applications/standard-pre-application-field-contract";
import {
  validateStandardPublicSection,
  validateStandardPublicField,
} from "@/modules/applications/standard-pre-application-field-validation";
import {
  getFiservPublicFields,
  getFiservDraftPathStringValue,
  type FiservMerchantSection,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  validateFiservPublicSection,
  validateFiservPublicField,
} from "@/modules/applications/fiserv-v2-field-validation";
import {
  validateFiservSetupPayload,
  getFiservSetupData,
  type FiservSetupData,
} from "@/modules/applications/fiserv-setup";
import {
  getFiservPricingContractVersion,
  validateFiservPricingPayload,
  getFiservPricingRevision,
  type FiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { assertSupportedFiservContractPair } from "@/modules/applications/fiserv-contract-pair";
import {
  isApplicationStatus,
  type ApplicationStatus,
} from "@/modules/applications/status";
import { updateApplicationStatusForContext } from "@/modules/applications/application-status-write";
import {
  archiveApplicationForContext,
  SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE,
} from "@/modules/applications/application-archive-write";
import {
  ACCEPTED_SIGNED_INPUT_LOCK_MESSAGE,
  updateFiservApplicationDraftInputsForContext,
  updateFiservApplicationPricingForContext,
  updateFiservApplicationSetupForContext,
} from "@/modules/applications/application-signed-input-write";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import {
  PublicSubmissionOwnerIdentityValidationError,
  upsertPublicSubmissionOwnerIdentityField,
  type PublicSubmissionOwnerIdentityFieldSummary,
} from "@/modules/online-forms/owner-identity-records";
import {
  saveFullStandardPacketSetupActionCore,
  type SaveFullStandardPacketSetupResult,
} from "@/modules/applications/full-standard-setup-action-core";
import { createFullStandardDraftActionCore } from "@/modules/applications/full-standard-draft-action-core";
import { ensureFullStandardCompletionLinkActionCore } from "@/modules/applications/full-standard-completion-link-action-core";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  promoteApplicationToMerchantActionCore,
  productionApplicationPromotionDependencies,
  type PromoteApplicationToMerchantInput,
  type PromoteApplicationToMerchantResult,
} from "@/modules/applications/application-promotion-action-core";

const INTERNAL_PAYMENT_MIX_TOTAL_MESSAGE = "Payment mix must total 100%.";

export type CreateStandardPreApplicationPacketLinkResult = {
  error: string | null;
  applicationId: string | null;
  applicationPath: string | null;
  publicPath: string | null;
};

export type EnsureFullStandardCompletionLinkActionResult = {
  error: string | null;
  url: string | null;
};

async function getCurrentRequestOrigin() {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");

  return host ? `${protocol}://${host}` : "";
}

export type ApplicationDetailSectionDataId =
  | "business"
  | "owners"
  | "processing"
  | "bank";

export type UpdateStandardPreApplicationDraftSectionResult = {
  currentAnswers?: Record<string, unknown>;
  error: string | null;
  fieldErrors: Record<string, string>;
};

type MerchantPrefillFieldKey = "businessPhone" | "businessEmail" | "website";

export type UpdateApplicationPrefillResult = {
  error: string | null;
  fieldErrors: Partial<Record<MerchantPrefillFieldKey, string>>;
};

export type UpdateApplicationFiservPricingResult = {
  error: string | null;
};

export type UpdateApplicationFiservEquipmentResult = {
  error: string | null;
};

export type UpdateApplicationOwnerIdentityFieldResult = {
  error: string | null;
  fieldErrors: Partial<Record<"value", string>>;
  ownerIdentitySummary: PublicSubmissionOwnerIdentityFieldSummary | null;
};

export type { SaveFullStandardPacketSetupResult };

export type CreateApplicationNoteResult = {
  error: string | null;
  errorCode?: "invalid" | "denied" | "read_only" | "unconfirmed";
  note: { id: string; who: string; when: string; body: string; mentions?: NoteMention[]; createdAt: string } | null;
};

export type { PromoteApplicationToMerchantResult };

export type UpdateApplicationStatusResult = {
  error: string | null;
  errorCode:
    | "signed_submission_boundary"
    | "signed_pre_submission_boundary"
    | null;
  application: {
    id: string;
    status: ApplicationStatus;
    statusChangedAt: string;
    updatedAt: string;
    changed: boolean;
  } | null;
};

export type ArchiveApplicationResult = {
  error: string | null;
  errorCode: "signed_finalization_incomplete" | null;
  application: {
    id: string;
    archivedAt: string;
    archivedByUserId: string;
    updatedAt: string;
    changed: boolean;
  } | null;
};

type ApplicationDetailDataRowInput = {
  fieldKey?: string;
  label: string;
  value?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatApplicationNoteDateTime(value: Date) {
  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function revalidateApplicationArchiveSurfaces({
  applicationId,
  merchantId
}: {
  applicationId: string;
  merchantId?: string | null;
}) {
  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);
  revalidatePath("/dashboard/documents");
  revalidatePath("/documents");
  revalidatePath(`/dashboard/documents/${applicationId}`);
  revalidatePath(`/documents/${applicationId}`);
  revalidatePath("/merchants");

  if (merchantId) {
    revalidatePath(`/merchants/${merchantId}`);
    revalidatePath(`/dashboard/merchants/${merchantId}`);
  }
}

export async function archiveApplicationAction({
  applicationId
}: {
  applicationId: string;
}): Promise<ArchiveApplicationResult> {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    return {
      error: "Only admins can archive Applications.",
      errorCode: null,
      application: null
    };
  }

  const db = getDb();
  const archiveWrite = await archiveApplicationForContext(db, {
    applicationId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    actorIsAdmin: true
  });

  if (!archiveWrite.ok) {
    if (archiveWrite.code === "signed_finalization_incomplete") {
      return {
        error: SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE,
        errorCode: "signed_finalization_incomplete",
        application: null
      };
    }

    return {
      error:
        archiveWrite.code === "not_found"
          ? "Application not found."
          : archiveWrite.code === "not_authorized"
            ? "Only admins can archive Applications."
            : "Application could not be archived. Try again.",
      errorCode: null,
      application: null
    };
  }

  const archivedApplication = archiveWrite.application;
  if (archivedApplication.changed) {
    revalidateApplicationArchiveSurfaces({
      applicationId: archivedApplication.id,
      merchantId: archivedApplication.merchantId
    });
  }

  return {
    error: null,
    errorCode: null,
    application: {
      id: archivedApplication.id,
      archivedAt: archivedApplication.archivedAt.toISOString(),
      archivedByUserId: archivedApplication.archivedByUserId,
      updatedAt: archivedApplication.updatedAt.toISOString(),
      changed: archivedApplication.changed
    }
  };
}

export async function promoteApplicationToMerchantAction(
  input: PromoteApplicationToMerchantInput
): Promise<PromoteApplicationToMerchantResult> {
  let resolvedContext: Awaited<ReturnType<typeof getCurrentAppContext>> | null = null;
  const getActionContext = async () => {
    resolvedContext ??= await getCurrentAppContext();
    return resolvedContext;
  };
  const result = await promoteApplicationToMerchantActionCore(input, {
    ...productionApplicationPromotionDependencies,
    getCurrentAppContext: getActionContext
  });

  if (!result.merchantId || !result.merchantPath || !result.status) {
    return result;
  }

  revalidatePath("/");
  revalidatePath("/activity");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${input.applicationId}`);
  revalidatePath("/applications");
  revalidatePath(`/applications/${input.applicationId}`);
  revalidatePath("/dashboard/merchants");
  revalidatePath(`/dashboard/merchants/${result.merchantId}`);
  revalidatePath("/merchants");
  revalidatePath(result.merchantPath);

  return result;
}

export async function createApplicationNoteAction({ applicationId, id, body, mentions }: {
  applicationId: string; id: string; body: string; mentions?: NoteMention[];
}): Promise<CreateApplicationNoteResult> {
  const context = await getCurrentAppContext();
  const result = await writeApplicationNote({
    actor: { organizationId: context.organization.id, userId: context.user.id },
    applicationId, input: { id, body, mentions },
  });
  if (!result.ok) return { error: result.message, errorCode: result.error, note: null };
  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath(`/applications/${applicationId}`);
  revalidatePath("/merchants", "layout");
  revalidatePath("/dashboard/merchants", "layout");
  return { error: null, note: {
    id: result.note.id, body: result.note.body, mentions: result.note.mentions,
    who: result.note.author, createdAt: result.note.createdAt,
    when: formatApplicationNoteDateTime(new Date(result.note.createdAt)),
  } };
}

export async function updateApplicationStatusAction({
  applicationId,
  status
}: {
  applicationId: string;
  status: string;
}): Promise<UpdateApplicationStatusResult> {
  if (!isApplicationStatus(status)) {
    return {
      error: "Unsupported Application status.",
      errorCode: null,
      application: null
    };
  }

  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    return {
      error: activeApplication.error,
      errorCode: null,
      application: null
    };
  }

  const statusWrite = await updateApplicationStatusForContext(getDb(), {
    applicationId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    actorIsAdmin: isAdmin(appContext),
    status
  });

  if (!statusWrite.ok) {
    if (statusWrite.code === "signed_submission_boundary") {
      return {
        error: "Accepted signing must establish Submitted for this Application.",
        errorCode: "signed_submission_boundary",
        application: null
      };
    }
    if (statusWrite.code === "signed_pre_submission_boundary") {
      return {
        error: "A signed Application cannot return to a pre-submission status.",
        errorCode: "signed_pre_submission_boundary",
        application: null
      };
    }
    return {
      error: "Application status could not be updated.",
      errorCode: null,
      application: null
    };
  }

  const application = statusWrite.application;

  if (
    application.changed &&
    application.previousStatus !== "submitted" &&
    application.status === "submitted"
  ) {
    await sendApplicationSubmittedNotification({
      applicationId: application.id,
      organizationId: appContext.organization.id,
      source: "manual_status",
      submittedAt: application.statusChangedAt
    });
  }

  if (application.changed) {
    revalidatePath("/");
    revalidatePath("/dashboard/applications");
    revalidatePath(`/dashboard/applications/${application.id}`);
    revalidatePath("/applications");
    revalidatePath(`/applications/${application.id}`);
  }

  return {
    error: null,
    errorCode: null,
    application: {
      id: application.id,
      status: application.status,
      statusChangedAt: application.statusChangedAt.toISOString(),
      updatedAt: application.updatedAt.toISOString(),
      changed: application.changed
    }
  };
}

export async function createApplicationDraft() {
  rejectLegacyNewWork();
}

export async function createFullStandardDraftAction({
  signatureRequired,
  startOperationId,
  legalBusinessName,
}: {
  signatureRequired: boolean;
  startOperationId: string;
  legalBusinessName?: string;
}) {
  if (signatureRequired !== false || !startOperationId) return { applicationId: null, error: "Unable to create a Full Standard draft." };
  const result = await createFullStandardDraftActionCore({ signatureRequired, startOperationId, legalBusinessName });

  if (!result.applicationId) {
    return result;
  }

  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath("/applications");
  revalidatePath(`/applications/${result.applicationId}`);

  return result;
}

function getRequiredFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    throw new Error(`${fieldName} is required.`);
  }

  const trimmedValue = value.trim();

  if (!trimmedValue) {
    throw new Error(`${fieldName} is required.`);
  }

  return trimmedValue;
}

export async function saveFullStandardPacketSetup({
  applicationId,
  legalBusinessName,
  primaryOwnerFirstName,
  primaryOwnerLastName,
  primaryOwnerEmail,
}: {
  applicationId: string;
  legalBusinessName: string;
  primaryOwnerFirstName: string;
  primaryOwnerLastName: string;
  primaryOwnerEmail: string;
}): Promise<SaveFullStandardPacketSetupResult> {
  return saveFullStandardPacketSetupActionCore(
    {
      applicationId,
      legalBusinessName,
      primaryOwnerFirstName,
      primaryOwnerLastName,
      primaryOwnerEmail,
    },
    { getCurrentAppContext, revalidatePath },
  );
}

/** Ensures the durable Full Standard packet entrance used by Application Detail. */
export async function ensureFullStandardCompletionLinkAction({
  applicationId,
}: {
  applicationId: string;
}): Promise<EnsureFullStandardCompletionLinkActionResult> {
  const result = await ensureFullStandardCompletionLinkActionCore(
    { applicationId },
    { getCurrentAppContext },
  );

  if (!result.publicPath) {
    return { error: result.error, url: null };
  }

  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);

  const origin = await getCurrentRequestOrigin();

  return { error: null, url: `${origin}${result.publicPath}` };
}

export async function createStandardPreApplicationPacketLink({
  businessDba,
  firstName,
  lastName,
  email,
}: {
  businessDba: string;
  firstName: string;
  lastName: string;
  email: string;
}): Promise<CreateStandardPreApplicationPacketLinkResult> {
  void businessDba;
  void firstName;
  void lastName;
  void email;
  rejectLegacyNewWork();
}

export async function createFiservPacketLink({
  businessDba,
  firstName,
  lastName,
  email,
  pricing,
}: {
  businessDba: string;
  firstName: string;
  lastName: string;
  email: string;
  pricing: FiservPricingPayload;
}): Promise<CreateStandardPreApplicationPacketLinkResult> {
  void businessDba;
  void firstName;
  void lastName;
  void email;
  void pricing;
  rejectLegacyNewWork();
}

function getDraftRowsForApplicationDraftUpdate({
  packetPackage,
  section,
  rows
}: {
  packetPackage: string;
  section: ApplicationDetailSectionDataId;
  rows: ApplicationDetailDataRowInput[];
}) {
  if (
    (packetPackage === "fiserv" || packetPackage === "pre_application") &&
    section === "owners"
  ) {
    return rows.filter(
      (row) =>
        row.fieldKey !== "owner_date_of_birth" && row.fieldKey !== "owner_ssn"
    );
  }

  return rows;
}

function getStandardValidationSection(section: ApplicationDetailSectionDataId) {
  if (section === "business") {
    return "business";
  }

  if (section === "owners") {
    return "owner";
  }

  if (section === "processing") {
    return "processing";
  }

  return null;
}

function getFiservValidationSection(
  section: ApplicationDetailSectionDataId
): FiservMerchantSection {
  return section === "owners" ? "owner" : section;
}

function mapStandardFieldErrorsToInternalRows({
  section,
  fieldErrors
}: {
  section: StandardPublicSection;
  fieldErrors: Record<string, string>;
}) {
  const fields = getStandardPublicFields(section);

  return Object.entries(fieldErrors).reduce<Record<string, string>>(
    (errors, [fieldName, message]) => {
      const field = fields.find((candidate) => candidate.fieldName === fieldName);
      errors[field?.id ?? fieldName] = message;

      return errors;
    },
    {}
  );
}

function mapFiservFieldErrorsToInternalRows({
  section,
  fieldErrors,
  contractVersion
}: {
  section: FiservMerchantSection;
  fieldErrors: Record<string, string>;
  contractVersion: FiservApplicationFieldContractVersion;
}) {
  const fields = getFiservPublicFields(section, contractVersion);

  return Object.entries(fieldErrors).reduce<Record<string, string>>(
    (errors, [fieldName, message]) => {
      for (const field of fields) {
        if (field.compositeChildren) {
          const child = field.compositeChildren.find(
            (candidate) => candidate.publicFormFieldName === fieldName
          );

          if (child) {
            errors[child.id] = message;
            return errors;
          }
        }

        if (field.publicFormFieldName === fieldName) {
          errors[field.fieldKey] = message;
          return errors;
        }
      }

      errors[fieldName] = message;

      return errors;
    },
    {}
  );
}

function getStandardInternalValidationValues({
  section,
  source
}: {
  section: StandardPublicSection;
  source: StandardPreApplicationDraftData;
}) {
  const autosaveSource = getStandardPreApplicationAutosaveData(source);

  return getStandardPublicFields(section).reduce<{
    values: Record<string, string>;
    providedFieldNames: Set<string>;
  }>(
    (state, field) => {
      const value = getStandardDraftPathStringValue(
        autosaveSource,
        field.draftPath
      );

      state.values[field.fieldName] = value;

      if (value.trim()) {
        state.providedFieldNames.add(field.fieldName);
      }

      return state;
    },
    {
      values: {},
      providedFieldNames: new Set<string>()
    }
  );
}

function getFiservInternalValidationValues({
  section,
  source
}: {
  section: FiservMerchantSection;
  source: FiservDraftData;
}) {
  const contractVersion = getFiservApplicationFieldContractVersion(source);

  const state = getFiservPublicFields(section, contractVersion).reduce<{
    values: Record<string, string>;
    providedFieldNames: Set<string>;
  }>(
    (state, field) => {
      if (field.compositeChildren) {
        for (const child of field.compositeChildren) {
          const value = getFiservDraftPathStringValue(source, child.draftPath);
          state.values[child.publicFormFieldName] = value;

          if (value.trim()) {
            state.providedFieldNames.add(child.publicFormFieldName);
          }
        }

        return state;
      }

      if (!field.publicFormFieldName) {
        return state;
      }

      const value = getFiservDraftPathStringValue(source, field.draftPath);
      state.values[field.publicFormFieldName] = value;

      if (value.trim()) {
        state.providedFieldNames.add(field.publicFormFieldName);
      }

      return state;
    },
    {
      values: {},
      providedFieldNames: new Set<string>()
    }
  );

  if (
    usesModernFiservProcessingContract(contractVersion) &&
    section === "processing" &&
    source.processing.currentlyProcessesCreditCards === true
  ) {
    state.providedFieldNames.add("currentProcessor");
  }

  return state;
}

function filterInternalProvidedValueErrors({
  fieldErrors,
  providedFieldNames
}: {
  fieldErrors: Record<string, string>;
  providedFieldNames: Set<string>;
}) {
  return Object.fromEntries(
    Object.entries(fieldErrors).filter(([fieldName]) =>
      providedFieldNames.has(fieldName)
    )
  );
}

function normalizeInternalPaymentMixPercent(value: string) {
  return value.replace(/[^\d.]/g, "");
}

function isValidInternalPaymentMixPercent(value: string) {
  const normalizedValue = normalizeInternalPaymentMixPercent(value);

  if (!/^\d{1,3}$/.test(normalizedValue)) {
    return false;
  }

  const numericValue = Number(normalizedValue);

  return numericValue >= 0 && numericValue <= 100;
}

function getInternalPaymentMixTotalErrors({
  fieldNames,
  values,
  providedFieldNames
}: {
  fieldNames: string[];
  values: Record<string, string>;
  providedFieldNames: Set<string>;
}) {
  const providedPaymentMixFields = fieldNames.filter((fieldName) =>
    providedFieldNames.has(fieldName)
  );

  if (providedPaymentMixFields.length === 0) {
    return {};
  }

  const providedValuesAreValid = providedPaymentMixFields.every((fieldName) =>
    isValidInternalPaymentMixPercent(values[fieldName] ?? "")
  );

  if (!providedValuesAreValid) {
    return {};
  }

  const paymentMixTotal = fieldNames.reduce(
    (currentTotal, fieldName) =>
      currentTotal +
      Number(normalizeInternalPaymentMixPercent(values[fieldName] ?? "") || "0"),
    0
  );

  if (paymentMixTotal === 100) {
    return {};
  }

  return Object.fromEntries(
    providedPaymentMixFields.map((fieldName) => [
      fieldName,
      INTERNAL_PAYMENT_MIX_TOTAL_MESSAGE
    ])
  );
}

function getStandardInternalPaymentMixFieldNames() {
  return getStandardPublicFields("processing")
    .filter((field) => field.validationGroup === "paymentMix")
    .map((field) => field.fieldName);
}

function getFiservInternalPaymentMixFieldNames(
  contractVersion: FiservApplicationFieldContractVersion
) {
  return getFiservPublicFields("processing", contractVersion).flatMap(
    (field) => {
      if (field.compositeChildren) {
        return field.compositeChildren
          .filter(
            (child) =>
              (child.validationGroup ?? field.validationGroup) === "paymentMix"
          )
          .map((child) => child.publicFormFieldName);
      }

      return field.validationGroup === "paymentMix" && field.publicFormFieldName
        ? [field.publicFormFieldName]
        : [];
    }
  );
}

function getApplicationDraftValidationFieldErrors({
  packetPackage,
  section,
  draftData
}: {
  packetPackage: string;
  section: ApplicationDetailSectionDataId;
  draftData: StandardPreApplicationDraftData | FiservDraftData;
}) {
  if (packetPackage === "pre_application") {
    const standardSection = getStandardValidationSection(section);

    if (!standardSection) {
      return {};
    }

    const { values, providedFieldNames } = getStandardInternalValidationValues({
      section: standardSection,
      source: draftData as StandardPreApplicationDraftData
    });
    const validation = validateStandardPublicSection({
      section: standardSection,
      values
    });
    const fieldErrors = filterInternalProvidedValueErrors({
      fieldErrors: validation.fieldErrors,
      providedFieldNames
    });
    const paymentMixFieldErrors =
      standardSection === "processing"
        ? getInternalPaymentMixTotalErrors({
            fieldNames: getStandardInternalPaymentMixFieldNames(),
            values,
            providedFieldNames
          })
        : {};

    if (standardSection === "owner") {
      delete fieldErrors.dateOfBirth;
    }

    return mapStandardFieldErrorsToInternalRows({
      section: standardSection,
      fieldErrors: {
        ...fieldErrors,
        ...paymentMixFieldErrors
      }
    });
  }

  if (packetPackage === "fiserv") {
    const fiservSection = getFiservValidationSection(section);
    const contractVersion = getFiservApplicationFieldContractVersion(draftData);
    const { values, providedFieldNames } = getFiservInternalValidationValues({
      section: fiservSection,
      source: draftData as FiservDraftData
    });
    const validation = validateFiservPublicSection({
      section: fiservSection,
      values,
      contractVersion,
      phase: "partial_save",
    });
    const fieldErrors =
      contractVersion === 3
        ? validation.fieldErrors
        : filterInternalProvidedValueErrors({
            fieldErrors: validation.fieldErrors,
            providedFieldNames
          });
    const paymentMixFieldErrors =
      fiservSection === "processing"
        ? getInternalPaymentMixTotalErrors({
            fieldNames: getFiservInternalPaymentMixFieldNames(contractVersion),
            values,
            providedFieldNames
          })
        : {};

    return mapFiservFieldErrorsToInternalRows({
      section: fiservSection,
      contractVersion,
      fieldErrors: {
        ...fieldErrors,
        ...paymentMixFieldErrors
      }
    });
  }

  return {};
}

function getMerchantPrefillFieldErrors({
  packetPackage,
  businessPhone,
  businessEmail,
  website
}: {
  packetPackage: string | null;
  businessPhone: string;
  businessEmail: string;
  website: string;
}) {
  const fieldErrors: UpdateApplicationPrefillResult["fieldErrors"] = {};
  const addOptionalError = ({
    fieldKey,
    value,
    error
  }: {
    fieldKey: MerchantPrefillFieldKey;
    value: string;
    error: string | null;
  }) => {
    if (value.trim() && error) {
      fieldErrors[fieldKey] = error;
    }
  };

  if (packetPackage === "fiserv") {
    addOptionalError({
      fieldKey: "businessPhone",
      value: businessPhone,
      error: validateFiservPublicField({
        section: "business",
        fieldName: "phone",
        value: businessPhone
      })
    });
    addOptionalError({
      fieldKey: "businessEmail",
      value: businessEmail,
      error: validateFiservPublicField({
        section: "business",
        fieldName: "businessEmail",
        value: businessEmail
      })
    });
    addOptionalError({
      fieldKey: "website",
      value: website,
      error: validateFiservPublicField({
        section: "business",
        fieldName: "website",
        value: website
      })
    });

    return fieldErrors;
  }

  addOptionalError({
    fieldKey: "businessPhone",
    value: businessPhone,
    error: validateStandardPublicField({
      section: "business",
      fieldName: "phone",
      value: businessPhone
    })
  });
  addOptionalError({
    fieldKey: "businessEmail",
    value: businessEmail,
    error: validateStandardPublicField({
      section: "owner",
      fieldName: "email",
      value: businessEmail
    })
  });
  addOptionalError({
    fieldKey: "website",
    value: website,
    error: validateStandardPublicField({
      section: "business",
      fieldName: "website",
      value: website
    })
  });

  return fieldErrors;
}

export async function updateStandardPreApplicationDraftSection({
  applicationId,
  section,
  rows,
  expectedAnswers,
  expectedSubmissionId,
  expectedSigningAuthority,
}: {
  applicationId: string;
  expectedAnswers?: Record<string, unknown>;
  expectedSubmissionId?: string | null;
  expectedSigningAuthority?: string;
  section: ApplicationDetailSectionDataId;
  rows: ApplicationDetailDataRowInput[];
}): Promise<UpdateStandardPreApplicationDraftSectionResult> {
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId,
  });

  if (!activeApplication.ok) {
    return { error: activeApplication.error, fieldErrors: {} };
  }

  const db = getDb();
  const [application] = await db
    .select({
      id: applications.id,
      draftData: applications.draftData,
      packetPackage: applicationPacketSetups.packetPackage,
    })
    .from(applications)
    .innerJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId),
      ),
    )
    .where(and(eq(applications.id, applicationId), getActiveApplicationMutationWhere(appContext)));

  if (!application) {
    return { error: "Application not found.", fieldErrors: {} };
  }

  const canonical =
    application.packetPackage === "fiserv" && hasApplicationCurrentAnswers(application.draftData);
  if (!canonical)
    return { error: "Historical Application answers are read-only.", fieldErrors: {} };
  if (
    !expectedAnswers ||
    !isDeepStrictEqual(
      JSON.parse(JSON.stringify(expectedAnswers)),
      JSON.parse(JSON.stringify(getApplicationCurrentAnswers(application.draftData))),
    )
  ) {
    return {
      error: "Application details changed while you were editing. Reload and try again.",
      fieldErrors: {},
    };
  }

  const draftRows = getDraftRowsForApplicationDraftUpdate({
    packetPackage: application.packetPackage,
    section,
    rows,
  });
  const draftData = updateApplicationCurrentAnswerRows(application.draftData, section, draftRows);
  const fieldErrors = getApplicationDraftValidationFieldErrors({
    packetPackage: application.packetPackage,
    section,
    draftData: getApplicationCurrentAnswers(draftData),
  });

  if (Object.keys(fieldErrors).length > 0) {
    return {
      error: null,
      fieldErrors,
    };
  }

  const now = new Date();

  const result = await updateFiservApplicationDraftInputsForContext(db, {
    applicationId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    actorIsAdmin: isAdmin(appContext),
    expectedSubmissionId,
    expectedSigningAuthority,
    expectedDraftData: isRecord(application.draftData) ? application.draftData : {},
    draftData,
    syncOwner: canonical && section === "owners",
    now,
  });

  if (!result.ok) {
    return {
      error:
        result.code === "accepted_signed_input_lock"
          ? ACCEPTED_SIGNED_INPUT_LOCK_MESSAGE
          : result.code === "stale_source"
            ? "Application details changed while you were editing. Refresh and try again."
            : result.code === "not_fiserv"
              ? "This application does not support draft editing yet."
              : "Application not found.",
      fieldErrors: {},
    };
  }
  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath("/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath(`/applications/${applicationId}`);

  return {
    error: null,
    fieldErrors: {},
    ...(canonical ? { currentAnswers: getApplicationCurrentAnswers(draftData) } : {}),
  };
}

export async function updateApplicationOwnerIdentityField({
  applicationId,
  ownerIndex,
  fieldKey,
  value
}: {
  applicationId: string;
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  value: string;
}): Promise<UpdateApplicationOwnerIdentityFieldResult> {
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    return {
      error: activeApplication.error,
      fieldErrors: {},
      ownerIdentitySummary: null
    };
  }

  const application = await getApplicationForOrganization({
    applicationId,
    appContext
  });

  if (!application) {
    return {
      error: "Application not found.",
      fieldErrors: {},
      ownerIdentitySummary: null
    };
  }

  const canReplaceOwnerIdentityField = false;

  if (!canReplaceOwnerIdentityField) {
    return {
      error: "Owner identity replacement is not available for this application field.",
      fieldErrors: {},
      ownerIdentitySummary: null
    };
  }

  if (!application.publicSubmission?.id) {
    return {
      error:
        "This application is not linked to a public submission session yet.",
      fieldErrors: {},
      ownerIdentitySummary: null
    };
  }

  try {
    const ownerIdentitySummary =
      await upsertPublicSubmissionOwnerIdentityField({
        organizationId: appContext.organization.id,
        publicSubmissionSessionId: application.publicSubmission.id,
        ownerIndex,
        fieldKey,
        value,
        updatedByUserId: appContext.user.id
      });

    revalidatePath("/");
    revalidatePath("/dashboard/applications");
    revalidatePath("/applications");
    revalidatePath(`/dashboard/applications/${application.id}`);
    revalidatePath(`/applications/${application.id}`);

    return {
      error: null,
      fieldErrors: {},
      ownerIdentitySummary
    };
  } catch (error) {
    if (error instanceof PublicSubmissionOwnerIdentityValidationError) {
      return {
        error: null,
        fieldErrors: {
          value: error.fieldErrors.value
        },
        ownerIdentitySummary: null
      };
    }

    return {
      error:
        "Owner identity information could not be saved securely. Please try again.",
      fieldErrors: {},
      ownerIdentitySummary: null
    };
  }
}

export async function updateApplicationFiservPricing({
  applicationId,
  pricing,
  expectedPricingData,
  expectedSigningAuthority,
}: {
  applicationId: string;
  pricing: FiservPricingPayload;
  expectedPricingData?: Record<string, unknown> | null;
  expectedSigningAuthority?: string;
}): Promise<UpdateApplicationFiservPricingResult> {
  const appContext = await getCurrentAppContext();
  const validatedPricing = validateFiservPricingPayload(pricing);

  if (validatedPricing.error || !validatedPricing.pricing) {
    return {
      error: validatedPricing.error ?? "Fiserv pricing could not be saved."
    };
  }

  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    return { error: activeApplication.error };
  }

  const db = getDb();
  const [persistedContract] = await db
    .select({
      draftData: applications.draftData,
      pricingData: applicationPricing.pricingData,
    })
    .from(applications)
    .leftJoin(
      applicationPricing,
      and(
        eq(applicationPricing.applicationId, applications.id),
        eq(applicationPricing.organizationId, applications.organizationId),
      ),
    )
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, appContext.organization.id),
      ),
    );

  try {
    const fieldContractVersion = getFiservApplicationFieldContractVersion(
      persistedContract?.draftData,
    );
    const persistedPricingContract = getFiservPricingContractVersion(
      persistedContract?.pricingData,
    );
    const submittedPricingContract = getFiservPricingContractVersion(
      validatedPricing.pricing.pricingData,
    );

    assertSupportedFiservContractPair({
      fieldContractVersion,
      pricingContract: persistedPricingContract,
    });
    if (submittedPricingContract !== persistedPricingContract || getFiservPricingRevision(persistedContract?.pricingData) !== getFiservPricingRevision(validatedPricing.pricing.pricingData)) {
      throw new Error("Pricing lineage changed.");
    }
  } catch {
    return { error: "Fiserv pricing contract lineage is incompatible." };
  }

  const now = new Date();
  const result = await updateFiservApplicationPricingForContext(db, {
    applicationId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    actorIsAdmin: isAdmin(appContext),
    pricing: validatedPricing.pricing,
    expectedPricingData,
    expectedSigningAuthority,
    now,
  });

  if (!result.ok) {
    return {
      error:
        result.code === "accepted_signed_input_lock"
          ? ACCEPTED_SIGNED_INPUT_LOCK_MESSAGE
          : result.code === "stale_source"
            ? "Pricing changed while you were editing. Reload and try again."
          : result.code === "not_fiserv"
            ? "Fiserv pricing can only be saved for Fiserv applications."
            : "Application not found.",
    };
  }

  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);

  return { error: null };
}

export async function updateApplicationFiservEquipment({
  applicationId,
  equipment,
  expectedSetup,
  expectedSigningAuthority,
}: {
  applicationId: string;
  equipment: FiservSetupData["equipment"];
  expectedSetup: Record<string, unknown> | null;
  expectedSigningAuthority: string;
}): Promise<UpdateApplicationFiservEquipmentResult> {
  const appContext = await getCurrentAppContext();
  // The obsolete full-setup action is retired. Old/stale callers cannot submit admin defaults.
  if (expectedSetup === undefined || !expectedSigningAuthority || !equipment || typeof equipment !== "object") {
    return { error: "Reload before editing Equipment." };
  }
  const application = await getApplicationForOrganization({ applicationId, appContext });
  if (!application || application.archivedAt) return { error: "Application not found." };
  const validatedSetup = validateFiservSetupPayload({
    adminDefaults: getFiservSetupData(application.draftData).adminDefaults,
    equipment,
  });

  if (validatedSetup.error || !validatedSetup.setup) {
    return {
      error: validatedSetup.error ?? "Fiserv setup could not be saved."
    };
  }

  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    return { error: activeApplication.error };
  }

  const db = getDb();
  const now = new Date();
  const result = await updateFiservApplicationSetupForContext(db, {
    applicationId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    actorIsAdmin: isAdmin(appContext),
    setup: validatedSetup.setup,
    expectedSetup,
    expectedSigningAuthority,
    now,
  });

  if (!result.ok) {
    return {
      error:
        result.code === "not_fiserv"
          ? "Fiserv setup can only be saved for Fiserv applications."
          : result.code === "stale_source"
            ? "Equipment or signing authority changed while you were editing. Reload and try again."
            : "Application not found.",
    };
  }

  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);

  return { error: null };
}

function getOptionalFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();

  return trimmedValue || null;
}

export async function createApplicationPacketDraft(formData: FormData) {
  void formData;
  rejectLegacyNewWork();
}

export async function updateApplicationPrefill(
  formData: FormData
): Promise<UpdateApplicationPrefillResult> {
  const applicationId = getRequiredFormText(formData, "applicationId");
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    notFound();
  }

  const db = getDb();

  const [application] = await db
    .select({
      id: applications.id,
      status: applications.status,
      merchantId: applications.merchantId,
      packetPackage: applicationPacketSetups.packetPackage
    })
    .from(applications)
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .where(
      and(
        eq(applications.id, applicationId),
        getActiveApplicationMutationWhere(appContext)
      )
    );

  if (!application) {
    notFound();
  }

  if (application.status !== "draft") {
    throw new Error("Only draft applications can be edited.");
  }

  if (!application.merchantId) {
    throw new Error(
      "Business prefill editing is available after this application is linked to a Merchant."
    );
  }

  const legalName = getRequiredFormText(formData, "legalName");
  const dbaName = getOptionalFormText(formData, "dbaName");
  const businessPhone = getOptionalFormText(formData, "businessPhone");
  const businessEmail = getOptionalFormText(formData, "businessEmail");
  const website = getOptionalFormText(formData, "website");
  const fieldErrors = getMerchantPrefillFieldErrors({
    packetPackage: application.packetPackage,
    businessPhone: businessPhone ?? "",
    businessEmail: businessEmail ?? "",
    website: website ?? ""
  });

  if (Object.keys(fieldErrors).length > 0) {
    return {
      error: "Check the highlighted business prefill fields.",
      fieldErrors
    };
  }

  const now = new Date();

  await db
    .update(merchants)
    .set({
      legalName,
      dbaName,
      businessPhone,
      businessEmail,
      website,
      updatedAt: now
    })
    .where(
      and(
        eq(merchants.id, application.merchantId),
        eq(merchants.organizationId, appContext.organization.id)
      )
    );

  await db
    .update(applications)
    .set({
      updatedAt: now
    })
    .where(
      and(
        eq(applications.id, application.id),
        eq(applications.organizationId, appContext.organization.id),
        isNull(applications.archivedAt)
      )
    );

  revalidatePath("/");
  revalidatePath(`/dashboard/applications/${application.id}`);

  return {
    error: null,
    fieldErrors: {}
  };
}

export async function moveApplicationToReview(formData: FormData) {
  const applicationId = getRequiredFormText(formData, "applicationId");
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId
  });

  if (!activeApplication.ok) {
    notFound();
  }

  const db = getDb();
  const now = new Date();

  const [visibleApplication] = await db
    .select({
      id: applications.id
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        getActiveApplicationMutationWhere(appContext)
      )
    );

  if (!visibleApplication) {
    notFound();
  }

  const [application] = await db
    .update(applications)
    .set({
      status: "in_review",
      statusChangedAt: now,
      updatedAt: now
    })
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, appContext.organization.id),
        isNull(applications.archivedAt),
        eq(applications.status, "draft")
      )
    )
    .returning({
      id: applications.id
    });

  if (!application) {
    notFound();
  }

  revalidatePath("/");
  revalidatePath(`/dashboard/applications/${application.id}`);
}

export async function addApplicationSignatureAction(applicationId: string) {
  const context = await getCurrentAppContext();
  const visible = await assertActiveApplicationForMutation({ appContext: context, applicationId });
  if (!visible.ok) return { error: "Signature cannot be added to this Application." };
  const acquisition = await acquireApplicationSignature(getDb(), {
    applicationId, organizationId: context.organization.id,
    actorUserId: context.user.id, actorIsAdmin: isAdmin(context),
  });
  if (!acquisition) return { error: "Signature cannot be added to this Application. Refresh and check its current state." };
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  return { error: null, acquisition: { ...acquisition, addedAt: new Date(acquisition.addedAt).toISOString() } };
}
