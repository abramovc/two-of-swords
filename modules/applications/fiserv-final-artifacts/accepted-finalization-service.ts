import "server-only";

import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import type { ApplicationFinalArtifactMetadataSnapshot } from "@/db/schema";

import {
  resolveAcceptedFiservFinalizationAuthority,
  resolveAcceptedFiservFinalizationInputs,
  type AcceptedFiservFinalizationAuthority,
} from "./accepted-finalization";
import {
  buildFiservCertificatePayload,
  renderFiservCertificatePdf,
} from "./certificate";
import { fingerprint, sha256Hex } from "./crypto";
import { composeFiservFinalSignedPdf } from "./pdf-composition";
import { createFiservSignatureAppearancePlan } from "./signature-renderer";
import { FISERV_SIGNED_DATE_FORMATTER_VERSION } from "./signed-date";
import {
  deleteFiservFinalArtifactAttemptObjects,
  FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER,
  readVerifiedFiservFinalArtifactObject,
  safeArtifactFilename,
  uploadFiservFinalArtifactAttemptObject,
} from "./storage";
import type { FiservFinalizationResult } from "./types";

export const FISERV_FINALIZATION_ATTEMPT_LEASE_MS = 5 * 60 * 1000;

type FinalizationDb = Pick<ReturnType<typeof getDb>, "execute">;

type ArtifactVersionRow = {
  id: string;
  artifactVersion: number;
  status: string;
  finalizationFingerprint: string;
};

type ClaimRow = {
  attemptId: string;
  attemptNumber: number;
  acquired: boolean;
  leaseExpiresAt: Date | string;
};

type StoredObject = {
  storageKey: string;
  storageVersion?: string | null;
  checksumSha256: string;
  sizeBytes: number;
};

type FinalizedRow = {
  artifactVersionId: string;
  artifactVersion: number;
  finalizationFingerprint: string;
  signedPdfChecksumSha256: string;
  certificateChecksumSha256: string;
  objectCount: number;
  signedPdfCount: number;
  certificateCount: number;
};

export type FiservFinalizationFailurePoint =
  | "after_claim"
  | "after_pdf_generation"
  | "after_signed_pdf_upload"
  | "after_certificate_upload"
  | "before_activation"
  | "after_activation_commit";

export type AcceptedFiservFinalizationDependencies = {
  database: FinalizationDb;
  resolveAuthority: typeof resolveAcceptedFiservFinalizationAuthority;
  resolveInputs: typeof resolveAcceptedFiservFinalizationInputs;
  composePdf: typeof composeFiservFinalSignedPdf;
  renderCertificate: typeof renderFiservCertificatePdf;
  uploadObject: typeof uploadFiservFinalArtifactAttemptObject;
  verifyObject: typeof readVerifiedFiservFinalArtifactObject;
  deleteAttemptObjects: typeof deleteFiservFinalArtifactAttemptObjects;
  failurePoint?: (
    point: FiservFinalizationFailurePoint,
  ) => void | Promise<void>;
};

const DEFAULT_DEPENDENCIES: Omit<
  AcceptedFiservFinalizationDependencies,
  "database"
> = {
  resolveAuthority: resolveAcceptedFiservFinalizationAuthority,
  resolveInputs: resolveAcceptedFiservFinalizationInputs,
  composePdf: composeFiservFinalSignedPdf,
  renderCertificate: renderFiservCertificatePdf,
  uploadObject: uploadFiservFinalArtifactAttemptObject,
  verifyObject: readVerifiedFiservFinalArtifactObject,
  deleteAttemptObjects: deleteFiservFinalArtifactAttemptObjects,
};

function safeFailureMessage(error: unknown) {
  const cause =
    error instanceof Error && "cause" in error && error.cause instanceof Error
      ? error.cause
      : null;
  const message =
    cause?.message ?? (error instanceof Error ? error.message : "");
  if (message.trim()) {
    return message.replace(/[^A-Za-z0-9 .:_-]/g, " ").slice(0, 180);
  }
  return "Fiserv finalization failed.";
}

export function buildAcceptedFiservSourceSnapshotFingerprint(
  authority: AcceptedFiservFinalizationAuthority,
) {
  return fingerprint({
    snapshotId: authority.snapshot.id,
    snapshotRevision: authority.snapshot.revision,
    logicalFingerprint: authority.snapshot.logicalFingerprint,
    protectedMaterialFingerprint:
      authority.snapshot.protectedMaterialFingerprint,
    signablePdfChecksumSha256: authority.snapshot.signablePdfChecksumSha256,
    signablePdfSizeBytes: authority.snapshot.signablePdfSizeBytes,
  });
}

export function buildAcceptedFiservFinalizationFingerprint(
  authority: AcceptedFiservFinalizationAuthority,
) {
  const appearance = createFiservSignatureAppearancePlan({
    confirmedTypedLegalName: authority.evidence.signerTypedLegalName,
    signatureAppearanceVersion: authority.evidence.signatureAppearanceVersion,
  });

  return fingerprint({
    organizationId: authority.target.organizationId,
    applicationId: authority.target.applicationId,
    signingCeremonyId: authority.evidence.id,
    signerEvidenceFingerprint: authority.evidence.evidenceFingerprint,
    acceptedExecutionContractVersion:
      authority.acceptedExecutionContractVersion,
    snapshot: {
      id: authority.snapshot.id,
      revision: authority.snapshot.revision,
      checksumSha256: authority.snapshot.signablePdfChecksumSha256,
      sizeBytes: authority.snapshot.signablePdfSizeBytes,
      logicalFingerprint: authority.snapshot.logicalFingerprint,
      protectedMaterialFingerprint:
        authority.snapshot.protectedMaterialFingerprint,
    },
    template: authority.snapshot.provenance.template,
    mapping: authority.snapshot.provenance.mapping,
    signedReview: authority.snapshot.provenance.signedReview,
    disclosureVersion: authority.evidence.disclosureVersion,
    ceremonyVersion: authority.evidence.ceremonyVersion,
    signatureRendererVersion: appearance.rendererVersion,
    signedDateFormatterVersion: FISERV_SIGNED_DATE_FORMATTER_VERSION,
    finalCompositionVersion: appearance.finalCompositionVersion,
    certificateFormatVersion: appearance.certificateFormatVersion,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
  });
}

function buildMetadataSnapshot(
  authority: AcceptedFiservFinalizationAuthority,
): ApplicationFinalArtifactMetadataSnapshot {
  const appearance = createFiservSignatureAppearancePlan({
    confirmedTypedLegalName: authority.evidence.signerTypedLegalName,
    signatureAppearanceVersion: authority.evidence.signatureAppearanceVersion,
  });

  return {
    sourceSnapshot: {
      id: authority.snapshot.id,
      revision: authority.snapshot.revision,
      logicalFingerprint: authority.snapshot.logicalFingerprint,
      protectedMaterialFingerprint:
        authority.snapshot.protectedMaterialFingerprint,
      signablePdfChecksumSha256: authority.snapshot.signablePdfChecksumSha256,
      signablePdfSizeBytes: authority.snapshot.signablePdfSizeBytes,
    },
    template: {
      id: authority.snapshot.provenance.template.id,
      version: authority.snapshot.provenance.template.version,
      checksumSha256: authority.snapshot.provenance.template.checksumSha256,
    },
    mapping: {
      id: authority.snapshot.provenance.mapping.id,
      version: authority.snapshot.provenance.mapping.version,
      checksumSha256: authority.snapshot.provenance.mapping.checksumSha256,
      fingerprint: authority.snapshot.provenance.mapping.checksumSha256,
    },
    acceptedExecutionContractVersion:
      authority.acceptedExecutionContractVersion,
    ceremonyVersion: authority.evidence.ceremonyVersion,
    disclosureVersion: authority.evidence.disclosureVersion,
    signatureRendererVersion: appearance.rendererVersion,
    certificateFormatVersion: appearance.certificateFormatVersion,
    signedDateFormatterVersion: FISERV_SIGNED_DATE_FORMATTER_VERSION,
    finalCompositionVersion: appearance.finalCompositionVersion,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
    applicationDataSnapshotFingerprint:
      buildAcceptedFiservSourceSnapshotFingerprint(authority),
    signerEvidenceFingerprint: authority.evidence.evidenceFingerprint,
    ...(authority.evidence.signatureAppearanceVersion === undefined ? {} : {
      signatureFontIdentity: appearance.fontIdentity,
    }),
    productionGates: {
      cursiveFontApproved: false,
      fiservAcceptanceApproved: false,
      legalDisclosureApproved: false,
      ipUserAgentPostureApproved: false,
    },
  };
}

async function readVersionByFingerprint({
  database,
  organizationId,
  applicationId,
  finalizationFingerprint,
}: {
  database: FinalizationDb;
  organizationId: string;
  applicationId: string;
  finalizationFingerprint: string;
}) {
  const result = await database.execute<ArtifactVersionRow>(sql`
    select
      id,
      artifact_version as "artifactVersion",
      status::text as status,
      finalization_fingerprint as "finalizationFingerprint"
    from application_final_artifact_versions
    where organization_id = ${organizationId}
      and application_id = ${applicationId}
      and finalization_fingerprint = ${finalizationFingerprint}
    limit 1
  `);
  return result.rows[0] ?? null;
}

async function claimArtifactVersion({
  authority,
  finalizationFingerprint,
  requestedByUserId,
  database,
}: {
  authority: AcceptedFiservFinalizationAuthority;
  finalizationFingerprint: string;
  requestedByUserId: string | null;
  database: FinalizationDb;
}) {
  const existing = await readVersionByFingerprint({
    database,
    organizationId: authority.target.organizationId,
    applicationId: authority.target.applicationId,
    finalizationFingerprint,
  });
  if (existing) return existing;

  const metadataSnapshot = buildMetadataSnapshot(authority);
  for (let retry = 0; retry < 3; retry += 1) {
    const result = await database.execute<ArtifactVersionRow>(sql`
      with locked_application as materialized (
        select application.id
        from applications as application
        where application.id = ${authority.target.applicationId}
          and application.organization_id = ${authority.target.organizationId}
          and application.archived_at is null
        for update of application
      ), next_version as materialized (
        select coalesce(max(version.artifact_version), 0) + 1 as value
        from application_final_artifact_versions as version,
             locked_application
        where version.application_id = ${authority.target.applicationId}
      ), inserted as (
        insert into application_final_artifact_versions (
          organization_id,
          application_id,
          signing_ceremony_id,
          artifact_version,
          status,
          finalization_fingerprint,
          template_id,
          template_version,
          template_checksum_sha256,
          mapping_fingerprint,
          disclosure_version,
          ceremony_version,
          signature_renderer_version,
          signature_appearance_fingerprint,
          application_data_snapshot_fingerprint,
          signer_evidence_fingerprint,
          metadata_snapshot,
          finalized_by_user_id,
          created_at,
          updated_at
        )
        select
          ${authority.target.organizationId},
          ${authority.target.applicationId},
          ${authority.evidence.id},
          next_version.value,
          'finalizing'::application_final_artifact_status,
          ${finalizationFingerprint},
          ${authority.snapshot.provenance.template.id},
          ${authority.snapshot.provenance.template.version},
          ${authority.snapshot.provenance.template.checksumSha256},
          ${authority.snapshot.provenance.mapping.checksumSha256},
          ${authority.evidence.disclosureVersion},
          ${authority.evidence.ceremonyVersion},
          ${metadataSnapshot.signatureRendererVersion},
          ${metadataSnapshot.signatureAppearanceFingerprint},
          ${metadataSnapshot.applicationDataSnapshotFingerprint},
          ${authority.evidence.evidenceFingerprint},
          ${JSON.stringify(metadataSnapshot)}::jsonb,
          ${requestedByUserId}::uuid,
          clock_timestamp(),
          clock_timestamp()
        from next_version
        on conflict do nothing
        returning
          id,
          artifact_version as "artifactVersion",
          status::text as status,
          finalization_fingerprint as "finalizationFingerprint"
      )
      select * from inserted
    `);
    if (result.rows[0]) return result.rows[0];

    const reconciled = await readVersionByFingerprint({
      database,
      organizationId: authority.target.organizationId,
      applicationId: authority.target.applicationId,
      finalizationFingerprint,
    });
    if (reconciled) return reconciled;
  }

  return null;
}

async function readFinalizedResult({
  database,
  organizationId,
  applicationId,
  finalizationFingerprint,
  signingCeremonyId,
}: {
  database: FinalizationDb;
  organizationId: string;
  applicationId: string;
  finalizationFingerprint: string | null;
  signingCeremonyId: string;
}): Promise<Extract<
  FiservFinalizationResult,
  { ok: true; status: "finalized" }
> | null> {
  const result = await database.execute<FinalizedRow>(sql`
    select
      version.id as "artifactVersionId",
      version.artifact_version as "artifactVersion",
      version.finalization_fingerprint as "finalizationFingerprint",
      version.signed_pdf_checksum_sha256 as "signedPdfChecksumSha256",
      version.certificate_checksum_sha256 as "certificateChecksumSha256",
      count(object.id)::integer as "objectCount",
      count(object.id) filter (
        where object.kind = 'signed_pdf'
          and object.status = 'stored'
          and object.checksum_sha256 = version.signed_pdf_checksum_sha256
      )::integer as "signedPdfCount",
      count(object.id) filter (
        where object.kind = 'esignature_certificate'
          and object.status = 'stored'
          and object.checksum_sha256 = version.certificate_checksum_sha256
      )::integer as "certificateCount"
    from application_final_artifact_versions as version
    inner join application_final_artifact_objects as object
      on object.artifact_version_id = version.id
     and object.application_id = version.application_id
     and object.organization_id = version.organization_id
    inner join application_signing_ceremonies as ceremony
      on ceremony.id = version.signing_ceremony_id
     and ceremony.application_id = version.application_id
     and ceremony.organization_id = version.organization_id
    where version.organization_id = ${organizationId}
      and version.application_id = ${applicationId}
      and version.signing_ceremony_id = ${signingCeremonyId}
      and (${finalizationFingerprint}::text is null
        or version.finalization_fingerprint = ${finalizationFingerprint})
      and version.status = 'finalized'
      and version.finalized_at is not null
      and ceremony.status = 'finalized'
      and version.signed_pdf_checksum_sha256 is not null
      and version.certificate_checksum_sha256 is not null
    group by version.id
  `);
  const row = result.rows[0];
  if (
    !row ||
    row.objectCount !== 2 ||
    row.signedPdfCount !== 1 ||
    row.certificateCount !== 1
  ) {
    return null;
  }

  return {
    ok: true,
    artifactVersionId: row.artifactVersionId,
    artifactVersion: row.artifactVersion,
    status: "finalized",
    finalizationFingerprint: row.finalizationFingerprint,
    signedPdfChecksumSha256: row.signedPdfChecksumSha256,
    certificateChecksumSha256: row.certificateChecksumSha256,
    reusedExisting: true,
    isSyntheticFixture: false,
  };
}

async function readAttemptStatus({
  database,
  attemptId,
  ownerToken,
}: {
  database: FinalizationDb;
  attemptId: string;
  ownerToken: string;
}) {
  const result = await database.execute<{ status: string }>(sql`
    select status::text as status
    from application_finalization_attempts
    where id = ${attemptId}
      and owner_token = ${ownerToken}
    limit 1
  `);
  return result.rows[0]?.status ?? null;
}

async function claimAttempt({
  database,
  artifactVersion,
  organizationId,
  applicationId,
  finalizationFingerprint,
  requestedByUserId,
}: {
  database: FinalizationDb;
  artifactVersion: ArtifactVersionRow;
  organizationId: string;
  applicationId: string;
  finalizationFingerprint: string;
  requestedByUserId: string | null;
}) {
  const ownerToken = randomUUID();
  const result = await database.execute<ClaimRow>(sql`
    select
      attempt_id as "attemptId",
      attempt_number as "attemptNumber",
      acquired,
      lease_expires_at as "leaseExpiresAt"
    from public.claim_application_finalization_attempt(
      ${artifactVersion.id}::uuid,
      ${applicationId}::uuid,
      ${organizationId}::uuid,
      ${finalizationFingerprint}::text,
      ${requestedByUserId}::uuid,
      ${ownerToken}::uuid,
      ${FISERV_FINALIZATION_ATTEMPT_LEASE_MS}::integer
    )
  `);
  const row = result.rows[0];
  return row ? { ...row, ownerToken } : null;
}

async function markOwnedAttemptFailed({
  database,
  artifactVersionId,
  attemptId,
  ownerToken,
  signingCeremonyId,
  code,
  message,
}: {
  database: FinalizationDb;
  artifactVersionId: string;
  attemptId: string;
  ownerToken: string;
  signingCeremonyId: string;
  code: string;
  message: string;
}) {
  await database.execute(sql`
    with failed_attempt as (
      update application_finalization_attempts
         set status = 'failed',
             failed_at = clock_timestamp(),
             failure_code = ${code},
             failure_message = ${message},
             updated_at = clock_timestamp()
       where id = ${attemptId}
         and artifact_version_id = ${artifactVersionId}
         and owner_token = ${ownerToken}
         and status = 'started'
         and lease_expires_at > clock_timestamp()
      returning artifact_version_id
    ), failed_version as (
      update application_final_artifact_versions
         set status = 'finalization_failed',
             failure_code = ${code},
             failure_message = ${message},
             updated_at = clock_timestamp()
       where id in (select artifact_version_id from failed_attempt)
         and status = 'finalizing'
      returning signing_ceremony_id
    )
    update application_signing_ceremonies
       set status = 'finalization_failed',
           updated_at = clock_timestamp()
     where id = ${signingCeremonyId}
       and id in (select signing_ceremony_id from failed_version)
       and status = 'signed_pending_finalization'
  `);
}

async function activateArtifacts({
  database,
  authority,
  artifactVersion,
  attempt,
  finalizationFingerprint,
  signedPdf,
  certificate,
}: {
  database: FinalizationDb;
  authority: AcceptedFiservFinalizationAuthority;
  artifactVersion: ArtifactVersionRow;
  attempt: ClaimRow & { ownerToken: string };
  finalizationFingerprint: string;
  signedPdf: StoredObject;
  certificate: StoredObject;
}) {
  const result = await database.execute<FinalizedRow>(sql`
    with locked_application as materialized (
      select application.id
      from applications as application
      where application.id = ${authority.target.applicationId}
        and application.organization_id = ${authority.target.organizationId}
        and application.archived_at is null
        and application.signing_input_revision = ${authority.snapshot.revision}
      for update of application
    ), locked_version as materialized (
      select version.id, version.signing_ceremony_id
      from application_final_artifact_versions as version,
           locked_application
      where version.id = ${artifactVersion.id}
        and version.application_id = ${authority.target.applicationId}
        and version.organization_id = ${authority.target.organizationId}
        and version.finalization_fingerprint = ${finalizationFingerprint}
        and version.status = 'finalizing'
      for update of version
    ), locked_attempt as materialized (
      select attempt.id
      from application_finalization_attempts as attempt,
           locked_version
      where attempt.id = ${attempt.attemptId}
        and attempt.artifact_version_id = locked_version.id
        and attempt.application_id = ${authority.target.applicationId}
        and attempt.organization_id = ${authority.target.organizationId}
        and attempt.finalization_fingerprint = ${finalizationFingerprint}
        and attempt.owner_token = ${attempt.ownerToken}
        and attempt.status = 'started'
        and attempt.lease_expires_at > clock_timestamp()
      for update of attempt
    ), locked_ceremony as materialized (
      select ceremony.id
      from application_signing_ceremonies as ceremony,
           locked_version
      where ceremony.id = locked_version.signing_ceremony_id
        and ceremony.id = ${authority.evidence.id}
        and ceremony.application_id = ${authority.target.applicationId}
        and ceremony.organization_id = ${authority.target.organizationId}
        and ceremony.signing_input_snapshot_id = ${authority.snapshot.id}
        and ceremony.signing_input_snapshot_revision = ${authority.snapshot.revision}
        and ceremony.evidence_fingerprint = ${authority.evidence.evidenceFingerprint}
        and ceremony.is_synthetic_fixture is false
        and ceremony.status = 'signed_pending_finalization'
      for update of ceremony
    ), locked_snapshot as materialized (
      select snapshot.id
      from application_signing_input_snapshots as snapshot,
           locked_ceremony
      where snapshot.id = ${authority.snapshot.id}
        and snapshot.revision = ${authority.snapshot.revision}
        and snapshot.application_id = ${authority.target.applicationId}
        and snapshot.organization_id = ${authority.target.organizationId}
        and snapshot.status = 'active'
        and snapshot.logical_fingerprint = ${authority.snapshot.logicalFingerprint}
        and snapshot.protected_material_fingerprint = ${authority.snapshot.protectedMaterialFingerprint}
        and snapshot.signable_pdf_checksum_sha256 = ${authority.snapshot.signablePdfChecksumSha256}
        and snapshot.signable_pdf_size_bytes = ${authority.snapshot.signablePdfSizeBytes}
      for update of snapshot
    ), eligible as materialized (
      select locked_version.id
      from locked_version,
           locked_attempt,
           locked_ceremony,
           locked_snapshot
    ), superseded as (
      update application_final_artifact_versions as previous
         set status = 'superseded',
             superseded_by_artifact_version_id = ${artifactVersion.id},
             updated_at = clock_timestamp()
       where previous.application_id = ${authority.target.applicationId}
         and previous.organization_id = ${authority.target.organizationId}
         and previous.id <> ${artifactVersion.id}
         and previous.status = 'finalized'
         and exists (select 1 from eligible)
      returning previous.id
    ), inserted_objects as (
      insert into application_final_artifact_objects (
        organization_id,
        application_id,
        artifact_version_id,
        kind,
        storage_provider,
        storage_key,
        storage_version,
        mime_type,
        safe_filename,
        size_bytes,
        checksum_sha256,
        status,
        stored_at,
        created_at,
        updated_at
      )
      select
        ${authority.target.organizationId},
        ${authority.target.applicationId},
        ${artifactVersion.id},
        output.kind::application_final_artifact_object_kind,
        ${FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER},
        output.storage_key,
        output.storage_version,
        'application/pdf',
        output.safe_filename,
        output.size_bytes,
        output.checksum_sha256,
        'stored'::application_final_artifact_object_status,
        clock_timestamp(),
        clock_timestamp(),
        clock_timestamp()
      from eligible
      cross join (values
        (
          'signed_pdf'::text,
          ${signedPdf.storageKey}::text,
          ${signedPdf.storageVersion ?? null}::text,
          ${safeArtifactFilename({ applicationId: authority.target.applicationId, version: artifactVersion.artifactVersion, kind: "signed_pdf" })}::text,
          ${signedPdf.sizeBytes}::integer,
          ${signedPdf.checksumSha256}::text
        ),
        (
          'esignature_certificate'::text,
          ${certificate.storageKey}::text,
          ${certificate.storageVersion ?? null}::text,
          ${safeArtifactFilename({ applicationId: authority.target.applicationId, version: artifactVersion.artifactVersion, kind: "esignature_certificate" })}::text,
          ${certificate.sizeBytes}::integer,
          ${certificate.checksumSha256}::text
        )
      ) as output(
        kind,
        storage_key,
        storage_version,
        safe_filename,
        size_bytes,
        checksum_sha256
      )
      returning id
    ), finalized_version as (
      update application_final_artifact_versions as version
         set status = 'finalized',
             signed_pdf_checksum_sha256 = ${signedPdf.checksumSha256},
             certificate_checksum_sha256 = ${certificate.checksumSha256},
             finalized_at = clock_timestamp(),
             failure_code = null,
             failure_message = null,
             supersedes_artifact_version_id = (select id from superseded limit 1),
             updated_at = clock_timestamp()
       where version.id = ${artifactVersion.id}
         and (select count(*) from inserted_objects) = 2
      returning version.id,
                version.artifact_version,
                version.finalization_fingerprint,
                version.signed_pdf_checksum_sha256,
                version.certificate_checksum_sha256
    ), succeeded_attempt as (
      update application_finalization_attempts as attempt
         set status = 'succeeded',
             completed_at = clock_timestamp(),
             failure_code = null,
             failure_message = null,
             updated_at = clock_timestamp()
       where attempt.id = ${attempt.attemptId}
         and attempt.owner_token = ${attempt.ownerToken}
         and exists (select 1 from finalized_version)
      returning attempt.id
    ), finalized_ceremony as (
      update application_signing_ceremonies as ceremony
         set status = 'finalized',
             updated_at = clock_timestamp()
       where ceremony.id = ${authority.evidence.id}
         and exists (select 1 from finalized_version)
         and exists (select 1 from succeeded_attempt)
      returning ceremony.id
    )
    select
      finalized_version.id as "artifactVersionId",
      finalized_version.artifact_version as "artifactVersion",
      finalized_version.finalization_fingerprint as "finalizationFingerprint",
      finalized_version.signed_pdf_checksum_sha256 as "signedPdfChecksumSha256",
      finalized_version.certificate_checksum_sha256 as "certificateChecksumSha256",
      2::integer as "objectCount",
      1::integer as "signedPdfCount",
      1::integer as "certificateCount"
    from finalized_version,
         succeeded_attempt,
         finalized_ceremony
  `);
  return result.rows[0] ?? null;
}

async function cleanupAttempt({
  dependencies,
  applicationId,
  artifactVersionId,
  attemptId,
}: {
  dependencies: AcceptedFiservFinalizationDependencies;
  applicationId: string;
  artifactVersionId: string;
  attemptId: string;
}) {
  await dependencies.deleteAttemptObjects({
    applicationId,
    artifactVersionId,
    attemptId,
  });
}

async function cleanupLosingAttempts({
  dependencies,
  applicationId,
  organizationId,
  artifactVersionId,
}: {
  dependencies: AcceptedFiservFinalizationDependencies;
  applicationId: string;
  organizationId: string;
  artifactVersionId: string;
}) {
  const result = await dependencies.database.execute<{ id: string }>(sql`
    select id
    from application_finalization_attempts
    where artifact_version_id = ${artifactVersionId}
      and application_id = ${applicationId}
      and organization_id = ${organizationId}
      and status = 'failed'
  `);
  for (const row of result.rows) {
    await cleanupAttempt({
      dependencies,
      applicationId,
      artifactVersionId,
      attemptId: row.id,
    });
  }
}

export async function finalizeAcceptedFiservApplicationArtifacts({
  organizationId,
  applicationId,
  requestedByUserId = null,
  dependencies: dependencyOverrides,
}: {
  organizationId: string;
  applicationId: string;
  requestedByUserId?: string | null;
  dependencies?: Partial<AcceptedFiservFinalizationDependencies>;
}): Promise<FiservFinalizationResult> {
  const dependencies: AcceptedFiservFinalizationDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...dependencyOverrides,
    database: dependencyOverrides?.database ?? getDb(),
  };
  const authority = await dependencies.resolveAuthority({
    organizationId,
    applicationId,
    database: dependencies.database,
  });
  if (!authority) {
    return {
      ok: false,
      status: 400,
      code: "accepted_finalization_unavailable",
      message: "Accepted Fiserv finalization inputs are unavailable.",
    };
  }

  const finalizationFingerprint =
    buildAcceptedFiservFinalizationFingerprint(authority);
  const existingFinalized = await readFinalizedResult({
    database: dependencies.database,
    organizationId,
    applicationId,
    finalizationFingerprint: null,
    signingCeremonyId: authority.evidence.id,
  });
  if (existingFinalized) {
    await cleanupLosingAttempts({
      dependencies,
      applicationId,
      organizationId,
      artifactVersionId: existingFinalized.artifactVersionId,
    }).catch(() => undefined);
    return existingFinalized;
  }

  const artifactVersion = await claimArtifactVersion({
    authority,
    finalizationFingerprint,
    requestedByUserId,
    database: dependencies.database,
  });
  if (!artifactVersion) {
    return {
      ok: false,
      status: 409,
      code: "artifact_version_unavailable",
      message: "Finalization could not claim an artifact version.",
    };
  }

  const attempt = await claimAttempt({
    database: dependencies.database,
    artifactVersion,
    organizationId,
    applicationId,
    finalizationFingerprint,
    requestedByUserId,
  });
  if (!attempt) {
    const reconciled = await readFinalizedResult({
      database: dependencies.database,
      organizationId,
      applicationId,
      finalizationFingerprint,
      signingCeremonyId: authority.evidence.id,
    });
    if (reconciled) return reconciled;
    return {
      ok: false,
      status: 409,
      code: "finalization_not_claimable",
      message: "Finalization is not claimable for this artifact version.",
      artifactVersionId: artifactVersion.id,
    };
  }
  if (!attempt.acquired) {
    return {
      ok: true,
      artifactVersionId: artifactVersion.id,
      artifactVersion: artifactVersion.artifactVersion,
      status: "preparing",
      finalizationFingerprint,
      reusedExisting: true,
      isSyntheticFixture: false,
    };
  }

  try {
    await dependencies.failurePoint?.("after_claim");
    const inputs = await dependencies.resolveInputs({
      authority,
      database: dependencies.database,
    });
    if (!inputs) throw new Error("Accepted source packet failed verification.");

    const finalPdf = await dependencies.composePdf({
      draftPdfBytes: inputs.sourcePdfBytes,
      evidence: inputs.evidence,
    });
    if (!finalPdf.ok) throw new Error(finalPdf.error);
    await dependencies.failurePoint?.("after_pdf_generation");

    const signedPdfChecksumSha256 = sha256Hex(finalPdf.pdfBytes);
    const certificatePayload = buildFiservCertificatePayload({
      evidence: inputs.evidence,
      finalPdfChecksumSha256: signedPdfChecksumSha256,
      mappingFingerprint: inputs.snapshot.provenance.mapping.checksumSha256,
      mappingIdentity: `${inputs.snapshot.provenance.mapping.id} ${inputs.snapshot.provenance.mapping.version} ${inputs.snapshot.provenance.mapping.checksumSha256}`,
      templateIdentity: `${inputs.snapshot.provenance.template.id} ${inputs.snapshot.provenance.template.version} ${inputs.snapshot.provenance.template.checksumSha256}`,
      signatureRendererVersion: finalPdf.rendererVersion,
      finalCompositionVersion: finalPdf.finalCompositionVersion,
    });
    const certificatePdf =
      await dependencies.renderCertificate(certificatePayload);
    if (!certificatePdf.ok) throw new Error(certificatePdf.error);

    const signedPdf = await dependencies.uploadObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      attemptId: attempt.attemptId,
      kind: "signed_pdf",
      bytes: finalPdf.pdfBytes,
    });
    await dependencies.failurePoint?.("after_signed_pdf_upload");
    const certificate = await dependencies.uploadObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      attemptId: attempt.attemptId,
      kind: "esignature_certificate",
      bytes: certificatePdf.bytes,
    });
    await dependencies.failurePoint?.("after_certificate_upload");

    const [verifiedSignedPdf, verifiedCertificate] = await Promise.all([
      dependencies.verifyObject(signedPdf),
      dependencies.verifyObject(certificate),
    ]);
    if (!verifiedSignedPdf || !verifiedCertificate) {
      throw new Error("Stored final artifact verification failed.");
    }

    await dependencies.failurePoint?.("before_activation");
    const activated = await activateArtifacts({
      database: dependencies.database,
      authority: inputs,
      artifactVersion,
      attempt,
      finalizationFingerprint,
      signedPdf,
      certificate,
    });
    if (!activated) throw new Error("Final artifact ownership was lost.");
    await dependencies.failurePoint?.("after_activation_commit");

    await cleanupLosingAttempts({
      dependencies,
      applicationId,
      organizationId,
      artifactVersionId: artifactVersion.id,
    }).catch(() => undefined);

    return {
      ok: true,
      artifactVersionId: activated.artifactVersionId,
      artifactVersion: activated.artifactVersion,
      status: "finalized",
      finalizationFingerprint: activated.finalizationFingerprint,
      signedPdfChecksumSha256: activated.signedPdfChecksumSha256,
      certificateChecksumSha256: activated.certificateChecksumSha256,
      reusedExisting: false,
      isSyntheticFixture: false,
    };
  } catch (error) {
    const reconciled = await readFinalizedResult({
      database: dependencies.database,
      organizationId,
      applicationId,
      finalizationFingerprint,
      signingCeremonyId: authority.evidence.id,
    });
    if (reconciled) {
      const attemptStatus = await readAttemptStatus({
        database: dependencies.database,
        attemptId: attempt.attemptId,
        ownerToken: attempt.ownerToken,
      }).catch(() => null);
      if (attemptStatus === "succeeded") {
        await cleanupLosingAttempts({
          dependencies,
          applicationId,
          organizationId,
          artifactVersionId: artifactVersion.id,
        }).catch(() => undefined);
      } else {
        await cleanupAttempt({
          dependencies,
          applicationId,
          artifactVersionId: artifactVersion.id,
          attemptId: attempt.attemptId,
        }).catch(() => undefined);
      }
      return reconciled;
    }

    const message = safeFailureMessage(error);
    await markOwnedAttemptFailed({
      database: dependencies.database,
      artifactVersionId: artifactVersion.id,
      attemptId: attempt.attemptId,
      ownerToken: attempt.ownerToken,
      signingCeremonyId: authority.evidence.id,
      code: "finalization_failed",
      message,
    }).catch(() => undefined);

    await cleanupAttempt({
      dependencies,
      applicationId,
      artifactVersionId: artifactVersion.id,
      attemptId: attempt.attemptId,
    }).catch(() => undefined);

    return {
      ok: false,
      status: 502,
      code: "finalization_failed",
      message:
        "Fiserv finalization failed; the accepted signature remains valid.",
      artifactVersionId: artifactVersion.id,
    };
  }
}
