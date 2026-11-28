import "server-only";
import { getFriendlyApplicationReference } from "@/modules/applications/application-reference";
import { normalizeApplicationQueueSource } from "@/modules/applications/application-queue-filters";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";

import { formatOperationalTimestamp } from "@/lib/datetime";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applications,
  documentRequestRounds,
  documentRequestRows,
  individualPacketCompletionLinks,
  merchants,
  publicDocumentUploadLinks,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import {
  getProductKeyForApplicationProductType,
  type ProductKey
} from "@/lib/product-data";
import {
  getApplicationDirectVisibilityWhere,
  getApplicationVisibilityWhere,
  type AppContext
} from "@/lib/visibility";
import { formatApplicationStatus } from "@/modules/applications/status";
import { DEFAULT_DOCUMENT_PUBLIC_UPLOAD_REQUEST_MESSAGE } from "@/modules/online-forms/document-public-upload-links";
import { getDocumentRequirementDisplay } from "@/modules/online-forms/document-requirement-display";
import {
  getCurrentActiveDocumentRequestRound,
  listDocumentRequestRoundMembershipsForRows
} from "@/modules/online-forms/document-request-rounds";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

import { projectDocumentActivity } from "./activity";
import { summarizeRequiredDocumentRows } from "./list-completeness";

export type DocumentCollectionStatus =
  | "Not requested"
  | "Requested"
  | "Partially received"
  | "Uploaded"
  | "Supporting docs only";

export type DocumentCollectionItemStatus =
  | "received"
  | "missing"
  | "optional"
  | "pending"
  | "requested"
  | "supporting";

export type DocumentCollectionItemCategory =
  | "Required"
  | "Optional"
  | "Requested"
  | "Supporting";

export type DocumentCollectionItem = {
  id: string;
  name: string;
  category: DocumentCollectionItemCategory;
  status: DocumentCollectionItemStatus;
  fileCount: number;
  safeFilenames: string[];
};

export type DocumentCollectionRow = {
  id: string;
  applicationId: string;
  applicationHref: string;
  applicationLabel: string;
  applicationStatusLabel: string;
  merchantId: string | null;
  merchantHref: string | null;
  merchantName: string;
  contact: string;
  product: ProductKey | null;
  productType: string;
  status: DocumentCollectionStatus;
  statusDetail: string;
  docs: DocumentCollectionItem[];
  packageLabel: string;
  source: "Partner API" | "Individual packet" | "Reusable online form" | "Manual/internal";
  activity: string;
  lastActivityAt: string;
  requiredCount: number;
  receivedRequiredCount: number;
  activitySub: string;
  owner: string;
  ownerInitials: string;
  requestedCount: number;
  receivedRequestedCount: number;
  supportingCount: number;
};

type RequestRow = {
  id: string;
  applicationId: string | null;
  publicSubmissionSessionId: string | null;
  scopeType: string;
  scopeId: string;
  requestKey: string;
  label: string;
  requirementLevel: "requested" | "required";
  source: "package_default" | "agent_added" | "supporting_other";
  sourcePackageDocumentKey: string | null;
  status: "active" | "removed";
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

type UploadRow = {
  id: string;
  applicationId: string | null;
  publicSubmissionSessionId: string | null;
  documentRequestRowId: string | null;
  requirementKey: string;
  safeDisplayFilename: string;
  status: string;
  uploadedAt: Date;
  updatedAt: Date;
};

type UploadFileRow = UploadRow & {
  documentType: string;
  safeDisplayFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByType: "merchant" | "internal_user" | "system";
  uploadedByUserName: string | null;
  uploadedByUserEmail: string | null;
};

export type DocumentWorkspaceFile = {
  id: string;
  safeDisplayFilename: string;
  fileType: string;
  sizeLabel: string;
  uploadedBy: string;
  uploadedAtLabel: string;
  downloadHref: string;
};

export type DocumentWorkspaceItemStatus =
  | "received"
  | "requested"
  | "supporting"
  | "archived";

export type DocumentWorkspaceItem = {
  id: string;
  name: string;
  category: DocumentCollectionItemCategory;
  status: DocumentWorkspaceItemStatus;
  requirementLevel: "requested" | "required";
  requirementLabel: string;
  source: "package_default" | "agent_added" | "supporting_other";
  sourceLabel: string;
  canEdit: boolean;
  editDisabledReason: string | null;
  canRemove: boolean;
  removeDisabledReason: string | null;
  canUpload: boolean;
  uploadDisabledReason: string | null;
  inCurrentRequest: boolean;
  currentRequestItemId: string | null;
  inclusionLabel: string | null;
  canIncludeInRequest: boolean;
  includeDisabledReason: string | null;
  canRemoveFromCurrentRequest: boolean;
  removeFromRequestDisabledReason: string | null;
  files: DocumentWorkspaceFile[];
};

export type DocumentWorkspaceActivityEvent = {
  id: string;
  label: string;
  time: string;
  tone: "neutral" | "blue" | "green" | "teal";
};

export type DocumentWorkspaceMerchantRequest = {
  linkId: string | null;
  linkStatus: "active" | "submitted" | "expired" | "revoked" | null;
  linkStatusLabel: string;
  linkUpdatedAt: string | null;
  canCreateLink: boolean;
  canRevokeLink: boolean;
  publicPath: string | null;
  linkDisplayValue: string;
  copyDisabledReason: string | null;
  requestMessage: string | null;
  defaultMessage: string;
  canEditMessage: boolean;
  messageDisabledReason: string | null;
  canAddDocument: boolean;
  addDocumentDisabledReason: string | null;
  currentRoundId: string | null;
  currentRequestItems: DocumentWorkspaceItem[];
  currentRequestCount: number;
  recipientName: string;
  recipientContact: string;
  lastOpenedLabel: string;
  lastUploadLabel: string;
};

export type DocumentWorkspace = {
  id: string;
  applicationId: string;
  applicationHref: string;
  applicationLabel: string;
  applicationStatusLabel: string;
  archivedAt: Date | null;
  archivedByUserId: string | null;
  merchantId: string | null;
  merchantHref: string | null;
  merchantName: string;
  contact: string;
  product: ProductKey | null;
  productType: string;
  status: DocumentCollectionStatus;
  statusDetail: string;
  packageLabel: string;
  source: "Partner API" | "Individual packet" | "Reusable online form" | "Manual/internal";
  owner: string;
  ownerInitials: string;
  requestedItems: DocumentWorkspaceItem[];
  supportingItems: DocumentWorkspaceItem[];
  requestedCount: number;
  requiredCount: number;
  receivedRequestedCount: number;
  receivedRequiredCount: number;
  pendingRequestedCount: number;
  supportingCount: number;
  activeFileCount: number;
  needsActionCount: number;
  lastActivity: string;
  lastActivitySub: string;
  merchantRequest: DocumentWorkspaceMerchantRequest;
  actionAvailability: {
    canAddRequestedRows: boolean;
    canManageRequestedRows: boolean;
    requestedRowsDisabledReason: string | null;
    canUploadSupportingDocuments: boolean;
    supportingUploadDisabledReason: string | null;
  };
  activityEvents: DocumentWorkspaceActivityEvent[];
};

const REQUESTED_ROW_CHANGE_DISABLED_REASON =
  "Requested document changes are limited for this application state.";
const APPLICATION_SUBMITTED_ROW_CHANGE_DISABLED_REASON =
  "Application status is submitted.";
const REQUESTED_UPLOAD_DISABLED_REASON =
  "This document request is not writable from this workspace state.";
const DOCUMENT_LINK_SETUP_DISABLED_REASON =
  "Create a document request link before copying the merchant URL.";
const DOCUMENT_LINK_COPY_DISABLED_REASON =
  "This existing link still works, but its URL was not stored. Revoke it, then create a new link to enable copying.";
const DOCUMENT_LINK_INACTIVE_MESSAGE_DISABLED_REASON =
  "Message editing is available when an active document-only link exists.";
const ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON =
  "Archived Applications are preserved for history. Active document work is unavailable.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordObject(
  data: Record<string, unknown> | null | undefined,
  key: string
) {
  const value = data?.[key];

  return isRecord(value) ? value : {};
}

function getRecordString(
  data: Record<string, unknown> | null | undefined,
  key: string
) {
  const value = data?.[key];

  return typeof value === "string" ? value.trim() : "";
}

function getInitials(name: string) {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return "UA";
  }

  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }

  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function formatDate(value: Date, presentation?: { includeZoneSuffix?: boolean }) {
  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric"
  }, presentation);
}

function formatDateTime(value: Date) {
  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function getOptionalDateTimeLabel(value: Date | null | undefined) {
  return value ? formatDateTime(value) : "Not yet";
}

function getDocumentUploadLinkStatus(link: {
  status: "active" | "submitted" | "revoked";
  tokenExpiresAt: Date | null;
  revokedAt: Date | null;
  submittedAt: Date | null;
} | null, activeRound?: {
  status: "draft" | "active" | "submitted" | "cancelled" | "expired";
  expiresAt: Date | null;
} | null) {
  if (!link) {
    return null;
  }

  if (link.revokedAt || link.status === "revoked") {
    return "revoked" as const;
  }

  if (activeRound?.status === "active") {
    if (activeRound.expiresAt && activeRound.expiresAt <= new Date()) {
      return "expired" as const;
    }

    return "active" as const;
  }

  if (!activeRound && link.status === "active" && link.tokenExpiresAt && link.tokenExpiresAt <= new Date()) {
    return "expired" as const;
  }

  return "submitted" as const;
}

function getDocumentUploadLinkStatusLabel(
  status: DocumentWorkspaceMerchantRequest["linkStatus"]
) {
  switch (status) {
    case "active":
      return "Active secure link";
    case "submitted":
      return "Submitted";
    case "expired":
      return "Expired";
    case "revoked":
      return "Unavailable";
    case null:
      return "Not configured";
  }
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  const formatted =
    unitIndex === 0 ? String(Math.round(size)) : size.toFixed(size >= 10 ? 0 : 1);

  return `${formatted} ${units[unitIndex]}`;
}

function getFileType(mimeType: string) {
  const normalized = mimeType.toLowerCase();

  if (normalized.includes("pdf")) {
    return "PDF";
  }

  if (normalized.startsWith("image/")) {
    return normalized.replace("image/", "").toUpperCase();
  }

  if (normalized.includes("word")) {
    return "DOC";
  }

  if (normalized.includes("spreadsheet") || normalized.includes("excel")) {
    return "XLS";
  }

  return "File";
}

export function getDocumentApplicationSourceLabel(application: {
  createdByCallerId?: string | null;
  draftData: Record<string, unknown> | null;
  publicSubmissionSourceType: string | null;
  hasIndividualPacketCompletionLink: boolean;
}) {
  const source = normalizeApplicationQueueSource({
    createdByCallerId: application.createdByCallerId,
    draftData: application.draftData,
    sourceType: application.publicSubmissionSourceType,
    hasIndividualPacketCompletionLink: application.hasIndividualPacketCompletionLink
  });

  switch (source) {
    case "partner_api":
      return "Partner API" as const;
    case "evergreen_online_form":
      return "Reusable online form" as const;
    case "individual_packet":
      return "Individual packet" as const;
    default:
      // Documents retains its existing fallback presentation; it does not read
      // the Applications queue's Opportunity creation relationship.
      return "Manual/internal" as const;
  }
}

function getRequestedRowManagementAvailability({
  applicationStatus
}: {
  applicationStatus: string;
}) {
  if (
    applicationStatus !== "draft" &&
    applicationStatus !== "in_progress"
  ) {
    return {
      canManageRequestedRows: false,
      requestedRowsDisabledReason: APPLICATION_SUBMITTED_ROW_CHANGE_DISABLED_REASON
    };
  }

  return {
    canManageRequestedRows: true,
    requestedRowsDisabledReason: null
  };
}

function formatPublicSubmissionSource(sourceType: string | null | undefined) {
  if (sourceType === "individual_packet") {
    return "Individual packet";
  }

  if (sourceType === "evergreen_online_form") {
    return "Reusable online form";
  }

  return "Public submission";
}

function getPublicSubmissionSourceLabel(application: {
  publicSubmissionFormSnapshot: Record<string, unknown> | null;
  publicSubmissionSourceType: string | null;
}) {
  if (!application.publicSubmissionFormSnapshot) {
    return "";
  }

  return (
    getRecordString(application.publicSubmissionFormSnapshot, "publicTitle") ||
    getRecordString(application.publicSubmissionFormSnapshot, "name") ||
    getRecordString(application.publicSubmissionFormSnapshot, "sourceLabel") ||
    formatPublicSubmissionSource(
      getRecordString(application.publicSubmissionFormSnapshot, "sourceType") ||
        application.publicSubmissionSourceType
    )
  );
}

function getApplicationDisplayName(application: {
  id: string;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  merchantDbaName: string | null;
  draftData: Record<string, unknown>;
  publicSubmissionEmail: string | null;
  publicSubmissionAutosaveData: Record<string, unknown> | null;
  publicSubmissionFormSnapshot: Record<string, unknown> | null;
  publicSubmissionSourceType: string | null;
}) {
  const businessDraft = getRecordObject(application.draftData, "business");
  const publicBusiness = getRecordObject(
    application.publicSubmissionAutosaveData,
    "business"
  );
  // Intentionally mirrors Application detail display-name ordering to avoid drift.
  const name =
    application.merchantDisplayName?.trim() ||
    application.merchantDbaName?.trim() ||
    application.merchantLegalName?.trim() ||
    getRecordString(businessDraft, "dba") ||
    getRecordString(businessDraft, "dbaName") ||
    getRecordString(businessDraft, "legalName") ||
    getRecordString(publicBusiness, "dba") ||
    getRecordString(publicBusiness, "dbaName") ||
    getRecordString(publicBusiness, "legalName") ||
    application.publicSubmissionEmail?.trim() ||
    getPublicSubmissionSourceLabel(application);

  return name || "Not promoted to Merchant yet";
}

function getContact(application: {
  merchantBusinessEmail: string | null;
  merchantBusinessPhone: string | null;
  publicSubmissionEmail: string | null;
  createdByUserEmail: string | null;
  draftData: Record<string, unknown>;
  publicSubmissionAutosaveData: Record<string, unknown> | null;
}) {
  const businessDraft = getRecordObject(application.draftData, "business");
  const publicBusiness = getRecordObject(
    application.publicSubmissionAutosaveData,
    "business"
  );

  return (
    application.merchantBusinessEmail?.trim() ||
    getRecordString(businessDraft, "businessEmail") ||
    getRecordString(publicBusiness, "businessEmail") ||
    application.publicSubmissionEmail?.trim() ||
    application.merchantBusinessPhone?.trim() ||
    getRecordString(businessDraft, "businessPhone") ||
    getRecordString(publicBusiness, "businessPhone") ||
    application.createdByUserEmail || "—"
  );
}

function getOwnerLabel(user: { name: string | null; email: string } | null) {
  return user?.name?.trim() || user?.email.trim() || "Owner unavailable";
}

function getUploadedByLabel(file: UploadFileRow) {
  if (file.uploadedByType === "internal_user") {
    return file.uploadedByUserName?.trim() || file.uploadedByUserEmail?.trim() || "Internal user";
  }

  if (file.uploadedByType === "system") {
    return "System";
  }

  return "Merchant";
}

function getStatus({
  requestedRows,
  supportingRows,
  filesByRowId
}: {
  requestedRows: RequestRow[];
  supportingRows: RequestRow[];
  filesByRowId: Map<string, UploadRow[]>;
}): DocumentCollectionStatus {
  if (requestedRows.length === 0) {
    return supportingRows.length > 0 ? "Supporting docs only" : "Not requested";
  }

  const receivedCount = requestedRows.filter(
    (row) => (filesByRowId.get(row.id) ?? []).length > 0
  ).length;

  if (receivedCount === 0) {
    return "Requested";
  }

  if (receivedCount < requestedRows.length) {
    return "Partially received";
  }

  return "Uploaded";
}

function getStatusDetail({
  status,
  requestedCount,
  receivedRequestedCount,
  supportingCount
}: {
  status: DocumentCollectionStatus;
  requestedCount: number;
  receivedRequestedCount: number;
  supportingCount: number;
}) {
  switch (status) {
    case "Not requested":
      return "No active requested document rows yet";
    case "Supporting docs only":
      return `${supportingCount} supporting document${supportingCount === 1 ? "" : "s"}`;
    case "Requested":
      return `${requestedCount} requested · none received`;
    case "Partially received":
      return `${receivedRequestedCount} of ${requestedCount} received`;
    case "Uploaded":
      return `${receivedRequestedCount} of ${requestedCount} uploaded`;
  }
}

function getLatestDocumentActivity({
  requestRows,
  uploadRows
}: {
  requestRows: RequestRow[];
  uploadRows: UploadRow[];
}) {
  const events = [
    ...requestRows.map((row) => ({
      at: row.updatedAt,
      label:
        row.source === "supporting_other"
          ? "Supporting document row updated"
          : "Document request updated"
    })),
    ...uploadRows.map((row) => ({
      at: row.uploadedAt,
      label:
        row.status === "uploaded"
          ? "Upload received"
          : `Upload ${row.status.replace(/[_-]+/g, " ")}`
    }))
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return events[0] ?? null;
}

function toDocumentItem({
  row,
  files,
  fileCount,
  collectionStatus,
  packetPackage
}: {
  row: RequestRow;
  files: UploadRow[];
  fileCount: number;
  collectionStatus: DocumentCollectionStatus;
  packetPackage: string | null | undefined;
}): DocumentCollectionItem {
  const safeFilenames = files.map((file) => file.safeDisplayFilename).filter(Boolean);
  const display = getDocumentRequirementDisplay({
    packetPackage,
    row,
    hasFiles: fileCount > 0
  });

  if (row.source === "supporting_other") {
    return {
      id: row.id,
      name: row.label,
      category: "Supporting",
      status: "supporting",
      fileCount,
      safeFilenames
    };
  }

  return {
    id: row.id,
    name: display.label,
    category:
      row.source === "package_default"
        ? display.requirement === "optional"
          ? "Optional"
          : "Required"
        : "Requested",
    status: fileCount > 0
      ? "received"
      : row.source === "package_default"
        ? display.status === "optional"
          ? "optional"
          : "pending"
        : collectionStatus === "Requested"
          ? "requested"
          : "missing",
    fileCount,
    safeFilenames
  };
}

function getRequirementLabel({
  row,
  packetPackage,
  hasFiles
}: {
  row: RequestRow;
  packetPackage: string | null | undefined;
  hasFiles: boolean;
}) {
  if (row.source === "supporting_other") {
    return "Supporting";
  }

  return getDocumentRequirementDisplay({
    packetPackage,
    row,
    hasFiles
  }).requirementLabel;
}

function getSourceLabelForRequest(row: Pick<RequestRow, "source">) {
  switch (row.source) {
    case "package_default":
      return "Package-seeded";
    case "agent_added":
      return "Agent-added";
    case "supporting_other":
      return "Internal only";
  }
}

function toWorkspaceFile({
  applicationId,
  file
}: {
  applicationId: string;
  file: UploadFileRow;
}): DocumentWorkspaceFile {
  return {
    id: file.id,
    safeDisplayFilename: file.safeDisplayFilename,
    fileType: getFileType(file.mimeType),
    sizeLabel: formatFileSize(file.sizeBytes),
    uploadedBy: getUploadedByLabel(file),
    uploadedAtLabel: formatDate(file.uploadedAt),
    downloadHref: `/applications/${applicationId}/documents/${file.id}/download`
  };
}

function toWorkspaceItem({
  applicationId,
  row,
  files,
  packetPackage,
  canManageRequestedRows,
  requestedRowsDisabledReason,
  canUploadRequestedRows,
  uploadRequestedRowsDisabledReason,
  requestScope,
  currentRequestMembership,
  canUseMerchantRequestLink
}: {
  applicationId: string;
  row: RequestRow;
  files: UploadFileRow[];
  packetPackage: string | null | undefined;
  canManageRequestedRows: boolean;
  requestedRowsDisabledReason: string | null;
  canUploadRequestedRows: boolean;
  uploadRequestedRowsDisabledReason: string | null;
  requestScope: {
    scopeType: string;
    scopeId: string;
  };
  currentRequestMembership?: {
    id: string;
    displayOrder: number;
  } | null;
  canUseMerchantRequestLink: boolean;
}): DocumentWorkspaceItem {
  const archived = row.status === "removed";
  const canManage = !archived && canManageRequestedRows;
  const supporting = row.source === "supporting_other";
  const canUpload =
    !archived && canUploadRequestedRows &&
    !supporting &&
    row.scopeType === requestScope.scopeType &&
    row.scopeId === requestScope.scopeId;
  const inCurrentRequest = !archived && Boolean(currentRequestMembership);
  const display = getDocumentRequirementDisplay({
    packetPackage,
    row,
    hasFiles: files.length > 0
  });

  return {
    id: row.id,
    name: supporting ? row.label : display.label,
    category: supporting
      ? "Supporting"
      : row.source === "package_default"
        ? display.requirement === "optional"
          ? "Optional"
          : "Required"
        : "Requested",
    status: archived ? "archived" : supporting ? "supporting" : files.length > 0 ? "received" : "requested",
    requirementLevel: row.requirementLevel,
    requirementLabel: getRequirementLabel({
      row,
      packetPackage,
      hasFiles: files.length > 0
    }),
    source: row.source,
    sourceLabel: getSourceLabelForRequest(row),
    canEdit: !supporting && canManage,
    editDisabledReason:
      !supporting && !canManage
        ? archived ? "This request is archived." : requestedRowsDisabledReason ?? REQUESTED_ROW_CHANGE_DISABLED_REASON
        : null,
    canRemove: !supporting && canManage,
    removeDisabledReason:
      !supporting && !canManage
        ? archived ? "This request is archived." : requestedRowsDisabledReason ?? REQUESTED_ROW_CHANGE_DISABLED_REASON
        : null,
    canUpload,
    uploadDisabledReason:
      !supporting && !canUpload
        ? uploadRequestedRowsDisabledReason ?? REQUESTED_UPLOAD_DISABLED_REASON
        : null,
    inCurrentRequest,
    currentRequestItemId: currentRequestMembership?.id ?? null,
    inclusionLabel: supporting
      ? null
      : inCurrentRequest
        ? "In request"
        : "Not in request",
    canIncludeInRequest: !archived && !supporting && !inCurrentRequest && canUseMerchantRequestLink,
    includeDisabledReason:
      !supporting && !inCurrentRequest && !canUseMerchantRequestLink
        ? DOCUMENT_LINK_SETUP_DISABLED_REASON
        : null,
    canRemoveFromCurrentRequest: !supporting && inCurrentRequest && canUseMerchantRequestLink,
    removeFromRequestDisabledReason:
      !supporting && inCurrentRequest && !canUseMerchantRequestLink
        ? DOCUMENT_LINK_SETUP_DISABLED_REASON
        : null,
    files: files.map((file) => toWorkspaceFile({ applicationId, file }))
  };
}

function sortRows(rows: RequestRow[]) {
  return [...rows].sort((a, b) => {
    if (a.source === "supporting_other" && b.source !== "supporting_other") {
      return 1;
    }

    if (a.source !== "supporting_other" && b.source === "supporting_other") {
      return -1;
    }

    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }

    return a.label.localeCompare(b.label);
  });
}

function selectEffectiveApplicationRows<
  T extends {
    id: string;
    publicSubmissionSessionId: string | null;
    publicSubmissionStatus: string | null;
    publicSubmissionConvertedApplicationId: string | null;
    publicSubmissionCreatedAt: Date | null;
  }
>(rows: T[]) {
  const rowsByApplicationId = new Map<string, T>();

  for (const row of rows) {
    const current = rowsByApplicationId.get(row.id);

    if (!current) {
      rowsByApplicationId.set(row.id, row);
      continue;
    }

    if (!current.publicSubmissionSessionId && row.publicSubmissionSessionId) {
      rowsByApplicationId.set(row.id, row);
      continue;
    }

    if (current.publicSubmissionSessionId && row.publicSubmissionSessionId) {
      const currentIsConverted =
        current.publicSubmissionConvertedApplicationId === current.id;
      const rowIsConverted = row.publicSubmissionConvertedApplicationId === row.id;

      if (!currentIsConverted && rowIsConverted) {
        rowsByApplicationId.set(row.id, row);
        continue;
      }

      if (currentIsConverted !== rowIsConverted) {
        continue;
      }

      const currentIsSubmitted = current.publicSubmissionStatus === "submitted";
      const rowIsSubmitted = row.publicSubmissionStatus === "submitted";

      if (!currentIsSubmitted && rowIsSubmitted) {
        rowsByApplicationId.set(row.id, row);
        continue;
      }

      if (currentIsSubmitted !== rowIsSubmitted) {
        continue;
      }

      const currentCreatedAt = current.publicSubmissionCreatedAt?.getTime() ?? 0;
      const rowCreatedAt = row.publicSubmissionCreatedAt?.getTime() ?? 0;

      if (rowCreatedAt > currentCreatedAt) {
        rowsByApplicationId.set(row.id, row);
      }
    }
  }

  return Array.from(rowsByApplicationId.values());
}

export async function listDocumentCollectionRowsForAppContext(
  appContext: AppContext
): Promise<DocumentCollectionRow[]> {
  const db = getDb();
  const hasIndividualPacketCompletionLink = sql<boolean>`exists (
    select 1
    from ${individualPacketCompletionLinks}
    where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
      and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
  )`;

  const rawApplicationRows = await db
    .select({
      id: applications.id,
      merchantId: applications.merchantId,
      externalReference: applications.externalReference,
      status: applications.status,
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
      productType: applications.productType,
      draftData: applications.draftData,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      createdByUserId: applications.createdByUserId,
      createdByCallerId: applications.createdByCallerId,
      createdByUserEmail: users.email,
      createdByUserName: users.name,
      ownerUserId: applications.ownerUserId,
      packetPackage: applicationPacketSetups.packetPackage,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      merchantBusinessEmail: merchants.businessEmail,
      merchantBusinessPhone: merchants.businessPhone,
      publicSubmissionSessionId: publicSubmissionSessions.id,
      publicSubmissionStatus: publicSubmissionSessions.status,
      publicSubmissionConvertedApplicationId:
        publicSubmissionSessions.convertedApplicationId,
      publicSubmissionSourceType: publicSubmissionSessions.sourceType,
      publicSubmissionEmail: publicSubmissionSessions.email,
      publicSubmissionFormSnapshot: publicSubmissionSessions.formSnapshot,
      publicSubmissionCreatedAt: publicSubmissionSessions.createdAt,
      publicSubmissionAutosaveData: publicSubmissionSessions.autosaveData,
      hasIndividualPacketCompletionLink
    })
    .from(applications)
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(users, eq(applications.createdByUserId, users.id))
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      publicSubmissionSessions,
      and(
        eq(publicSubmissionSessions.organizationId, applications.organizationId),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applications.id),
          sql<boolean>`exists (
            select 1
            from ${individualPacketCompletionLinks}
            where ${individualPacketCompletionLinks.id} = ${publicSubmissionSessions.individualPacketCompletionLinkId}
              and ${individualPacketCompletionLinks.applicationId} = ${applications.id}
              and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
          )`
        )
      )
    )
    .where(getApplicationVisibilityWhere(appContext))
    .orderBy(desc(applications.updatedAt), desc(applications.createdAt));
  const applicationRows = selectEffectiveApplicationRows(rawApplicationRows);

  if (applicationRows.length === 0) {
    return [];
  }

  const applicationIds = applicationRows.map((application) => application.id);
  const publicSubmissionSessionIds = applicationRows
    .filter((application) => !applicationOwnsDocumentRequests(application.draftData))
    .map((application) => application.publicSubmissionSessionId)
    .filter((id): id is string => Boolean(id));
  const applicationScopeIds = applicationRows
    .filter((application) => applicationOwnsDocumentRequests(application.draftData) || !application.publicSubmissionSessionId)
    .map((application) => application.id);
  const requestScopeFilters = [];

  if (applicationScopeIds.length > 0) {
    requestScopeFilters.push(
      and(
        eq(documentRequestRows.scopeType, "application"),
        inArray(documentRequestRows.scopeId, applicationScopeIds)
      )
    );
  }

  if (publicSubmissionSessionIds.length > 0) {
    requestScopeFilters.push(
      and(
        eq(documentRequestRows.scopeType, "public_submission_session"),
        inArray(documentRequestRows.scopeId, publicSubmissionSessionIds)
      )
    );
  }

  requestScopeFilters.push(
    and(
      eq(documentRequestRows.scopeType, "application"),
      inArray(documentRequestRows.scopeId, applicationIds),
      eq(documentRequestRows.source, "supporting_other")
    )
  );

  const requestRows =
    requestScopeFilters.length > 0
      ? ((await db
          .select({
            id: documentRequestRows.id,
            applicationId: documentRequestRows.applicationId,
            publicSubmissionSessionId: documentRequestRows.publicSubmissionSessionId,
            scopeType: documentRequestRows.scopeType,
            scopeId: documentRequestRows.scopeId,
            requestKey: documentRequestRows.requestKey,
            label: documentRequestRows.label,
            requirementLevel: documentRequestRows.requirementLevel,
            source: documentRequestRows.source,
            sourcePackageDocumentKey: documentRequestRows.sourcePackageDocumentKey,
            status: documentRequestRows.status,
            displayOrder: documentRequestRows.displayOrder,
            createdAt: documentRequestRows.createdAt,
            updatedAt: documentRequestRows.updatedAt
          })
          .from(documentRequestRows)
          .where(
            and(
              eq(documentRequestRows.organizationId, appContext.organization.id),
              eq(documentRequestRows.status, "active"),
              or(...requestScopeFilters)
            )
          )) satisfies RequestRow[])
      : [];

  const requestRowIds = requestRows.map((row) => row.id);
  const uploadScopeFilters = [inArray(publicSubmissionDocuments.applicationId, applicationIds)];

  if (requestRowIds.length > 0) {
    uploadScopeFilters.push(inArray(publicSubmissionDocuments.documentRequestRowId, requestRowIds));
  }

  if (publicSubmissionSessionIds.length > 0) {
    uploadScopeFilters.push(
      inArray(publicSubmissionDocuments.publicSubmissionSessionId, publicSubmissionSessionIds)
    );
  }

  const uploadRows = (await db
    .select({
      id: publicSubmissionDocuments.id,
      applicationId: publicSubmissionDocuments.applicationId,
      publicSubmissionSessionId: publicSubmissionDocuments.publicSubmissionSessionId,
      documentRequestRowId: publicSubmissionDocuments.documentRequestRowId,
      requirementKey: publicSubmissionDocuments.requirementKey,
      safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
      status: publicSubmissionDocuments.status,
      uploadedAt: publicSubmissionDocuments.uploadedAt,
      updatedAt: publicSubmissionDocuments.updatedAt
    })
    .from(publicSubmissionDocuments)
    .where(
      and(
        eq(publicSubmissionDocuments.organizationId, appContext.organization.id),
        eq(publicSubmissionDocuments.status, "uploaded"),
        isNull(publicSubmissionDocuments.deletedAt),
        or(...uploadScopeFilters)
      )
    )) satisfies UploadRow[];

  const userIds = Array.from(
    new Set(
      applicationRows
        .flatMap((application) => [
          application.ownerUserId,
          application.createdByUserId
        ])
        .filter((id): id is string => Boolean(id))
    )
  );
  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const usersById = new Map(userRows.map((user) => [user.id, user]));
  const sessionToApplicationId = new Map(
    applicationRows
      .filter((application) => application.publicSubmissionSessionId)
      .map((application) => [
        application.publicSubmissionSessionId as string,
        application.id
      ])
  );
  const requestRowsByApplicationId = new Map<string, RequestRow[]>();
  const filesByRowId = new Map<string, UploadRow[]>();
  const uploadRowsByApplicationId = new Map<string, UploadRow[]>();

  for (const upload of uploadRows) {
    if (upload.documentRequestRowId) {
      const rowFiles = filesByRowId.get(upload.documentRequestRowId) ?? [];

      rowFiles.push(upload);
      filesByRowId.set(upload.documentRequestRowId, rowFiles);
    }

    const applicationId =
      upload.applicationId ||
      (upload.publicSubmissionSessionId
        ? sessionToApplicationId.get(upload.publicSubmissionSessionId)
        : null);

    if (applicationId) {
      const appUploads = uploadRowsByApplicationId.get(applicationId) ?? [];

      appUploads.push(upload);
      uploadRowsByApplicationId.set(applicationId, appUploads);
    }
  }

  for (const row of requestRows) {
    const applicationId =
      row.applicationId ||
      (row.scopeType === "application" ? row.scopeId : null) ||
      (row.publicSubmissionSessionId
        ? sessionToApplicationId.get(row.publicSubmissionSessionId)
        : null) ||
      (row.scopeType === "public_submission_session"
        ? sessionToApplicationId.get(row.scopeId)
        : null);

    if (!applicationId) {
      continue;
    }

    const applicationRequestRows = requestRowsByApplicationId.get(applicationId) ?? [];

    applicationRequestRows.push(row);
    requestRowsByApplicationId.set(applicationId, applicationRequestRows);
  }

  const currentUploadedRowIds = new Set(filesByRowId.keys());

  return applicationRows.map((application) => {
    const rows = sortRows(requestRowsByApplicationId.get(application.id) ?? []);
    const requestedRows = rows.filter((row) => row.source !== "supporting_other");
    const supportingRows = rows.filter((row) => row.source === "supporting_other");
    const receivedRequestedCount = requestedRows.filter(
      (row) => (filesByRowId.get(row.id) ?? []).length > 0
    ).length;
    const status = getStatus({ requestedRows, supportingRows, filesByRowId });
    const ownerUser = application.ownerUserId ? usersById.get(application.ownerUserId) : undefined;
    const owner = application.ownerUserId ? getOwnerLabel(ownerUser ?? null) : "Unassigned";
    const latestActivity = getLatestDocumentActivity({
      requestRows: rows,
      uploadRows: uploadRowsByApplicationId.get(application.id) ?? []
    });
    const applicationLabel = getFriendlyApplicationReference(application);
    const source = getDocumentApplicationSourceLabel(application);

    return {
      id: application.id,
      applicationId: application.id,
      applicationHref: `/applications/${application.id}`,
      applicationLabel,
      applicationStatusLabel: formatApplicationStatus(application.status),
      merchantId: application.merchantId,
      merchantHref: application.merchantId
        ? `/merchants/${application.merchantId}`
        : null,
      merchantName: getApplicationDisplayName(application),
      contact: getContact(application),
      product: getProductKeyForApplicationProductType(application.productType),
      productType: application.productType,
      status,
      statusDetail: getStatusDetail({
        status,
        requestedCount: requestedRows.length,
        receivedRequestedCount,
        supportingCount: supportingRows.length
      }),
      docs: rows.map((row) =>
        toDocumentItem({
          row,
          files: filesByRowId.get(row.id) ?? [],
          fileCount: (filesByRowId.get(row.id) ?? []).length,
          collectionStatus: status,
          packetPackage: application.packetPackage
        })
      ),
      packageLabel: getRuntimePackageDisplayName(
        application.packetPackage,
        "No package"
      ),
      source,
      ...summarizeRequiredDocumentRows(rows, currentUploadedRowIds),
      lastActivityAt: (latestActivity?.at ?? application.createdAt).toISOString(),
      activity: latestActivity?.label ?? "No document activity",
      activitySub: latestActivity
        ? formatDate(latestActivity.at, { includeZoneSuffix: false })
        : `Application created ${formatDate(application.createdAt, { includeZoneSuffix: false })}`,
      owner,
      ownerInitials: getInitials(owner),
      requestedCount: requestedRows.length,
      receivedRequestedCount,
      supportingCount: supportingRows.length
    } satisfies DocumentCollectionRow;
  });
}

export async function getDocumentWorkspaceForAppContext({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string;
}): Promise<DocumentWorkspace | null> {
  const db = getDb();
  const hasIndividualPacketCompletionLink = sql<boolean>`exists (
    select 1
    from ${individualPacketCompletionLinks}
    where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
      and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
  )`;

  const rawApplicationRows = await db
    .select({
      id: applications.id,
      merchantId: applications.merchantId,
      externalReference: applications.externalReference,
      status: applications.status,
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
      productType: applications.productType,
      draftData: applications.draftData,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      createdByUserId: applications.createdByUserId,
      createdByCallerId: applications.createdByCallerId,
      createdByUserEmail: users.email,
      createdByUserName: users.name,
      ownerUserId: applications.ownerUserId,
      packetPackage: applicationPacketSetups.packetPackage,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      merchantBusinessEmail: merchants.businessEmail,
      merchantBusinessPhone: merchants.businessPhone,
      publicSubmissionSessionId: publicSubmissionSessions.id,
      publicSubmissionStatus: publicSubmissionSessions.status,
      publicSubmissionConvertedApplicationId:
        publicSubmissionSessions.convertedApplicationId,
      publicSubmissionSourceType: publicSubmissionSessions.sourceType,
      publicSubmissionEmail: publicSubmissionSessions.email,
      publicSubmissionFormSnapshot: publicSubmissionSessions.formSnapshot,
      publicSubmissionCreatedAt: publicSubmissionSessions.createdAt,
      publicSubmissionAutosaveData: publicSubmissionSessions.autosaveData,
      hasIndividualPacketCompletionLink
    })
    .from(applications)
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(users, eq(applications.createdByUserId, users.id))
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      publicSubmissionSessions,
      and(
        eq(publicSubmissionSessions.organizationId, applications.organizationId),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applications.id),
          sql<boolean>`exists (
            select 1
            from ${individualPacketCompletionLinks}
            where ${individualPacketCompletionLinks.id} = ${publicSubmissionSessions.individualPacketCompletionLinkId}
              and ${individualPacketCompletionLinks.applicationId} = ${applications.id}
              and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
          )`
        )
      )
    )
    .where(
      and(getApplicationDirectVisibilityWhere(appContext), eq(applications.id, applicationId))
    )
    .orderBy(desc(publicSubmissionSessions.createdAt), desc(applications.updatedAt));
  const application = selectEffectiveApplicationRows(rawApplicationRows)[0];

  if (!application) {
    return null;
  }

  const requestScope =
    application.publicSubmissionSessionId && !applicationOwnsDocumentRequests(application.draftData)
      ? {
          scopeType: "public_submission_session",
          scopeId: application.publicSubmissionSessionId
        }
      : {
          scopeType: "application",
          scopeId: application.id
        };
  const [documentUploadLink] = await db
    .select({
      id: publicDocumentUploadLinks.id,
      publicPath: publicDocumentUploadLinks.publicPath,
      status: publicDocumentUploadLinks.status,
      requestMessage: publicDocumentUploadLinks.requestMessage,
      tokenExpiresAt: publicDocumentUploadLinks.tokenExpiresAt,
      revokedAt: publicDocumentUploadLinks.revokedAt,
      submittedAt: publicDocumentUploadLinks.submittedAt,
      lastOpenedAt: publicDocumentUploadLinks.lastOpenedAt,
      createdAt: publicDocumentUploadLinks.createdAt,
      updatedAt: publicDocumentUploadLinks.updatedAt
    })
    .from(publicDocumentUploadLinks)
    .where(
      and(
        eq(publicDocumentUploadLinks.organizationId, appContext.organization.id),
        eq(publicDocumentUploadLinks.applicationId, application.id),
        eq(publicDocumentUploadLinks.requestScopeType, requestScope.scopeType),
        eq(publicDocumentUploadLinks.requestScopeId, requestScope.scopeId)
      )
    )
    .orderBy(
      sql`case ${publicDocumentUploadLinks.status} when 'active' then 0 when 'submitted' then 1 else 2 end`,
      desc(publicDocumentUploadLinks.updatedAt),
      desc(publicDocumentUploadLinks.createdAt)
    )
    .limit(1);
  const activeRequestRound = documentUploadLink
    ? await getCurrentActiveDocumentRequestRound({
        organizationId: appContext.organization.id,
        linkId: documentUploadLink.id
      })
    : null;

  const requestRows = (await db
    .select({
      id: documentRequestRows.id,
      applicationId: documentRequestRows.applicationId,
      publicSubmissionSessionId: documentRequestRows.publicSubmissionSessionId,
      scopeType: documentRequestRows.scopeType,
      scopeId: documentRequestRows.scopeId,
      requestKey: documentRequestRows.requestKey,
      label: documentRequestRows.label,
      requirementLevel: documentRequestRows.requirementLevel,
      source: documentRequestRows.source,
      sourcePackageDocumentKey: documentRequestRows.sourcePackageDocumentKey,
      status: documentRequestRows.status,
      displayOrder: documentRequestRows.displayOrder,
      createdAt: documentRequestRows.createdAt,
      updatedAt: documentRequestRows.updatedAt
    })
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, appContext.organization.id),
        or(eq(documentRequestRows.status, "active"), and(
          eq(documentRequestRows.status, "removed"), eq(documentRequestRows.source, "agent_added")
        )),
        or(
          and(
            eq(documentRequestRows.scopeType, requestScope.scopeType),
            eq(documentRequestRows.scopeId, requestScope.scopeId)
          ),
          and(
            eq(documentRequestRows.scopeType, "application"),
            eq(documentRequestRows.scopeId, application.id),
            eq(documentRequestRows.source, "supporting_other")
          )
        )
      )
    )
    .orderBy(
      asc(documentRequestRows.displayOrder),
      asc(documentRequestRows.label),
      asc(documentRequestRows.createdAt)
    )) satisfies RequestRow[];

  const requestRowIds = requestRows.map((row) => row.id);
  const uploadRows =
    requestRowIds.length > 0
      ? ((await db
          .select({
            id: publicSubmissionDocuments.id,
            applicationId: publicSubmissionDocuments.applicationId,
            publicSubmissionSessionId: publicSubmissionDocuments.publicSubmissionSessionId,
            documentRequestRowId: publicSubmissionDocuments.documentRequestRowId,
            requirementKey: publicSubmissionDocuments.requirementKey,
            documentType: publicSubmissionDocuments.documentType,
            safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
            mimeType: publicSubmissionDocuments.mimeType,
            sizeBytes: publicSubmissionDocuments.sizeBytes,
            status: publicSubmissionDocuments.status,
            uploadedAt: publicSubmissionDocuments.uploadedAt,
            updatedAt: publicSubmissionDocuments.updatedAt,
            uploadedByType: publicSubmissionDocuments.uploadedByType,
            uploadedByUserName: users.name,
            uploadedByUserEmail: users.email
          })
          .from(publicSubmissionDocuments)
          .leftJoin(users, eq(publicSubmissionDocuments.uploadedByUserId, users.id))
          .where(
            and(
              eq(publicSubmissionDocuments.organizationId, appContext.organization.id),
              inArray(publicSubmissionDocuments.documentRequestRowId, requestRowIds),
              eq(publicSubmissionDocuments.status, "uploaded"),
              isNull(publicSubmissionDocuments.deletedAt)
            )
          )
          .orderBy(
            asc(publicSubmissionDocuments.uploadedAt),
            asc(publicSubmissionDocuments.safeDisplayFilename)
          )) satisfies UploadFileRow[])
      : [];

  const filesByRowId = new Map<string, UploadFileRow[]>();

  for (const upload of uploadRows) {
    if (!upload.documentRequestRowId) {
      continue;
    }

    const rowFiles = filesByRowId.get(upload.documentRequestRowId) ?? [];

    rowFiles.push(upload);
    filesByRowId.set(upload.documentRequestRowId, rowFiles);
  }

  const rows = sortRows(requestRows);
  const allRequestedRows = rows.filter((row) => row.source !== "supporting_other");
  const requestedRows = allRequestedRows.filter((row) => row.status === "active");
  const supportingRows = rows.filter((row) => row.source === "supporting_other");
  const activeRoundMemberships =
    activeRequestRound && requestedRows.length > 0
      ? await listDocumentRequestRoundMembershipsForRows({
          organizationId: appContext.organization.id,
          roundId: activeRequestRound.id,
          rowIds: requestedRows.map((row) => row.id)
        })
      : [];
  const activeRoundMembershipByRowId = new Map(
    activeRoundMemberships.map((membership) => [
      membership.documentRequestRowId,
      {
        id: membership.id,
        displayOrder: membership.displayOrder
      }
    ])
  );
  const receivedRequestedCount = requestedRows.filter(
    (row) => (filesByRowId.get(row.id) ?? []).length > 0
  ).length;
  const requiredRows = requestedRows.filter((row) => row.requirementLevel === "required");
  const receivedRequiredCount = requiredRows.filter(
    (row) => (filesByRowId.get(row.id) ?? []).length > 0
  ).length;
  const status = getStatus({ requestedRows, supportingRows, filesByRowId });
  const userIds = Array.from(
    new Set(
      [application.ownerUserId, application.createdByUserId].filter(
        (id): id is string => Boolean(id)
      )
    )
  );
  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const usersById = new Map(userRows.map((user) => [user.id, user]));
  const ownerUser = application.ownerUserId ? usersById.get(application.ownerUserId) : undefined;
  const owner = application.ownerUserId ? getOwnerLabel(ownerUser ?? null) : "Unassigned";
  const latestActivity = getLatestDocumentActivity({
    requestRows: rows,
    uploadRows
  });
  const latestUpload =
    uploadRows.length > 0
      ? uploadRows.reduce((latest, upload) =>
          upload.uploadedAt > latest.uploadedAt ? upload : latest
        )
      : null;
  const applicationLabel = getFriendlyApplicationReference(application);
  const isArchived = Boolean(application.archivedAt);
  const canAddRequestedRows = !isArchived;
  const source = getDocumentApplicationSourceLabel(application);
  const { canManageRequestedRows, requestedRowsDisabledReason } =
    getRequestedRowManagementAvailability({
      applicationStatus: application.status
    });
  const canManageRequestedRowsForActiveApplication =
    !isArchived && canManageRequestedRows;
  const requestedRowsActiveDisabledReason = isArchived
    ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
    : requestedRowsDisabledReason;
  const canUseMerchantRequestLink = Boolean(
    documentUploadLink &&
      !isArchived &&
      !documentUploadLink.revokedAt &&
      documentUploadLink.status !== "revoked"
  );
  const canComposeMerchantRequest =
    !isArchived && (!documentUploadLink || canUseMerchantRequestLink);
  const documentUploadLinkStatus = getDocumentUploadLinkStatus(
    documentUploadLink ?? null,
    activeRequestRound
  );
  const activeRoundExpired =
    activeRequestRound?.status === "active" &&
    activeRequestRound.expiresAt &&
    activeRequestRound.expiresAt <= new Date();
  const merchantRequest: DocumentWorkspaceMerchantRequest = {
    linkId: documentUploadLink?.id ?? null,
    linkStatus: documentUploadLinkStatus,
    linkStatusLabel: getDocumentUploadLinkStatusLabel(documentUploadLinkStatus),
    linkUpdatedAt: documentUploadLink?.updatedAt.toISOString() ?? null,
    canCreateLink: !isArchived && (!documentUploadLink || documentUploadLinkStatus === "revoked"),
    canRevokeLink: canUseMerchantRequestLink,
    publicPath: canUseMerchantRequestLink ? documentUploadLink?.publicPath ?? null : null,
    linkDisplayValue: documentUploadLink
      ? "Link already created"
      : "/forms/documents/[token]",
    copyDisabledReason: isArchived
      ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
      : documentUploadLinkStatus === "revoked"
        ? "This link was revoked. Create a new link to restore merchant access."
        : documentUploadLink?.publicPath ? null
          : documentUploadLink ? DOCUMENT_LINK_COPY_DISABLED_REASON : DOCUMENT_LINK_SETUP_DISABLED_REASON,
    requestMessage: documentUploadLink?.requestMessage?.trim() || null,
    defaultMessage: DEFAULT_DOCUMENT_PUBLIC_UPLOAD_REQUEST_MESSAGE,
    canEditMessage: canComposeMerchantRequest,
    messageDisabledReason: documentUploadLink
      ? isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : canUseMerchantRequestLink
        ? null
        : DOCUMENT_LINK_INACTIVE_MESSAGE_DISABLED_REASON
      : isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : null,
    canAddDocument: canComposeMerchantRequest,
    addDocumentDisabledReason: canComposeMerchantRequest
      ? null
      : isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : DOCUMENT_LINK_SETUP_DISABLED_REASON,
    currentRoundId:
      activeRequestRound && !activeRoundExpired ? activeRequestRound.id : null,
    currentRequestItems: [],
    currentRequestCount: 0,
    recipientName: getApplicationDisplayName(application),
    recipientContact: getContact(application),
    lastOpenedLabel: getOptionalDateTimeLabel(documentUploadLink?.lastOpenedAt),
    lastUploadLabel: getOptionalDateTimeLabel(latestUpload?.uploadedAt)
  };
  const requestedItems = allRequestedRows.map((row) =>
    toWorkspaceItem({
      applicationId: application.id,
      row,
      files: filesByRowId.get(row.id) ?? [],
      packetPackage: application.packetPackage,
      canManageRequestedRows: !isArchived && (row.source === "agent_added" || canManageRequestedRowsForActiveApplication),
      requestedRowsDisabledReason: requestedRowsActiveDisabledReason,
      canUploadRequestedRows: !isArchived,
      uploadRequestedRowsDisabledReason: isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : null,
      requestScope,
      currentRequestMembership: activeRoundMembershipByRowId.get(row.id) ?? null,
      canUseMerchantRequestLink: canComposeMerchantRequest
    })
  );
  const currentRequestItems = requestedItems
    .filter((item) => item.inCurrentRequest)
    .sort((a, b) => {
      const aOrder = activeRoundMembershipByRowId.get(a.id)?.displayOrder ?? 0;
      const bOrder = activeRoundMembershipByRowId.get(b.id)?.displayOrder ?? 0;

      return aOrder - bOrder || a.name.localeCompare(b.name);
    });
  merchantRequest.currentRequestItems = currentRequestItems;
  merchantRequest.currentRequestCount = currentRequestItems.length;
  const supportingItems = supportingRows.map((row) =>
    toWorkspaceItem({
      applicationId: application.id,
      row,
      files: filesByRowId.get(row.id) ?? [],
      packetPackage: application.packetPackage,
      canManageRequestedRows: canManageRequestedRowsForActiveApplication,
      requestedRowsDisabledReason: requestedRowsActiveDisabledReason,
      canUploadRequestedRows: !isArchived,
      uploadRequestedRowsDisabledReason: isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : null,
      requestScope,
      currentRequestMembership: null,
      canUseMerchantRequestLink: canComposeMerchantRequest
    })
  );
  // History belongs to the authorized Application, not its currently selected
  // link or active round. Keep prior milestones even after a new round starts.
  const activityRounds = await db
    .select({
      id: documentRequestRounds.id,
      activatedAt: documentRequestRounds.activatedAt,
      submittedAt: documentRequestRounds.submittedAt
    })
    .from(documentRequestRounds)
    .where(
      and(
        eq(documentRequestRounds.organizationId, appContext.organization.id),
        eq(documentRequestRounds.applicationId, application.id)
      )
    );
  const activityEvents = projectDocumentActivity({
    rounds: activityRounds,
    uploads: uploadRows
  }).map(({ occurredAt, ...event }) => ({
    ...event,
    time: formatDateTime(occurredAt)
  }));

  return {
    id: application.id,
    applicationId: application.id,
    applicationHref: `/applications/${application.id}`,
    applicationLabel,
    applicationStatusLabel: formatApplicationStatus(application.status),
    archivedAt: application.archivedAt,
    archivedByUserId: application.archivedByUserId,
    merchantId: application.merchantId,
    merchantHref: application.merchantId
      ? `/merchants/${application.merchantId}`
      : null,
    merchantName: getApplicationDisplayName(application),
    contact: getContact(application),
    product: getProductKeyForApplicationProductType(application.productType),
    productType: application.productType,
    status,
    statusDetail: getStatusDetail({
      status,
      requestedCount: requestedRows.length,
      receivedRequestedCount,
      supportingCount: supportingRows.length
    }),
    packageLabel: getRuntimePackageDisplayName(
      application.packetPackage,
      "No package"
    ),
    source,
    owner,
    ownerInitials: getInitials(owner),
    requestedItems,
    supportingItems,
    requestedCount: requestedRows.length,
    requiredCount: requiredRows.length,
    receivedRequestedCount,
    receivedRequiredCount,
    pendingRequestedCount: Math.max(requestedRows.length - receivedRequestedCount, 0),
    supportingCount: supportingRows.length,
    activeFileCount: uploadRows.length,
    needsActionCount: Math.max(requestedRows.length - receivedRequestedCount, 0),
    lastActivity: latestActivity?.label ?? "No document activity",
    lastActivitySub: latestActivity
      ? formatDate(latestActivity.at)
      : `Application created ${formatDate(application.createdAt)}`,
    merchantRequest,
    actionAvailability: {
      canAddRequestedRows,
      canManageRequestedRows: !isArchived && canManageRequestedRows,
      requestedRowsDisabledReason: isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : requestedRowsDisabledReason,
      canUploadSupportingDocuments: !isArchived,
      supportingUploadDisabledReason: isArchived
        ? ARCHIVED_APPLICATION_ACTIVE_WORK_DISABLED_REASON
        : null
    },
    activityEvents
  } satisfies DocumentWorkspace;
}
