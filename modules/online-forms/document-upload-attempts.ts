import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { documentUploadAttempts, publicSubmissionDocuments } from "@/db/schema";

export type DocumentUploadOwner = {
  organizationId: string;
  applicationId: string | null;
  merchantId?: string | null;
  actorKey: string;
};
export type DocumentUploadAttempt = typeof documentUploadAttempts.$inferSelect;
export type DocumentUploadContext = DocumentUploadOwner & {
  publicSubmissionSessionId: string | null;
  documentRequestRowId: string | null;
  documentType: string;
  supportingRowId?: string | null;
};
export const DOCUMENT_UPLOAD_ATTEMPT_PREFIX = "document-upload-attempts/";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function documentUploadRequestId(value: unknown) {
  if (typeof value !== "string" || !uuidPattern.test(value)) {
    throw new Error("Upload identity is required.");
  }
  return value;
}

function owned(attempt: DocumentUploadAttempt, owner: DocumentUploadOwner) {
  return (
    attempt.organizationId === owner.organizationId &&
    attempt.applicationId === owner.applicationId &&
    (attempt.merchantId ?? null) === (owner.merchantId ?? null) &&
    attempt.actorKey === owner.actorKey
  );
}

export async function getOwnedDocumentUploadAttempt(
  id: unknown,
  owner: DocumentUploadOwner,
  database = getDb(),
) {
  if (typeof id !== "string" || !uuidPattern.test(id)) return null;
  const [attempt] = await database
    .select()
    .from(documentUploadAttempts)
    .where(eq(documentUploadAttempts.id, id))
    .limit(1);
  return attempt && owned(attempt, owner) ? attempt : null;
}

// A caller's retry key correlates a request; it never supplies the object identity.
export async function prepareDocumentUploadAttempt(
  input: DocumentUploadContext & {
    requestId: string;
    safeDisplayFilename: string;
    mimeType: string;
    sizeBytes: number;
    checksumSha256?: string | null;
    supporting?: boolean;
  },
) {
  const requestId = documentUploadRequestId(input.requestId);
  if (input.supportingRowId) {
    const [sibling] = await getDb()
      .select()
      .from(documentUploadAttempts)
      .where(
        and(
          eq(documentUploadAttempts.supportingRowId, input.supportingRowId),
          eq(documentUploadAttempts.organizationId, input.organizationId),
          eq(documentUploadAttempts.actorKey, input.actorKey),
        ),
      )
      .limit(1);
    if (
      !sibling ||
      !owned(sibling, input) ||
      sibling.documentType !== input.documentType
    ) {
      throw new Error("Upload group is unavailable.");
    }
  }
  const id = randomUUID();
  await getDb()
    .insert(documentUploadAttempts)
    .values({
      ...input,
      id,
      requestId,
      supportingRowId: input.supporting
        ? (input.supportingRowId ?? randomUUID())
        : null,
      storageKey: `${DOCUMENT_UPLOAD_ATTEMPT_PREFIX}${id}`,
    })
    .onConflictDoNothing();
  const [attempt] = await getDb()
    .select()
    .from(documentUploadAttempts)
    .where(
      and(
        eq(documentUploadAttempts.organizationId, input.organizationId),
        eq(documentUploadAttempts.actorKey, input.actorKey),
        eq(documentUploadAttempts.requestId, requestId),
      ),
    )
    .limit(1);
  if (
    !attempt ||
    !owned(attempt, input) ||
    attempt.publicSubmissionSessionId !== input.publicSubmissionSessionId ||
    attempt.documentRequestRowId !== input.documentRequestRowId ||
    attempt.documentType !== input.documentType ||
    attempt.safeDisplayFilename !== input.safeDisplayFilename ||
    attempt.mimeType !== input.mimeType ||
    attempt.sizeBytes !== input.sizeBytes ||
    attempt.checksumSha256 !== (input.checksumSha256 ?? null) ||
    Boolean(attempt.supportingRowId) !== Boolean(input.supporting) ||
    (input.supportingRowId &&
      attempt.supportingRowId !== input.supportingRowId) ||
    attempt.status === "abandoned"
  ) {
    throw new Error("Upload identity is unavailable.");
  }
  return attempt;
}

export async function getCommittedUploadDocument(attemptId: string) {
  const [result] = await getDb()
    .select({ document: publicSubmissionDocuments })
    .from(documentUploadAttempts)
    .innerJoin(
      publicSubmissionDocuments,
      eq(
        publicSubmissionDocuments.id,
        documentUploadAttempts.committedDocumentId,
      ),
    )
    .where(
      and(
        eq(documentUploadAttempts.id, attemptId),
        eq(documentUploadAttempts.status, "committed"),
      ),
    )
    .limit(1);
  return result?.document ?? null;
}

// The document INSERT trigger locks this same row. Only a durably acknowledged
// abandonment can authorize the subsequent external delete. A lost SQL response
// authorizes nothing; a later cleanup may independently read the terminal state.
export async function abandonDocumentUploadAttempt(
  id: string,
  owner: DocumentUploadOwner,
  database = getDb(),
) {
  const attempt = await getOwnedDocumentUploadAttempt(id, owner, database);
  if (!attempt || attempt.status === "committed") return null;
  const result = await database.execute<{ storageKey: string }>(sql`
    update document_upload_attempts a set status = 'abandoned', updated_at = clock_timestamp()
    where a.id = ${attempt.id} and a.status in ('pending', 'abandoned')
      and not exists (select 1 from public_submission_documents d where d.storage_key = a.storage_key)
    returning a.storage_key as "storageKey"
  `);
  return result.rows[0]?.storageKey ?? null;
}

export async function removeEmptyAbandonedUploadGroup(
  attempt: DocumentUploadAttempt,
) {
  if (!attempt.supportingRowId) return;
  await getDb().execute(sql`
    update document_request_rows r set status = 'removed', updated_at = clock_timestamp()
    where r.id = ${attempt.supportingRowId} and r.organization_id = ${attempt.organizationId}
      and r.application_id = ${attempt.applicationId} and r.source = 'supporting_other'
      and not exists (select 1 from public_submission_documents d where d.document_request_row_id = r.id)
      and not exists (select 1 from document_upload_attempts a where a.supporting_row_id = r.id and a.status <> 'abandoned')
  `);
}
