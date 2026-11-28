"use server";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";

import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { revalidatePath } from "next/cache";
import { sql, and, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applications,
  onlineApplicationForms,
  publicSubmissionDocuments,
} from "@/db/schema";
import { getCurrentAppContext } from "@/lib/app-context";
import { assertActiveApplicationForMutation } from "@/lib/visibility";
import {
  getApplicationDocumentRequestRowsWithFiles,
  getDocumentRequestRowById,
  getOnlineFormDocumentRequestRowsWithFiles,
  createAgentDocumentRequestRow,
  createSupportingDocumentRequestRow,
  softRemoveDocumentRequestRow,
  updateDocumentRequestRowDetails,
} from "@/modules/online-forms/document-request-rows";
import {
  deletePrivatePublicSubmissionDocument,
  PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER,
  uploadPrivateApplicationDocument,
  validateDirectUploadedPrivateDocument,
  validatePublicSubmissionDocumentFile,
  sanitizeDocumentFilename,
  getExpectedDocumentMimeTypeForFilename,
  getPublicFormDocumentMaxUploadBytes,
} from "@/modules/online-forms/document-storage";
import {
  getApplicationForOrganization,
} from "@/modules/applications/queries";
import {
  getOnlineApplicationFormForOrganization,
} from "@/modules/online-forms/queries";
import {
  createDocumentPublicUploadLink,
  type DocumentPublicUploadLinkStatus,
  type CreatedDocumentPublicUploadLink,
} from "@/modules/online-forms/document-public-upload-links";
import {
  ensureActiveDocumentRequestRound,
  getCurrentActiveDocumentRequestRound,
  getDocumentRequestLinkForApplication,
  includeDocumentRequestRowInRound,
  listDocumentRequestRoundMembershipsForRows,
  removeDocumentRequestRowFromActiveRounds,
  removeDocumentRequestRowFromRound,
} from "@/modules/online-forms/document-request-rounds";

import {
  DOCUMENT_UPLOAD_ATTEMPT_PREFIX, getOwnedDocumentUploadAttempt,
  getCommittedUploadDocument, prepareDocumentUploadAttempt,
  removeEmptyAbandonedUploadGroup,
  type DocumentUploadAttempt, type DocumentUploadOwner,
} from "./document-upload-attempts";

import { writeAdditionalDocumentRequest } from "./additional-document-request-write";

type RequirementLevel = "requested" | "required";
type DocumentRequestScopeInput =
  | {
      scopeType: "application";
      scopeId: string;
    }
  | {
      scopeType: "online_form";
      scopeId: string;
    };

type DocumentRequestMutationResult = {
  error: string | null;
  linkId?: string | null;
  publicPath?: string | null;
};

type DirectDocumentUploadBlobInput = {
  attemptId: string;
  supportingRowId?: string | null;
  pathname: string;
  storageVersion?: string | null;
  originalFilename: string;
  sizeBytes: number;
  contentType?: string | null;
};

type FinalizeRequestedDocumentUploadInput = {
  applicationId: string;
  rowId: string;
  blob: DirectDocumentUploadBlobInput;
};

type FinalizeSupportingDocumentUploadInput = {
  applicationId: string;
  label: string;
  blobs: DirectDocumentUploadBlobInput[];
};

const REQUIREMENT_LEVELS = new Set<RequirementLevel>([
  "requested",
  "required",
]);
const SUPPORTING_DOCUMENT_UPLOAD_SAFE_ERROR =
  "Document could not be saved securely.";
const DOCUMENT_REQUEST_LINK_REQUIRED_ERROR =
  "Document-only link setup is required before adding documents to the merchant request.";
const APPLICATION_SUBMITTED_ROW_CHANGE_DISABLED_REASON =
  "Application status is submitted.";

type ApplicationDocumentMutationContext = NonNullable<
  Awaited<ReturnType<typeof getApplicationForOrganization>>
>;

type MutableApplicationDocumentContext = Exclude<
  Awaited<ReturnType<typeof getMutableApplicationDocumentScope>>,
  { error: string }
>;

type MutableDocumentRequestLink = {
  id: string;
  organizationId: string;
  applicationId: string;
  status: DocumentPublicUploadLinkStatus;
  requestMessage: string | null;
  tokenExpiresAt: Date | null;
  revokedAt: Date | null;
  submittedAt: Date | null;
};

function getRequestedRowManagementDisabledReason(
  application: ApplicationDocumentMutationContext,
) {
  if (
    application.status !== "draft" &&
    application.status !== "in_progress"
  ) {
    return APPLICATION_SUBMITTED_ROW_CHANGE_DISABLED_REASON;
  }

  return null;
}

function normalizeLabel(value: unknown) {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(/\s+/g, " ").trim().slice(0, 120);
}

function normalizeRequirementLevel(value: unknown): RequirementLevel | null {
  return typeof value === "string" && REQUIREMENT_LEVELS.has(value as RequirementLevel)
    ? (value as RequirementLevel)
    : null;
}

function getFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value : "";
}

function getFormFile(formData: FormData) {
  const value = formData.get("file");

  return value instanceof File ? value : null;
}

function getFormFiles(formData: FormData, fieldName: string) {
  return formData
    .getAll(fieldName)
    .filter((value): value is File => value instanceof File);
}

async function touchApplicationDocumentParent({
  organizationId,
  applicationId,
  now = new Date(),
}: {
  organizationId: string;
  applicationId: string;
  now?: Date;
}) {
  const db = getDb();

  await db
    .update(applications)
    .set({ updatedAt: now })
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, organizationId),
      ),
    );
}

async function touchOnlineFormDocumentParent({
  organizationId,
  onlineFormId,
  now = new Date(),
}: {
  organizationId: string;
  onlineFormId: string;
  now?: Date;
}) {
  const db = getDb();

  await db
    .update(onlineApplicationForms)
    .set({ updatedAt: now })
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        eq(onlineApplicationForms.organizationId, organizationId),
      ),
    );
}

async function touchDocumentScopeParent(
  context: Awaited<ReturnType<typeof getMutableDocumentScope>>,
  now = new Date(),
) {
  if ("error" in context) {
    return;
  }

  if ("application" in context) {
    await touchApplicationDocumentParent({
      organizationId: context.scope.organizationId,
      applicationId: context.application.id,
      now,
    });
    return;
  }

  await touchOnlineFormDocumentParent({
    organizationId: context.scope.organizationId,
    onlineFormId: context.onlineForm.id,
    now,
  });
}

async function getMutableApplicationDocumentScope(
  applicationId: string,
  options: {
    allowSubmittedUpload?: boolean;
  } = {},
) {
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId,
  });

  if (!activeApplication.ok) {
    return { error: activeApplication.error };
  }

  const application = await getApplicationForOrganization({
    appContext,
    applicationId,
  });

  if (!application) {
    return { error: "Application could not be found." as const };
  }

  if (application.draftData?.documentRequestOwnershipVersion !== undefined &&
      !applicationOwnsDocumentRequests(application.draftData)) {
    return { error: "Document ownership is unavailable." };
  }

  if (application.status !== "draft" && !options.allowSubmittedUpload) {
    return {
      error:
        "Adding and editing requested document rows is not available after submission.",
    } as const;
  }

  const packetPackage = application.packetSetup?.packetPackage ?? "";
  const publicSubmission = options.allowSubmittedUpload
    ? application.publicSubmission
    : application.publicSubmission &&
        application.publicSubmission.status !== "submitted"
      ? application.publicSubmission
      : null;

  if (publicSubmission && !applicationOwnsDocumentRequests(application.draftData)) {
    await getApplicationDocumentRequestRowsWithFiles({
      organizationId: appContext.organization.id,
      applicationId: application.id,
      packetPackage,
      publicSubmissionSession: {
        id: publicSubmission.id,
        organizationId: appContext.organization.id,
        formSnapshot: publicSubmission.formSnapshot,
      },
    });

    return {
      appContext,
      application,
      packetPackage,
      scope: {
        organizationId: appContext.organization.id,
        scopeType: "public_submission_session" as const,
        scopeId: publicSubmission.id,
        publicSubmissionSessionId: publicSubmission.id,
        applicationId: application.id,
      },
      publicSubmission,
    };
  }

  await getApplicationDocumentRequestRowsWithFiles({
    organizationId: appContext.organization.id,
    applicationId: application.id,
    packetPackage,
  });

  return {
    appContext,
    application,
    packetPackage,
    scope: {
      organizationId: appContext.organization.id,
      scopeType: "application" as const,
      scopeId: application.id,
      applicationId: application.id,
    },
    publicSubmission: null,
  };
}

async function getMutableOnlineFormDocumentScope(onlineFormId: string) {
  const appContext = await getCurrentAppContext();
  const onlineForm = await getOnlineApplicationFormForOrganization({
    appContext,
    onlineFormId,
  });

  if (!onlineForm) {
    return { error: "Online form could not be found." as const };
  }

  await getOnlineFormDocumentRequestRowsWithFiles({
    organizationId: appContext.organization.id,
    onlineApplicationFormId: onlineForm.id,
    packetPackage: onlineForm.packetPackage,
  });

  return {
    appContext,
    onlineForm,
    scope: {
      organizationId: appContext.organization.id,
      scopeType: "online_form" as const,
      scopeId: onlineForm.id,
      onlineApplicationFormId: onlineForm.id,
    },
  };
}

async function getMutableDocumentScope(input: DocumentRequestScopeInput) {
  if (input.scopeType === "application") {
    return getMutableApplicationDocumentScope(input.scopeId);
  }

  return getMutableOnlineFormDocumentScope(input.scopeId);
}

async function getMutableDocumentScopeForRequestedRowManagement(
  input: DocumentRequestScopeInput,
) {
  if (input.scopeType === "application") {
    return getMutableApplicationDocumentScope(input.scopeId, {
      allowSubmittedUpload: true,
    });
  }

  return getMutableOnlineFormDocumentScope(input.scopeId);
}

function getDocumentPublicUploadRequestScope(
  context: MutableApplicationDocumentContext,
):
  | { type: "application" }
  | { type: "public_submission_session"; publicSubmissionSessionId: string } {
  if (context.scope.scopeType === "public_submission_session") {
    return {
      type: "public_submission_session",
      publicSubmissionSessionId: context.scope.publicSubmissionSessionId,
    };
  }

  return { type: "application" };
}

function normalizeCreatedDocumentRequestLink(
  createdLink: CreatedDocumentPublicUploadLink["link"],
): MutableDocumentRequestLink {
  return {
    id: createdLink.id,
    organizationId: createdLink.organizationId,
    applicationId: createdLink.applicationId,
    status: createdLink.status,
    requestMessage: createdLink.requestMessage,
    tokenExpiresAt: createdLink.tokenExpiresAt,
    revokedAt: createdLink.revokedAt,
    submittedAt: createdLink.submittedAt,
  };
}

async function getOrCreateDocumentRequestLinkForContext(
  context: MutableApplicationDocumentContext,
) {
  const existingLink = await getDocumentRequestLinkForApplication({
    organizationId: context.scope.organizationId,
    applicationId: context.application.id,
    requestScopeType: context.scope.scopeType,
    requestScopeId: context.scope.scopeId,
  });

  if (existingLink) {
    return {
      link: existingLink,
      publicPath: existingLink.revokedAt || existingLink.status === "revoked" ? null : existingLink.publicPath,
    };
  }

  const createdLink = await createDocumentPublicUploadLink({
    organizationId: context.scope.organizationId,
    applicationId: context.application.id,
    createdByUserId: context.appContext.user.id,
    requestScope: getDocumentPublicUploadRequestScope(context),
  });

  return createdLink
    ? {
        link: normalizeCreatedDocumentRequestLink(createdLink.link),
        publicPath: createdLink.publicPath,
      }
    : null;
}

function revalidateDocumentScope(input: DocumentRequestScopeInput) {
  if (input.scopeType === "application") {
    revalidatePath("/applications");
    revalidatePath(`/applications/${input.scopeId}`);
    revalidatePath("/dashboard/applications");
    revalidatePath(`/dashboard/applications/${input.scopeId}`);
    revalidatePath("/documents");
    revalidatePath(`/documents/${input.scopeId}`);
    return;
  }

  revalidatePath("/online-forms");
  revalidatePath(`/online-forms/${input.scopeId}`);
}

function isScopedRow(
  row: Awaited<ReturnType<typeof getDocumentRequestRowById>>,
  scope: {
    scopeType: "online_form" | "application" | "public_submission_session";
    scopeId: string;
  },
) {
  return Boolean(
    row &&
      row.status === "active" &&
      row.scopeType === scope.scopeType &&
      row.scopeId === scope.scopeId &&
      (scope.scopeType !== "application" ||
        (row.applicationId === scope.scopeId && row.publicSubmissionSessionId === null)),
  );
}

export async function createDocumentRequestRowAction({
  scopeType,
  scopeId,
  label,
  requirementLevel,
}: DocumentRequestScopeInput & {
  label: string;
  requirementLevel: RequirementLevel;
}): Promise<DocumentRequestMutationResult> {
  const cleanLabel = normalizeLabel(label);
  const cleanRequirementLevel = normalizeRequirementLevel(requirementLevel);

  if (!cleanLabel) {
    return { error: "Document label is required." };
  }

  if (!cleanRequirementLevel) {
    return { error: "Choose Requested or Required." };
  }

  const context =
    scopeType === "application"
      ? await getMutableApplicationDocumentScope(scopeId, {
          allowSubmittedUpload: true,
        })
      : await getMutableDocumentScope({ scopeType, scopeId });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  await createAgentDocumentRequestRow({
    scope: context.scope,
    label: cleanLabel,
    requirementLevel: cleanRequirementLevel,
  });
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType, scopeId });

  return { error: null };
}

export async function createDocumentRequestRowForCurrentRoundAction({
  applicationId,
  label,
  requirementLevel,
}: {
  applicationId: string;
  label: string;
  requirementLevel: RequirementLevel;
}): Promise<DocumentRequestMutationResult> {
  const cleanLabel = normalizeLabel(label);
  const cleanRequirementLevel = normalizeRequirementLevel(requirementLevel);

  if (!cleanLabel) {
    return { error: "Document label is required." };
  }

  if (!cleanRequirementLevel) {
    return { error: "Choose Requested or Required." };
  }

  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  const linkResult = await getOrCreateDocumentRequestLinkForContext(context);

  if (!linkResult) {
    return { error: "Document request link could not be created." };
  }

  const { link, publicPath } = linkResult;

  if (link.revokedAt || link.status === "revoked") {
    return { error: DOCUMENT_REQUEST_LINK_REQUIRED_ERROR };
  }

  const round = await ensureActiveDocumentRequestRound({
    link,
    createdByUserId: context.appContext.user.id,
  });

  if (!round) {
    return { error: "Document request round could not be started." };
  }

  const row = await createAgentDocumentRequestRow({
    scope: context.scope,
    label: cleanLabel,
    requirementLevel: cleanRequirementLevel,
  });

  await includeDocumentRequestRowInRound({
    organizationId: context.scope.organizationId,
    roundId: round.id,
    rowId: row.id,
    includedByUserId: context.appContext.user.id,
  });
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType: "application", scopeId: applicationId });

  return {
    error: null,
    linkId: link.id,
    publicPath,
  };
}

export async function includeDocumentRequestRowInCurrentRoundAction({
  applicationId,
  rowId,
}: {
  applicationId: string;
  rowId: string;
}): Promise<DocumentRequestMutationResult> {
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  const row = await getDocumentRequestRowById({
    organizationId: context.scope.organizationId,
    rowId,
  });

  if (!isScopedRow(row, context.scope) || !row) {
    return { error: "Document row could not be found." };
  }

  if (row.source === "supporting_other") {
    return { error: "Supporting documents cannot be included in merchant requests." };
  }

  const linkResult = await getOrCreateDocumentRequestLinkForContext(context);

  if (!linkResult) {
    return { error: "Document request link could not be created." };
  }

  const { link, publicPath } = linkResult;

  if (link.revokedAt || link.status === "revoked") {
    return { error: DOCUMENT_REQUEST_LINK_REQUIRED_ERROR };
  }

  const round = await ensureActiveDocumentRequestRound({
    link,
    createdByUserId: context.appContext.user.id,
  });

  if (!round) {
    return { error: "Document request round could not be started." };
  }

  await includeDocumentRequestRowInRound({
    organizationId: context.scope.organizationId,
    roundId: round.id,
    rowId: row.id,
    includedByUserId: context.appContext.user.id,
  });
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType: "application", scopeId: applicationId });

  return {
    error: null,
    linkId: link.id,
    publicPath,
  };
}

export async function removeDocumentRequestRowFromCurrentRoundAction({
  applicationId,
  rowId,
}: {
  applicationId: string;
  rowId: string;
}): Promise<DocumentRequestMutationResult> {
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  const row = await getDocumentRequestRowById({
    organizationId: context.scope.organizationId,
    rowId,
  });

  if (!isScopedRow(row, context.scope) || !row) {
    return { error: "Document row could not be found." };
  }

  const link = await getDocumentRequestLinkForApplication({
    organizationId: context.scope.organizationId,
    applicationId: context.application.id,
    requestScopeType: context.scope.scopeType,
    requestScopeId: context.scope.scopeId,
  });

  if (!link || link.revokedAt || link.status === "revoked") {
    return { error: DOCUMENT_REQUEST_LINK_REQUIRED_ERROR };
  }

  const round = await getCurrentActiveDocumentRequestRound({
    organizationId: context.scope.organizationId,
    linkId: link.id,
  });

  if (!round) {
    return { error: "Document request round could not be loaded." };
  }

  await removeDocumentRequestRowFromRound({
    organizationId: context.scope.organizationId,
    roundId: round.id,
    rowId: row.id,
    removedByUserId: context.appContext.user.id,
  });
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType: "application", scopeId: applicationId });

  return { error: null };
}

export async function updateDocumentRequestRowAction({
  scopeType,
  scopeId,
  rowId,
  label,
  requirementLevel,
}: DocumentRequestScopeInput & {
  rowId: string;
  label: string;
  requirementLevel: RequirementLevel;
}): Promise<DocumentRequestMutationResult> {
  const cleanLabel = normalizeLabel(label);
  const cleanRequirementLevel = normalizeRequirementLevel(requirementLevel);

  if (!cleanLabel) {
    return { error: "Document label is required." };
  }

  if (!cleanRequirementLevel) {
    return { error: "Choose Requested or Required." };
  }

  const context = await getMutableDocumentScopeForRequestedRowManagement({
    scopeType,
    scopeId,
  });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  const row = await getDocumentRequestRowById({
    organizationId: context.scope.organizationId,
    rowId,
  });

  if (!isScopedRow(row, context.scope)) {
    return { error: "Document row could not be found." };
  }

  if (!row || row.source === "supporting_other") {
    return { error: "Document row cannot be changed." };
  }
  if ("application" in context && row.source !== "agent_added") {
    const reason = getRequestedRowManagementDisabledReason(context.application);
    if (reason) return { error: reason };
  }

  if ("application" in context && row.source === "agent_added") {
    const updated = await writeAdditionalDocumentRequest({
      appContext: context.appContext, applicationId: context.application.id,
      scopeType: context.scope.scopeType, scopeId: context.scope.scopeId, rowId,
      change: { label: cleanLabel, requirementLevel: cleanRequirementLevel },
    });
    if (!updated) return { error: "Document row can no longer be edited." };
    revalidateDocumentScope({ scopeType, scopeId });
    return { error: null };
  }

  const updatedRow = await updateDocumentRequestRowDetails({
    organizationId: context.scope.organizationId,
    rowId,
    label: cleanLabel,
    requirementLevel: cleanRequirementLevel,
  });
  if (!updatedRow) return { error: "Document row can no longer be edited." };
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType, scopeId });

  return { error: null };
}

export async function removeDocumentRequestRowAction({
  scopeType,
  scopeId,
  rowId,
}: DocumentRequestScopeInput & {
  rowId: string;
}): Promise<DocumentRequestMutationResult> {
  const context = await getMutableDocumentScopeForRequestedRowManagement({
    scopeType,
    scopeId,
  });

  if ("error" in context) {
    return { error: context.error ?? "Document scope could not be loaded." };
  }

  const row = await getDocumentRequestRowById({
    organizationId: context.scope.organizationId,
    rowId,
  });

  if (!isScopedRow(row, context.scope)) {
    return { error: "Document row could not be found." };
  }

  if (!row || row.source === "supporting_other") {
    return { error: "Document row cannot be changed." };
  }
  if ("application" in context && row.source !== "agent_added") {
    const reason = getRequestedRowManagementDisabledReason(context.application);
    if (reason) return { error: reason };
  }

  if ("application" in context && row.source === "agent_added") {
    const removed = await writeAdditionalDocumentRequest({
      appContext: context.appContext, applicationId: context.application.id,
      scopeType: context.scope.scopeType, scopeId: context.scope.scopeId, rowId, change: { archive: true },
    });
    if (!removed) return { error: "Document row can no longer be archived." };
    revalidateDocumentScope({ scopeType, scopeId });
    return { error: null };
  }

  const removedRow = await softRemoveDocumentRequestRow({
    organizationId: context.scope.organizationId,
    rowId,
  });
  if (!removedRow) return { error: "Document row can no longer be removed." };
  await removeDocumentRequestRowFromActiveRounds({
    organizationId: context.scope.organizationId,
    rowId,
    removedByUserId: context.appContext.user.id,
  });
  await touchDocumentScopeParent(context);
  revalidateDocumentScope({ scopeType, scopeId });

  return { error: null };
}

function uploadOwner(
  context: MutableApplicationDocumentContext,
): DocumentUploadOwner {
  return {
    organizationId: context.scope.organizationId,
    applicationId: context.application.id,
    actorKey: `internal_user:${context.appContext.user.id}`,
  };
}

export async function prepareApplicationDocumentDirectUploadAction(input: {
  applicationId: string;
  kind: "requested" | "supporting";
  rowId?: string;
  label?: string;
  requestId: string;
  supportingRowId?: string | null;
  filename: string;
  sizeBytes: number;
}) {
  const context = await getMutableApplicationDocumentScope(
    input.applicationId,
    { allowSubmittedUpload: true },
  );
  if ("error" in context) throw new Error("Upload could not be authorized.");
  const safeDisplayFilename = sanitizeDocumentFilename(input.filename);
  const mimeType = getExpectedDocumentMimeTypeForFilename(safeDisplayFilename);
  if (
    !mimeType ||
    !Number.isInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > getPublicFormDocumentMaxUploadBytes()
  )
    throw new Error("Invalid document file.");
  const supporting = input.kind === "supporting";
  const row =
    !supporting && input.kind === "requested" && input.rowId
      ? await getDocumentRequestRowById({
          organizationId: context.scope.organizationId,
          rowId: input.rowId,
        })
      : null;
  if (
    (!supporting && (!row || row.source === "supporting_other" || !isScopedRow(row, context.scope))) ||
    (supporting && !normalizeLabel(input.label ?? ""))
  )
    throw new Error("Document request is unavailable.");
  const attempt = await prepareDocumentUploadAttempt({
    ...uploadOwner(context),
    requestId: input.requestId,
    publicSubmissionSessionId: supporting
      ? null
      : (context.publicSubmission?.id ?? null),
    documentRequestRowId: row?.id ?? null,
    documentType: supporting ? normalizeLabel(input.label ?? "") : row!.label,
    supporting,
    supportingRowId: input.supportingRowId,
    safeDisplayFilename,
    mimeType,
    sizeBytes: input.sizeBytes,
  });
  return {
    attemptId: attempt.id,
    pathname: attempt.storageKey,
    supportingRowId: attempt.supportingRowId,
    contentType: attempt.mimeType,
  };
}

async function cleanupDirectUploadBlobs(
  blobs: DirectDocumentUploadBlobInput[],
  owner: DocumentUploadOwner,
) {
  for (const blob of blobs) {
    if (!blob || typeof blob.attemptId !== "string") continue;
    await deletePrivatePublicSubmissionDocument({
      attemptId: blob.attemptId,
      owner,
    }).catch(() => {
      // An uncertain SQL/provider result leaves the terminal safety boundary intact.
    });
    const attempt = await getOwnedDocumentUploadAttempt(
      blob.attemptId,
      owner,
    ).catch(() => null);
    if (attempt) await removeEmptyAbandonedUploadGroup(attempt).catch(() => {});
  }
}

async function validateDirectUploadBlob(
  blob: DirectDocumentUploadBlobInput,
  attempt: DocumentUploadAttempt,
) {
  if (blob.pathname !== attempt.storageKey || attempt.status === "abandoned") {
    return { ok: false as const, error: "Upload identity is unavailable." };
  }
  return validateDirectUploadedPrivateDocument({
    storageKey: attempt.storageKey,
    storageVersion: blob.storageVersion,
    originalFilename: attempt.safeDisplayFilename,
    expectedStoragePrefix: DOCUMENT_UPLOAD_ATTEMPT_PREFIX,
    expectedSizeBytes: attempt.sizeBytes,
    expectedContentType: attempt.mimeType,
  });
}

export async function finalizeAgentDocumentUploadToRequestRowAction({
  applicationId,
  rowId,
  blob,
}: FinalizeRequestedDocumentUploadInput): Promise<DocumentRequestMutationResult> {
  if (!applicationId || !rowId || !blob)
    return { error: "Application and document row are required." };
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });
  if ("error" in context)
    return { error: context.error ?? "Upload could not be authorized." };
  const owner = uploadOwner(context);
  const attempt = await getOwnedDocumentUploadAttempt(blob.attemptId, owner);
  if (
    !attempt ||
    attempt.supportingRowId ||
    attempt.documentRequestRowId !== rowId ||
    blob.pathname !== attempt.storageKey
  ) {
    return { error: "Upload identity is unavailable." };
  }
  if (await getCommittedUploadDocument(attempt.id)) return { error: null };
  const row = await getDocumentRequestRowById({
    organizationId: owner.organizationId,
    rowId,
  });
  if (!row || row.source === "supporting_other" || !isScopedRow(row, context.scope))
    return { error: "Document row could not be found." };
  const [sourceAuthority] = (await getDb().execute<{ authority: string }>(sql`select ${signingWriteAuthoritySql(applicationId)} as authority`)).rows;
  try {
    const result = await validateDirectUploadBlob(blob, attempt);
    if (!result.ok) {
      await cleanupDirectUploadBlobs([blob], owner);
      return { error: result.error };
    }
    const file = result.file;
    const memberships = await listDocumentRequestRoundMembershipsForRows({
      organizationId: owner.organizationId,
      rowIds: [row.id],
    });
    if (memberships.length > 1) throw new Error("Document membership is ambiguous.");
    const [membership] = memberships;
    const now = new Date();
    if (applicationOwnsDocumentRequests(context.application.draftData)) {
      if (attempt.publicSubmissionSessionId !== null) throw new Error("Document upload authority changed.");
      const db = getDb();
      const lock = db.execute(sql`select id from applications where id = ${applicationId} and organization_id = ${owner.organizationId} for update`);
      const insert = db.execute<{ id: string }>(sql`
        with eligible_row as materialized (
          select r.* from document_request_rows r join applications a on a.id = r.application_id
            and a.organization_id = r.organization_id
          where a.id = ${applicationId} and a.organization_id = ${owner.organizationId} and a.archived_at is null
            and a.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
            and r.id = ${row.id} and r.scope_type = 'application' and r.scope_id = a.id
            and r.public_submission_session_id is null and r.status = 'active' and r.source <> 'supporting_other'
            and (r.source <> 'package_default' or (
              ${signingWriteAuthoritySql(applicationId)} = ${sourceAuthority?.authority ?? null}
              and not ${getAcceptedFiservExecutionExistsSql({ applicationId, organizationId: owner.organizationId })}
              and not exists (select 1 from application_packet_setups setup where setup.application_id = a.id and setup.signature_added_at > ${attempt.createdAt})
              and not exists (select 1 from application_signing_input_snapshots snapshot where snapshot.application_id = a.id
                and greatest(snapshot.created_at, snapshot.activated_at) > ${attempt.createdAt})
            ))
          for update of r
        ), memberships as materialized (
          select i.id, i.document_request_round_id, r.application_id from document_request_round_items i
          join document_request_rounds r on r.id = i.document_request_round_id and r.organization_id = i.organization_id
          join eligible_row d on d.id = i.document_request_row_id and d.organization_id = i.organization_id
          where r.status = 'active' and i.status = 'active'
          for update of i, r
        )
        insert into public_submission_documents (
          organization_id, application_id, public_submission_session_id, document_request_row_id,
          document_request_round_id, document_request_round_item_id, requirement_key, document_type,
          safe_display_filename, mime_type, size_bytes, storage_provider, storage_key, storage_version,
          checksum_sha256, status, uploaded_by_type, uploaded_by_user_id, uploaded_at
        ) select ${owner.organizationId}, ${applicationId}, null, d.id,
          (select document_request_round_id from memberships), (select id from memberships), d.request_key,
          ${attempt.documentType}, ${file.safeDisplayFilename}, ${file.mimeType}, ${file.sizeBytes},
          ${PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER}, ${file.storageKey}, ${file.storageVersion}, ${file.checksumSha256},
          'uploaded', 'internal_user', ${context.appContext.user.id}, clock_timestamp()
        from eligible_row d where (select count(*) from memberships) <= 1
          and not exists (select 1 from memberships where application_id <> ${applicationId})
        returning id
      `);
      const [, inserted] = await db.batch([lock, insert]);
      if (!inserted.rows.length && !(await getCommittedUploadDocument(attempt.id))) throw new Error("Document upload is unavailable.");
    } else await getDb()
      .insert(publicSubmissionDocuments)
      .values({
        organizationId: owner.organizationId,
        applicationId,
        publicSubmissionSessionId: attempt.publicSubmissionSessionId,
        documentRequestRowId: row.id,
        documentRequestRoundId: membership?.documentRequestRoundId ?? null,
        documentRequestRoundItemId: membership?.id ?? null,
        requirementKey: row.requestKey,
        documentType: attempt.documentType,
        ...file,
        storageProvider: PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER,
        status: "uploaded",
        uploadedByType: "internal_user",
        uploadedByUserId: context.appContext.user.id,
        uploadedByPublicSessionId: null,
        uploadedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    await touchApplicationDocumentParent({
      organizationId: owner.organizationId,
      applicationId,
      now,
    });
  } catch {
    await cleanupDirectUploadBlobs([blob], owner);
    return { error: "Document could not be saved securely." };
  }
  revalidateDocumentScope({ scopeType: "application", scopeId: applicationId });
  return { error: null };
}

export async function finalizeSupportingApplicationDocumentsUploadAction({
  applicationId,
  label,
  blobs,
}: FinalizeSupportingDocumentUploadInput): Promise<DocumentRequestMutationResult> {
  if (
    !applicationId ||
    !Array.isArray(blobs) ||
    !blobs.length ||
    !normalizeLabel(label)
  )
    return { error: "Choose supporting documents and a name." };
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });
  if ("error" in context)
    return { error: context.error ?? "Upload could not be authorized." };
  const owner = uploadOwner(context);
  const attempts: DocumentUploadAttempt[] = [];
  for (const blob of blobs) {
    const attempt = await getOwnedDocumentUploadAttempt(blob?.attemptId, owner);
    if (
      !attempt?.supportingRowId ||
      attempt.documentType !== normalizeLabel(label) ||
      blob.pathname !== attempt.storageKey ||
      (attempts.length &&
        attempts[0].supportingRowId !== attempt.supportingRowId)
    )
      return { error: "Upload group is unavailable." };
    attempts.push(attempt);
  }
  try {
    // Validate the entire uploaded selection before creating a visible group.
    const files = [];
    for (const [index, blob] of blobs.entries()) {
      const result = await validateDirectUploadBlob(blob, attempts[index]);
      if (!result.ok) {
        await cleanupDirectUploadBlobs(blobs, owner);
        return { error: result.error };
      }
      files.push(result.file);
    }
    const row = await createSupportingDocumentRequestRow({
      scope: {
        organizationId: owner.organizationId,
        scopeType: "application",
        scopeId: applicationId,
        applicationId,
      },
      label: attempts[0].documentType,
      uploadGroupId: attempts[0].supportingRowId!,
    });
    for (const file of files) {
      const now = new Date();
      await getDb()
        .insert(publicSubmissionDocuments)
        .values({
          organizationId: owner.organizationId,
          applicationId,
          publicSubmissionSessionId: null,
          documentRequestRowId: row.id,
          requirementKey: row.requestKey,
          documentType: row.label,
          ...file,
          storageProvider: PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER,
          status: "uploaded",
          uploadedByType: "internal_user",
          uploadedByUserId: context.appContext.user.id,
          uploadedByPublicSessionId: null,
          uploadedAt: now,
          createdAt: now,
          updatedAt: now,
        });
    }
    await touchApplicationDocumentParent({
      organizationId: owner.organizationId,
      applicationId,
    });
  } catch {
    // Never tombstone receipts or remove their group because a later operation failed.
    await cleanupDirectUploadBlobs(blobs, owner);
    return { error: SUPPORTING_DOCUMENT_UPLOAD_SAFE_ERROR };
  }
  revalidateDocumentScope({ scopeType: "application", scopeId: applicationId });
  return { error: null };
}

export async function cleanupApplicationDocumentDirectUploadsAction({
  applicationId,
  blobs,
}: {
  applicationId: string;
  blobs: DirectDocumentUploadBlobInput[];
}): Promise<DocumentRequestMutationResult> {
  if (!applicationId || !Array.isArray(blobs) || !blobs.length)
    return { error: null };
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });
  if ("error" in context)
    return { error: context.error ?? "Upload could not be authorized." };
  await cleanupDirectUploadBlobs(blobs, uploadOwner(context));
  return { error: null };
}

// Retain the FormData exports while using the same identity/finalization boundary.
async function uploadInternalFormData(
  formData: FormData,
  supporting: boolean,
): Promise<DocumentRequestMutationResult> {
  const applicationId = getFormText(formData, "applicationId");
  const rowId = getFormText(formData, "rowId");
  const label = normalizeLabel(getFormText(formData, "label"));
  const files = supporting
    ? getFormFiles(formData, "files")
    : [getFormFile(formData)].filter((f): f is File => Boolean(f));
  if (!applicationId || !files.length)
    return { error: "Choose a document file to upload." };
  const context = await getMutableApplicationDocumentScope(applicationId, {
    allowSubmittedUpload: true,
  });
  if ("error" in context)
    return { error: context.error ?? "Upload could not be authorized." };
  const row = supporting
    ? null
    : await getDocumentRequestRowById({
        organizationId: context.scope.organizationId,
        rowId,
      });
  if (supporting ? !label : !row || row.source === "supporting_other" || !isScopedRow(row, context.scope))
    return { error: "Document request is unavailable." };
  const blobs: DirectDocumentUploadBlobInput[] = [];
  try {
    const validated = [];
    for (const file of files) {
      const result = await validatePublicSubmissionDocumentFile(file);
      if (!result.ok) return { error: result.error };
      validated.push(result.file);
    }
    for (const [index, file] of files.entries()) {
      // The caller can supply stable per-file request IDs when retrying FormData.
      const requestId =
        getFormText(formData, `uploadId_${index}`) ||
        (files.length === 1 ? getFormText(formData, "uploadId") : "");
      const uploaded = await uploadPrivateApplicationDocument({
        applicationId,
        requirementKey: row?.requestKey ?? "supporting",
        file: validated[index],
        uploadContext: {
          ...uploadOwner(context),
          requestId,
          supporting,
          supportingRowId: blobs[0]?.supportingRowId,
          publicSubmissionSessionId: supporting
            ? null
            : (context.publicSubmission?.id ?? null),
          documentRequestRowId: row?.id ?? null,
          documentType: supporting ? label : row!.label,
        },
      });
      blobs.push({
        attemptId: uploaded.attemptId,
        supportingRowId: uploaded.supportingRowId,
        pathname: uploaded.storageKey,
        storageVersion: uploaded.storageVersion,
        originalFilename: file.name,
        sizeBytes: file.size,
        contentType: file.type,
      });
      if (supporting) {
        const finalized =
          await finalizeSupportingApplicationDocumentsUploadAction({
            applicationId,
            label,
            blobs: [blobs[blobs.length - 1]],
          });
        if (finalized.error) return finalized;
      }
    }
    return supporting
      ? { error: null }
      : await finalizeAgentDocumentUploadToRequestRowAction({
          applicationId,
          rowId,
          blob: blobs[0],
        });
  } catch {
    await cleanupDirectUploadBlobs(blobs, uploadOwner(context));
    return { error: SUPPORTING_DOCUMENT_UPLOAD_SAFE_ERROR };
  }
}

export async function uploadAgentDocumentToRequestRowAction(
  formData: FormData,
) {
  return uploadInternalFormData(formData, false);
}

export async function uploadSupportingApplicationDocumentsAction(
  formData: FormData,
) {
  return uploadInternalFormData(formData, true);
}
