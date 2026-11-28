import "server-only";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
} from "drizzle-orm";
import type {
  PgDatabase,
  PgQueryResultHKT,
} from "drizzle-orm/pg-core";
import type * as schema from "@/db/schema";
import {
  applications,
  documentRequestRows,
  individualPacketCompletionLinks,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users,
  type DocumentRequestRow,
  type NewDocumentRequestRow,
} from "@/db/schema";
import { getDb } from "@/db/client";
import {
  formatDocumentSizeLabel,
  getPublicSubmissionDocumentMimeCategory,
} from "@/modules/online-forms/document-storage";
import { getDocumentRequirementDisplay } from "@/modules/online-forms/document-requirement-display";
import {
  getPackagePolicyByRuntimeKey,
  isRuntimePacketPackageKey,
  type PackageDocumentRequirement,
} from "@/modules/package-policy";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";
import {
  getFiservPacketDocumentRows,
  hasFiservPacketDocumentAuthority,
  updateCanonicalFiservPacketDocumentRow,
  usesFiservPacketDocumentScope,
} from "./fiserv-packet-documents";
import { hasApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";

export type DocumentRequestDatabase = Pick<
  PgDatabase<PgQueryResultHKT, typeof schema>,
  "select" | "insert" | "update"
>;

type DocumentRequestScopeType =
  "online_form" | "application" | "public_submission_session";

type DocumentRequestScope = {
  organizationId: string;
  scopeType: DocumentRequestScopeType;
  scopeId: string;
  onlineApplicationFormId?: string | null;
  applicationId?: string | null;
  publicSubmissionSessionId?: string | null;
};

type SessionLike = {
  sourceType?: string | null;
  setupSnapshot?: unknown;
  id: string;
  organizationId: string;
  formSnapshot: Record<string, unknown>;
};

export type DocumentRequestFileSummary = {
  id: string;
  documentRequestRowId: string | null;
  requirementKey: string;
  documentType: string;
  safeDisplayFilename: string;
  status: string;
  uploadedAt: string;
  sizeBytes: number;
  sizeLabel: string;
  mimeCategory: "pdf" | "image" | "file";
  uploadedByType: "merchant" | "internal_user" | "system";
  uploadedByLabel: string;
};

export type DocumentRequestRowWithFiles = Pick<
  DocumentRequestRow,
  | "id"
  | "scopeType"
  | "scopeId"
  | "requestKey"
  | "label"
  | "requirementLevel"
  | "source"
  | "sourcePackageDocumentKey"
  | "status"
  | "displayOrder"
> & {
  files: DocumentRequestFileSummary[];
};

export type EffectiveDocumentRequestPolicyProps = {
  unavailable?: boolean;
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
};

export type ApplicationDocumentState = {
  requestedRows: DocumentRequestRowWithFiles[];
  supportingRows: DocumentRequestRowWithFiles[];
  requestedCount: number;
  receivedRequestedCount: number;
  activeFileCount: number;
};

const ACTIVE_DOCUMENT_REQUEST_STATUS = "active" as const;

function getRecordString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getPacketPackageFromSession(session: SessionLike) {
  return getRecordString(session.formSnapshot, "packetPackage");
}

function normalizeRequirementLevel(requirement: PackageDocumentRequirement) {
  return requirement === "required" ? "required" : "requested";
}

export function buildPackageDefaultRows({
  organizationId,
  packetPackage,
  scope,
  now,
}: {
  organizationId: string;
  packetPackage: string;
  scope: Omit<DocumentRequestScope, "organizationId">;
  now: Date;
}): NewDocumentRequestRow[] {
  const packagePolicy = isRuntimePacketPackageKey(packetPackage)
    ? getPackagePolicyByRuntimeKey(packetPackage)
    : null;

  if (!packagePolicy?.visibility.showRequestedDocuments) {
    return [];
  }

  return packagePolicy.requestedDocuments.map((document, index) => ({
    organizationId,
    scopeType: scope.scopeType,
    scopeId: scope.scopeId,
    onlineApplicationFormId: scope.onlineApplicationFormId ?? null,
    applicationId: scope.applicationId ?? null,
    publicSubmissionSessionId: scope.publicSubmissionSessionId ?? null,
    requestKey: document.documentKey,
    label: document.label,
    requirementLevel: normalizeRequirementLevel(document.requirement),
    source: "package_default",
    sourcePackageDocumentKey: document.documentKey,
    status: ACTIVE_DOCUMENT_REQUEST_STATUS,
    displayOrder: index,
    createdAt: now,
    updatedAt: now,
  }));
}

function toPublicRequestedDocument(
  row: Pick<
    DocumentRequestRow,
    "requestKey" | "label" | "requirementLevel" | "source"
  > & {
    sourcePackageDocumentKey?: string | null;
  },
  packetPackage: string | null | undefined,
): PublicFormRequestedDocument {
  const display = getDocumentRequirementDisplay({
    packetPackage,
    row,
    hasFiles: false,
  });

  return {
    requirementKey: row.requestKey,
    label: display.label,
    helperText: display.helperText,
    requirement: row.requirementLevel,
    requirementLabel: display.requirementLabel === "Supporting"
      ? "Optional"
      : display.requirementLabel,
    required: row.requirementLevel === "required",
  };
}

function isMerchantFacingRequestRow(
  row: Pick<DocumentRequestRow, "source">,
) {
  return row.source !== "supporting_other";
}

function getPackageDefaultRowDocumentKey(
  row: Pick<DocumentRequestRow, "requestKey" | "sourcePackageDocumentKey">,
) {
  return row.sourcePackageDocumentKey?.trim() || row.requestKey;
}

async function listActiveRowsForScope(
  scope: DocumentRequestScope,
  db: DocumentRequestDatabase = getDb(),
) {
  return db
    .select()
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, scope.organizationId),
        eq(documentRequestRows.scopeType, scope.scopeType),
        eq(documentRequestRows.scopeId, scope.scopeId),
        eq(documentRequestRows.status, ACTIVE_DOCUMENT_REQUEST_STATUS),
      ),
    )
    .orderBy(
      asc(documentRequestRows.displayOrder),
      asc(documentRequestRows.label),
    );
}

async function listRowsForScope(
  scope: DocumentRequestScope,
  db: DocumentRequestDatabase = getDb(),
) {
  return db
    .select()
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, scope.organizationId),
        eq(documentRequestRows.scopeType, scope.scopeType),
        eq(documentRequestRows.scopeId, scope.scopeId),
      ),
    )
    .orderBy(
      asc(documentRequestRows.displayOrder),
      asc(documentRequestRows.label),
    );
}

export async function listMerchantFacingDocumentRequestRowsWithFilesForScope(
  scope: DocumentRequestScope,
) {
  const rows = await listActiveRowsForScope(scope);

  return attachFilesToRows({
    organizationId: scope.organizationId,
    rows: rows.filter(isMerchantFacingRequestRow),
  });
}

async function getNextDisplayOrderForScope(scope: DocumentRequestScope) {
  const db = getDb();
  const [row] = await db
    .select({
      displayOrder: documentRequestRows.displayOrder,
    })
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, scope.organizationId),
        eq(documentRequestRows.scopeType, scope.scopeType),
        eq(documentRequestRows.scopeId, scope.scopeId),
      ),
    )
    .orderBy(desc(documentRequestRows.displayOrder))
    .limit(1);

  return (row?.displayOrder ?? -1) + 1;
}

function getUploadedByLabel(file: {
  uploadedByType: "merchant" | "internal_user" | "system";
  uploaderName: string | null;
  uploaderEmail: string | null;
}) {
  if (file.uploadedByType === "internal_user") {
    return file.uploaderName || file.uploaderEmail
      ? `Uploaded by ${file.uploaderName ?? file.uploaderEmail}`
      : "Uploaded by internal user";
  }

  if (file.uploadedByType === "system") {
    return "Uploaded by system";
  }

  return "Uploaded by merchant";
}

async function listActiveFilesForRows({
  organizationId,
  rowIds,
}: {
  organizationId: string;
  rowIds: string[];
}) {
  if (rowIds.length === 0) {
    return new Map<string, DocumentRequestFileSummary[]>();
  }

  const db = getDb();
  const files = await db
    .select({
      id: publicSubmissionDocuments.id,
      documentRequestRowId: publicSubmissionDocuments.documentRequestRowId,
      requirementKey: publicSubmissionDocuments.requirementKey,
      documentType: publicSubmissionDocuments.documentType,
      safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
      mimeType: publicSubmissionDocuments.mimeType,
      status: publicSubmissionDocuments.status,
      uploadedAt: publicSubmissionDocuments.uploadedAt,
      sizeBytes: publicSubmissionDocuments.sizeBytes,
      uploadedByType: publicSubmissionDocuments.uploadedByType,
      uploaderName: users.name,
      uploaderEmail: users.email,
    })
    .from(publicSubmissionDocuments)
    .leftJoin(users, eq(publicSubmissionDocuments.uploadedByUserId, users.id))
    .where(
      and(
        eq(publicSubmissionDocuments.organizationId, organizationId),
        inArray(publicSubmissionDocuments.documentRequestRowId, rowIds),
        eq(publicSubmissionDocuments.status, "uploaded"),
        isNull(publicSubmissionDocuments.deletedAt),
      ),
    )
    .orderBy(
      asc(publicSubmissionDocuments.uploadedAt),
      asc(publicSubmissionDocuments.safeDisplayFilename),
    );

  const filesByRowId = new Map<string, DocumentRequestFileSummary[]>();

  files.forEach((file) => {
    if (!file.documentRequestRowId) {
      return;
    }

    const summary: DocumentRequestFileSummary = {
      id: file.id,
      documentRequestRowId: file.documentRequestRowId,
      requirementKey: file.requirementKey,
      documentType: file.documentType,
      safeDisplayFilename: file.safeDisplayFilename,
      status: file.status,
      uploadedAt:
        file.uploadedAt instanceof Date
          ? file.uploadedAt.toISOString()
          : file.uploadedAt,
      sizeBytes: file.sizeBytes,
      sizeLabel: formatDocumentSizeLabel(file.sizeBytes),
      mimeCategory: getPublicSubmissionDocumentMimeCategory(file.mimeType),
      uploadedByType: file.uploadedByType,
      uploadedByLabel: getUploadedByLabel(file),
    };
    const rowFiles = filesByRowId.get(file.documentRequestRowId) ?? [];

    rowFiles.push(summary);
    filesByRowId.set(file.documentRequestRowId, rowFiles);
  });

  return filesByRowId;
}

async function attachFilesToRows({
  organizationId,
  rows,
}: {
  organizationId: string;
  rows: DocumentRequestRow[];
}): Promise<DocumentRequestRowWithFiles[]> {
  const filesByRowId = await listActiveFilesForRows({
    organizationId,
    rowIds: rows.map((row) => row.id),
  });

  return rows.map((row) => ({
    id: row.id,
    scopeType: row.scopeType,
    scopeId: row.scopeId,
    requestKey: row.requestKey,
    label: row.label,
    requirementLevel: row.requirementLevel,
    source: row.source,
    sourcePackageDocumentKey: row.sourcePackageDocumentKey,
    status: row.status,
    displayOrder: row.displayOrder,
    files: filesByRowId.get(row.id) ?? [],
  }));
}

async function ensurePackageDefaultRowsForScope({
  database = getDb(),
  scope,
  packetPackage,
}: {
  database?: DocumentRequestDatabase;
  scope: DocumentRequestScope;
  packetPackage: string;
}) {
  const existingRows = await listRowsForScope(scope, database);
  const activeRows = existingRows.filter(
    (row) => row.status === ACTIVE_DOCUMENT_REQUEST_STATUS,
  );
  if (scope.scopeType === "application") {
    const [owner] = await database.select({ draftData: applications.draftData }).from(applications)
      .where(and(eq(applications.id, scope.scopeId), eq(applications.organizationId, scope.organizationId)));
    if (applicationOwnsDocumentRequests(owner?.draftData)) return activeRows;
  }
  const now = new Date();
  const expectedPackageRows = buildPackageDefaultRows({
    organizationId: scope.organizationId,
    packetPackage,
    scope,
    now,
  });

  if (expectedPackageRows.length === 0) {
    return activeRows;
  }

  const db = database;
  const packageRowsByDocumentKey = new Map(
    existingRows
      .filter((row) => row.source === "package_default")
      .map((row) => [getPackageDefaultRowDocumentKey(row), row]),
  );
  const rowsToInsert: NewDocumentRequestRow[] = [];
  const updatePromises: Promise<unknown>[] = [];

  for (const expectedRow of expectedPackageRows) {
    const documentKey =
      expectedRow.sourcePackageDocumentKey ?? expectedRow.requestKey;
    const existingRow = packageRowsByDocumentKey.get(documentKey);

    if (!existingRow) {
      rowsToInsert.push(expectedRow);
      continue;
    }

    if (existingRow.status !== ACTIVE_DOCUMENT_REQUEST_STATUS) {
      continue;
    }

    const metadataUpdates: { sourcePackageDocumentKey?: string | null } = {};

    if (
      !existingRow.sourcePackageDocumentKey &&
      expectedRow.sourcePackageDocumentKey
    ) {
      metadataUpdates.sourcePackageDocumentKey =
        expectedRow.sourcePackageDocumentKey;
    }

    if (Object.keys(metadataUpdates).length > 0) {
      updatePromises.push(
        db
          .update(documentRequestRows)
          .set({
            ...metadataUpdates,
            updatedAt: now,
          })
          .where(eq(documentRequestRows.id, existingRow.id)),
      );
    }
  }

  if (updatePromises.length > 0) {
    await Promise.all(updatePromises);
  }

  if (rowsToInsert.length > 0) {
    await db
      .insert(documentRequestRows)
      .values(rowsToInsert)
      .onConflictDoNothing({
        target: [
          documentRequestRows.organizationId,
          documentRequestRows.scopeType,
          documentRequestRows.scopeId,
          documentRequestRows.requestKey,
        ],
      });
  }

  return listActiveRowsForScope(scope, database);
}

async function copyRowsToPublicSession({
  database = getDb(),
  sourceRows,
  preserveRemovedPackageRows = false,
  organizationId,
  publicSubmissionSessionId,
  packetPackage,
}: {
  database?: DocumentRequestDatabase;
  sourceRows: DocumentRequestRow[];
  preserveRemovedPackageRows?: boolean;
  organizationId: string;
  publicSubmissionSessionId: string;
  packetPackage: string;
}) {
  const merchantFacingSourceRows = sourceRows.filter(
    isMerchantFacingRequestRow,
  );

  if (merchantFacingSourceRows.length === 0) {
    return [];
  }

  const now = new Date();
  const db = database;

  await db
    .insert(documentRequestRows)
    .values(
      merchantFacingSourceRows.map((row) => ({
        organizationId,
        scopeType: "public_submission_session" as const,
        scopeId: publicSubmissionSessionId,
        onlineApplicationFormId: null,
        applicationId: row.applicationId,
        publicSubmissionSessionId,
        requestKey: row.requestKey,
        label: row.label,
        requirementLevel: row.requirementLevel,
        source: row.source,
        sourcePackageDocumentKey: row.sourcePackageDocumentKey,
        status:
          preserveRemovedPackageRows && row.source === "package_default"
            ? row.status
            : ACTIVE_DOCUMENT_REQUEST_STATUS,
        displayOrder: row.displayOrder,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing({
      target: [
        documentRequestRows.organizationId,
        documentRequestRows.scopeType,
        documentRequestRows.scopeId,
        documentRequestRows.requestKey,
      ],
    });

  const sessionRows = await ensurePackageDefaultRowsForScope({
    database,
    packetPackage,
    scope: {
      organizationId,
      scopeType: "public_submission_session",
      scopeId: publicSubmissionSessionId,
      publicSubmissionSessionId,
    },
  });

  const activeSessionRows = sessionRows.filter(
    (row) => row.status === ACTIVE_DOCUMENT_REQUEST_STATUS,
  );

  const applicationRowIds = merchantFacingSourceRows
    .filter(
      (row) => row.scopeType === "application" && row.applicationId &&
        (!preserveRemovedPackageRows || row.status === ACTIVE_DOCUMENT_REQUEST_STATUS),
    )
    .map((row) => row.id);

  if (applicationRowIds.length > 0) {
    const sessionRowByRequestKey = new Map(
      activeSessionRows.map((row) => [row.requestKey, row]),
    );
    const sourceRowById = new Map(
      merchantFacingSourceRows.map((row) => [row.id, row]),
    );
    const sourceFiles = await db
      .select({
        id: publicSubmissionDocuments.id,
        documentRequestRowId: publicSubmissionDocuments.documentRequestRowId,
      })
      .from(publicSubmissionDocuments)
      .where(
        and(
          eq(publicSubmissionDocuments.organizationId, organizationId),
          inArray(
            publicSubmissionDocuments.documentRequestRowId,
            applicationRowIds,
          ),
          isNull(publicSubmissionDocuments.publicSubmissionSessionId),
          eq(publicSubmissionDocuments.status, "uploaded"),
          isNull(publicSubmissionDocuments.deletedAt),
        ),
      );

    await Promise.all(
      sourceFiles.map((file) => {
        if (!file.documentRequestRowId) {
          return Promise.resolve();
        }

        const sourceRow = sourceRowById.get(file.documentRequestRowId);
        const sessionRow = sourceRow
          ? sessionRowByRequestKey.get(sourceRow.requestKey)
          : null;

        if (!sessionRow) {
          return Promise.resolve();
        }

        return db
          .update(publicSubmissionDocuments)
          .set({
            publicSubmissionSessionId,
            documentRequestRowId: sessionRow.id,
            updatedAt: new Date(),
          })
          .where(eq(publicSubmissionDocuments.id, file.id));
      }),
    );
  }

  return activeSessionRows;
}

export async function ensureOnlineFormTemplateDocumentRequestRows({
  database = getDb(),
  organizationId,
  onlineApplicationFormId,
  packetPackage,
}: {
  database?: DocumentRequestDatabase;
  organizationId: string;
  onlineApplicationFormId: string;
  packetPackage: string;
}) {
  return ensurePackageDefaultRowsForScope({
    database,
    scope: {
      organizationId,
      scopeType: "online_form",
      scopeId: onlineApplicationFormId,
      onlineApplicationFormId,
    },
    packetPackage,
  });
}

export async function ensureApplicationDocumentRequestRows({
  database = getDb(),
  organizationId,
  applicationId,
  packetPackage,
}: {
  database?: DocumentRequestDatabase;
  organizationId: string;
  applicationId: string;
  packetPackage: string;
}) {
  return ensurePackageDefaultRowsForScope({
    database,
    scope: {
      organizationId,
      scopeType: "application",
      scopeId: applicationId,
      applicationId,
    },
    packetPackage,
  });
}

export async function snapshotApplicationDocumentRequestsToSession({
  database = getDb(),
  organizationId,
  applicationId,
  publicSubmissionSessionId,
  packetPackage,
  canonicalFiservPacket = false,
}: {
  database?: DocumentRequestDatabase;
  organizationId: string;
  applicationId: string | null;
  publicSubmissionSessionId: string;
  packetPackage: string;
  canonicalFiservPacket?: boolean;
}) {
  if (!applicationId) throw new Error("Application document ownership is unavailable.");

  const [owner] = await database
    .select({ draftData: applications.draftData })
    .from(applications)
    .where(
      and(eq(applications.id, applicationId), eq(applications.organizationId, organizationId)),
    );
  if (
    !hasApplicationCurrentAnswers(owner?.draftData) ||
    (owner?.draftData.documentRequestOwnershipVersion !== undefined &&
      !applicationOwnsDocumentRequests(owner?.draftData))
  ) {
    throw new Error("Historical completion is unavailable.");
  }
  // Unmarked v3 has a demonstrated canonical first-Start caller. Preserve that
  // existing ownership contract; Application-owned v3 never copies or reparents.
  if (applicationOwnsDocumentRequests(owner?.draftData)) {
    return ensureApplicationDocumentRequestRows({
      database,
      organizationId,
      applicationId,
      packetPackage,
    });
  }
  let sourceRows = await ensureApplicationDocumentRequestRows({
    database,
    organizationId,
    applicationId,
    packetPackage,
  });

  if (canonicalFiservPacket) {
    // Carry removal tombstones into the new session before default seeding.
    sourceRows = (
      await listRowsForScope(
        {
          organizationId,
          scopeType: "application",
          scopeId: applicationId,
          applicationId,
        },
        database,
      )
    ).filter((row) => row.status === "active" || row.source === "package_default");
  }

  return copyRowsToPublicSession({
    database,
    sourceRows,
    preserveRemovedPackageRows: canonicalFiservPacket,
    organizationId,
    publicSubmissionSessionId,
    packetPackage,
  });
}

/** Access is checked by the caller; this resolves ownership, never a newest session. */
async function getApplicationDocumentOwnerForSession(session: SessionLike) {
  const [owner] = await getDb().select({
    applicationId: applications.id,
    draftData: applications.draftData,
    organizationId: applications.organizationId,
    linkOrganizationId: individualPacketCompletionLinks.organizationId,
    sessionOrganizationId: publicSubmissionSessions.organizationId,
    sourceType: publicSubmissionSessions.sourceType,
    onlineFormId: publicSubmissionSessions.onlineApplicationFormId,
    convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
  }).from(publicSubmissionSessions)
    .innerJoin(individualPacketCompletionLinks, eq(individualPacketCompletionLinks.id, publicSubmissionSessions.individualPacketCompletionLinkId))
    .innerJoin(applications, eq(applications.id, individualPacketCompletionLinks.applicationId))
    .where(eq(publicSubmissionSessions.id, session.id));
  if (owner?.draftData?.documentRequestOwnershipVersion !== undefined &&
      !applicationOwnsDocumentRequests(owner.draftData)) throw new Error("Document ownership is unavailable.");
  if (!owner || !applicationOwnsDocumentRequests(owner.draftData)) return null;
  if (owner.organizationId !== session.organizationId ||
      owner.linkOrganizationId !== session.organizationId ||
      owner.sessionOrganizationId !== session.organizationId ||
      owner.sourceType !== "individual_packet" || owner.onlineFormId ||
      (owner.convertedApplicationId && owner.convertedApplicationId !== owner.applicationId)) {
    throw new Error("Document ownership is unavailable.");
  }
  return owner.applicationId;
}

/** Source configuration is instantiated once, including removal tombstones. */
export async function initializeOnlineFormApplicationDocumentRequests({
  database, organizationId, onlineApplicationFormId, applicationId, packetPackage,
}: {
  database: DocumentRequestDatabase;
  organizationId: string;
  onlineApplicationFormId: string;
  applicationId: string;
  packetPackage: string;
}) {
  await ensureOnlineFormTemplateDocumentRequestRows({ database, organizationId, onlineApplicationFormId, packetPackage });
  const sourceRows = await listRowsForScope({ organizationId, scopeType: "online_form", scopeId: onlineApplicationFormId }, database);
  const rows = sourceRows.filter(isMerchantFacingRequestRow);
  if (rows.length) await database.insert(documentRequestRows).values(rows.map(row => ({
    organizationId, applicationId, scopeType: "application", scopeId: applicationId,
    requestKey: row.requestKey, label: row.label, requirementLevel: row.requirementLevel,
    source: row.source, sourcePackageDocumentKey: row.sourcePackageDocumentKey,
    status: row.status, displayOrder: row.displayOrder,
  })));
}

export async function getEffectiveDocumentRequestRowsForPublicSubmission(session: SessionLike) {
  const applicationId = await getApplicationDocumentOwnerForSession(session);
  if (applicationId)
    return listActiveRowsForScope({
      organizationId: session.organizationId,
      scopeType: "application",
      scopeId: applicationId,
    });
  const scope = {
    organizationId: session.organizationId,
    scopeType: "public_submission_session" as const,
    scopeId: session.id,
    publicSubmissionSessionId: session.id,
  };
  return listActiveRowsForScope(scope);
}

/** Packet-only view; aggregate callers continue using the broad inventory above. */
export async function getPacketDocumentRequestRowsForPublicSubmission(
  session: SessionLike,
) {
  if (usesFiservPacketDocumentScope(session)) {
    return getFiservPacketDocumentRows({
      organizationId: session.organizationId,
      publicSubmissionSessionId: session.id,
    });
  }
  return (await getEffectiveDocumentRequestRowsForPublicSubmission(session))
    .filter(isMerchantFacingRequestRow);
}

export async function getOnlineFormDocumentRequestRowsWithFiles({
  organizationId,
  onlineApplicationFormId,
  packetPackage,
}: {
  organizationId: string;
  onlineApplicationFormId: string;
  packetPackage: string;
}) {
  const rows = await ensureOnlineFormTemplateDocumentRequestRows({
    organizationId,
    onlineApplicationFormId,
    packetPackage,
  });

  return attachFilesToRows({ organizationId, rows });
}

async function getApplicationDocumentRequestRows({
  organizationId,
  applicationId,
  packetPackage,
  publicSubmissionSession,
}: {
  organizationId: string;
  applicationId: string;
  packetPackage: string;
  publicSubmissionSession?: SessionLike | null;
}) {
  const [application] = await getDb()
    .select({ draftData: applications.draftData })
    .from(applications)
    .where(
      and(eq(applications.id, applicationId), eq(applications.organizationId, organizationId)),
    );
  const rows = applicationOwnsDocumentRequests(application?.draftData)
    ? await ensureApplicationDocumentRequestRows({ organizationId, applicationId, packetPackage })
    : publicSubmissionSession
      ? await getEffectiveDocumentRequestRowsForPublicSubmission(publicSubmissionSession)
      : hasApplicationCurrentAnswers(application?.draftData)
        ? await ensureApplicationDocumentRequestRows({ organizationId, applicationId, packetPackage })
        : await listActiveRowsForScope({
            organizationId,
            applicationId,
            scopeType: "application",
            scopeId: applicationId,
          });

  return rows;
}

export async function getApplicationDocumentRequestRowsWithFiles(
  input: Parameters<typeof getApplicationDocumentRequestRows>[0],
) {
  const rows = await getApplicationDocumentRequestRows(input);
  return attachFilesToRows({ organizationId: input.organizationId, rows });
}

export async function getApplicationDocumentStateWithFiles({
  organizationId,
  applicationId,
  packetPackage,
  publicSubmissionSession,
}: {
  organizationId: string;
  applicationId: string;
  packetPackage: string;
  publicSubmissionSession?: SessionLike | null;
}): Promise<ApplicationDocumentState> {
  const requestedSourceRows = await getApplicationDocumentRequestRows({
    organizationId, applicationId, packetPackage, publicSubmissionSession,
  });
  const requestedRows = requestedSourceRows.filter(isMerchantFacingRequestRow);
  const applicationRows = await listActiveRowsForScope({
    organizationId,
    scopeType: "application",
    scopeId: applicationId,
    applicationId,
  });
  const supportingRows = applicationRows.filter(
    (row) => row.source === "supporting_other",
  );
  const rowsWithFiles = await attachFilesToRows({
    organizationId,
    rows: [...requestedRows, ...supportingRows],
  });
  const requestedRowIds = new Set(requestedRows.map((row) => row.id));
  const requestedRowsWithFiles = rowsWithFiles.filter((row) =>
    requestedRowIds.has(row.id),
  );
  const supportingRowsWithFiles = rowsWithFiles.filter(
    (row) => !requestedRowIds.has(row.id),
  );
  const receivedRequestedCount = requestedRowsWithFiles.filter(
    (row) => row.files.length > 0,
  ).length;

  return {
    requestedRows: requestedRowsWithFiles,
    supportingRows: supportingRowsWithFiles,
    requestedCount: requestedRowsWithFiles.length,
    receivedRequestedCount,
    activeFileCount: rowsWithFiles.reduce(
      (total, row) => total + row.files.length,
      0,
    ),
  };
}

export async function createAgentDocumentRequestRow({
  scope,
  label,
  requirementLevel,
}: {
  scope: DocumentRequestScope;
  label: string;
  requirementLevel: "requested" | "required";
}) {
  const db = getDb();
  const now = new Date();
  const [row] = await db
    .insert(documentRequestRows)
    .values({
      organizationId: scope.organizationId,
      scopeType: scope.scopeType,
      scopeId: scope.scopeId,
      onlineApplicationFormId: scope.onlineApplicationFormId ?? null,
      applicationId: scope.applicationId ?? null,
      publicSubmissionSessionId: scope.publicSubmissionSessionId ?? null,
      requestKey: `agent_${randomUUID()}`,
      label,
      requirementLevel,
      source: "agent_added",
      sourcePackageDocumentKey: null,
      status: ACTIVE_DOCUMENT_REQUEST_STATUS,
      displayOrder: await getNextDisplayOrderForScope(scope),
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return row;
}

export async function createSupportingDocumentRequestRow({
  scope,
  label,
  uploadGroupId,
}: {
  scope: DocumentRequestScope & {
    scopeType: "application";
    applicationId: string;
  };
  label: string;
  uploadGroupId?: string;
}) {
  const db = getDb();
  const now = new Date();
  const [row] = await db
    .insert(documentRequestRows)
    .values({
      ...(uploadGroupId ? { id: uploadGroupId } : {}),
      organizationId: scope.organizationId,
      scopeType: scope.scopeType,
      scopeId: scope.scopeId,
      onlineApplicationFormId: null,
      applicationId: scope.applicationId,
      publicSubmissionSessionId: null,
      requestKey: `supporting_${uploadGroupId ?? randomUUID()}`,
      label,
      requirementLevel: "requested",
      source: "supporting_other",
      sourcePackageDocumentKey: null,
      status: ACTIVE_DOCUMENT_REQUEST_STATUS,
      displayOrder: await getNextDisplayOrderForScope(scope),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .returning();

  const existing =
    row ??
    (uploadGroupId
      ? await getDocumentRequestRowById({
          organizationId: scope.organizationId,
          rowId: uploadGroupId,
        })
      : null);
  if (
    !existing ||
    existing.scopeType !== "application" ||
    existing.scopeId !== scope.scopeId ||
    existing.source !== "supporting_other" ||
    existing.status !== "active"
  )
    throw new Error("Supporting upload group is unavailable.");
  return existing;
}

export async function updateDocumentRequestRowDetails({
  organizationId,
  rowId,
  label,
  requirementLevel,
}: {
  organizationId: string;
  rowId: string;
  label: string;
  requirementLevel: "requested" | "required";
}) {
  const guarded = await updateCanonicalFiservPacketDocumentRow({
    organizationId, rowId, values: { label, requirementLevel, updatedAt: new Date() },
  });
  if (guarded.handled) return guarded.row;
  const db = getDb();
  const [row] = await db
    .update(documentRequestRows)
    .set({
      label,
      requirementLevel,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(documentRequestRows.id, rowId),
        eq(documentRequestRows.organizationId, organizationId),
      ),
    )
    .returning();

  return row ?? null;
}

export async function softRemoveDocumentRequestRow({
  organizationId,
  rowId,
}: {
  organizationId: string;
  rowId: string;
}) {
  const guarded = await updateCanonicalFiservPacketDocumentRow({
    organizationId, rowId, values: { status: "removed", updatedAt: new Date() },
  });
  if (guarded.handled) return guarded.row;
  const db = getDb();
  const [row] = await db
    .update(documentRequestRows)
    .set({
      status: "removed",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(documentRequestRows.id, rowId),
        eq(documentRequestRows.organizationId, organizationId),
      ),
    )
    .returning();

  return row ?? null;
}

export async function getDocumentRequestRowById({
  organizationId,
  rowId,
}: {
  organizationId: string;
  rowId: string;
}) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.id, rowId),
        eq(documentRequestRows.organizationId, organizationId),
      ),
    );

  return row ?? null;
}

export async function getEffectiveDocumentRequestPolicyPropsForPublicSubmission(
  session: SessionLike | null,
  fallbackPacketPackage: string,
): Promise<EffectiveDocumentRequestPolicyProps> {
  if (!session) {
    const rows = buildPackageDefaultRows({
      organizationId: "",
      packetPackage: fallbackPacketPackage,
      scope: {
        scopeType: "public_submission_session",
        scopeId: "00000000-0000-0000-0000-000000000000",
      },
      now: new Date(),
    });

    return {
      requestedDocuments: rows.map((row) =>
        toPublicRequestedDocument(row, fallbackPacketPackage),
      ),
      showRequestedDocuments: rows.length > 0,
    };
  }

  if (usesFiservPacketDocumentScope(session) && !(await hasFiservPacketDocumentAuthority({
    organizationId: session.organizationId, publicSubmissionSessionId: session.id,
  }))) {
    return { unavailable: true, requestedDocuments: [], showRequestedDocuments: false };
  }
  const rows = await getPacketDocumentRequestRowsForPublicSubmission(session);
  const requestedRows = rows.filter(isMerchantFacingRequestRow);
  const packetPackage = getPacketPackageFromSession(session);

  return {
    requestedDocuments: requestedRows.map((row) =>
      toPublicRequestedDocument(row, packetPackage),
    ),
    showRequestedDocuments: requestedRows.length > 0,
  };
}

export async function getRequiredDocumentRequestKeysForPublicSubmission(
  session: SessionLike,
) {
  const rows = await getPacketDocumentRequestRowsForPublicSubmission(session);

  return rows
    .filter(
      (row) =>
        isMerchantFacingRequestRow(row) && row.requirementLevel === "required",
    )
    .map((row) => row.requestKey);
}

export async function getDocumentRequestRowForPublicSubmissionUpload({
  session,
  requestKey,
}: {
  session: SessionLike;
  requestKey: string;
}) {
  const rows = await getPacketDocumentRequestRowsForPublicSubmission(session);

  return (
    rows.find(
      (row) =>
        isMerchantFacingRequestRow(row) && row.requestKey === requestKey,
    ) ?? null
  );
}

export async function getPublicSubmissionRequestRowsByIds(rowIds: string[]) {
  const uniqueRowIds = Array.from(new Set(rowIds));

  if (uniqueRowIds.length === 0) {
    return new Map<string, DocumentRequestRow>();
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(documentRequestRows)
    .where(inArray(documentRequestRows.id, uniqueRowIds));

  return new Map(rows.map((row) => [row.id, row]));
}
