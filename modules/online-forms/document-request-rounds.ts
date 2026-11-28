import "server-only";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";

import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applications,
  documentRequestRoundItems,
  documentRequestRounds,
  documentRequestRows,
  publicDocumentUploadLinks,
  publicSubmissionDocuments,
  users,
  type DocumentRequestRound,
  type DocumentRequestRoundItem,
} from "@/db/schema";
import {
  formatDocumentSizeLabel,
  getPublicSubmissionDocumentMimeCategory,
} from "@/modules/online-forms/document-storage";
import type {
  DocumentRequestFileSummary,
  DocumentRequestRowWithFiles,
} from "@/modules/online-forms/document-request-rows";

const DEFAULT_ROUND_REQUEST_MESSAGE =
  "Please upload the requested documents below so we can continue reviewing your application.";

export type DocumentRequestRoundStatus =
  | "draft"
  | "active"
  | "submitted"
  | "cancelled"
  | "expired";

export type DocumentRequestRoundItemStatus = "active" | "removed";

export type DocumentRequestRoundItemMembership = Pick<
  DocumentRequestRoundItem,
  | "id"
  | "documentRequestRoundId"
  | "documentRequestRowId"
  | "status"
  | "displayOrder"
>;

export type DocumentRequestRoundWithItems = Pick<
  DocumentRequestRound,
  | "id"
  | "publicDocumentUploadLinkId"
  | "status"
  | "requestMessageSnapshot"
  | "activatedAt"
  | "submittedAt"
  | "expiresAt"
  | "createdAt"
  | "updatedAt"
> & {
  items: DocumentRequestRoundItemMembership[];
};

export type DocumentRequestRoundRowWithFiles = DocumentRequestRowWithFiles & {
  roundItemId: string;
  roundId: string;
  applicationId?: string | null;
  publicSubmissionSessionId?: string | null;
};

type RoundLink = {
  id: string;
  organizationId: string;
  applicationId: string;
  status: "active" | "submitted" | "revoked";
  requestMessage: string | null;
  tokenExpiresAt: Date | null;
  revokedAt: Date | null;
  submittedAt: Date | null;
};

function getRoundMessageSnapshot(link: Pick<RoundLink, "requestMessage">) {
  return (
    link.requestMessage?.trim() ||
    DEFAULT_ROUND_REQUEST_MESSAGE
  );
}

function getDefaultRoundExpiry(now: Date) {
  const expiresAt = new Date(now);

  expiresAt.setDate(expiresAt.getDate() + 30);

  return expiresAt;
}

function isRoundExpired(
  round: Pick<DocumentRequestRound, "status" | "expiresAt"> | null | undefined,
  now = new Date(),
) {
  return Boolean(
    round?.status === "active" && round.expiresAt && round.expiresAt <= now,
  );
}

export async function getDocumentRequestLinkForApplication({
  organizationId,
  applicationId,
  requestScopeType,
  requestScopeId,
}: {
  organizationId: string;
  applicationId: string;
  requestScopeType: string;
  requestScopeId: string;
}) {
  const links = await getDb()
    .select({
      id: publicDocumentUploadLinks.id,
      organizationId: publicDocumentUploadLinks.organizationId,
      applicationId: publicDocumentUploadLinks.applicationId,
      status: publicDocumentUploadLinks.status,
      requestMessage: publicDocumentUploadLinks.requestMessage,
      publicPath: publicDocumentUploadLinks.publicPath,
      tokenExpiresAt: publicDocumentUploadLinks.tokenExpiresAt,
      revokedAt: publicDocumentUploadLinks.revokedAt,
      submittedAt: publicDocumentUploadLinks.submittedAt,
      lastOpenedAt: publicDocumentUploadLinks.lastOpenedAt,
      createdAt: publicDocumentUploadLinks.createdAt,
      updatedAt: publicDocumentUploadLinks.updatedAt,
    })
    .from(publicDocumentUploadLinks)
    .where(
      and(
        eq(publicDocumentUploadLinks.organizationId, organizationId),
        eq(publicDocumentUploadLinks.applicationId, applicationId),
        eq(publicDocumentUploadLinks.requestScopeType, requestScopeType),
        eq(publicDocumentUploadLinks.requestScopeId, requestScopeId),
      ),
    )
    .orderBy(
      desc(publicDocumentUploadLinks.updatedAt),
      desc(publicDocumentUploadLinks.createdAt),
    )
    .limit(2);
  if (links.length > 1) {
    const [owner] = await getDb().select({ draftData: applications.draftData }).from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.organizationId, organizationId)));
    if (applicationOwnsDocumentRequests(owner?.draftData)) throw new Error("Document link authority is ambiguous.");
  }
  return links[0] ?? null;
}

export async function getCurrentActiveDocumentRequestRound({
  organizationId,
  linkId,
  requireUnambiguous = false,
}: {
  organizationId: string;
  linkId: string;
  requireUnambiguous?: boolean;
}) {
  const rounds = await getDb()
    .select()
    .from(documentRequestRounds)
    .where(
      and(
        eq(documentRequestRounds.organizationId, organizationId),
        eq(documentRequestRounds.publicDocumentUploadLinkId, linkId),
        eq(documentRequestRounds.status, "active"),
      ),
    )
    .orderBy(desc(documentRequestRounds.activatedAt), desc(documentRequestRounds.createdAt))
    .limit(2);
  if (rounds.length > 1) {
    // Historical projection may retain its established ordering, but that
    // projection must never authorize a new mutation.
    if (requireUnambiguous) throw new Error("Document round authority is ambiguous.");
    const [owner] = await getDb().select({ draftData: applications.draftData }).from(applications)
      .where(and(eq(applications.id, rounds[0].applicationId), eq(applications.organizationId, organizationId)));
    if (applicationOwnsDocumentRequests(owner?.draftData)) throw new Error("Document round authority is ambiguous.");
  }
  return rounds[0] ?? null;
}

export async function getLatestSubmittedDocumentRequestRound({
  organizationId,
  linkId,
}: {
  organizationId: string;
  linkId: string;
}) {
  const [round] = await getDb()
    .select()
    .from(documentRequestRounds)
    .where(
      and(
        eq(documentRequestRounds.organizationId, organizationId),
        eq(documentRequestRounds.publicDocumentUploadLinkId, linkId),
        eq(documentRequestRounds.status, "submitted"),
      ),
    )
    .orderBy(desc(documentRequestRounds.submittedAt), desc(documentRequestRounds.updatedAt))
    .limit(1);

  return round ?? null;
}

export async function ensureActiveDocumentRequestRound({
  link,
  createdByUserId,
  now = new Date(),
}: {
  link: RoundLink;
  createdByUserId: string | null;
  now?: Date;
}) {
  if (link.revokedAt || link.status === "revoked") {
    return null;
  }

  const existingRound = await getCurrentActiveDocumentRequestRound({
    organizationId: link.organizationId,
    linkId: link.id,
  });

  if (existingRound && !isRoundExpired(existingRound, now)) {
    return existingRound;
  }

  if (existingRound && isRoundExpired(existingRound, now)) {
    await getDb()
      .update(documentRequestRounds)
      .set({
        status: "expired",
        updatedAt: now,
      })
      .where(
        and(
          eq(documentRequestRounds.id, existingRound.id),
          eq(documentRequestRounds.organizationId, link.organizationId),
        ),
      );
  }

  const [round] = await getDb()
    .insert(documentRequestRounds)
    .values({
      organizationId: link.organizationId,
      applicationId: link.applicationId,
      publicDocumentUploadLinkId: link.id,
      status: "active",
      requestMessageSnapshot: getRoundMessageSnapshot(link),
      createdByUserId,
      activatedAt: now,
      submittedAt: null,
      expiresAt: getDefaultRoundExpiry(now),
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (link.status === "submitted" || link.submittedAt) {
    await getDb()
      .update(publicDocumentUploadLinks)
      .set({
        status: "active",
        submittedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(publicDocumentUploadLinks.id, link.id),
          eq(publicDocumentUploadLinks.organizationId, link.organizationId),
        ),
      );
  }

  return round ?? null;
}

async function getNextRoundItemDisplayOrder({
  organizationId,
  roundId,
}: {
  organizationId: string;
  roundId: string;
}) {
  const [item] = await getDb()
    .select({
      displayOrder: documentRequestRoundItems.displayOrder,
    })
    .from(documentRequestRoundItems)
    .where(
      and(
        eq(documentRequestRoundItems.organizationId, organizationId),
        eq(documentRequestRoundItems.documentRequestRoundId, roundId),
      ),
    )
    .orderBy(desc(documentRequestRoundItems.displayOrder))
    .limit(1);

  return (item?.displayOrder ?? -1) + 1;
}

export async function includeDocumentRequestRowInRound({
  organizationId,
  roundId,
  rowId,
  includedByUserId,
  now = new Date(),
}: {
  organizationId: string;
  roundId: string;
  rowId: string;
  includedByUserId: string;
  now?: Date;
}) {
  const displayOrder = await getNextRoundItemDisplayOrder({
    organizationId,
    roundId,
  });

  const [item] = await getDb()
    .insert(documentRequestRoundItems)
    .values({
      organizationId,
      documentRequestRoundId: roundId,
      documentRequestRowId: rowId,
      status: "active",
      includedByUserId,
      removedByUserId: null,
      removedAt: null,
      displayOrder,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        documentRequestRoundItems.documentRequestRoundId,
        documentRequestRoundItems.documentRequestRowId,
      ],
      set: {
        status: "active",
        includedByUserId,
        removedByUserId: null,
        removedAt: null,
        updatedAt: now,
      },
    })
    .returning();

  return item ?? null;
}

export async function removeDocumentRequestRowFromActiveRounds({
  organizationId,
  rowId,
  removedByUserId,
  now = new Date(),
}: {
  organizationId: string;
  rowId: string;
  removedByUserId: string | null;
  now?: Date;
}) {
  await getDb()
    .update(documentRequestRoundItems)
    .set({
      status: "removed",
      removedByUserId,
      removedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(documentRequestRoundItems.organizationId, organizationId),
        eq(documentRequestRoundItems.documentRequestRowId, rowId),
        eq(documentRequestRoundItems.status, "active"),
        sql`exists (select 1 from document_request_rounds r
          where r.id = ${documentRequestRoundItems.documentRequestRoundId}
            and r.organization_id = ${organizationId} and r.status = 'active')`,
      ),
    );
}

export async function removeDocumentRequestRowFromRound({
  organizationId,
  roundId,
  rowId,
  removedByUserId,
  now = new Date(),
}: {
  organizationId: string;
  roundId: string;
  rowId: string;
  removedByUserId: string | null;
  now?: Date;
}) {
  await getDb()
    .update(documentRequestRoundItems)
    .set({
      status: "removed",
      removedByUserId,
      removedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(documentRequestRoundItems.organizationId, organizationId),
        eq(documentRequestRoundItems.documentRequestRoundId, roundId),
        eq(documentRequestRoundItems.documentRequestRowId, rowId),
        eq(documentRequestRoundItems.status, "active"),
      ),
    );
}

export async function markDocumentRequestRoundSubmitted({
  organizationId,
  roundId,
  now = new Date(),
}: {
  organizationId: string;
  roundId: string;
  now?: Date;
}) {
  const [round] = await getDb()
    .update(documentRequestRounds)
    .set({
      status: "submitted",
      submittedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(documentRequestRounds.id, roundId),
        eq(documentRequestRounds.organizationId, organizationId),
        eq(documentRequestRounds.status, "active"),
      ),
    )
    .returning({
      id: documentRequestRounds.id,
      status: documentRequestRounds.status,
      submittedAt: documentRequestRounds.submittedAt,
    });

  return round ?? null;
}

export async function updateActiveDocumentRequestRoundMessageSnapshot({
  organizationId,
  linkId,
  requestMessageSnapshot,
  now = new Date(),
}: {
  organizationId: string;
  linkId: string;
  requestMessageSnapshot: string | null;
  now?: Date;
}) {
  await getDb()
    .update(documentRequestRounds)
    .set({
      requestMessageSnapshot,
      updatedAt: now,
    })
    .where(
      and(
        eq(documentRequestRounds.organizationId, organizationId),
        eq(documentRequestRounds.publicDocumentUploadLinkId, linkId),
        eq(documentRequestRounds.status, "active"),
      ),
    );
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

  const files = await getDb()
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

export async function listDocumentRequestRoundRowsWithFiles({
  organizationId,
  roundId,
}: {
  organizationId: string;
  roundId: string;
}): Promise<DocumentRequestRoundRowWithFiles[]> {
  const rows = await getDb()
    .select({
      applicationId: documentRequestRows.applicationId,
      publicSubmissionSessionId: documentRequestRows.publicSubmissionSessionId,
      roundItemId: documentRequestRoundItems.id,
      roundId: documentRequestRoundItems.documentRequestRoundId,
      id: documentRequestRows.id,
      scopeType: documentRequestRows.scopeType,
      scopeId: documentRequestRows.scopeId,
      requestKey: documentRequestRows.requestKey,
      label: documentRequestRows.label,
      requirementLevel: documentRequestRows.requirementLevel,
      source: documentRequestRows.source,
      sourcePackageDocumentKey: documentRequestRows.sourcePackageDocumentKey,
      status: documentRequestRows.status,
      displayOrder: documentRequestRoundItems.displayOrder,
    })
    .from(documentRequestRoundItems)
    .innerJoin(
      documentRequestRows,
      and(
        eq(documentRequestRoundItems.documentRequestRowId, documentRequestRows.id),
        eq(documentRequestRoundItems.organizationId, documentRequestRows.organizationId),
      ),
    )
    .where(
      and(
        eq(documentRequestRoundItems.organizationId, organizationId),
        eq(documentRequestRoundItems.documentRequestRoundId, roundId),
        eq(documentRequestRoundItems.status, "active"),
        eq(documentRequestRows.status, "active"),
      ),
    )
    .orderBy(
      asc(documentRequestRoundItems.displayOrder),
      asc(documentRequestRows.label),
    );

  const merchantFacingRows = rows.filter((row) => row.source !== "supporting_other");
  const filesByRowId = await listActiveFilesForRows({
    organizationId,
    rowIds: merchantFacingRows.map((row) => row.id),
  });

  return merchantFacingRows.map((row) => ({
    ...row,
    files: filesByRowId.get(row.id) ?? [],
  }));
}

export async function listDocumentRequestRoundMembershipsForRows({
  organizationId,
  roundId,
  rowIds,
}: {
  organizationId: string;
  roundId?: string;
  rowIds: string[];
}) {
  if (rowIds.length === 0) {
    return [];
  }

  return getDb()
    .select({
      id: documentRequestRoundItems.id,
      documentRequestRoundId: documentRequestRoundItems.documentRequestRoundId,
      documentRequestRowId: documentRequestRoundItems.documentRequestRowId,
      status: documentRequestRoundItems.status,
      displayOrder: documentRequestRoundItems.displayOrder,
    })
    .from(documentRequestRoundItems)
    .innerJoin(
      documentRequestRounds,
      and(
        eq(documentRequestRoundItems.documentRequestRoundId, documentRequestRounds.id),
        eq(documentRequestRoundItems.organizationId, documentRequestRounds.organizationId),
      ),
    )
    .where(
      and(
        eq(documentRequestRoundItems.organizationId, organizationId),
        ...(roundId
          ? [eq(documentRequestRoundItems.documentRequestRoundId, roundId)]
          : []),
        inArray(documentRequestRoundItems.documentRequestRowId, rowIds),
        eq(documentRequestRoundItems.status, "active"),
        eq(documentRequestRounds.status, "active"),
      ),
    );
}
