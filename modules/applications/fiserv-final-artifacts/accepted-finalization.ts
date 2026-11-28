import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import type {
  ApplicationSigningCeremonyEvidenceSnapshot,
  ApplicationSigningInputSnapshotProvenance,
  PublicSubmissionSensitiveEncryptedPayload,
} from "@/db/schema";
import { readVerifiedSignableFiservSnapshotPdf } from "@/modules/applications/fiserv-signing-input-snapshots/storage";
import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";
import { decryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";
import { getAcceptedFiservSignedExecutionState } from "@/modules/online-forms/fiserv-signed-execution";
import { FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION } from "@/modules/online-forms/fiserv-signed-execution-contract";

import { fingerprint } from "./crypto";
import type { CompletedSigningEvidence } from "./types";

const REQUIRED_PROTECTED_KEYS = [
  "owner_0_date_of_birth",
  "owner_0_ssn",
  "bank_name",
  "bank_account_type",
  "bank_routing_number",
  "bank_account_number",
] as const;

type ProtectedKey = (typeof REQUIRED_PROTECTED_KEYS)[number];
type FinalizationDb = Pick<ReturnType<typeof getDb>, "execute">;

type CandidateRow = {
  ceremonyId: string;
  completionLinkId: string;
  publicSubmissionSessionId: string;
};

type ProtectedRow = {
  valueKey: ProtectedKey;
  encryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
};

type AuthorityRow = {
  ceremonyId: string;
  organizationId: string;
  applicationId: string;
  applicationRecipientId: string;
  publicSubmissionSessionId: string;
  completionLinkId: string;
  ceremonyStatus: string;
  signerTypedLegalName: string;
  confirmedInitials: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: CompletedSigningEvidence["signerAuthority"];
  signerAuthorityOtherExplanation: string | null;
  authorityAffirmedAt: Date | string;
  esignConsentAcceptedAt: Date | string;
  disclosureVersion: string;
  ceremonyVersion: string;
  completedAt: Date | string;
  timezone: string;
  evidenceFingerprint: string;
  evidenceSnapshot: ApplicationSigningCeremonyEvidenceSnapshot;
  snapshotId: string;
  snapshotRevision: number;
  snapshotStatus: string;
  ordinaryValues: Record<string, string | number | boolean | null>;
  provenance: ApplicationSigningInputSnapshotProvenance;
  logicalFingerprint: string;
  protectedMaterialFingerprint: string;
  signablePdfStorageKey: string;
  signablePdfChecksumSha256: string;
  signablePdfSizeBytes: number;
  activatedAt: Date | string;
  protectedRows: ProtectedRow[];
};

export type AcceptedFiservFinalizationAuthority = {
  target: FullStandardPublicApplicationEligibilityTarget;
  evidence: CompletedSigningEvidence;
  acceptedExecutionContractVersion: typeof FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION;
  snapshot: {
    id: string;
    revision: number;
    status: "active";
    ordinaryValues: Record<string, string | number | boolean | null>;
    provenance: ApplicationSigningInputSnapshotProvenance;
    logicalFingerprint: string;
    protectedMaterialFingerprint: string;
    signablePdfStorageKey: string;
    signablePdfChecksumSha256: string;
    signablePdfSizeBytes: number;
    activatedAt: Date;
  };
  protectedValues: Readonly<Record<ProtectedKey, string>>;
  valuesByCanonicalKey: Record<string, string | number | boolean | null>;
  authorityFingerprint: string;
};

export type AcceptedFiservFinalizationInputs =
  AcceptedFiservFinalizationAuthority & {
    sourcePdfBytes: Buffer;
  };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function isProductionEvidence(
  value: unknown,
): value is ApplicationSigningCeremonyEvidenceSnapshot & {
  source: "production";
} {
  return (
    isRecord(value) &&
    value.source === "production" &&
    isRecord(value.fullStandard) &&
    value.fullStandard.contractVersion ===
      FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION
  );
}

async function resolveCandidate({
  organizationId,
  applicationId,
  database,
}: {
  organizationId: string;
  applicationId: string;
  database: FinalizationDb;
}) {
  const result = await database.execute<CandidateRow>(sql`
    select
      ceremony.id as "ceremonyId",
      ceremony.individual_packet_completion_link_id as "completionLinkId",
      ceremony.public_submission_session_id as "publicSubmissionSessionId"
    from application_signing_ceremonies as ceremony
    where ceremony.organization_id = ${organizationId}
      and ceremony.application_id = ${applicationId}
      and ceremony.is_synthetic_fixture is false
      and ceremony.signing_input_snapshot_id is not null
      and ceremony.signing_input_snapshot_revision is not null
      and ceremony.individual_packet_completion_link_id is not null
      and ceremony.public_submission_session_id is not null
      and ceremony.status in (
        'signed_pending_finalization',
        'finalization_failed',
        'finalized'
      )
    order by ceremony.completed_at desc, ceremony.created_at desc
    limit 2
  `);

  return result.rows.length === 1 ? result.rows[0] : null;
}

async function resolveAuthority({
  organizationId,
  applicationId,
  database,
}: {
  organizationId: string;
  applicationId: string;
  database: FinalizationDb;
}): Promise<AcceptedFiservFinalizationAuthority | null> {
  const candidate = await resolveCandidate({
    organizationId,
    applicationId,
    database,
  });
  if (!candidate) return null;

  const target: FullStandardPublicApplicationEligibilityTarget = {
    organizationId,
    applicationId,
    completionLinkId: candidate.completionLinkId,
    publicSubmissionSessionId: candidate.publicSubmissionSessionId,
  };
  const accepted = await getAcceptedFiservSignedExecutionState({
    target,
    database,
  });
  if (!accepted || accepted.ceremonyId !== candidate.ceremonyId) return null;

  const result = await database.execute<AuthorityRow>(sql`
    select
      ceremony.id as "ceremonyId",
      ceremony.organization_id as "organizationId",
      ceremony.application_id as "applicationId",
      ceremony.application_recipient_id as "applicationRecipientId",
      ceremony.public_submission_session_id as "publicSubmissionSessionId",
      ceremony.individual_packet_completion_link_id as "completionLinkId",
      ceremony.status::text as "ceremonyStatus",
      ceremony.signer_typed_legal_name as "signerTypedLegalName",
      ceremony.confirmed_initials as "confirmedInitials",
      ceremony.signer_email as "signerEmail",
      ceremony.signer_title as "signerTitle",
      ceremony.signer_authority::text as "signerAuthority",
      ceremony.signer_authority_other_explanation as "signerAuthorityOtherExplanation",
      ceremony.authority_affirmed_at as "authorityAffirmedAt",
      ceremony.esign_consent_accepted_at as "esignConsentAcceptedAt",
      ceremony.disclosure_version as "disclosureVersion",
      ceremony.ceremony_version as "ceremonyVersion",
      ceremony.completed_at as "completedAt",
      ceremony.timezone as "timezone",
      ceremony.evidence_fingerprint as "evidenceFingerprint",
      ceremony.evidence_snapshot as "evidenceSnapshot",
      snapshot.id as "snapshotId",
      snapshot.revision as "snapshotRevision",
      snapshot.status::text as "snapshotStatus",
      snapshot.ordinary_values as "ordinaryValues",
      snapshot.provenance as "provenance",
      snapshot.logical_fingerprint as "logicalFingerprint",
      snapshot.protected_material_fingerprint as "protectedMaterialFingerprint",
      snapshot.signable_pdf_storage_key as "signablePdfStorageKey",
      snapshot.signable_pdf_checksum_sha256 as "signablePdfChecksumSha256",
      snapshot.signable_pdf_size_bytes as "signablePdfSizeBytes",
      snapshot.activated_at as "activatedAt",
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'valueKey', protected.value_key,
          'encryptedPayload', protected.encrypted_payload
        ) order by protected.value_key)
        from application_signing_input_snapshot_protected_values as protected
        where protected.snapshot_id = snapshot.id
          and protected.application_id = snapshot.application_id
          and protected.organization_id = snapshot.organization_id
      ), '[]'::jsonb) as "protectedRows"
    from application_signing_ceremonies as ceremony
    inner join application_signing_input_snapshots as snapshot
      on snapshot.id = ceremony.signing_input_snapshot_id
     and snapshot.revision = ceremony.signing_input_snapshot_revision
     and snapshot.application_id = ceremony.application_id
     and snapshot.organization_id = ceremony.organization_id
    inner join applications as application
      on application.id = ceremony.application_id
     and application.organization_id = ceremony.organization_id
    where ceremony.id = ${accepted.ceremonyId}
      and ceremony.organization_id = ${organizationId}
      and ceremony.application_id = ${applicationId}
      and ceremony.evidence_fingerprint = ${accepted.evidenceFingerprint}
      and ceremony.is_synthetic_fixture is false
      and ceremony.status in (
        'signed_pending_finalization',
        'finalization_failed',
        'finalized'
      )
      and snapshot.id = ${accepted.snapshotId}
      and snapshot.revision = ${accepted.snapshotRevision}
      and snapshot.status = 'active'
      and application.archived_at is null
      and application.signing_input_revision = snapshot.revision
    limit 1
  `);
  const row = result.rows[0];
  if (
    !row ||
    row.snapshotStatus !== "active" ||
    !isProductionEvidence(row.evidenceSnapshot) ||
    !isRecord(row.ordinaryValues) ||
    !isRecord(row.provenance) ||
    !Array.isArray(row.protectedRows) ||
    row.protectedRows.length !== REQUIRED_PROTECTED_KEYS.length ||
    !row.signablePdfStorageKey ||
    !row.signablePdfChecksumSha256 ||
    row.signablePdfSizeBytes <= 0 ||
    !row.logicalFingerprint ||
    !row.protectedMaterialFingerprint ||
    fingerprint({
      ordinaryValues: row.ordinaryValues,
      provenance: row.provenance,
    }) !== row.logicalFingerprint
  ) {
    return null;
  }

  const protectedValues = {} as Record<ProtectedKey, string>;
  try {
    for (const protectedRow of row.protectedRows) {
      if (
        !REQUIRED_PROTECTED_KEYS.includes(protectedRow.valueKey) ||
        protectedValues[protectedRow.valueKey] !== undefined
      ) {
        return null;
      }
      const decrypted = decryptSensitiveJsonPayload<{ value: string }>(
        protectedRow.encryptedPayload,
      );
      if (!decrypted?.value) return null;
      protectedValues[protectedRow.valueKey] = decrypted.value;
    }
  } catch {
    return null;
  }
  if (REQUIRED_PROTECTED_KEYS.some((key) => !protectedValues[key])) return null;
  if (
    fingerprint(
      REQUIRED_PROTECTED_KEYS.map((valueKey) => ({
        valueKey,
        value: protectedValues[valueKey],
      })),
    ) !== row.protectedMaterialFingerprint
  ) {
    return null;
  }

  const completedAt = asDate(row.completedAt);
  const activatedAt = asDate(row.activatedAt);
  if (
    Number.isNaN(completedAt.getTime()) ||
    Number.isNaN(activatedAt.getTime())
  ) {
    return null;
  }

  const evidence: CompletedSigningEvidence = {
    signatureAppearanceVersion: row.evidenceSnapshot.signatureAppearanceVersion,
    id: row.ceremonyId,
    organizationId: row.organizationId,
    applicationId: row.applicationId,
    signerTypedLegalName: row.signerTypedLegalName,
    confirmedInitials: row.confirmedInitials,
    signerEmail: row.signerEmail,
    signerTitle: row.signerTitle,
    signerAuthority: row.signerAuthority,
    signerAuthorityOtherExplanation: row.signerAuthorityOtherExplanation,
    authorityAffirmedAt: asDate(row.authorityAffirmedAt),
    esignConsentAcceptedAt: asDate(row.esignConsentAcceptedAt),
    disclosureVersion: row.disclosureVersion,
    ceremonyVersion: row.ceremonyVersion,
    completedAt,
    timezone: row.timezone,
    evidenceFingerprint: row.evidenceFingerprint,
    isSyntheticFixture: false,
  };
  const snapshot = {
    id: row.snapshotId,
    revision: row.snapshotRevision,
    status: "active" as const,
    ordinaryValues: row.ordinaryValues,
    provenance: row.provenance,
    logicalFingerprint: row.logicalFingerprint,
    protectedMaterialFingerprint: row.protectedMaterialFingerprint,
    signablePdfStorageKey: row.signablePdfStorageKey,
    signablePdfChecksumSha256: row.signablePdfChecksumSha256,
    signablePdfSizeBytes: row.signablePdfSizeBytes,
    activatedAt,
  };
  const authorityFingerprint = fingerprint({
    target,
    evidenceSnapshot: row.evidenceSnapshot,
    evidenceFingerprint: row.evidenceFingerprint,
    snapshot,
  });

  return {
    target,
    evidence,
    acceptedExecutionContractVersion:
      FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
    snapshot,
    protectedValues,
    valuesByCanonicalKey: {
      ...row.ordinaryValues,
      "owner[].dateOfBirth": protectedValues.owner_0_date_of_birth,
      "owner[].ssn": protectedValues.owner_0_ssn,
      "bank.name": protectedValues.bank_name,
      "bank.accountType": protectedValues.bank_account_type,
      "bank.routingNumber": protectedValues.bank_routing_number,
      "bank.accountNumber": protectedValues.bank_account_number,
    },
    authorityFingerprint,
  };
}

export async function resolveAcceptedFiservFinalizationAuthority({
  organizationId,
  applicationId,
  database = getDb(),
}: {
  organizationId: string;
  applicationId: string;
  database?: FinalizationDb;
}) {
  return resolveAuthority({ organizationId, applicationId, database });
}

export async function resolveAcceptedFiservFinalizationInputs({
  authority,
  database = getDb(),
  readSourcePdf = readVerifiedSignableFiservSnapshotPdf,
}: {
  authority: AcceptedFiservFinalizationAuthority;
  database?: FinalizationDb;
  readSourcePdf?: typeof readVerifiedSignableFiservSnapshotPdf;
}): Promise<AcceptedFiservFinalizationInputs | null> {
  const sourcePdfBytes = await readSourcePdf({
    storageKey: authority.snapshot.signablePdfStorageKey,
    checksumSha256: authority.snapshot.signablePdfChecksumSha256,
    sizeBytes: authority.snapshot.signablePdfSizeBytes,
  });
  if (!sourcePdfBytes) return null;

  const revalidated = await resolveAuthority({
    organizationId: authority.target.organizationId,
    applicationId: authority.target.applicationId,
    database,
  });
  if (
    !revalidated ||
    revalidated.authorityFingerprint !== authority.authorityFingerprint
  ) {
    return null;
  }

  return { ...revalidated, sourcePdfBytes };
}
