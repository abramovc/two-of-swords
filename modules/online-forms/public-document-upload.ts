import { countryFromRequest, insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { executeFullStandardAnswerWrite } from "./full-standard-current-answer-write";
import "server-only";
import { fiservPacketDocumentPredicate } from "./fiserv-packet-documents";
import {
  and,
  eq,
  isNull,
  sql,
} from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { applications } from "@/db/schema";
import {
  deletePrivatePublicSubmissionDocument,
  normalizePublicSubmissionDocumentFields,
  PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER,
  toPublicSubmissionDocumentSummary,
  uploadPrivatePublicSubmissionDocument,
  validatePublicSubmissionDocumentFile,
  type ValidatedPublicSubmissionDocumentFile,
} from "@/modules/online-forms/document-storage";
import { getDocumentRequestRowForPublicSubmissionUpload } from "@/modules/online-forms/document-request-rows";
import { getActivePublicSubmissionSessionForSlug } from "@/modules/online-forms/queries";
import {
  FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE,
  getFullStandardPublicApplicationEligibilityCtes,
  getFullStandardPublicApplicationEligibilityTarget,
  isApplicationDetailFullStandard,
  type FullStandardPublicApplicationEligibilityTarget,
  type FullStandardPublicApplicationUnavailableResult,
  type FullStandardPublicApplicationWriteDb,
} from "@/modules/online-forms/full-standard-public-application-eligibility";
import { type DocumentUploadOwner } from "./document-upload-attempts";

function getFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value : "";
}

function getFormFile(formData: FormData) {
  const value = formData.get("file");

  return value instanceof File ? value : null;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function isApplicationActiveForPublicUpload({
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

type PublicDocumentUploadSession = NonNullable<
  Awaited<ReturnType<typeof getActivePublicSubmissionSessionForSlug>>
>;
type RequestedPublicDocument = NonNullable<
  Awaited<ReturnType<typeof getDocumentRequestRowForPublicSubmissionUpload>>
>;
type UploadedPublicDocument = Awaited<
  ReturnType<typeof uploadPrivatePublicSubmissionDocument>
>;

type GuardedPublicDocumentRow = {
  id: string;
  requirementKey: string;
  documentType: string;
  safeDisplayFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  uploadedAt: Date | string;
};

export async function persistWritableFullStandardPublicSubmissionDocument({
  database = getDb(),
  target,
  requestedDocument,
  documentType,
  file,
  uploadedDocument,
  countryObservation,
}: {
  database?: FullStandardPublicApplicationWriteDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  requestedDocument: RequestedPublicDocument;
  documentType: string;
  file: ValidatedPublicSubmissionDocumentFile;
  uploadedDocument: UploadedPublicDocument;
  countryObservation?: PublicFormCountry;
}): Promise<
  | { ok: true; document: GuardedPublicDocumentRow }
  | FullStandardPublicApplicationUnavailableResult
> {
  const eligibilityCtes =
    getFullStandardPublicApplicationEligibilityCtes(target);
  const result = await executeFullStandardAnswerWrite<GuardedPublicDocumentRow>(database, target, sql`
    with ${eligibilityCtes},
    locked_document_request as materialized (
      select document_request.id
      from document_request_rows as document_request
      inner join eligible
        on true
      where document_request.id = ${requestedDocument.id}
        and document_request.organization_id = ${target.organizationId}
        and document_request.request_key = ${requestedDocument.requestKey}
        and ${fiservPacketDocumentPredicate(target, sql`document_request`)}
      for update of document_request
    ),
    inserted_document as (
      insert into public_submission_documents (
        organization_id,
        public_submission_session_id,
        document_request_row_id,
        application_id,
        requirement_key,
        document_type,
        safe_display_filename,
        mime_type,
        size_bytes,
        storage_provider,
        storage_key,
        storage_version,
        checksum_sha256,
        status,
        uploaded_by_type,
        uploaded_by_user_id,
        uploaded_by_public_session_id,
        uploaded_at,
        created_at,
        updated_at
      )
      select
        ${target.organizationId},
        eligible.public_submission_session_id,
        locked_document_request.id,
        eligible.application_id,
        ${requestedDocument.requestKey},
        ${documentType},
        ${file.safeDisplayFilename},
        ${file.mimeType},
        ${file.sizeBytes},
        ${PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER},
        ${uploadedDocument.storageKey},
        ${uploadedDocument.storageVersion},
        ${file.checksumSha256},
        'uploaded',
        'merchant'::document_upload_actor_type,
        null,
        eligible.public_submission_session_id,
        clock_timestamp(),
        clock_timestamp(),
        clock_timestamp()
      from eligible
      inner join locked_document_request on true
      returning
        id,
        requirement_key as "requirementKey",
        document_type as "documentType",
        safe_display_filename as "safeDisplayFilename",
        mime_type as "mimeType",
        size_bytes as "sizeBytes",
        status,
        uploaded_at as "uploadedAt"
    ),
    updated_application as (
      update applications as application
         set updated_at = clock_timestamp()
        from eligible, inserted_document
       where application.id = eligible.application_id
         and application.organization_id = ${target.organizationId}
         and application.archived_at is null
         and application.status in ('draft', 'in_progress')
      returning application.id
    ),
    updated_session as (
      update public_submission_sessions as public_session
         set status = case when public_session.submitted_at is not null then public_session.status else 'in_progress'::public_submission_session_status end,
             last_seen_at = clock_timestamp(),
             updated_at = clock_timestamp()
        from eligible, inserted_document, updated_application
       where public_session.id = eligible.public_submission_session_id
         and public_session.organization_id = ${target.organizationId}

      returning public_session.id
    )
    , country_observation as materialized (
      ${insertCountryObservation(target, countryObservation, "upload", sql`inserted_document, updated_session`, sql`inserted_document."uploadedAt"`, sql`'upload:' || inserted_document.id::text`)}
    )
    select inserted_document.*
    from inserted_document, updated_application, updated_session
    where (select count(*) from country_observation) >= 0
  `);
  // A concurrent insert may commit after the first statement's snapshot. Read
  // its receipt in a fresh statement while retaining the public eligibility guard.
  const document = result.rows[0] ?? (await executeFullStandardAnswerWrite<GuardedPublicDocumentRow>(database, target, sql`
    with ${getFullStandardPublicApplicationEligibilityCtes(target)}
    select d.id, d.requirement_key as "requirementKey", d.document_type as "documentType",
      d.safe_display_filename as "safeDisplayFilename", d.mime_type as "mimeType",
      d.size_bytes as "sizeBytes", d.status, d.uploaded_at as "uploadedAt"
    from eligible inner join public_submission_documents d
      on d.id = ${uploadedDocument.attemptId} and d.storage_key = ${uploadedDocument.storageKey}
      and d.organization_id = ${target.organizationId}
      and d.public_submission_session_id = eligible.public_submission_session_id
    inner join document_request_rows r on r.id = d.document_request_row_id
      and r.id = ${requestedDocument.id} and r.organization_id = ${target.organizationId}
      and ${fiservPacketDocumentPredicate(target, sql`r`)}
      and r.request_key = ${requestedDocument.requestKey}
  `)).rows[0];

  if (!document) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  return { ok: true, document };
}

type PublicDocumentUploadDependencies = {
  getSession?: (
    contextKey: string,
  ) => Promise<PublicDocumentUploadSession | null>;
  getRequestedDocument?: (input: {
    session: PublicDocumentUploadSession;
    requestKey: string;
  }) => Promise<RequestedPublicDocument | null>;
  uploadDocument?: typeof uploadPrivatePublicSubmissionDocument;
  deleteDocument?: typeof deletePrivatePublicSubmissionDocument;
  persistGuardedDocument?: typeof persistWritableFullStandardPublicSubmissionDocument;
};

async function deleteUploadedDocumentBestEffort({
  attemptId,
  owner,
  deleteDocument,
}: {
  attemptId: string;
  owner: DocumentUploadOwner;
  deleteDocument: typeof deletePrivatePublicSubmissionDocument;
}) {
  try {
    await deleteDocument({ attemptId, owner });
  } catch {
    // Best effort cleanup only; never expose storage details in the response.
  }
}

export async function handlePublicSubmissionDocumentUpload({
  request,
  contextKey,
  dependencies = {},
}: {
  request: Request;
  contextKey: string;
  dependencies?: PublicDocumentUploadDependencies;
}) {
  const getSession = dependencies.getSession ?? getActivePublicSubmissionSessionForSlug;
  const getRequestedDocument =
    dependencies.getRequestedDocument ?? getDocumentRequestRowForPublicSubmissionUpload;
  const uploadDocument = dependencies.uploadDocument ?? uploadPrivatePublicSubmissionDocument;
  const deleteDocument = dependencies.deleteDocument ?? deletePrivatePublicSubmissionDocument;
  const persistGuardedDocument =
    dependencies.persistGuardedDocument ?? persistWritableFullStandardPublicSubmissionDocument;
  const currentSession = await getSession(contextKey);

  if (!currentSession) {
    return jsonError("Your session is no longer active.", 401);
  }

  if (currentSession.status === "submitted") {
    return jsonError("This submission has already been submitted.", 409);
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return jsonError("Upload a document using multipart form data.", 400);
  }

  const fieldsResult = normalizePublicSubmissionDocumentFields({
    requirementKey: getFormText(formData, "requirementKey"),
    documentType: getFormText(formData, "documentType"),
  });

  if (!fieldsResult.ok) {
    return jsonError(fieldsResult.error, 400);
  }

  const { requirementKey } = fieldsResult.fields;
  const requestedDocument = await getRequestedDocument({
    session: currentSession,
    requestKey: requirementKey,
  });

  if (!requestedDocument) {
    return jsonError("This document requirement is not available for this package.", 400);
  }

  const file = getFormFile(formData);

  if (!file) {
    return jsonError("Choose a document file to upload.", 400);
  }

  const fileResult = await validatePublicSubmissionDocumentFile(file);

  if (!fileResult.ok) {
    return jsonError(fileResult.error, 400);
  }

  const documentType = requestedDocument.label;

  const applicationId = currentSession.convertedApplicationId ?? currentSession.sourceApplicationId;

  if (
    applicationId &&
    !(await isApplicationActiveForPublicUpload({
      applicationId,
      organizationId: currentSession.organizationId,
    }))
  ) {
    return jsonError("Your session is no longer active.", 401);
  }

  const isGuardedFullStandard = isApplicationDetailFullStandard({
    sourceType: currentSession.sourceType,
    setupSnapshot: currentSession.setupSnapshot,
  });
  const guardedTarget = isGuardedFullStandard
    ? getFullStandardPublicApplicationEligibilityTarget(currentSession)
    : null;

  if (!guardedTarget) {
    return jsonError("Your session is no longer active.", 401);
  }

  const owner: DocumentUploadOwner = {
    organizationId: currentSession.organizationId,
    applicationId,
    actorKey: `public_session:${currentSession.id}`,
  };

  let uploadedDocument: Awaited<ReturnType<typeof uploadPrivatePublicSubmissionDocument>>;

  try {
    uploadedDocument = await uploadDocument({
      sessionId: currentSession.id,
      requirementKey,
      file: fileResult.file,
      uploadContext: {
        ...owner,
        requestId: getFormText(formData, "uploadId"),
        publicSubmissionSessionId: currentSession.id,
        documentRequestRowId: requestedDocument.id,
        documentType,
      },
    });
  } catch {
    return jsonError("Document could not be saved securely.", 500);
  }

  if (guardedTarget) {
    try {
      const result = await persistGuardedDocument({
        target: guardedTarget,
        requestedDocument,
        documentType,
        file: fileResult.file,
        uploadedDocument,
        countryObservation: countryFromRequest(request),
      });

      if (!result.ok) {
        await deleteUploadedDocumentBestEffort({
          attemptId: uploadedDocument.attemptId,
          owner,
          deleteDocument,
        });
        return jsonError("Your session is no longer active.", 409);
      }

      return NextResponse.json(
        { document: toPublicSubmissionDocumentSummary(result.document) },
        { status: 201 },
      );
    } catch {
      await deleteUploadedDocumentBestEffort({
        attemptId: uploadedDocument.attemptId,
        owner,
        deleteDocument,
      });
      return jsonError("Document could not be saved securely.", 500);
    }
  }

  return jsonError("Your session is no longer active.", 401);
}
