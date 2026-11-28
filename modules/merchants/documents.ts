import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { merchantVisibility } from "./access";
import { isOpportunityUuid } from "@/modules/opportunities/intake";
import type {
  OpportunityActor,
  OpportunityDb,
} from "@/modules/opportunities/queries";
import {
  getOwnedDocumentUploadAttempt,
  prepareDocumentUploadAttempt,
  type DocumentUploadAttempt,
} from "@/modules/online-forms/document-upload-attempts";
import {
  deletePrivatePublicSubmissionDocument,
  getExpectedDocumentMimeTypeForFilename,
  getPrivateDocumentAttachment,
  getPublicFormDocumentMaxUploadBytes,
  sanitizeDocumentFilename,
  validateDirectUploadedPrivateDocument,
} from "@/modules/online-forms/document-storage";
import type {
  MerchantDocument,
  MerchantUploadRequest,
  MerchantUploadResult,
} from "./document-view";

const selection = sql`d.id, d.safe_display_filename as filename,
  coalesce(nullif(trim(u.name), ''), nullif(trim(u.email), ''), 'Former user') as author,
  d.uploaded_at::text as "uploadedAt", d.size_bytes as "sizeBytes"`;
const owner = (actor: OpportunityActor, merchantId: string) => ({
  organizationId: actor.organizationId,
  applicationId: null,
  merchantId,
  actorKey: `internal_user:${actor.userId}`,
});
const visible = (actor: OpportunityActor) =>
  merchantVisibility({
    organization: { id: actor.organizationId },
    user: { id: actor.userId },
  });

export async function merchantDocumentAccess(
  actor: OpportunityActor,
  merchantId: string,
) {
  if (!isOpportunityUuid(merchantId)) return null;
  const { rows } = await getDb().execute<{ editable: boolean }>(sql`
    select exists (select 1 from organization_memberships m where m.organization_id = merchants.organization_id
      and m.user_id = ${actor.userId}::uuid and m.status = 'active' and
      (m.role = 'admin' or merchants.owner_user_id = m.user_id or merchants.assignee_user_id = m.user_id)) as editable
    from merchants where merchants.id = ${merchantId}::uuid and ${visible(actor)}`);
  return rows[0] ?? null;
}

export async function readMerchantDocuments(
  actor: OpportunityActor,
  merchantId: string,
): Promise<MerchantDocument[]> {
  if (!isOpportunityUuid(merchantId)) return [];
  const { rows } = await getDb().execute<MerchantDocument>(sql`
    select ${selection} from merchants join public_submission_documents d
      on d.merchant_id = merchants.id and d.organization_id = merchants.organization_id
    left join users u on u.id = d.uploaded_by_user_id
    where merchants.id = ${merchantId}::uuid and ${visible(actor)} and d.deleted_at is null and d.status = 'uploaded'
    order by d.uploaded_at desc, d.id desc`);
  return rows;
}

// Storage identity is returned only to the protected server download handler.
export async function readMerchantDocumentFile(
  actor: OpportunityActor,
  merchantId: string,
  fileId: string,
) {
  if (!isOpportunityUuid(merchantId) || !isOpportunityUuid(fileId)) return null;
  const { rows } = await getDb().execute<{
    storageKey: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  }>(sql`
    select d.storage_key as "storageKey",d.safe_display_filename as filename,d.mime_type as "mimeType",d.size_bytes as "sizeBytes"
    from merchants join public_submission_documents d on d.merchant_id=merchants.id and d.organization_id=merchants.organization_id
    where merchants.id=${merchantId}::uuid and d.id=${fileId}::uuid and ${visible(actor)}
      and d.deleted_at is null and d.status='uploaded' and d.storage_provider='vercel_blob'`);
  return rows[0] ?? null;
}

async function receipt(
  actor: OpportunityActor,
  merchantId: string,
  attempt: DocumentUploadAttempt,
) {
  const docs = await readMerchantDocuments(actor, merchantId);
  return docs.find((d) => d.id === attempt.id) ?? null;
}

/** Token callers must bind the exact pending attempt to current Merchant authority. */
export async function merchantUploadAttempt(
  actor: OpportunityActor,
  merchantId: string,
  attemptId: unknown,
) {
  if (!(await merchantDocumentAccess(actor, merchantId))?.editable) return null;
  const attempt = await getOwnedDocumentUploadAttempt(
    attemptId,
    owner(actor, merchantId),
  );
  return attempt?.status === "pending" ? attempt : null;
}

export async function prepareMerchantUpload(
  actor: OpportunityActor,
  merchantId: string,
  input: MerchantUploadRequest,
): Promise<MerchantUploadResult> {
  try {
    const access = await merchantDocumentAccess(actor, merchantId);
    if (!access)
      return {
        state: "denied",
        message: "Merchant is unavailable. Reload before continuing.",
      };
    if (
      !input ||
      !isOpportunityUuid(input.requestId) ||
      typeof input.filename !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.checksumSha256 ?? "") ||
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > getPublicFormDocumentMaxUploadBytes()
    ) {
      return {
        state: "invalid",
        message: "Choose a valid document within the upload limit.",
      };
    }
    const filename = sanitizeDocumentFilename(input.filename);
    const mimeType = getExpectedDocumentMimeTypeForFilename(filename);
    if (!mimeType)
      return {
        state: "invalid",
        message: "Upload a PDF, PNG, JPG, JPEG, HEIC, or HEIF document.",
      };
    // Recover the same request without creating a new attempt after authority loss.
    const { rows } = await getDb().execute<{
      id: string;
    }>(sql`select id from document_upload_attempts
      where organization_id=${actor.organizationId}::uuid and actor_key=${`internal_user:${actor.userId}`} and request_id=${input.requestId}::uuid`);
    const prior = rows[0]
      ? await getOwnedDocumentUploadAttempt(
          rows[0].id,
          owner(actor, merchantId),
        )
      : null;
    if (
      rows[0] &&
      (!prior ||
        prior.safeDisplayFilename !== filename ||
        prior.sizeBytes !== input.sizeBytes ||
        prior.checksumSha256 !== input.checksumSha256)
    ) {
      return {
        state: "invalid",
        message: "Upload identity does not match this file.",
      };
    }
    if (prior?.status === "committed") {
      const document = await receipt(actor, merchantId, prior);
      return document
        ? { state: "saved", document }
        : { state: "denied", message: "Document is unavailable." };
    }
    if (prior?.status === "abandoned") {
      // Abandonment blocks receipts, but does not prove external deletion.
      // Check/reload must retain recovery until guarded cleanup is acknowledged.
      await deletePrivatePublicSubmissionDocument({
        attemptId: prior.id,
        owner: owner(actor, merchantId),
      });
      return {
        state: "canceled",
        message:
          "This upload was canceled. Select the file again to start a new upload.",
      };
    }
    if (!access.editable)
      return {
        state: "denied",
        message: "Merchant documents are read-only for your current access.",
      };
    const attempt = await prepareDocumentUploadAttempt({
      ...owner(actor, merchantId),
      requestId: input.requestId,
      publicSubmissionSessionId: null,
      documentRequestRowId: null,
      documentType: "Merchant document",
      safeDisplayFilename: filename,
      mimeType,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256,
    });
    return {
      state: "upload",
      attemptId: attempt.id,
      pathname: attempt.storageKey,
      contentType: attempt.mimeType,
    };
  } catch {
    return {
      state: "unconfirmed",
      message:
        "Couldn’t confirm this upload. Check the same upload before starting again.",
    };
  }
}

/** Actual finalization locks membership, then Merchant, then the existing attempt
 * trigger. Receipt and Merchant freshness commit together; no Application changes.
 */
export async function commitMerchantDocument(
  actor: OpportunityActor,
  merchantId: string,
  attempt: DocumentUploadAttempt,
  file: {
    storageKey: string;
    storageVersion: string | null;
    checksumSha256: string;
  },
  db: OpportunityDb = getDb(),
) {
  if (
    attempt.organizationId !== actor.organizationId ||
    attempt.merchantId !== merchantId ||
    attempt.actorKey !== `internal_user:${actor.userId}` ||
    file.storageKey !== attempt.storageKey ||
    file.checksumSha256 !== attempt.checksumSha256
  )
    throw new Error("Upload identity mismatch");
  await db.execute(sql`
    with membership as materialized (
      select role from organization_memberships where organization_id=${actor.organizationId}::uuid
        and user_id=${actor.userId}::uuid and status='active' for share
    ), eligible as materialized (
      select m.id from merchants m cross join membership a where m.id=${merchantId}::uuid
        and m.organization_id=${actor.organizationId}::uuid
        and (a.role='admin' or m.owner_user_id=${actor.userId}::uuid or m.assignee_user_id=${actor.userId}::uuid)
      for update of m
    ), inserted as (
      insert into public_submission_documents (organization_id,merchant_id,requirement_key,document_type,
        safe_display_filename,mime_type,size_bytes,storage_provider,storage_key,storage_version,checksum_sha256,
        status,uploaded_by_type,uploaded_by_user_id,uploaded_at)
      select ${actor.organizationId}::uuid,eligible.id,'merchant_internal',${attempt.documentType},
        ${attempt.safeDisplayFilename},${attempt.mimeType},${attempt.sizeBytes},'vercel_blob',${file.storageKey},
        ${file.storageVersion},${file.checksumSha256},'uploaded','internal_user',${actor.userId}::uuid,clock_timestamp()
      from eligible returning merchant_id
    ) update merchants set updated_at=greatest(updated_at,clock_timestamp()) from inserted where merchants.id=inserted.merchant_id`);
}

export async function finishMerchantUpload(
  actor: OpportunityActor,
  merchantId: string,
  attemptId: string,
): Promise<MerchantUploadResult> {
  let attempt: DocumentUploadAttempt | null = null;
  try {
    const access = await merchantDocumentAccess(actor, merchantId);
    if (!access)
      return {
        state: "denied",
        message: "Merchant is unavailable. Reload before continuing.",
      };
    attempt = await getOwnedDocumentUploadAttempt(
      attemptId,
      owner(actor, merchantId),
    );
    if (!attempt) return { state: "denied", message: "Upload is unavailable." };
    if (attempt.status === "committed") {
      const document = await receipt(actor, merchantId, attempt);
      return document
        ? { state: "saved", document }
        : { state: "denied", message: "Document is unavailable." };
    }
    if (attempt.status === "abandoned") {
      // A token issued before cancellation may finish its PUT afterward.
      await deletePrivatePublicSubmissionDocument({
        attemptId: attempt.id,
        owner: owner(actor, merchantId),
      });
      return { state: "canceled", message: "This upload was canceled." };
    }
    if (!access.editable)
      return {
        state: "denied",
        message: "Upload permission changed. Reload Merchant.",
      };
    const blob = await getPrivateDocumentAttachment(attempt.storageKey);
    if (!blob)
      return {
        state: "upload",
        attemptId: attempt.id,
        pathname: attempt.storageKey,
        contentType: attempt.mimeType,
      };
    // This probe only establishes existence/version; validation reads the bytes.
    await blob.stream?.cancel();
    // Validation reads bytes server-side; client declarations never activate a file.
    const validated = await validateDirectUploadedPrivateDocument({
      storageKey: attempt.storageKey,
      storageVersion: blob.blob.etag,
      originalFilename: attempt.safeDisplayFilename,
      expectedStoragePrefix: attempt.storageKey,
      expectedSizeBytes: attempt.sizeBytes,
      expectedContentType: attempt.mimeType,
    });
    if (
      !validated.ok ||
      validated.file.checksumSha256 !== attempt.checksumSha256
    ) {
      await deletePrivatePublicSubmissionDocument({
        attemptId: attempt.id,
        owner: owner(actor, merchantId),
      });
      return {
        state: "invalid",
        message: validated.ok
          ? "File contents do not match this upload."
          : validated.error,
      };
    }
    await commitMerchantDocument(actor, merchantId, attempt, validated.file);
  } catch {
    /* Reconcile persisted state below; an exception cannot authorize deletion. */
  }
  try {
    if (attempt) {
      const document = await receipt(actor, merchantId, attempt);
      if (document) return { state: "saved", document };
    }
  } catch {
    /* Preserve the original request for another check. */
  }
  return {
    state: "unconfirmed",
    message:
      "Couldn’t confirm this upload. Check the same upload before starting again.",
  };
}

export async function cancelMerchantUpload(
  actor: OpportunityActor,
  merchantId: string,
  input: MerchantUploadRequest,
) {
  // Resolve preparation acknowledgement loss with the original request identity.
  const prepared = await prepareMerchantUpload(actor, merchantId, input);
  if (prepared.state !== "upload") return prepared;
  try {
    const { rows } = await getDb().execute<{
      id: string;
    }>(sql`select id from document_upload_attempts
      where organization_id=${actor.organizationId}::uuid and actor_key=${`internal_user:${actor.userId}`} and request_id=${input.requestId}::uuid`);
    if (!rows[0])
      return {
        state: "unconfirmed",
        message: "Couldn’t confirm cancellation. Try again.",
      } as const;
    await deletePrivatePublicSubmissionDocument({
      attemptId: rows[0].id,
      owner: owner(actor, merchantId),
    });
    const attempt = await getOwnedDocumentUploadAttempt(
      rows[0].id,
      owner(actor, merchantId),
    );
    if (attempt?.status === "committed")
      return finishMerchantUpload(actor, merchantId, attempt.id);
    if (attempt?.status === "abandoned")
      return { state: "canceled", message: "Upload canceled." } as const;
  } catch {
    /* Retain the attempt so failed external cleanup can be retried. */
  }
  return {
    state: "unconfirmed",
    message: "Couldn’t confirm cancellation. Try again.",
  } as const;
}
