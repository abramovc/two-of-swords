import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { selectFiservSignatureAppearance } from "@/modules/applications/fiserv-final-artifacts/signature-preflight";
import { isSupportedSignatureAppearance } from "@/modules/applications/fiserv-final-artifacts/appearance-profile";
import { executeFullStandardAnswerWrite } from "./full-standard-current-answer-write";
import { acquiredSignatureSql, priorAcquiredSubmissionSql, signedSourceSql } from "@/modules/applications/signature-acquisition-contract";
import "server-only";

import { formatOperationalTimestamp } from "@/lib/datetime";

import { sql } from "drizzle-orm";
import type { NeonDatabase } from "drizzle-orm/neon-serverless";

import { getDb } from "@/db/client";
import type {
  ApplicationSigningInputSnapshotProvenance,
  ApplicationSigningCeremonyEvidenceSnapshot,
  FullStandardSigningCeremonyEvidence,
} from "@/db/schema";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import type { FiservSigningInputExecutionSnapshot } from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import {
  getFullStandardSignedReviewFreezeEligibilityCtes,
  type FullStandardPublicApplicationEligibilityTarget,
} from "@/modules/online-forms/full-standard-public-application-eligibility";

import {
  FISERV_FULL_STANDARD_CEREMONY_VERSION,
  FISERV_FULL_STANDARD_DISCLOSURE_VERSION,
  FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
  FISERV_FULL_STANDARD_SIGNING_ACKNOWLEDGMENT,
  FISERV_FULL_STANDARD_SIGNING_TIMEZONE,
  FISERV_SIGNER_INITIALS_REQUIRED_MESSAGE,
  FISERV_SIGNER_NAME_MISMATCH_MESSAGE,
  FISERV_SIGNER_NAME_REQUIRED_MESSAGE,
  deriveFiservSignerInitials,
  isValidFiservSignerInitials,
  normalizeFiservSignerInitials,
  normalizeFiservSignerName,
} from "./fiserv-signed-execution-contract";
import { hasVerifiedFiservSignedReviewResources } from "./fiserv-signed-review-resources";
import { fiservPacketDocumentReadinessCtes } from "./fiserv-packet-documents";

export type FiservSignedExecutionReadModel = {
  signer: {
    name: string;
    email: string;
    title: string;
  };
  signingContext: string;
  businessName: string;
  acknowledgment: string;
  suggestedInitials: string;
  snapshot: {
    id: string;
    revision: number;
  };
};

export type FiservSignedExecutionCompletionModel = {
  businessName: string;
  applicationReference: string | null;
  signedBy: string;
  signedAt: string;
};

export type FiservSignedExecutionInput = {
  typedLegalName: string;
  confirmedInitials: string;
  acknowledgmentAccepted: boolean;
};

export type FiservSignedExecutionFieldErrors = {
  typedLegalName?: string;
  confirmedInitials?: string;
};

// Read-only result surface shared by Neon HTTP and an already locked transaction.
type FiservSignedExecutionDb = Pick<ReturnType<typeof getDb>, "execute"> |
  Pick<NeonDatabase<typeof import("@/db/schema")>, "execute">;

type AcceptedExecutionRow = {
  signatureAddedAt: Date | string | null;
  signatureAddedByUserId: string | null;
  applicationId: string;
  applicationReference: string | null;
  applicationSigningInputRevision: number;
  sessionStatus: string;
  submittedAt: Date | string;
  convertedApplicationId: string;
  ceremonyId: string;
  applicationRecipientId: string;
  ceremonyStatus: string;
  signerTypedLegalName: string;
  confirmedInitials: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: string;
  signerAuthorityOtherExplanation: string | null;
  authorityAffirmedAt: Date | string;
  esignConsentAcceptedAt: Date | string;
  disclosureVersion: string;
  ceremonyVersion: string;
  completedAt: Date | string;
  timezone: string;
  evidenceFingerprint: string;
  evidenceSnapshot: ApplicationSigningCeremonyEvidenceSnapshot;
  ceremonySnapshotId: string;
  ceremonySnapshotRevision: number;
  snapshotId: string;
  snapshotRevision: number;
  snapshotStatus: string;
  snapshotChecksumSha256: string;
  snapshotSizeBytes: number;
  snapshotStorageKey: string;
  snapshotActivatedAt: Date | string;
  snapshotLogicalFingerprint: string;
  snapshotProtectedMaterialFingerprint: string;
  snapshotProvenance: ApplicationSigningInputSnapshotProvenance;
  snapshotOrdinaryValues: Record<string, string | number | boolean | null>;
  protectedValueCount: number;
  packetSetupId: string;
};

type PersistedExecutionRow = {
  applicationId: string;
  ceremonyId: string;
  submittedAt: Date | string;
};

export class FiservSignedExecutionUnavailableError extends Error {
  constructor() {
    super("Fiserv signed execution is unavailable.");
    this.name = "FiservSignedExecutionUnavailableError";
  }
}

function requiredSnapshotString(
  snapshot: FiservSigningInputExecutionSnapshot,
  key: string,
) {
  const value = snapshot.ordinaryValues[key];

  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizedDisplayValue(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function asDate(value: Date | string) {
  return typeof value === "string" ? new Date(value) : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAcceptedEvidenceSnapshot(
  value: unknown,
): value is ApplicationSigningCeremonyEvidenceSnapshot & {
  source: "production";
  fullStandard: FullStandardSigningCeremonyEvidence;
} {
  if (!isRecord(value) || value.source !== "production") return false;
  const fullStandard = value.fullStandard;

  return (
    isRecord(fullStandard) &&
    fullStandard.contractVersion ===
      FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION &&
    isRecord(fullStandard.snapshot) &&
    isRecord(fullStandard.signer)
  );
}

function formatSignedAt(completedAt: Date, timezone: string) {
  // Retain recorded-zone/date validation; only the mutable UI label uses Phoenix.
  new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(completedAt);
  return formatOperationalTimestamp(completedAt, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isDatabaseCode(error: unknown, expected: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: string; cause?: unknown };

  return (
    candidate.code === expected || isDatabaseCode(candidate.cause, expected)
  );
}

export function getFiservSignedExecutionReadModel(
  snapshot: FiservSigningInputExecutionSnapshot,
): FiservSignedExecutionReadModel | null {
  const firstName = requiredSnapshotString(snapshot, "owner[].firstName");
  const lastName = requiredSnapshotString(snapshot, "owner[].lastName");
  const email = requiredSnapshotString(snapshot, "owner[].email");
  const title = requiredSnapshotString(snapshot, "owner[].title");
  const businessName = requiredSnapshotString(snapshot, "business.legalName");

  if (!firstName || !lastName || !email || !title || !businessName) {
    return null;
  }

  const signerName = `${firstName} ${lastName}`;

  return {
    signer: { name: signerName, email, title },
    signingContext: `Full Standard Application · ${businessName}`,
    businessName,
    acknowledgment: FISERV_FULL_STANDARD_SIGNING_ACKNOWLEDGMENT,
    suggestedInitials: deriveFiservSignerInitials(signerName),
    snapshot: { id: snapshot.id, revision: snapshot.revision },
  };
}

export function validateFiservSignedExecutionInput({
  input,
  signerName,
}: {
  input: FiservSignedExecutionInput;
  signerName: string;
}) {
  const fieldErrors: FiservSignedExecutionFieldErrors = {};
  const typedLegalName = normalizedDisplayValue(input.typedLegalName);
  const confirmedInitials = normalizeFiservSignerInitials(
    input.confirmedInitials,
  );

  if (!typedLegalName) {
    fieldErrors.typedLegalName = FISERV_SIGNER_NAME_REQUIRED_MESSAGE;
  } else if (
    normalizeFiservSignerName(typedLegalName) !==
    normalizeFiservSignerName(signerName)
  ) {
    fieldErrors.typedLegalName = FISERV_SIGNER_NAME_MISMATCH_MESSAGE;
  }

  if (!isValidFiservSignerInitials(confirmedInitials)) {
    fieldErrors.confirmedInitials = FISERV_SIGNER_INITIALS_REQUIRED_MESSAGE;
  }

  return {
    ok:
      Object.keys(fieldErrors).length === 0 &&
      input.acknowledgmentAccepted === true,
    fieldErrors,
    typedLegalName,
    confirmedInitials,
  };
}

function hasValidExecutionSubmissionTime(row: AcceptedExecutionRow, completedAt: Date) {
  const acquisition = row.snapshotProvenance.signatureAcquisition;
  if (!acquisition) return row.signatureAddedAt === null && asDate(row.submittedAt).getTime() === completedAt.getTime();
  if (!row.signatureAddedAt || acquisition.addedAt !== asDate(row.signatureAddedAt).toISOString()
    || acquisition.addedByUserId !== row.signatureAddedByUserId) return false;
  return acquisition.priorSubmissionAt === null
    ? asDate(row.submittedAt).getTime() === completedAt.getTime()
    : acquisition.priorSubmissionAt === asDate(row.submittedAt).toISOString()
      && asDate(row.submittedAt).getTime() <= asDate(row.signatureAddedAt).getTime()
      && asDate(row.signatureAddedAt).getTime() <= completedAt.getTime();
}

export async function getAcceptedFiservSignedExecutionState({
  target,
  database = getDb(),
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  database?: FiservSignedExecutionDb;
}) {
  const result = await database.execute<AcceptedExecutionRow>(sql`
    select
      packet_setup.signature_added_at as "signatureAddedAt",
      packet_setup.signature_added_by_user_id as "signatureAddedByUserId",
      application.id as "applicationId",
      application.external_reference as "applicationReference",
      application.signing_input_revision as "applicationSigningInputRevision",
      public_session.status as "sessionStatus",
      public_session.submitted_at as "submittedAt",
      public_session.converted_application_id as "convertedApplicationId",
      ceremony.id as "ceremonyId",
      ceremony.application_recipient_id as "applicationRecipientId",
      ceremony.status as "ceremonyStatus",
      ceremony.signer_typed_legal_name as "signerTypedLegalName",
      ceremony.confirmed_initials as "confirmedInitials",
      ceremony.signer_email as "signerEmail",
      ceremony.signer_title as "signerTitle",
      ceremony.signer_authority as "signerAuthority",
      ceremony.signer_authority_other_explanation as "signerAuthorityOtherExplanation",
      ceremony.authority_affirmed_at as "authorityAffirmedAt",
      ceremony.esign_consent_accepted_at as "esignConsentAcceptedAt",
      ceremony.disclosure_version as "disclosureVersion",
      ceremony.ceremony_version as "ceremonyVersion",
      ceremony.completed_at as "completedAt",
      ceremony.timezone as "timezone",
      ceremony.evidence_fingerprint as "evidenceFingerprint",
      ceremony.evidence_snapshot as "evidenceSnapshot",
      ceremony.signing_input_snapshot_id as "ceremonySnapshotId",
      ceremony.signing_input_snapshot_revision as "ceremonySnapshotRevision",
      snapshot.id as "snapshotId",
      snapshot.revision as "snapshotRevision",
      snapshot.status::text as "snapshotStatus",
      snapshot.signable_pdf_checksum_sha256 as "snapshotChecksumSha256",
      snapshot.signable_pdf_size_bytes as "snapshotSizeBytes",
      snapshot.signable_pdf_storage_key as "snapshotStorageKey",
      snapshot.activated_at as "snapshotActivatedAt",
      snapshot.logical_fingerprint as "snapshotLogicalFingerprint",
      snapshot.protected_material_fingerprint as
        "snapshotProtectedMaterialFingerprint",
      snapshot.provenance as "snapshotProvenance",
      snapshot.ordinary_values as "snapshotOrdinaryValues",
      (
        select count(*)::integer
        from application_signing_input_snapshot_protected_values as protected
        where protected.snapshot_id = snapshot.id
          and protected.application_id = snapshot.application_id
          and protected.organization_id = snapshot.organization_id
      ) as "protectedValueCount",
      packet_setup.id as "packetSetupId"
    from application_signing_ceremonies as ceremony
    inner join applications as application
      on application.id = ceremony.application_id
     and application.organization_id = ceremony.organization_id
    inner join public_submission_sessions as public_session
      on public_session.id = ceremony.public_submission_session_id
     and public_session.organization_id = ceremony.organization_id
    inner join individual_packet_completion_links as completion_link
      on completion_link.id = ceremony.individual_packet_completion_link_id
     and completion_link.organization_id = ceremony.organization_id
     and completion_link.application_id = ceremony.application_id
    inner join application_signing_input_snapshots as snapshot
      on snapshot.id = ceremony.signing_input_snapshot_id
     and snapshot.revision = ceremony.signing_input_snapshot_revision
     and snapshot.application_id = ceremony.application_id
     and snapshot.organization_id = ceremony.organization_id
    inner join application_packet_setups as packet_setup
      on packet_setup.id::text = ceremony.evidence_snapshot -> 'fullStandard' ->> 'packetSetupId'
     and packet_setup.application_id = ceremony.application_id
     and packet_setup.organization_id = ceremony.organization_id
     and packet_setup.primary_signer_recipient_id = ceremony.application_recipient_id
    inner join application_recipients as recipient
      on recipient.id = ceremony.application_recipient_id
     and recipient.application_id = ceremony.application_id
     and recipient.organization_id = ceremony.organization_id
    where ceremony.organization_id = ${target.organizationId}
      and ceremony.application_id = ${target.applicationId}
      and ceremony.public_submission_session_id = ${target.publicSubmissionSessionId}
      and ceremony.individual_packet_completion_link_id = ${target.completionLinkId}
      and ceremony.is_synthetic_fixture is false
      and ceremony.status in (
        'signed_pending_finalization',
        'finalized',
        'finalization_failed'
      )
      and ceremony.signer_authority = 'owner'
      and ceremony.signer_authority_other_explanation is null
      and ceremony.disclosure_version = ${FISERV_FULL_STANDARD_DISCLOSURE_VERSION}
      and ceremony.ceremony_version = ${FISERV_FULL_STANDARD_CEREMONY_VERSION}
      and application.archived_at is null
      and application.processor_target = 'fiserv'
      and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
      and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
      and ${signedSourceSql()}
      and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
      and (completion_link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb or ${acquiredSignatureSql(sql`application`, sql`packet_setup`)})
      and public_session.source_type = 'individual_packet'
      and public_session.status = 'submitted'
      and public_session.submitted_at is not null
      and public_session.converted_application_id = application.id
      and packet_setup.packet_package = 'fiserv'
      and packet_setup.signature_required is true
      and (packet_setup.signature_added_at is null or ${acquiredSignatureSql(sql`application`, sql`packet_setup`)})
      and packet_setup.signer_is_owner is true
      and packet_setup.configured_owner_count = 1
    order by ceremony.completed_at desc, ceremony.created_at desc
    limit 2
  `);

  if (result.rows.length !== 1) return null;
  const row = result.rows[0];
  const evidence = row.evidenceSnapshot;

  if (
    !isAcceptedEvidenceSnapshot(evidence) ||
    !isSupportedSignatureAppearance(evidence.signatureAppearanceVersion) ||
    !isRecord(row.snapshotProvenance) ||
    !isRecord(row.snapshotProvenance.signingContract) ||
    !isRecord(row.snapshotProvenance.template) ||
    !isRecord(row.snapshotProvenance.mapping) ||
    !isRecord(row.snapshotProvenance.signedReview) ||
    !isRecord(row.snapshotOrdinaryValues)
  ) {
    return null;
  }
  const fullStandard = evidence.fullStandard;
  const completedAt = asDate(row.completedAt);
  const snapshotActivatedAt = row.snapshotActivatedAt
    ? asDate(row.snapshotActivatedAt)
    : null;
  const snapshotSignerName = [
    row.snapshotOrdinaryValues["owner[].firstName"],
    row.snapshotOrdinaryValues["owner[].lastName"],
  ]
    .filter(
      (value): value is string =>
        typeof value === "string" && Boolean(value.trim()),
    )
    .join(" ");
  const snapshotSignerEmail = row.snapshotOrdinaryValues["owner[].email"];
  const snapshotSignerTitle = row.snapshotOrdinaryValues["owner[].title"];
  const snapshotBusinessName = row.snapshotOrdinaryValues["business.legalName"];

  if (
    Number.isNaN(completedAt.getTime()) ||
    !snapshotActivatedAt ||
    Number.isNaN(snapshotActivatedAt.getTime()) ||
    fullStandard.organizationId !== target.organizationId ||
    fullStandard.applicationId !== target.applicationId ||
    fullStandard.completionLinkId !== target.completionLinkId ||
    fullStandard.publicSubmissionSessionId !==
      target.publicSubmissionSessionId ||
    fullStandard.packetSetupId !== row.packetSetupId ||
    fullStandard.primarySignerRecipientId !== row.applicationRecipientId ||
    fullStandard.applicationReference !== row.applicationReference ||
    row.ceremonySnapshotId !== row.snapshotId ||
    row.ceremonySnapshotRevision !== row.snapshotRevision ||
    fullStandard.snapshot.id !== row.snapshotId ||
    fullStandard.snapshot.revision !== row.snapshotRevision ||
    row.snapshotStatus !== "active" ||
    row.applicationSigningInputRevision !== row.snapshotRevision ||
    fullStandard.snapshot.applicationSigningInputRevision !==
      row.applicationSigningInputRevision ||
    fullStandard.snapshot.signablePdfChecksumSha256 !==
      row.snapshotChecksumSha256 ||
    fullStandard.snapshot.signablePdfSizeBytes !== row.snapshotSizeBytes ||
    !row.snapshotStorageKey ||
    row.protectedValueCount !== 6 ||
    row.snapshotProvenance.source !== "full_standard_review" ||
    row.snapshotProvenance.organizationId !== target.organizationId ||
    row.snapshotProvenance.applicationId !== target.applicationId ||
    row.snapshotProvenance.completionLinkId !== target.completionLinkId ||
    row.snapshotProvenance.publicSubmissionSessionId !==
      target.publicSubmissionSessionId ||
    row.snapshotProvenance.applicationSigningInputRevision !==
      row.snapshotRevision ||
    row.snapshotProvenance.packetSetupId !== row.packetSetupId ||
    row.snapshotProvenance.primarySignerRecipientId !==
      row.applicationRecipientId ||
    row.snapshotProvenance.signingContract.signatureRequired !== true ||
    row.snapshotProvenance.signingContract.signerIsOwner !== true ||
    row.snapshotProvenance.signingContract.configuredOwnerCount !== 1 ||
    fullStandard.snapshot.logicalFingerprint !==
      row.snapshotLogicalFingerprint ||
    fullStandard.snapshot.protectedMaterialFingerprint !==
      row.snapshotProtectedMaterialFingerprint ||
    fingerprint(fullStandard.template) !==
      fingerprint(row.snapshotProvenance.template) ||
    fingerprint(fullStandard.mapping) !==
      fingerprint(row.snapshotProvenance.mapping) ||
    fingerprint(fullStandard.signedReview) !==
      fingerprint(row.snapshotProvenance.signedReview) ||
    normalizeFiservSignerName(fullStandard.signer.name) !==
      normalizeFiservSignerName(row.signerTypedLegalName) ||
    normalizeFiservSignerName(fullStandard.signer.name) !==
      normalizeFiservSignerName(snapshotSignerName) ||
    typeof snapshotSignerEmail !== "string" ||
    fullStandard.signer.email !== snapshotSignerEmail.trim() ||
    typeof snapshotSignerTitle !== "string" ||
    fullStandard.signer.title !== snapshotSignerTitle.trim() ||
    typeof snapshotBusinessName !== "string" ||
    fullStandard.businessName !== snapshotBusinessName.trim() ||
    fullStandard.signer.email !== row.signerEmail ||
    fullStandard.signer.title !== row.signerTitle ||
    fullStandard.signer.authority !== "owner" ||
    evidence.signerTypedLegalName !== row.signerTypedLegalName ||
    evidence.confirmedInitials !== row.confirmedInitials ||
    !isValidFiservSignerInitials(row.confirmedInitials) ||
    normalizeFiservSignerInitials(row.confirmedInitials) !==
      row.confirmedInitials ||
    evidence.signerEmail !== row.signerEmail ||
    evidence.signerTitle !== row.signerTitle ||
    evidence.signingMode !== "typed" ||
    evidence.signerAuthority !== "owner" ||
    evidence.signerAuthorityOtherExplanation !== null ||
    evidence.authorityAffirmed !== true ||
    evidence.esignConsentAccepted !== true ||
    evidence.disclosureVersion !== row.disclosureVersion ||
    evidence.ceremonyVersion !== row.ceremonyVersion ||
    row.timezone !== FISERV_FULL_STANDARD_SIGNING_TIMEZONE ||
    evidence.timezone !== row.timezone ||
    evidence.completedAt !== completedAt.toISOString() ||
    !hasValidExecutionSubmissionTime(row, completedAt) ||
    asDate(row.authorityAffirmedAt).getTime() !== completedAt.getTime() ||
    asDate(row.esignConsentAcceptedAt).getTime() !== completedAt.getTime() ||
    row.evidenceFingerprint !==
      fingerprint({
        contractVersion: FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
        organizationId: target.organizationId,
        applicationId: target.applicationId,
        completionLinkId: target.completionLinkId,
        publicSubmissionSessionId: target.publicSubmissionSessionId,
        packetSetupId: fullStandard.packetSetupId,
        primarySignerRecipientId: fullStandard.primarySignerRecipientId,
        snapshot: {
          id: row.snapshotId,
          revision: row.snapshotRevision,
          checksumSha256: row.snapshotChecksumSha256,
        },
        disclosureVersion: row.disclosureVersion,
        ceremonyVersion: row.ceremonyVersion,
        signerTypedLegalName: row.signerTypedLegalName,
        confirmedInitials: row.confirmedInitials,
        signerAuthority: "owner",
        ...(evidence.signatureAppearanceVersion === undefined ? {} : {
          signatureAppearanceVersion: evidence.signatureAppearanceVersion,
        }),
      })
  ) {
    return null;
  }

  return {
    applicationId: row.applicationId,
    ceremonyId: row.ceremonyId,
    snapshotId: row.snapshotId,
    snapshotRevision: row.snapshotRevision,
    submittedAt: asDate(row.submittedAt),
    evidenceFingerprint: row.evidenceFingerprint,
    completion: {
      businessName: fullStandard.businessName,
      applicationReference: fullStandard.applicationReference,
      signedBy: `${row.signerTypedLegalName} · ${row.signerTitle}`,
      signedAt: formatSignedAt(completedAt, row.timezone),
    } satisfies FiservSignedExecutionCompletionModel,
  };
}

export async function persistFiservSignedExecution({
  target,
  countryObservation,
  snapshot,
  input,
  now = new Date(),
  database = getDb(),
  testHooks,
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  countryObservation?: PublicFormCountry;
  snapshot: FiservSigningInputExecutionSnapshot;
  input: FiservSignedExecutionInput;
  now?: Date;
  database?: Pick<ReturnType<typeof getDb>, "execute" | "batch">;
  testHooks?: { forceRollbackAfterCeremonyInsert?: boolean };
}) {
  const readModel = getFiservSignedExecutionReadModel(snapshot);

  if (!readModel) throw new FiservSignedExecutionUnavailableError();

  const validation = validateFiservSignedExecutionInput({
    input,
    signerName: readModel.signer.name,
  });

  if (!validation.ok) throw new FiservSignedExecutionUnavailableError();

  // Required review documents must exist even for direct writer callers.
  // Already-accepted replay is resolved by the action before this new-execution writer.
  if (!(await hasVerifiedFiservSignedReviewResources())) {
    throw new FiservSignedExecutionUnavailableError();
  }

  const signatureAppearanceVersion = await selectFiservSignatureAppearance(validation.typedLegalName);
  const completedAt = now.toISOString();
  const evidenceIdentity = {
    contractVersion: FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
    organizationId: target.organizationId,
    applicationId: target.applicationId,
    completionLinkId: target.completionLinkId,
    publicSubmissionSessionId: target.publicSubmissionSessionId,
    packetSetupId: snapshot.provenance.packetSetupId,
    primarySignerRecipientId: snapshot.provenance.primarySignerRecipientId,
    snapshot: {
      id: snapshot.id,
      revision: snapshot.revision,
      checksumSha256: snapshot.signablePdfChecksumSha256,
    },
    disclosureVersion: FISERV_FULL_STANDARD_DISCLOSURE_VERSION,
    ceremonyVersion: FISERV_FULL_STANDARD_CEREMONY_VERSION,
    signerTypedLegalName: validation.typedLegalName,
    confirmedInitials: validation.confirmedInitials,
    signerAuthority: "owner" as const,
    signatureAppearanceVersion,
  };
  const evidenceFingerprint = fingerprint(evidenceIdentity);
  const fullStandardEvidence: FullStandardSigningCeremonyEvidence = {
    contractVersion: FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
    organizationId: target.organizationId,
    applicationId: target.applicationId,
    completionLinkId: target.completionLinkId,
    publicSubmissionSessionId: target.publicSubmissionSessionId,
    packetSetupId: snapshot.provenance.packetSetupId,
    primarySignerRecipientId: snapshot.provenance.primarySignerRecipientId,
    applicationReference: null,
    businessName: readModel.businessName,
    snapshot: {
      id: snapshot.id,
      revision: snapshot.revision,
      applicationSigningInputRevision:
        snapshot.provenance.applicationSigningInputRevision,
      signablePdfChecksumSha256: snapshot.signablePdfChecksumSha256,
      signablePdfSizeBytes: snapshot.signablePdfSizeBytes,
      logicalFingerprint: snapshot.logicalFingerprint,
      protectedMaterialFingerprint: snapshot.protectedMaterialFingerprint,
    },
    template: snapshot.provenance.template,
    mapping: snapshot.provenance.mapping,
    signedReview: snapshot.provenance.signedReview,
    signer: {
      name: readModel.signer.name,
      email: readModel.signer.email,
      title: readModel.signer.title,
      authority: "owner",
    },
  };
  const evidenceSnapshot: ApplicationSigningCeremonyEvidenceSnapshot = {
    signatureAppearanceVersion,
    source: "production",
    signingMode: "typed",
    signerTypedLegalName: validation.typedLegalName,
    confirmedInitials: validation.confirmedInitials,
    signerEmail: readModel.signer.email,
    signerTitle: readModel.signer.title,
    signerAuthority: "owner",
    signerAuthorityOtherExplanation: null,
    authorityAffirmed: true,
    esignConsentAccepted: true,
    disclosureVersion: FISERV_FULL_STANDARD_DISCLOSURE_VERSION,
    ceremonyVersion: FISERV_FULL_STANDARD_CEREMONY_VERSION,
    completedAt,
    timezone: FISERV_FULL_STANDARD_SIGNING_TIMEZONE,
    fullStandard: fullStandardEvidence,
  };
  const eligibilityCtes =
    getFullStandardSignedReviewFreezeEligibilityCtes(target);

  try {
    const result = await executeFullStandardAnswerWrite<PersistedExecutionRow>(database, target, sql`
      with ${eligibilityCtes},
      ${fiservPacketDocumentReadinessCtes(target, sql`signed_review_eligible`)},
      locked_signing_snapshot as materialized (
        select
          signing_snapshot.id,
          signing_snapshot.application_id,
          signing_snapshot.organization_id,
          signing_snapshot.revision,
          signing_snapshot.provenance,
          signing_snapshot.logical_fingerprint,
          signing_snapshot.protected_material_fingerprint,
          signing_snapshot.signable_pdf_checksum_sha256,
          signing_snapshot.signable_pdf_size_bytes
        from application_signing_input_snapshots as signing_snapshot
        inner join signed_review_eligible
          on signed_review_eligible.application_id = signing_snapshot.application_id
         and signed_review_eligible.organization_id = signing_snapshot.organization_id
        where signing_snapshot.id = ${snapshot.id}
          and signing_snapshot.revision = ${snapshot.revision}
          and signing_snapshot.status = 'active'
        for update of signing_snapshot
      ),
      signed_execution_eligible as materialized (
        select
          signed_review_eligible.application_id,
          signed_review_eligible.organization_id,
          signed_review_eligible.completion_link_id,
          signed_review_eligible.public_submission_session_id,
          signed_review_eligible.packet_setup_id,
          signed_review_eligible.primary_signer_recipient_id,
          application.external_reference,
          signing_snapshot.id as snapshot_id
        from signed_review_eligible
        inner join locked_application as application
          on application.id = signed_review_eligible.application_id
        inner join locked_packet_setup as packet_setup
          on packet_setup.id = signed_review_eligible.packet_setup_id
        inner join locked_primary_recipient as recipient
          on recipient.id = signed_review_eligible.primary_signer_recipient_id
        inner join locked_signing_snapshot as signing_snapshot
          on signing_snapshot.application_id = signed_review_eligible.application_id
         and signing_snapshot.organization_id = signed_review_eligible.organization_id
        where application.signing_input_revision =
              ${snapshot.provenance.applicationSigningInputRevision}
          and packet_setup.id = ${snapshot.provenance.packetSetupId}
          and packet_setup.primary_signer_recipient_id =
              ${snapshot.provenance.primarySignerRecipientId}
          and trim(recipient.first_name) =
              ${requiredSnapshotString(snapshot, "owner[].firstName")}
          and trim(recipient.last_name) =
              ${requiredSnapshotString(snapshot, "owner[].lastName")}
          and trim(recipient.email) = ${readModel.signer.email}
          and trim(recipient.signer_title) = ${readModel.signer.title}
          and signing_snapshot.provenance =
              ${JSON.stringify(snapshot.provenance)}::jsonb
          and signing_snapshot.logical_fingerprint = ${snapshot.logicalFingerprint}
          and signing_snapshot.protected_material_fingerprint =
              ${snapshot.protectedMaterialFingerprint}
          and signing_snapshot.signable_pdf_checksum_sha256 =
              ${snapshot.signablePdfChecksumSha256}
          and signing_snapshot.signable_pdf_size_bytes =
              ${snapshot.signablePdfSizeBytes}
          and exists (select 1 from packet_documents_ready)
      ),
      inserted_ceremony as (
        insert into application_signing_ceremonies (
          organization_id,
          application_id,
          application_recipient_id,
          public_submission_session_id,
          individual_packet_completion_link_id,
          signing_input_snapshot_id,
          signing_input_snapshot_revision,
          status,
          signing_mode,
          signer_typed_legal_name,
          confirmed_initials,
          signer_email,
          signer_title,
          signer_authority,
          signer_authority_other_explanation,
          authority_affirmed_at,
          esign_consent_accepted_at,
          disclosure_version,
          ceremony_version,
          completed_at,
          timezone,
          evidence_fingerprint,
          evidence_snapshot,
          is_synthetic_fixture,
          created_at,
          updated_at
        )
        select
          signed_execution_eligible.organization_id,
          signed_execution_eligible.application_id,
          signed_execution_eligible.primary_signer_recipient_id,
          signed_execution_eligible.public_submission_session_id,
          signed_execution_eligible.completion_link_id,
          ${snapshot.id},
          ${snapshot.revision},
          'signed_pending_finalization'::application_signing_ceremony_status,
          'typed',
          ${validation.typedLegalName},
          ${validation.confirmedInitials},
          ${readModel.signer.email},
          ${readModel.signer.title},
          'owner'::application_signer_authority,
          null,
          ${now},
          ${now},
          ${FISERV_FULL_STANDARD_DISCLOSURE_VERSION},
          ${FISERV_FULL_STANDARD_CEREMONY_VERSION},
          ${now},
          ${FISERV_FULL_STANDARD_SIGNING_TIMEZONE},
          ${evidenceFingerprint},
          jsonb_set(
            ${JSON.stringify(evidenceSnapshot)}::jsonb,
            '{fullStandard,applicationReference}',
            coalesce(
              to_jsonb(signed_execution_eligible.external_reference),
              'null'::jsonb
            ),
            true
          ),
          false,
          ${now},
          ${now}
        from signed_execution_eligible
        on conflict (evidence_fingerprint) do nothing
        returning id, application_id
      ),
      transaction_gate as materialized (
        select 1 / case
          when ${testHooks?.forceRollbackAfterCeremonyInsert === true}
            and exists (select 1 from inserted_ceremony)
          then 0
          else 1
        end as complete
      ),
      updated_application as (
        update applications as application
           set status = 'submitted'::application_status,
               status_changed_at = ${now},
               updated_at = ${now}
          from signed_execution_eligible,
               inserted_ceremony,
               transaction_gate
         where application.id = signed_execution_eligible.application_id
           and application.organization_id = signed_execution_eligible.organization_id
           and inserted_ceremony.application_id = application.id
           and transaction_gate.complete = 1
           and application.status = 'in_progress'
           and application.archived_at is null
        returning application.id
      ),
      -- The established session trigger treats converted_application_id as a
      -- reviewed-input change. This accepted transition changes lifecycle only,
      -- so use its transaction-local coalescing marker to retain the exact
      -- active snapshot that 10N-473 must consume.
      accepted_snapshot_context as materialized (
        select set_config(
          'tennickels.signing_input_invalidated_applications',
          concat_ws(
            ',',
            nullif(
              current_setting(
                'tennickels.signing_input_invalidated_applications',
                true
              ),
              ''
            ),
            signed_execution_eligible.application_id::text
          ),
          true
        ) as application_marker
        from signed_execution_eligible,
             inserted_ceremony,
             updated_application
      ),
      updated_session as (
        update public_submission_sessions as public_session
           set status = 'submitted'::public_submission_session_status,
               submitted_at = coalesce(public_session.submitted_at, ${now}),
               converted_application_id = signed_execution_eligible.application_id,
               last_seen_at = ${now},
               updated_at = ${now}
          from signed_execution_eligible,
               inserted_ceremony,
               updated_application,
               accepted_snapshot_context
         where public_session.id =
               signed_execution_eligible.public_submission_session_id
           and public_session.organization_id =
               signed_execution_eligible.organization_id
           and public_session.individual_packet_completion_link_id =
               signed_execution_eligible.completion_link_id
           and inserted_ceremony.application_id = updated_application.id
           and ((public_session.status = 'in_progress' and public_session.submitted_at is null and public_session.converted_application_id is null)
             or exists (select 1 from locked_application application join locked_packet_setup setup on setup.application_id = application.id
               where ${priorAcquiredSubmissionSql()}))
        returning public_session.submitted_at
      ),
      country_observation as materialized (
        ${insertCountryObservation(target, countryObservation, "submission", sql`(select * from updated_session where submitted_at = ${now}::timestamptz) accepted`, sql`accepted.submitted_at`, sql`'submission:' || ${target.publicSubmissionSessionId}`)}
      ),
      asserted as (
        select 1 / case
          when (select count(*) from signed_execution_eligible) = 0 then 1
          else
            (select count(*)::integer from inserted_ceremony) *
            (select count(*)::integer from updated_application) *
            (select count(*)::integer from updated_session)
        end as complete
      )
      select
        signed_execution_eligible.application_id as "applicationId",
        inserted_ceremony.id as "ceremonyId",
        updated_session.submitted_at as "submittedAt"
      from signed_execution_eligible,
           inserted_ceremony,
           updated_application,
           updated_session,
           asserted
      where asserted.complete = 1 and (select count(*) from country_observation) >= 0
    `);
    const persisted = result.rows[0];

    if (persisted) {
      const state = await getAcceptedFiservSignedExecutionState({
        target,
        database,
      });

      if (!state || state.ceremonyId !== persisted.ceremonyId) {
        throw new FiservSignedExecutionUnavailableError();
      }

      return { ...state, submittedTransitionOccurred: true };
    }
  } catch (error) {
    const reconciled = await getAcceptedFiservSignedExecutionState({
      target,
      database,
    }).catch(() => null);

    if (reconciled) {
      return { ...reconciled, submittedTransitionOccurred: false };
    }

    if (isDatabaseCode(error, "22012") || isDatabaseCode(error, "23505")) {
      throw new FiservSignedExecutionUnavailableError();
    }

    throw error;
  }

  const reconciled = await getAcceptedFiservSignedExecutionState({
    target,
    database,
  });

  if (reconciled) {
    return { ...reconciled, submittedTransitionOccurred: false };
  }

  throw new FiservSignedExecutionUnavailableError();
}
