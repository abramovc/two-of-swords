import "server-only";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";

import { getCommittedUploadDocument, type DocumentUploadOwner } from "./document-upload-attempts";

import { and, eq, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getDb } from "@/db/client";
import { applications } from "@/db/schema";
import { sendDocumentRequestCompletedNotification } from "@/lib/email/document-request-completed";
import {
  markDocumentPublicUploadLinkSubmitted,
  resolveDocumentPublicUploadLinkByToken,
  type ResolvedDocumentPublicUploadLink,
} from "@/modules/online-forms/document-public-upload-links";
import {
  deletePrivatePublicSubmissionDocument,
  PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER,
  uploadPrivateApplicationDocument,
  validatePublicSubmissionDocumentFile,
  type ValidatedPublicSubmissionDocumentFile,
} from "@/modules/online-forms/document-storage";
import { hashDocumentPublicUploadToken } from "@/modules/online-forms/session-tokens";

type ResolvedDocumentPublicUploadWithAccess = Extract<
  ResolvedDocumentPublicUploadLink,
  { serverAccess: unknown }
>;

function hasServerAccess(
  resolved: ResolvedDocumentPublicUploadLink,
): resolved is ResolvedDocumentPublicUploadWithAccess {
  return "serverAccess" in resolved;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function isApplicationActiveForDocumentUpload({
  applicationId,
  organizationId,
}: {
  applicationId: string;
  organizationId: string;
}) {
  const [application] = await getDb()
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, organizationId),
        isNull(applications.archivedAt),
      ),
    )
    .limit(1);

  return Boolean(application);
}

function getFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value.trim() : "";
}

function getFormFile(formData: FormData) {
  const value = formData.get("file");

  return value instanceof File ? value : null;
}

type UploadAccess = ResolvedDocumentPublicUploadWithAccess["serverAccess"];
type UploadTarget = UploadAccess["documentRows"][number];

async function persistDocumentPublicUpload({
  access,
  target,
  tokenHash,
  file,
  uploadedDocument,
  expectedSigningAuthority,
}: {
  expectedSigningAuthority: string;
  access: UploadAccess;
  target: UploadTarget;
  tokenHash: string;
  file: ValidatedPublicSubmissionDocumentFile;
  uploadedDocument: Awaited<ReturnType<typeof uploadPrivateApplicationDocument>>;
}) {
  // Lock the exact authority and membership after Blob work. Removal/revocation
  // committed before these locks must reject; invalidation after them waits for
  // attachment. The INSERT still uses document upload safety's commit/abandon trigger boundary.
  const database = getDb();
  const lock = database.execute(sql`select id from applications where id = ${access.applicationId} and organization_id = ${access.organizationId} for update`);
  const write = database.execute<{
    document: {
      safeDisplayFilename: string;
      status: string;
      uploadedAt: Date | string;
    } | null;
  }>(sql`
    with locked_target as materialized (
      select a.archived_at, a.draft_data, d.application_id as row_application_id, d.scope_type as row_scope_type,
        d.scope_id as row_scope_id, d.public_submission_session_id as row_session_id, l.status as link_status, l.revoked_at, l.token_hash,
        l.request_scope_type, l.request_scope_id, l.public_submission_session_id,
        r.status as round_status, r.expires_at,
        i.status as item_status, d.status as row_status, d.source
      from applications a
      join public_document_upload_links l
        on l.application_id = a.id and l.organization_id = a.organization_id
      join document_request_rounds r
        on r.public_document_upload_link_id = l.id
        and r.organization_id = l.organization_id and r.application_id = a.id
      join document_request_round_items i
        on i.document_request_round_id = r.id and i.organization_id = r.organization_id
      join document_request_rows d
        on d.id = i.document_request_row_id and d.organization_id = i.organization_id
      where a.id = ${access.applicationId} and a.organization_id = ${access.organizationId}
        and l.id = ${access.linkId} and r.id = ${target.documentRequestRoundId}
        and i.id = ${target.documentRequestRoundItemId} and d.id = ${target.documentRequestRowId}
      for update of a, l, r, i, d
    ), eligible as materialized (
      select * from locked_target
      where archived_at is null and link_status in ('active', 'submitted')
        and revoked_at is null and token_hash = ${tokenHash}
        and request_scope_type = ${access.requestScopeType}
        and request_scope_id = ${access.requestScopeId}
        and public_submission_session_id is not distinct from ${access.publicSubmissionSessionId}::uuid
        and round_status = 'active' and (expires_at is null or expires_at > clock_timestamp())
        and item_status = 'active' and row_status = 'active' and source <> 'supporting_other'
        and (source <> 'package_default' or draft_data -> 'documentRequestOwnershipVersion' is distinct from '1'::jsonb or (
          ${signingWriteAuthoritySql(access.applicationId)} = ${expectedSigningAuthority}
          and not ${getAcceptedFiservExecutionExistsSql({applicationId: sql`${access.applicationId}::uuid`, organizationId: sql`${access.organizationId}::uuid`})}
          and not exists (select 1 from application_packet_setups setup, document_upload_attempts attempt
            where setup.application_id = ${access.applicationId} and attempt.id = ${uploadedDocument.attemptId}
              and setup.signature_added_at > attempt.created_at)
          and not exists (select 1 from application_signing_input_snapshots snapshot, document_upload_attempts attempt
            where snapshot.application_id = ${access.applicationId} and attempt.id = ${uploadedDocument.attemptId}
              and greatest(snapshot.created_at, snapshot.activated_at) > attempt.created_at)
        ))
        and (draft_data -> 'documentRequestOwnershipVersion' is null or (
          draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
          and request_scope_type = 'application' and request_scope_id = ${access.applicationId}
          and public_submission_session_id is null and row_application_id = ${access.applicationId}
          and row_scope_type = 'application' and row_scope_id = ${access.applicationId} and row_session_id is null
        ))
        -- Mutation authority must be unique for historical records too. The
        -- supplied round ID is exact; no newest-round projection admits writes.
        and (select count(*) from document_request_rounds active_round
          where active_round.public_document_upload_link_id = ${access.linkId}
            and active_round.organization_id = ${access.organizationId}
            and active_round.status = 'active') = 1
    ), inserted_document as (
      insert into public_submission_documents (
        organization_id, public_submission_session_id, document_request_row_id,
        document_request_round_id, document_request_round_item_id, application_id,
        requirement_key, document_type, safe_display_filename, mime_type, size_bytes,
        storage_provider, storage_key, storage_version, checksum_sha256, status,
        uploaded_by_type, uploaded_by_user_id, uploaded_by_public_session_id,
        uploaded_at, created_at, updated_at
      ) select
        ${access.organizationId}::uuid, ${access.publicSubmissionSessionId}::uuid,
        ${target.documentRequestRowId}::uuid, ${target.documentRequestRoundId}::uuid,
        ${target.documentRequestRoundItemId}::uuid, ${access.applicationId}::uuid,
        ${target.requestKey}, ${target.label}, ${file.safeDisplayFilename},
        ${file.mimeType}, ${file.sizeBytes}, ${PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER},
        ${uploadedDocument.storageKey}, ${uploadedDocument.storageVersion}, ${file.checksumSha256},
        'uploaded', 'merchant'::document_upload_actor_type, null,
        ${access.publicSubmissionSessionId}::uuid, clock_timestamp(), clock_timestamp(), clock_timestamp()
      from eligible
      returning safe_display_filename as "safeDisplayFilename", status, uploaded_at as "uploadedAt"
    ), updated_application as (
      update applications set updated_at = clock_timestamp()
      where id = ${access.applicationId} and organization_id = ${access.organizationId}
        and exists (select 1 from inserted_document)
    )
    select (select row_to_json(inserted_document) from inserted_document) as document
    from eligible
  `);
  const [, result] = await database.batch([lock, write]);
  if (!result.rows[0]) return null;
  if (result.rows[0].document) return result.rows[0].document;

  // A duplicate INSERT may have waited for another commit. Read its durable
  // outcome with a fresh snapshot; never reinterpret that receipt as a new target.
  const committed = await getCommittedUploadDocument(uploadedDocument.attemptId);
  return committed &&
    committed.organizationId === access.organizationId &&
    committed.applicationId === access.applicationId &&
    committed.documentRequestRowId === target.documentRequestRowId &&
    committed.documentRequestRoundId === target.documentRequestRoundId &&
    committed.documentRequestRoundItemId === target.documentRequestRoundItemId
    ? committed
    : null;
}

function isDocumentReceived(status: string) {
  return ["uploaded", "under_review", "accepted"].includes(status);
}

function getMissingRequiredDocuments(
  resolved: ResolvedDocumentPublicUploadWithAccess,
) {
  return resolved.public.documents.filter(
    (document) => document.required && !isDocumentReceived(document.status),
  );
}

export async function handleDocumentPublicUploadRequest({
  request,
  token,
}: {
  request: Request;
  token: string;
}) {
  const resolved = await resolveDocumentPublicUploadLinkByToken({ token, forMutation: true });

  if (resolved.state !== "active" || !hasServerAccess(resolved)) {
    return jsonError("This document upload link is not available.", 403);
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return jsonError("Upload a document using multipart form data.", 400);
  }

  const documentKey = getFormText(formData, "documentKey");

  if (!documentKey) {
    return jsonError("Document request is required.", 400);
  }

  const requestedDocument = resolved.serverAccess.documentRows.find(
    (document) => document.viewKey === documentKey,
  );

  if (!requestedDocument) {
    return jsonError("This document request is not available. Refresh the page.", 400);
  }

  const file = getFormFile(formData);

  if (!file) {
    return jsonError("Choose a document file to upload.", 400);
  }

  const fileResult = await validatePublicSubmissionDocumentFile(file);

  if (!fileResult.ok) {
    return jsonError(fileResult.error, 400);
  }

  if (
    !(await isApplicationActiveForDocumentUpload({
      applicationId: resolved.serverAccess.applicationId,
      organizationId: resolved.serverAccess.organizationId,
    }))
  ) {
    return jsonError("This document upload link is not available.", 403);
  }

  const owner: DocumentUploadOwner = {
    organizationId: resolved.serverAccess.organizationId,
    applicationId: resolved.serverAccess.applicationId,
    // Existing immutable attempt provenance carries the round/item; its existing
    // documentRequestRowId carries the row. A retry cannot cross memberships.
    actorKey: `public_link:${resolved.serverAccess.linkId}:round:${requestedDocument.documentRequestRoundId}:item:${requestedDocument.documentRequestRoundItemId}`,
  };

  const [authority] = (await getDb().execute<{ token: string }>(sql`select ${signingWriteAuthoritySql(resolved.serverAccess.applicationId)} as token`)).rows;
  let uploadedDocument: Awaited<ReturnType<typeof uploadPrivateApplicationDocument>>;

  try {
    uploadedDocument = await uploadPrivateApplicationDocument({
      applicationId: resolved.serverAccess.applicationId,
      requirementKey: requestedDocument.requestKey,
      file: fileResult.file,
      uploadContext: { ...owner, requestId: getFormText(formData, "uploadId"),
        publicSubmissionSessionId: resolved.serverAccess.publicSubmissionSessionId,
        documentRequestRowId: requestedDocument.documentRequestRowId,
        documentType: requestedDocument.label },
    });
  } catch {
    return jsonError("Document could not be saved securely.", 500);
  }

  try {
    const document = await persistDocumentPublicUpload({
      access: resolved.serverAccess,
      expectedSigningAuthority: authority.token,
      target: requestedDocument,
      tokenHash: hashDocumentPublicUploadToken(token.trim()),
      file: fileResult.file,
      uploadedDocument,
    });
    if (!document) {
      await deletePrivatePublicSubmissionDocument({
        attemptId: uploadedDocument.attemptId,
        owner,
      }).catch(() => {
        // Cleanup failure cannot turn a rejected target into an attachment.
      });
      return jsonError("This document request is no longer available. Refresh the page.", 409);
    }

    return NextResponse.json(
      {
        document: {
          safeDisplayFilename: document.safeDisplayFilename,
          status: document.status,
          uploadedAt:
            document.uploadedAt instanceof Date
              ? document.uploadedAt.toISOString()
              : document.uploadedAt,
        },
      },
      { status: 201 },
    );
  } catch {
    try {
      await deletePrivatePublicSubmissionDocument({ attemptId: uploadedDocument.attemptId, owner });
    } catch {
      // Best effort cleanup only; never expose storage details in the response.
    }

    return jsonError("Document could not be saved securely.", 500);
  }
}

export async function handleDocumentPublicUploadSubmit({
  token,
}: {
  token: string;
}) {
  const resolved = await resolveDocumentPublicUploadLinkByToken({ token, forMutation: true });

  if (resolved.state !== "active" || !hasServerAccess(resolved)) {
    return jsonError("This document upload link is not available.", 403);
  }

  if (resolved.public.documents.length === 0) {
    return jsonError("No requested documents are available for this link.", 409);
  }

  const missingRequiredDocuments = getMissingRequiredDocuments(resolved);

  if (missingRequiredDocuments.length > 0) {
    return jsonError("Upload all required documents before submitting.", 409);
  }

  const submittedLink = await markDocumentPublicUploadLinkSubmitted({
    access: resolved.serverAccess,
    tokenHash: hashDocumentPublicUploadToken(token.trim()),
  });

  if (!submittedLink) {
    return jsonError("This document request is no longer available. Refresh the page.", 409);
  }

  await sendDocumentRequestCompletedNotification({
    applicationId: resolved.serverAccess.applicationId,
    documentRequestRoundId: submittedLink.id,
    organizationId: resolved.serverAccess.organizationId,
  });

  return NextResponse.json(
    {
      state: "submitted",
      submittedAt: submittedLink.submittedAt,
    },
    { status: 200 },
  );
}
