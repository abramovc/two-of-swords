import "server-only";

import { formatOperationalTimestamp } from "@/lib/datetime";

import { sql, type SQLWrapper } from "drizzle-orm";

import { getDb } from "@/db/client";
import type {
  ApplicationSigningCeremonyEvidenceSnapshot,
  ApplicationSigningInputSnapshotProvenance,
} from "@/db/schema";
import type { FiservSignedExecutionCompletionModel } from "@/modules/online-forms/fiserv-signed-execution";

import { fingerprint } from "./crypto";
import { readVerifiedFiservFinalArtifactObject } from "./storage";

export type FiservCompletedCopyScope = {
  organizationId: string;
  applicationId: string;
  ceremonyId: string;
  completionLinkId: string;
  publicSubmissionSessionId: string;
};

type CompletedCopyDb = { execute(query: SQLWrapper): PromiseLike<{ rows: Record<string, unknown>[] }> };

type LineageRow = {
  ceremonyId: string;
  organizationId: string;
  applicationId: string;
  completionLinkId: string;
  publicSubmissionSessionId: string;
  applicationRecipientId: string;
  ceremonyStatus: string;
  signerTypedLegalName: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: string;
  signerAuthorityOtherExplanation: string | null;
  completedAt: Date | string;
  timezone: string;
  disclosureVersion: string;
  ceremonyVersion: string;
  evidenceFingerprint: string;
  evidenceSnapshot: ApplicationSigningCeremonyEvidenceSnapshot;
  isSyntheticFixture: boolean;
  ceremonySnapshotId: string;
  ceremonySnapshotRevision: number;
  snapshotId: string;
  snapshotRevision: number;
  snapshotProvenance: ApplicationSigningInputSnapshotProvenance;
  snapshotLogicalFingerprint: string | null;
  snapshotProtectedMaterialFingerprint: string | null;
  snapshotChecksumSha256: string | null;
  snapshotSizeBytes: number | null;
  artifactVersionId: string | null;
  artifactOrganizationId: string | null;
  artifactApplicationId: string | null;
  artifactCeremonyId: string | null;
  artifactStatus: string | null;
  artifactFinalizedAt: Date | string | null;
  latestCeremonyArtifactStatus: string | null;
  artifactTemplateId: string | null;
  artifactTemplateVersion: string | null;
  artifactTemplateChecksumSha256: string | null;
  artifactMappingFingerprint: string | null;
  artifactDisclosureVersion: string | null;
  artifactCeremonyVersion: string | null;
  artifactSignatureRendererVersion: string | null;
  artifactSignatureAppearanceFingerprint: string | null;
  artifactApplicationDataSnapshotFingerprint: string | null;
  artifactSignerEvidenceFingerprint: string | null;
  artifactSignedPdfChecksumSha256: string | null;
  artifactCertificateChecksumSha256: string | null;
  artifactMetadataSnapshot: unknown;
  objectCount: number;
  signedPdfCount: number;
  certificateCount: number;
  signedPdfObjectId: string | null;
  signedPdfStorageProvider: string | null;
  signedPdfStorageKey: string | null;
  signedPdfMimeType: string | null;
  signedPdfSizeBytes: number | null;
  signedPdfChecksumSha256: string | null;
};

export type FiservCompletedCopyReadyArtifact = {
  scope: FiservCompletedCopyScope;
  artifactVersionId: string;
  signedPdfObjectId: string;
  storageKey: string;
  checksumSha256: string;
  sizeBytes: number;
};

export type FiservCompletedCopyArtifactState = {
  status: "preparing" | "ready" | "issue";
  completion: FiservSignedExecutionCompletionModel;
  readyArtifact: FiservCompletedCopyReadyArtifact | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asDate(value: Date | string) {
  return typeof value === "string" ? new Date(value) : value;
}

function formatSignedAt(completedAt: Date, timezone: string) {
  try {
    // Preserve rejection of invalid recorded zones before formatting mutable UI.
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(completedAt);
    return formatOperationalTimestamp(completedAt, {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
}

function immutableLineageMatches(row: LineageRow) {
  const evidence = row.evidenceSnapshot;
  const provenance = row.snapshotProvenance;
  const completedAt = asDate(row.completedAt);
  if (
    Number.isNaN(completedAt.getTime()) ||
    row.isSyntheticFixture ||
    !isRecord(evidence) ||
    evidence.source !== "production" ||
    !isRecord(evidence.fullStandard) ||
    !isRecord(evidence.fullStandard.snapshot) ||
    !isRecord(evidence.fullStandard.signer) ||
    !isRecord(provenance) ||
    provenance.source !== "full_standard_review" ||
    !isRecord(provenance.signingContract)
  ) {
    return false;
  }

  const fullStandard = evidence.fullStandard;
  return (
    typeof fullStandard.contractVersion === "string" &&
    fullStandard.contractVersion.length > 0 &&
    fullStandard.organizationId === row.organizationId &&
    fullStandard.applicationId === row.applicationId &&
    fullStandard.completionLinkId === row.completionLinkId &&
    fullStandard.publicSubmissionSessionId ===
      row.publicSubmissionSessionId &&
    fullStandard.primarySignerRecipientId === row.applicationRecipientId &&
    fullStandard.snapshot.id === row.snapshotId &&
    fullStandard.snapshot.revision === row.snapshotRevision &&
    fullStandard.snapshot.applicationSigningInputRevision ===
      row.snapshotRevision &&
    fullStandard.snapshot.signablePdfChecksumSha256 ===
      row.snapshotChecksumSha256 &&
    fullStandard.snapshot.signablePdfSizeBytes === row.snapshotSizeBytes &&
    fullStandard.snapshot.logicalFingerprint ===
      row.snapshotLogicalFingerprint &&
    fullStandard.snapshot.protectedMaterialFingerprint ===
      row.snapshotProtectedMaterialFingerprint &&
    typeof fullStandard.businessName === "string" &&
    fullStandard.businessName.trim().length > 0 &&
    row.ceremonySnapshotId === row.snapshotId &&
    row.ceremonySnapshotRevision === row.snapshotRevision &&
    provenance.organizationId === row.organizationId &&
    provenance.applicationId === row.applicationId &&
    provenance.completionLinkId === row.completionLinkId &&
    provenance.publicSubmissionSessionId === row.publicSubmissionSessionId &&
    provenance.applicationSigningInputRevision === row.snapshotRevision &&
    provenance.packetSetupId === fullStandard.packetSetupId &&
    provenance.primarySignerRecipientId === row.applicationRecipientId &&
    provenance.signingContract.signatureRequired === true &&
    provenance.signingContract.signerIsOwner === true &&
    provenance.signingContract.configuredOwnerCount === 1 &&
    fingerprint(fullStandard.template) === fingerprint(provenance.template) &&
    fingerprint(fullStandard.mapping) === fingerprint(provenance.mapping) &&
    fingerprint(fullStandard.signedReview) ===
      fingerprint(provenance.signedReview) &&
    evidence.disclosureVersion === row.disclosureVersion &&
    evidence.ceremonyVersion === row.ceremonyVersion &&
    evidence.signingMode === "typed" &&
    evidence.signerAuthority === "owner" &&
    evidence.signerAuthorityOtherExplanation === null &&
    evidence.authorityAffirmed === true &&
    evidence.esignConsentAccepted === true &&
    evidence.timezone === row.timezone &&
    evidence.completedAt === completedAt.toISOString() &&
    evidence.signerTypedLegalName === row.signerTypedLegalName &&
    evidence.signerEmail === row.signerEmail &&
    evidence.signerTitle === row.signerTitle &&
    row.signerAuthority === "owner" &&
    row.signerAuthorityOtherExplanation === null &&
    fullStandard.signer.name === row.signerTypedLegalName &&
    fullStandard.signer.email === row.signerEmail &&
    fullStandard.signer.title === row.signerTitle &&
    fullStandard.signer.authority === "owner"
  );
}

function finalizedArtifactMatches(row: LineageRow, historical = false) {
  if (
    !row.artifactVersionId ||
    !(historical ? ["finalized", "voided", "superseded"].includes(row.artifactStatus ?? "") : row.artifactStatus === "finalized") ||
    !(historical ? ["finalized", "voided", "superseded"].includes(row.ceremonyStatus) : row.ceremonyStatus === "finalized") ||
    !row.artifactFinalizedAt ||
    row.artifactOrganizationId !== row.organizationId ||
    row.artifactApplicationId !== row.applicationId ||
    row.artifactCeremonyId !== row.ceremonyId ||
    row.objectCount !== 2 ||
    row.signedPdfCount !== 1 ||
    row.certificateCount !== 1 ||
    !row.signedPdfObjectId ||
    row.signedPdfStorageProvider !== "vercel_blob" ||
    !row.signedPdfStorageKey ||
    row.signedPdfMimeType !== "application/pdf" ||
    !row.signedPdfSizeBytes ||
    row.signedPdfSizeBytes <= 0 ||
    !row.signedPdfChecksumSha256 ||
    row.signedPdfChecksumSha256 !== row.artifactSignedPdfChecksumSha256 ||
    !row.artifactCertificateChecksumSha256 ||
    !isRecord(row.artifactMetadataSnapshot)
  ) {
    return false;
  }

  const metadata = row.artifactMetadataSnapshot;
  const provenance = row.snapshotProvenance;
  const evidence = row.evidenceSnapshot;
  if (
    !isRecord(metadata.template) ||
    !isRecord(metadata.mapping) ||
    !isRecord(evidence) ||
    !isRecord(evidence.fullStandard)
  ) {
    return false;
  }

  if (
    row.artifactSignerEvidenceFingerprint !== row.evidenceFingerprint ||
    metadata.signerEvidenceFingerprint !== row.evidenceFingerprint ||
    metadata.applicationDataSnapshotFingerprint !==
      row.artifactApplicationDataSnapshotFingerprint ||
    metadata.signatureAppearanceFingerprint !==
      row.artifactSignatureAppearanceFingerprint ||
    metadata.ceremonyVersion !== row.ceremonyVersion ||
    metadata.disclosureVersion !== row.disclosureVersion ||
    metadata.signatureRendererVersion !==
      row.artifactSignatureRendererVersion ||
    row.artifactCeremonyVersion !== row.ceremonyVersion ||
    row.artifactDisclosureVersion !== row.disclosureVersion ||
    row.artifactTemplateId !== provenance.template.id ||
    row.artifactTemplateVersion !== provenance.template.version ||
    row.artifactTemplateChecksumSha256 !== provenance.template.checksumSha256 ||
    metadata.template.id !== row.artifactTemplateId ||
    metadata.template.version !== row.artifactTemplateVersion ||
    metadata.template.checksumSha256 !== row.artifactTemplateChecksumSha256 ||
    metadata.mapping.fingerprint !== row.artifactMappingFingerprint
  ) {
    return false;
  }

  if (
    typeof metadata.acceptedExecutionContractVersion === "string" &&
    metadata.acceptedExecutionContractVersion !==
      evidence.fullStandard.contractVersion
  ) {
    return false;
  }

  if (
    (typeof metadata.mapping.id === "string" &&
      metadata.mapping.id !== provenance.mapping.id) ||
    (typeof metadata.mapping.version === "string" &&
      metadata.mapping.version !== provenance.mapping.version) ||
    (typeof metadata.mapping.checksumSha256 === "string" &&
      metadata.mapping.checksumSha256 !== provenance.mapping.checksumSha256)
  ) {
    return false;
  }

  if (metadata.sourceSnapshot !== undefined) {
    if (!isRecord(metadata.sourceSnapshot)) return false;
    if (
      metadata.sourceSnapshot.id !== row.snapshotId ||
      metadata.sourceSnapshot.revision !== row.snapshotRevision ||
      metadata.sourceSnapshot.logicalFingerprint !==
        row.snapshotLogicalFingerprint ||
      metadata.sourceSnapshot.protectedMaterialFingerprint !==
        row.snapshotProtectedMaterialFingerprint ||
      metadata.sourceSnapshot.signablePdfChecksumSha256 !==
        row.snapshotChecksumSha256 ||
      metadata.sourceSnapshot.signablePdfSizeBytes !== row.snapshotSizeBytes
    ) {
      return false;
    }
  }

  return true;
}

async function readLineageRows({
  scope,
  database,
  partnerVersion,
}: {
  scope: FiservCompletedCopyScope;
  database: CompletedCopyDb;
  partnerVersion?: string | null;
}) {
  const result = await database.execute(sql`
    select
      ceremony.id as "ceremonyId",
      ceremony.organization_id as "organizationId",
      ceremony.application_id as "applicationId",
      ceremony.individual_packet_completion_link_id as "completionLinkId",
      ceremony.public_submission_session_id as "publicSubmissionSessionId",
      ceremony.application_recipient_id as "applicationRecipientId",
      ceremony.status::text as "ceremonyStatus",
      ceremony.signer_typed_legal_name as "signerTypedLegalName",
      ceremony.signer_email as "signerEmail",
      ceremony.signer_title as "signerTitle",
      ceremony.signer_authority::text as "signerAuthority",
      ceremony.signer_authority_other_explanation as "signerAuthorityOtherExplanation",
      ceremony.completed_at as "completedAt",
      ceremony.timezone as timezone,
      ceremony.disclosure_version as "disclosureVersion",
      ceremony.ceremony_version as "ceremonyVersion",
      ceremony.evidence_fingerprint as "evidenceFingerprint",
      ceremony.evidence_snapshot as "evidenceSnapshot",
      ceremony.is_synthetic_fixture as "isSyntheticFixture",
      ceremony.signing_input_snapshot_id as "ceremonySnapshotId",
      ceremony.signing_input_snapshot_revision as "ceremonySnapshotRevision",
      snapshot.id as "snapshotId",
      snapshot.revision as "snapshotRevision",
      snapshot.provenance as "snapshotProvenance",
      snapshot.logical_fingerprint as "snapshotLogicalFingerprint",
      snapshot.protected_material_fingerprint as "snapshotProtectedMaterialFingerprint",
      snapshot.signable_pdf_checksum_sha256 as "snapshotChecksumSha256",
      snapshot.signable_pdf_size_bytes as "snapshotSizeBytes",
      version.id as "artifactVersionId",
      version.organization_id as "artifactOrganizationId",
      version.application_id as "artifactApplicationId",
      version.signing_ceremony_id as "artifactCeremonyId",
      version.status::text as "artifactStatus",
      version.finalized_at as "artifactFinalizedAt",
      (
        select candidate.status::text
        from application_final_artifact_versions as candidate
        where candidate.organization_id = ceremony.organization_id
          and candidate.application_id = ceremony.application_id
          and candidate.signing_ceremony_id = ceremony.id
        order by candidate.artifact_version desc
        limit 1
      ) as "latestCeremonyArtifactStatus",
      version.template_id as "artifactTemplateId",
      version.template_version as "artifactTemplateVersion",
      version.template_checksum_sha256 as "artifactTemplateChecksumSha256",
      version.mapping_fingerprint as "artifactMappingFingerprint",
      version.disclosure_version as "artifactDisclosureVersion",
      version.ceremony_version as "artifactCeremonyVersion",
      version.signature_renderer_version as "artifactSignatureRendererVersion",
      version.signature_appearance_fingerprint as "artifactSignatureAppearanceFingerprint",
      version.application_data_snapshot_fingerprint as "artifactApplicationDataSnapshotFingerprint",
      version.signer_evidence_fingerprint as "artifactSignerEvidenceFingerprint",
      version.signed_pdf_checksum_sha256 as "artifactSignedPdfChecksumSha256",
      version.certificate_checksum_sha256 as "artifactCertificateChecksumSha256",
      version.metadata_snapshot as "artifactMetadataSnapshot",
      coalesce(objects."objectCount", 0)::integer as "objectCount",
      coalesce(objects."signedPdfCount", 0)::integer as "signedPdfCount",
      coalesce(objects."certificateCount", 0)::integer as "certificateCount",
      signed_pdf.id as "signedPdfObjectId",
      signed_pdf.storage_provider as "signedPdfStorageProvider",
      signed_pdf.storage_key as "signedPdfStorageKey",
      signed_pdf.mime_type as "signedPdfMimeType",
      signed_pdf.size_bytes as "signedPdfSizeBytes",
      signed_pdf.checksum_sha256 as "signedPdfChecksumSha256"
    from application_signing_ceremonies as ceremony
    inner join application_signing_input_snapshots as snapshot
      on snapshot.id = ceremony.signing_input_snapshot_id
     and snapshot.revision = ceremony.signing_input_snapshot_revision
     and snapshot.application_id = ceremony.application_id
     and snapshot.organization_id = ceremony.organization_id
    left join application_final_artifact_versions as version
      on version.application_id = ceremony.application_id
     and version.organization_id = ceremony.organization_id
     and version.signing_ceremony_id = ceremony.id
     and ${partnerVersion === undefined ? sql`version.status = 'finalized'` : partnerVersion !== null ? sql`version.id = ${partnerVersion}` : sql`version.id = (select candidate.id from application_final_artifact_versions candidate where candidate.application_id = ceremony.application_id and candidate.organization_id = ceremony.organization_id and candidate.signing_ceremony_id = ceremony.id order by candidate.artifact_version desc limit 1)`}
    left join lateral (
      select
        count(*)::integer as "objectCount",
        count(*) filter (
          where object.kind = 'signed_pdf'
            and object.status = 'stored'
            and object.checksum_sha256 = version.signed_pdf_checksum_sha256
        )::integer as "signedPdfCount",
        count(*) filter (
          where object.kind = 'esignature_certificate'
            and object.status = 'stored'
            and object.checksum_sha256 = version.certificate_checksum_sha256
        )::integer as "certificateCount"
      from application_final_artifact_objects as object
      where object.artifact_version_id = version.id
        and object.application_id = version.application_id
        and object.organization_id = version.organization_id
    ) as objects on true
    left join application_final_artifact_objects as signed_pdf
      on signed_pdf.artifact_version_id = version.id
     and signed_pdf.application_id = version.application_id
     and signed_pdf.organization_id = version.organization_id
     and signed_pdf.kind = 'signed_pdf'
     and signed_pdf.status = 'stored'
    where ceremony.id = ${scope.ceremonyId}
      and ceremony.organization_id = ${scope.organizationId}
      and ceremony.application_id = ${scope.applicationId}
      and ceremony.individual_packet_completion_link_id = ${scope.completionLinkId}
      and ceremony.public_submission_session_id = ${scope.publicSubmissionSessionId}
      and ceremony.is_synthetic_fixture is false
    limit 2
  `);

  return result.rows as LineageRow[];
}

export async function getFiservCompletedCopyArtifactState({
  scope,
  database = getDb(),
}: {
  scope: FiservCompletedCopyScope;
  database?: CompletedCopyDb;
}): Promise<FiservCompletedCopyArtifactState | null> {
  const rows = await readLineageRows({ scope, database });
  if (rows.length !== 1) return null;
  const row = rows[0];
  if (!immutableLineageMatches(row)) return null;

  const completedAt = asDate(row.completedAt);
  const signedAt = Number.isNaN(completedAt.getTime())
    ? null
    : formatSignedAt(completedAt, row.timezone);
  const evidence = row.evidenceSnapshot;
  if (!signedAt || !isRecord(evidence) || !isRecord(evidence.fullStandard)) {
    return null;
  }

  const completion = {
    businessName: String(evidence.fullStandard.businessName),
    applicationReference:
      typeof evidence.fullStandard.applicationReference === "string"
        ? evidence.fullStandard.applicationReference
        : null,
    signedBy: `${row.signerTypedLegalName} · ${row.signerTitle}`,
    signedAt,
  } satisfies FiservSignedExecutionCompletionModel;

  if (row.artifactVersionId) {
    if (!finalizedArtifactMatches(row)) {
      return { status: "issue", completion, readyArtifact: null };
    }

    return {
      status: "ready",
      completion,
      readyArtifact: {
        scope,
        artifactVersionId: row.artifactVersionId,
        signedPdfObjectId: row.signedPdfObjectId!,
        storageKey: row.signedPdfStorageKey!,
        checksumSha256: row.signedPdfChecksumSha256!,
        sizeBytes: row.signedPdfSizeBytes!,
      },
    };
  }

  const failed =
    row.ceremonyStatus === "finalization_failed" ||
    row.latestCeremonyArtifactStatus === "finalization_failed";
  const inconsistentTerminal =
    row.ceremonyStatus === "finalized" ||
    row.ceremonyStatus === "voided" ||
    row.ceremonyStatus === "superseded";

  return {
    status: failed || inconsistentTerminal ? "issue" : "preparing",
    completion,
    readyArtifact: null,
  };
}

export async function readVerifiedFiservCompletedCopy({
  readyArtifact,
  readVerified = readVerifiedFiservFinalArtifactObject,
}: {
  readyArtifact: FiservCompletedCopyReadyArtifact;
  readVerified?: typeof readVerifiedFiservFinalArtifactObject;
}) {
  const verified = await readVerified({
    storageKey: readyArtifact.storageKey,
    checksumSha256: readyArtifact.checksumSha256,
    sizeBytes: readyArtifact.sizeBytes,
  });

  return verified ? { bytes: verified.bytes } : null;
}


/** Server-only immutable evidence resolver for independently authorized partner retrieval.
 * No merchant-cookie, current-answer, internal Reveal or finalization mutation authority. */
export async function getPartnerSignedArtifactEvidence({ scope, database, versionId = null }: {
  scope: FiservCompletedCopyScope; database: CompletedCopyDb; versionId?: string | null;
}) {
  const rows = await readLineageRows({ scope, database, partnerVersion: versionId });
  if (rows.length !== 1 || !immutableLineageMatches(rows[0])) return null;
  const row = rows[0];
  if (!["signed_pending_finalization", "finalization_failed", "finalized", "voided", "superseded"].includes(row.ceremonyStatus)) return null;
  const disposition = row.ceremonyStatus === "voided" || row.ceremonyStatus === "superseded" ? row.ceremonyStatus : null;
  const complete = finalizedArtifactMatches(row, true);
  const state = disposition ?? (complete ? "finalized" :
    row.ceremonyStatus === "finalized" || ["finalized", "voided", "superseded"].includes(row.artifactStatus ?? "") ? "unavailable" :
    row.ceremonyStatus === "finalization_failed" || row.artifactStatus === "finalization_failed" ? "finalization_failed" : "finalizing");
  return { acceptedAt: asDate(row.completedAt).toISOString(), disposition, state,
    versionId: row.artifactVersionId, complete,
    checksums: complete ? { signed_pdf: row.artifactSignedPdfChecksumSha256!, esignature_certificate: row.artifactCertificateChecksumSha256! } : null };
}
