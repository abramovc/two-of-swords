import "server-only";

import { randomUUID } from "node:crypto";

import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationFinalizationAttempts,
  applicationSigningCeremonies,
  type ApplicationFinalArtifactMetadataSnapshot,
} from "@/db/schema";
import { assertActiveApplicationForMutation, isAdmin } from "@/lib/visibility";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import { generateFiservApplicationDraftPdfForAppContext } from "@/modules/applications/fiserv-pdf-generation/application-draft";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

import {
  buildFiservCertificatePayload,
  renderFiservCertificatePdf,
} from "./certificate";
import { fingerprint, sha256Hex } from "./crypto";
import { composeFiservFinalSignedPdf } from "./pdf-composition";
import { createFiservSignatureAppearancePlan } from "./signature-renderer";
import { FISERV_SIGNED_DATE_FORMATTER_VERSION } from "./signed-date";
import {
  FISERV_FINAL_COMPOSITION_VERSION,
  FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION,
  FISERV_SIGNATURE_RENDERER_VERSION,
  type CompletedSigningEvidence,
  type FiservFinalArtifactDownloadKind,
  type FiservFinalizationInput,
  type FiservFinalizationResult,
  type FiservSignerAuthority,
} from "./types";
import {
  FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER,
  readVerifiedFiservFinalArtifactObject,
  safeArtifactFilename,
  uploadFiservFinalArtifactObject,
} from "./storage";
import { finalizeAcceptedFiservApplicationArtifacts } from "./accepted-finalization-service";

type AuthorizedApplication = NonNullable<
  Awaited<ReturnType<typeof getApplicationForOrganization>>
>;

const CEREMONY_VERSION = "fiserv-self-managed-signing-ceremony:10N-73";
const SYNTHETIC_DISCLOSURE_VERSION = "synthetic-fiserv-fixture-disclosure:v1";
const SYNTHETIC_TIMEZONE = "America/Phoenix";

function trimRequired(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function deriveInitials(name: string) {
  const parts = name
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-z]/g, ""))
    .filter(Boolean);

  return parts
    .slice(0, 3)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function safeFailureMessage(error: unknown) {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.replace(/[^A-Za-z0-9 .:_-]/g, " ").slice(0, 180);
  }

  return "Fiserv finalization failed.";
}

function isSyntheticFixtureEnabled() {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.FISERV_FINAL_ARTIFACT_FIXTURE_ENABLED === "1"
  );
}

function requireCompleteEvidence(row: CompletedSigningEvidence) {
  const missing: string[] = [];

  if (trimRequired(row.signerTypedLegalName) === null) {
    missing.push("typed signature");
  }
  if (trimRequired(row.confirmedInitials) === null) {
    missing.push("confirmed initials");
  }
  if (trimRequired(row.signerEmail) === null) {
    missing.push("signer email");
  }
  if (trimRequired(row.signerTitle) === null) {
    missing.push("signer title");
  }
  if (
    row.signerAuthority === "other" &&
    trimRequired(row.signerAuthorityOtherExplanation) === null
  ) {
    missing.push("authority explanation");
  }
  if (!row.authorityAffirmedAt) {
    missing.push("authority affirmation");
  }
  if (!row.esignConsentAcceptedAt) {
    missing.push("e-sign consent");
  }
  if (trimRequired(row.disclosureVersion) === null) {
    missing.push("disclosure version");
  }
  if (trimRequired(row.ceremonyVersion) === null) {
    missing.push("ceremony version");
  }
  if (!row.completedAt) {
    missing.push("completed timestamp");
  }
  if (trimRequired(row.timezone) === null) {
    missing.push("timezone");
  }

  if (missing.length > 0) {
    return `Completed signing evidence is missing: ${missing.join(", ")}.`;
  }

  return null;
}

function mapEvidenceRow(
  row: typeof applicationSigningCeremonies.$inferSelect,
): CompletedSigningEvidence {
  return {
    id: row.id,
    organizationId: row.organizationId,
    applicationId: row.applicationId,
    signerTypedLegalName: row.signerTypedLegalName,
    confirmedInitials: row.confirmedInitials,
    signerEmail: row.signerEmail,
    signerTitle: row.signerTitle,
    signerAuthority: row.signerAuthority,
    signerAuthorityOtherExplanation: row.signerAuthorityOtherExplanation,
    authorityAffirmedAt: row.authorityAffirmedAt,
    esignConsentAcceptedAt: row.esignConsentAcceptedAt,
    disclosureVersion: row.disclosureVersion,
    ceremonyVersion: row.ceremonyVersion,
    completedAt: row.completedAt,
    timezone: row.timezone,
    evidenceFingerprint: row.evidenceFingerprint,
    isSyntheticFixture: row.isSyntheticFixture,
  };
}

function syntheticSignerFrom(application: AuthorizedApplication) {
  const recipient = application.recipients[0];
  const name =
    trimRequired(
      [recipient?.firstName, recipient?.lastName].filter(Boolean).join(" "),
    ) ?? "Synthetic Fiserv Signer";
  const email =
    trimRequired(recipient?.email) ??
    trimRequired(application.publicSubmission?.email) ??
    application.createdByUserEmail;
  if (!email) throw new Error("Synthetic signing fixture requires an explicit signer email.");

  return {
    applicationRecipientId: recipient?.id ?? null,
    name,
    email,
    initials: deriveInitials(name) || "SFS",
  };
}

async function getCompletedSigningEvidence({
  applicationId,
  organizationId,
  allowSynthetic,
}: {
  applicationId: string;
  organizationId: string;
  allowSynthetic: boolean;
}) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(applicationSigningCeremonies)
    .where(
      and(
        eq(applicationSigningCeremonies.applicationId, applicationId),
        eq(applicationSigningCeremonies.organizationId, organizationId),
        allowSynthetic
          ? sql`true`
          : eq(applicationSigningCeremonies.isSyntheticFixture, false),
        sql`${applicationSigningCeremonies.status} in ('signed_pending_finalization', 'finalization_failed', 'finalized')`,
      ),
    )
    .orderBy(
      desc(applicationSigningCeremonies.completedAt),
      desc(applicationSigningCeremonies.createdAt),
    );

  return row ? mapEvidenceRow(row) : null;
}

async function getOrCreateSyntheticEvidence({
  application,
  organizationId,
  userId,
}: {
  application: AuthorizedApplication;
  organizationId: string;
  userId: string;
}) {
  const db = getDb();
  const existing = await getCompletedSigningEvidence({
    applicationId: application.id,
    organizationId,
    allowSynthetic: true,
  });

  if (existing?.isSyntheticFixture) {
    return existing;
  }

  const signer = syntheticSignerFrom(application);
  const completedAt = new Date();
  const snapshot = {
    source: "synthetic_fixture" as const,
    signingMode: "typed" as const,
    signerTypedLegalName: signer.name,
    confirmedInitials: signer.initials,
    signerEmail: signer.email,
    signerTitle: "Synthetic authorized signer",
    signerAuthority: "owner" as FiservSignerAuthority,
    signerAuthorityOtherExplanation: null,
    authorityAffirmed: true as const,
    esignConsentAccepted: true as const,
    disclosureVersion: SYNTHETIC_DISCLOSURE_VERSION,
    ceremonyVersion: CEREMONY_VERSION,
    completedAt: completedAt.toISOString(),
    timezone: SYNTHETIC_TIMEZONE,
  };
  const evidenceFingerprint = fingerprint({
    applicationId: application.id,
    applicationRecipientId: signer.applicationRecipientId,
    publicSubmissionSessionId: application.publicSubmission?.id ?? null,
    individualPacketCompletionLinkId: application.completionLink?.id ?? null,
    snapshot,
  });

  const [inserted] = await db
    .insert(applicationSigningCeremonies)
    .values({
      organizationId,
      applicationId: application.id,
      applicationRecipientId: signer.applicationRecipientId,
      publicSubmissionSessionId: application.publicSubmission?.id ?? null,
      individualPacketCompletionLinkId: application.completionLink?.id ?? null,
      status: "signed_pending_finalization",
      signingMode: "typed",
      signerTypedLegalName: signer.name,
      confirmedInitials: signer.initials,
      signerEmail: signer.email,
      signerTitle: "Synthetic authorized signer",
      signerAuthority: "owner",
      signerAuthorityOtherExplanation: null,
      authorityAffirmedAt: completedAt,
      esignConsentAcceptedAt: completedAt,
      disclosureVersion: SYNTHETIC_DISCLOSURE_VERSION,
      ceremonyVersion: CEREMONY_VERSION,
      completedAt,
      timezone: SYNTHETIC_TIMEZONE,
      evidenceFingerprint,
      evidenceSnapshot: snapshot,
      isSyntheticFixture: true,
      createdByUserId: userId,
    })
    .onConflictDoNothing({
      target: applicationSigningCeremonies.evidenceFingerprint,
    })
    .returning();

  if (inserted) {
    return mapEvidenceRow(inserted);
  }

  const [row] = await db
    .select()
    .from(applicationSigningCeremonies)
    .where(
      eq(applicationSigningCeremonies.evidenceFingerprint, evidenceFingerprint),
    );

  return row ? mapEvidenceRow(row) : null;
}

function buildApplicationDataSnapshotFingerprint({
  application,
  draftPdfChecksumSha256,
}: {
  application: AuthorizedApplication;
  draftPdfChecksumSha256: string;
}) {
  return fingerprint({
    applicationId: application.id,
    applicationUpdatedAt: application.updatedAt.toISOString(),
    draftDataFingerprint: fingerprint(application.draftData),
    publicSubmissionId: application.publicSubmission?.id ?? null,
    publicSubmissionUpdatedAt:
      application.publicSubmission?.submittedAt?.toISOString() ?? null,
    pricingId: application.pricing?.id ?? null,
    pricingUpdatedAt: application.pricing?.updatedAt?.toISOString() ?? null,
    draftPdfChecksumSha256,
  });
}

function buildMetadataSnapshot({
  evidence,
  applicationDataSnapshotFingerprint,
  signatureAppearanceFingerprint,
}: {
  evidence: CompletedSigningEvidence;
  applicationDataSnapshotFingerprint: string;
  signatureAppearanceFingerprint: string;
}): ApplicationFinalArtifactMetadataSnapshot {
  return {
    template: {
      id: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
      version: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
      checksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
    },
    mapping: {
      fingerprint: FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
    },
    ceremonyVersion: evidence.ceremonyVersion,
    disclosureVersion: evidence.disclosureVersion,
    signatureRendererVersion: FISERV_SIGNATURE_RENDERER_VERSION,
    certificateFormatVersion: FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION,
    signedDateFormatterVersion: FISERV_SIGNED_DATE_FORMATTER_VERSION,
    finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION,
    signatureAppearanceFingerprint,
    applicationDataSnapshotFingerprint,
    signerEvidenceFingerprint: evidence.evidenceFingerprint,
    productionGates: {
      cursiveFontApproved: false,
      fiservAcceptanceApproved: false,
      legalDisclosureApproved: false,
      ipUserAgentPostureApproved: false,
    },
  };
}

function buildFinalizationFingerprint({
  application,
  evidence,
  applicationDataSnapshotFingerprint,
  signatureAppearanceFingerprint,
}: {
  application: AuthorizedApplication;
  evidence: CompletedSigningEvidence;
  applicationDataSnapshotFingerprint: string;
  signatureAppearanceFingerprint: string;
}) {
  return fingerprint({
    applicationId: application.id,
    signingCeremonyId: evidence.id,
    signerEvidenceFingerprint: evidence.evidenceFingerprint,
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    templateChecksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
    mappingFingerprint: FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
    disclosureVersion: evidence.disclosureVersion,
    ceremonyVersion: evidence.ceremonyVersion,
    signatureRendererVersion: FISERV_SIGNATURE_RENDERER_VERSION,
    certificateFormatVersion: FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION,
    signedDateFormatterVersion: FISERV_SIGNED_DATE_FORMATTER_VERSION,
    finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION,
    signatureAppearanceFingerprint,
    applicationDataSnapshotFingerprint,
  });
}

async function resolveArtifactVersion({
  application,
  evidence,
  finalizationFingerprint,
  metadataSnapshot,
  applicationDataSnapshotFingerprint,
  signatureAppearanceFingerprint,
  userId,
}: {
  application: AuthorizedApplication;
  evidence: CompletedSigningEvidence;
  finalizationFingerprint: string;
  metadataSnapshot: ApplicationFinalArtifactMetadataSnapshot;
  applicationDataSnapshotFingerprint: string;
  signatureAppearanceFingerprint: string;
  userId: string;
}) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(applicationFinalArtifactVersions)
    .where(
      eq(
        applicationFinalArtifactVersions.finalizationFingerprint,
        finalizationFingerprint,
      ),
    );

  if (existing) {
    return existing;
  }

  const [versionRow] = await db
    .select({
      nextVersion: sql<number>`coalesce(max(${applicationFinalArtifactVersions.artifactVersion}), 0) + 1`,
    })
    .from(applicationFinalArtifactVersions)
    .where(eq(applicationFinalArtifactVersions.applicationId, application.id));

  const [inserted] = await db
    .insert(applicationFinalArtifactVersions)
    .values({
      organizationId: evidence.organizationId,
      applicationId: application.id,
      signingCeremonyId: evidence.id,
      artifactVersion: versionRow?.nextVersion ?? 1,
      status: "finalizing",
      finalizationFingerprint,
      templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
      templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
      templateChecksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
      mappingFingerprint:
        FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
      disclosureVersion: evidence.disclosureVersion,
      ceremonyVersion: evidence.ceremonyVersion,
      signatureRendererVersion: FISERV_SIGNATURE_RENDERER_VERSION,
      signatureAppearanceFingerprint,
      applicationDataSnapshotFingerprint,
      signerEvidenceFingerprint: evidence.evidenceFingerprint,
      metadataSnapshot,
      finalizedByUserId: userId,
    })
    .onConflictDoNothing({
      target: applicationFinalArtifactVersions.finalizationFingerprint,
    })
    .returning();

  if (inserted) {
    return inserted;
  }

  const [createdByConcurrentRequest] = await db
    .select()
    .from(applicationFinalArtifactVersions)
    .where(
      eq(
        applicationFinalArtifactVersions.finalizationFingerprint,
        finalizationFingerprint,
      ),
    );

  return createdByConcurrentRequest;
}

async function createAttempt({
  artifactVersionId,
  applicationId,
  organizationId,
  finalizationFingerprint,
  userId,
}: {
  artifactVersionId: string;
  applicationId: string;
  organizationId: string;
  finalizationFingerprint: string;
  userId: string;
}) {
  const db = getDb();
  const [attemptRow] = await db
    .select({
      nextAttempt: sql<number>`coalesce(max(${applicationFinalizationAttempts.attemptNumber}), 0) + 1`,
    })
    .from(applicationFinalizationAttempts)
    .where(
      eq(applicationFinalizationAttempts.artifactVersionId, artifactVersionId),
    );

  const [attempt] = await db
    .insert(applicationFinalizationAttempts)
    .values({
      organizationId,
      applicationId,
      artifactVersionId,
      attemptNumber: attemptRow?.nextAttempt ?? 1,
      status: "started",
      finalizationFingerprint,
      ownerToken: randomUUID(),
      leaseExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      heartbeatAt: new Date(),
      startedByUserId: userId,
      startedAt: new Date(),
    })
    .returning();

  return attempt;
}

async function upsertArtifactObject({
  applicationId,
  artifactVersionId,
  organizationId,
  artifactVersion,
  kind,
  storage,
}: {
  applicationId: string;
  artifactVersionId: string;
  organizationId: string;
  artifactVersion: number;
  kind: FiservFinalArtifactDownloadKind;
  storage: {
    storageKey: string;
    storageVersion?: string | null;
    checksumSha256: string;
    sizeBytes: number;
  };
}) {
  const db = getDb();
  const now = new Date();

  await db
    .insert(applicationFinalArtifactObjects)
    .values({
      organizationId,
      applicationId,
      artifactVersionId,
      kind,
      storageProvider: FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER,
      storageKey: storage.storageKey,
      storageVersion: storage.storageVersion ?? null,
      mimeType: "application/pdf",
      safeFilename: safeArtifactFilename({
        applicationId,
        version: artifactVersion,
        kind,
      }),
      sizeBytes: storage.sizeBytes,
      checksumSha256: storage.checksumSha256,
      status: "stored",
      storedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        applicationFinalArtifactObjects.artifactVersionId,
        applicationFinalArtifactObjects.kind,
      ],
      set: {
        storageProvider: FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER,
        storageKey: storage.storageKey,
        storageVersion: storage.storageVersion ?? null,
        mimeType: "application/pdf",
        safeFilename: safeArtifactFilename({
          applicationId,
          version: artifactVersion,
          kind,
        }),
        sizeBytes: storage.sizeBytes,
        checksumSha256: storage.checksumSha256,
        status: "stored",
        storedAt: now,
        updatedAt: now,
      },
    });
}

async function markFailed({
  artifactVersionId,
  attemptId,
  signingCeremonyId,
  code,
  message,
}: {
  artifactVersionId?: string;
  attemptId?: string;
  signingCeremonyId?: string;
  code: string;
  message: string;
}) {
  const db = getDb();
  const now = new Date();

  if (attemptId) {
    await db
      .update(applicationFinalizationAttempts)
      .set({
        status: "failed",
        failedAt: now,
        failureCode: code,
        failureMessage: message,
        updatedAt: now,
      })
      .where(eq(applicationFinalizationAttempts.id, attemptId));
  }

  if (artifactVersionId) {
    await db
      .update(applicationFinalArtifactVersions)
      .set({
        status: "finalization_failed",
        failureCode: code,
        failureMessage: message,
        updatedAt: now,
      })
      .where(eq(applicationFinalArtifactVersions.id, artifactVersionId));
  }

  if (signingCeremonyId) {
    await db
      .update(applicationSigningCeremonies)
      .set({
        status: "finalization_failed",
        updatedAt: now,
      })
      .where(eq(applicationSigningCeremonies.id, signingCeremonyId));
  }
}

async function hasStoredObjects(artifactVersionId: string) {
  const db = getDb();
  const objects = await db
    .select({
      kind: applicationFinalArtifactObjects.kind,
      checksumSha256: applicationFinalArtifactObjects.checksumSha256,
    })
    .from(applicationFinalArtifactObjects)
    .where(
      and(
        eq(
          applicationFinalArtifactObjects.artifactVersionId,
          artifactVersionId,
        ),
        eq(applicationFinalArtifactObjects.status, "stored"),
      ),
    );

  return (
    objects.some((object) => object.kind === "signed_pdf") &&
    objects.some((object) => object.kind === "esignature_certificate")
  );
}

async function reconcileSupersession({
  applicationId,
  organizationId,
  currentArtifactVersionId,
  currentArtifactVersion,
}: {
  applicationId: string;
  organizationId: string;
  currentArtifactVersionId: string;
  currentArtifactVersion: number;
}) {
  const db = getDb();
  const [previous] = await db
    .select({
      id: applicationFinalArtifactVersions.id,
      artifactVersion: applicationFinalArtifactVersions.artifactVersion,
    })
    .from(applicationFinalArtifactVersions)
    .where(
      and(
        eq(applicationFinalArtifactVersions.applicationId, applicationId),
        eq(applicationFinalArtifactVersions.organizationId, organizationId),
        sql`${applicationFinalArtifactVersions.id} <> ${currentArtifactVersionId}`,
        sql`${applicationFinalArtifactVersions.artifactVersion} < ${currentArtifactVersion}`,
        sql`${applicationFinalArtifactVersions.status} in ('finalized', 'superseded')`,
      ),
    )
    .orderBy(desc(applicationFinalArtifactVersions.artifactVersion));

  if (!previous) {
    return;
  }

  const now = new Date();
  await db
    .update(applicationFinalArtifactVersions)
    .set({
      supersedesArtifactVersionId: previous.id,
      updatedAt: now,
    })
    .where(eq(applicationFinalArtifactVersions.id, currentArtifactVersionId));

  await db
    .update(applicationFinalArtifactVersions)
    .set({
      status: "superseded",
      supersededByArtifactVersionId: currentArtifactVersionId,
      updatedAt: now,
    })
    .where(
      and(
        eq(applicationFinalArtifactVersions.applicationId, applicationId),
        eq(applicationFinalArtifactVersions.organizationId, organizationId),
        sql`${applicationFinalArtifactVersions.id} <> ${currentArtifactVersionId}`,
        sql`${applicationFinalArtifactVersions.artifactVersion} < ${currentArtifactVersion}`,
        sql`${applicationFinalArtifactVersions.status} = 'finalized'`,
      ),
    );
}

async function activateSyntheticArtifactVersion({
  applicationId,
  organizationId,
  artifactVersionId,
  signingCeremonyId,
  attemptId,
  signedPdfChecksumSha256,
  certificateChecksumSha256,
  finalizedByUserId,
}: {
  applicationId: string;
  organizationId: string;
  artifactVersionId: string;
  signingCeremonyId: string;
  attemptId: string;
  signedPdfChecksumSha256: string;
  certificateChecksumSha256: string;
  finalizedByUserId: string;
}) {
  const result = await getDb().execute<{ artifactVersionId: string }>(sql`
    with previous as materialized (
      select id
      from application_final_artifact_versions
      where application_id = ${applicationId}
        and organization_id = ${organizationId}
        and id <> ${artifactVersionId}
        and status = 'finalized'
      order by artifact_version desc
      limit 1
      for update
    ), superseded as (
      update application_final_artifact_versions
         set status = 'superseded',
             superseded_by_artifact_version_id = ${artifactVersionId},
             updated_at = clock_timestamp()
       where id in (select id from previous)
      returning id
    ), finalized_version as (
      update application_final_artifact_versions
         set status = 'finalized',
             signed_pdf_checksum_sha256 = ${signedPdfChecksumSha256},
             certificate_checksum_sha256 = ${certificateChecksumSha256},
             finalized_at = clock_timestamp(),
             failure_code = null,
             failure_message = null,
             finalized_by_user_id = ${finalizedByUserId},
             supersedes_artifact_version_id = (select id from previous),
             updated_at = clock_timestamp()
       where id = ${artifactVersionId}
         and status in ('finalizing', 'finalization_failed')
         and (
           not exists (select 1 from previous)
           or exists (select 1 from superseded)
         )
      returning id
    ), succeeded_attempt as (
      update application_finalization_attempts
         set status = 'succeeded',
             completed_at = clock_timestamp(),
             updated_at = clock_timestamp()
       where id = ${attemptId}
         and status = 'started'
         and exists (select 1 from finalized_version)
      returning id
    ), finalized_ceremony as (
      update application_signing_ceremonies
         set status = 'finalized',
             updated_at = clock_timestamp()
       where id = ${signingCeremonyId}
         and exists (select 1 from finalized_version)
         and exists (select 1 from succeeded_attempt)
      returning id
    )
    select finalized_version.id as "artifactVersionId"
    from finalized_version, succeeded_attempt, finalized_ceremony
  `);

  return result.rows[0]?.artifactVersionId === artifactVersionId;
}

export async function finalizeFiservApplicationArtifacts({
  appContext,
  applicationId,
  useSyntheticEvidence = false,
}: FiservFinalizationInput): Promise<FiservFinalizationResult> {
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId,
  });

  if (!activeApplication.ok) {
    return {
      ok: false,
      status: 400,
      code: "application_archived",
      message: activeApplication.error,
    };
  }

  const application = await getApplicationForOrganization({
    applicationId,
    appContext,
  });

  if (!application) {
    return {
      ok: false,
      status: 404,
      code: "application_not_found",
      message: "Application was not found.",
    };
  }

  if (application.packetSetup?.packetPackage !== "fiserv") {
    return {
      ok: false,
      status: 404,
      code: "unsupported_packet",
      message:
        "Final Fiserv artifacts are available only for Fiserv Applications.",
    };
  }

  if (
    useSyntheticEvidence &&
    (!isAdmin(appContext) || !isSyntheticFixtureEnabled())
  ) {
    return {
      ok: false,
      status: 403,
      code: "synthetic_fixture_disabled",
      message:
        "Synthetic Fiserv signing evidence is available only to admins in explicitly enabled non-production environments.",
    };
  }

  if (!useSyntheticEvidence) {
    return finalizeAcceptedFiservApplicationArtifacts({
      organizationId: appContext.organization.id,
      applicationId,
      requestedByUserId: appContext.user.id,
    });
  }

  const syntheticDraft = useSyntheticEvidence
    ? await generateFiservApplicationDraftPdfForAppContext({
        applicationId,
        appContext,
      })
    : null;

  if (syntheticDraft && !syntheticDraft.ok) {
    return {
      ok: false,
      status: syntheticDraft.status === 502 ? 502 : 400,
      code: "draft_generation_failed",
      message: syntheticDraft.message,
    };
  }

  const evidence = useSyntheticEvidence
    ? await getOrCreateSyntheticEvidence({
        application,
        organizationId: appContext.organization.id,
        userId: appContext.user.id,
      })
    : await getCompletedSigningEvidence({
        applicationId,
        organizationId: appContext.organization.id,
        allowSynthetic: false,
      });

  if (!evidence) {
    return {
      ok: false,
      status: 400,
      code: "missing_signing_evidence",
      message:
        "Completed signing evidence is required before final Fiserv artifact generation.",
    };
  }

  const evidenceProblem = requireCompleteEvidence(evidence);
  if (evidenceProblem) {
    return {
      ok: false,
      status: 400,
      code: "incomplete_signing_evidence",
      message: evidenceProblem,
    };
  }

  const draft =
    syntheticDraft ??
    (await generateFiservApplicationDraftPdfForAppContext({
      applicationId,
      appContext,
    }));
  if (!draft.ok) {
    return {
      ok: false,
      status: draft.status === 502 ? 502 : 400,
      code: "draft_generation_failed",
      message: draft.message,
    };
  }

  const draftPdfChecksumSha256 = sha256Hex(Buffer.from(draft.output.pdfBytes));
  const applicationDataSnapshotFingerprint =
    buildApplicationDataSnapshotFingerprint({
      application,
      draftPdfChecksumSha256,
    });
  const appearance = createFiservSignatureAppearancePlan({
    confirmedTypedLegalName: evidence.signerTypedLegalName,
  });
  const metadataSnapshot = buildMetadataSnapshot({
    evidence,
    applicationDataSnapshotFingerprint,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
  });
  const finalizationFingerprint = buildFinalizationFingerprint({
    application,
    evidence,
    applicationDataSnapshotFingerprint,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
  });
  const artifactVersion = await resolveArtifactVersion({
    application,
    evidence,
    finalizationFingerprint,
    metadataSnapshot,
    applicationDataSnapshotFingerprint,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
    userId: appContext.user.id,
  });

  if (!artifactVersion) {
    return {
      ok: false,
      status: 502,
      code: "artifact_version_unavailable",
      message: "Artifact version could not be created or resolved.",
    };
  }

  if (
    artifactVersion.status === "finalized" &&
    (await hasStoredObjects(artifactVersion.id))
  ) {
    await reconcileSupersession({
      applicationId,
      organizationId: appContext.organization.id,
      currentArtifactVersionId: artifactVersion.id,
      currentArtifactVersion: artifactVersion.artifactVersion,
    });

    return {
      ok: true,
      artifactVersionId: artifactVersion.id,
      artifactVersion: artifactVersion.artifactVersion,
      status: "finalized",
      finalizationFingerprint: artifactVersion.finalizationFingerprint,
      signedPdfChecksumSha256: artifactVersion.signedPdfChecksumSha256 ?? "",
      certificateChecksumSha256:
        artifactVersion.certificateChecksumSha256 ?? "",
      reusedExisting: true,
      isSyntheticFixture: evidence.isSyntheticFixture,
    };
  }

  const attempt = await createAttempt({
    artifactVersionId: artifactVersion.id,
    applicationId,
    organizationId: appContext.organization.id,
    finalizationFingerprint,
    userId: appContext.user.id,
  });

  try {
    const finalPdf = await composeFiservFinalSignedPdf({
      draftPdfBytes: draft.output.pdfBytes,
      evidence,
    });
    if (!finalPdf.ok) {
      throw new Error(finalPdf.error);
    }

    const signedPdfChecksumSha256 = sha256Hex(finalPdf.pdfBytes);
    const certificatePayload = buildFiservCertificatePayload({
      evidence,
      finalPdfChecksumSha256: signedPdfChecksumSha256,
      mappingFingerprint:
        FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
      signatureRendererVersion: finalPdf.rendererVersion,
      finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION,
    });
    const certificate = await renderFiservCertificatePdf(certificatePayload);
    if (!certificate.ok) {
      throw new Error(certificate.error);
    }

    const certificateChecksumSha256 = sha256Hex(certificate.bytes);
    const signedPdfStorage = await uploadFiservFinalArtifactObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      kind: "signed_pdf",
      bytes: finalPdf.pdfBytes,
    });
    const certificateStorage = await uploadFiservFinalArtifactObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      kind: "esignature_certificate",
      bytes: certificate.bytes,
    });

    await upsertArtifactObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      organizationId: appContext.organization.id,
      artifactVersion: artifactVersion.artifactVersion,
      kind: "signed_pdf",
      storage: signedPdfStorage,
    });
    await upsertArtifactObject({
      applicationId,
      artifactVersionId: artifactVersion.id,
      organizationId: appContext.organization.id,
      artifactVersion: artifactVersion.artifactVersion,
      kind: "esignature_certificate",
      storage: certificateStorage,
    });

    const activated = await activateSyntheticArtifactVersion({
      applicationId,
      organizationId: appContext.organization.id,
      artifactVersionId: artifactVersion.id,
      signingCeremonyId: evidence.id,
      attemptId: attempt.id,
      signedPdfChecksumSha256,
      certificateChecksumSha256,
      finalizedByUserId: appContext.user.id,
    });
    if (!activated) throw new Error("Final artifact activation failed.");

    return {
      ok: true,
      artifactVersionId: artifactVersion.id,
      artifactVersion: artifactVersion.artifactVersion,
      status: "finalized",
      finalizationFingerprint,
      signedPdfChecksumSha256,
      certificateChecksumSha256,
      reusedExisting: false,
      isSyntheticFixture: evidence.isSyntheticFixture,
    };
  } catch (error) {
    await markFailed({
      artifactVersionId: artifactVersion.id,
      attemptId: attempt.id,
      signingCeremonyId: evidence.id,
      code: "finalization_failed",
      message: safeFailureMessage(error),
    });

    return {
      ok: false,
      status: 502,
      code: "finalization_failed",
      message: "Fiserv finalization failed; the attempt is retryable.",
      artifactVersionId: artifactVersion.id,
    };
  }
}

export type AuthoritativeFinalArtifactPairState = {
  status: string | null;
  ceremonyStatus: string | null;
  signedPdfCount: number;
  certificateCount: number;
  objectCount: number;
};

export function hasAuthoritativeFinalizedArtifactPair(
  row: AuthoritativeFinalArtifactPairState | null | undefined,
) {
  return Boolean(
    row?.status === "finalized" &&
      row.ceremonyStatus === "finalized" &&
      row.objectCount === 2 &&
      row.signedPdfCount === 1 &&
      row.certificateCount === 1,
  );
}

export function getAuthoritativeFinalizedArtifactPairExistsSql({
  applicationId,
  organizationId,
  signingCeremonyId,
}: {
  applicationId: string;
  organizationId: string;
  signingCeremonyId: string | SQL;
}) {
  return sql<boolean>`exists (
    select version.id
    from application_final_artifact_versions as version
    inner join application_signing_ceremonies as ceremony
      on ceremony.id = version.signing_ceremony_id
     and ceremony.application_id = version.application_id
     and ceremony.organization_id = version.organization_id
    left join application_final_artifact_objects as object
      on object.artifact_version_id = version.id
     and object.application_id = version.application_id
     and object.organization_id = version.organization_id
    where version.application_id = ${applicationId}
      and version.organization_id = ${organizationId}
      and version.signing_ceremony_id = ${signingCeremonyId}
      and version.status = 'finalized'
      and version.finalized_at is not null
      and version.signed_pdf_checksum_sha256 is not null
      and version.certificate_checksum_sha256 is not null
      and ceremony.status = 'finalized'
    group by version.id, ceremony.id
    having count(object.id) = 2
       and count(object.id) filter (
         where object.kind = 'signed_pdf'
           and object.status = 'stored'
           and object.checksum_sha256 = version.signed_pdf_checksum_sha256
       ) = 1
       and count(object.id) filter (
         where object.kind = 'esignature_certificate'
           and object.status = 'stored'
           and object.checksum_sha256 = version.certificate_checksum_sha256
       ) = 1
  )`;
}

export async function getFiservFinalArtifactStatus({
  appContext,
  applicationId,
}: {
  appContext: FiservFinalizationInput["appContext"];
  applicationId: string;
}) {
  const application = await getApplicationForOrganization({
    applicationId,
    appContext,
  });

  if (!application) {
    return null;
  }

  const result = await getDb().execute<{
    acceptedCeremony: boolean;
    id: string | null;
    artifactVersion: number | null;
    status: string | null;
    finalizedAt: Date | string | null;
    failureCode: string | null;
    isSyntheticFixture: boolean | null;
    signedPdfCount: number;
    certificateCount: number;
    objectCount: number;
    ceremonyStatus: string | null;
  }>(sql`
    select
      exists (
        select 1
        from application_signing_ceremonies as accepted
        where accepted.application_id = ${applicationId}
          and accepted.organization_id = ${appContext.organization.id}
          and accepted.is_synthetic_fixture is false
          and accepted.signing_input_snapshot_id is not null
          and accepted.signing_input_snapshot_revision is not null
          and accepted.status in (
            'signed_pending_finalization',
            'finalization_failed',
            'finalized'
          )
      ) as "acceptedCeremony",
      version.id,
      version.artifact_version as "artifactVersion",
      version.status::text as status,
      version.finalized_at as "finalizedAt",
      version.failure_code as "failureCode",
      ceremony.is_synthetic_fixture as "isSyntheticFixture",
      ceremony.status::text as "ceremonyStatus",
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
    from (select 1) as seed
    left join lateral (
      select candidate.*
      from application_final_artifact_versions as candidate
      where candidate.application_id = ${applicationId}
        and candidate.organization_id = ${appContext.organization.id}
        and candidate.status in ('finalizing', 'finalization_failed', 'finalized')
      order by
        case candidate.status when 'finalized' then 0 else 1 end,
        candidate.artifact_version desc
      limit 1
    ) as version on true
    left join application_signing_ceremonies as ceremony
      on ceremony.id = version.signing_ceremony_id
     and ceremony.application_id = ${applicationId}
     and ceremony.organization_id = ${appContext.organization.id}
    left join application_final_artifact_objects as object
      on object.artifact_version_id = version.id
     and object.application_id = ${applicationId}
     and object.organization_id = ${appContext.organization.id}
    group by version.id,
             version.artifact_version,
             version.status,
             version.finalized_at,
             version.failure_code,
             ceremony.is_synthetic_fixture,
             ceremony.status
  `);
  const row = result.rows[0];
  const finalized = hasAuthoritativeFinalizedArtifactPair(row);
  const state = finalized
    ? "finalized"
    : row?.status === "finalization_failed"
      ? "failed"
      : row?.status === "finalizing"
        ? "preparing"
        : "not_finalized";
  const versions = await getDb()
    .select({
      id: applicationFinalArtifactVersions.id,
      artifactVersion: applicationFinalArtifactVersions.artifactVersion,
      status: applicationFinalArtifactVersions.status,
      finalizedAt: applicationFinalArtifactVersions.finalizedAt,
      failureMessage: sql<string | null>`case
        when ${applicationFinalArtifactVersions.status} = 'finalization_failed'
          then 'Finalization failed; the accepted signature remains valid.'
        else null
      end`,
      isSyntheticFixture: applicationSigningCeremonies.isSyntheticFixture,
    })
    .from(applicationFinalArtifactVersions)
    .innerJoin(
      applicationSigningCeremonies,
      and(
        eq(
          applicationFinalArtifactVersions.signingCeremonyId,
          applicationSigningCeremonies.id,
        ),
        eq(
          applicationFinalArtifactVersions.applicationId,
          applicationSigningCeremonies.applicationId,
        ),
        eq(
          applicationFinalArtifactVersions.organizationId,
          applicationSigningCeremonies.organizationId,
        ),
      ),
    )
    .where(
      and(
        eq(applicationFinalArtifactVersions.applicationId, applicationId),
        eq(
          applicationFinalArtifactVersions.organizationId,
          appContext.organization.id,
        ),
      ),
    )
    .orderBy(desc(applicationFinalArtifactVersions.artifactVersion));

  return {
    applicationId,
    packetPackage: application.packetSetup?.packetPackage ?? null,
    relevant: Boolean(row?.acceptedCeremony || row?.id),
    state,
    versions,
    artifactVersion:
      row?.id && row.artifactVersion !== null
        ? {
            id: row.id,
            version: row.artifactVersion,
            finalizedAt: finalized ? row.finalizedAt : null,
            failureCode: state === "failed" ? "finalization_failed" : null,
            isSyntheticFixture: row.isSyntheticFixture === true,
            signedApplication: { available: finalized },
            signatureCertificate: { available: finalized },
          }
        : null,
  };
}

export async function getFiservFinalArtifactDownload({
  appContext,
  applicationId,
  artifactVersionId,
  kind,
}: {
  appContext: FiservFinalizationInput["appContext"];
  applicationId: string;
  artifactVersionId: string;
  kind: FiservFinalArtifactDownloadKind;
}) {
  const application = await getApplicationForOrganization({
    applicationId,
    appContext,
  });

  if (!application) {
    return null;
  }

  const result = await getDb().execute<{
    storageKey: string;
    checksumSha256: string;
    sizeBytes: number;
    mimeType: string;
    safeFilename: string;
  }>(sql`
    select
      object.storage_key as "storageKey",
      object.checksum_sha256 as "checksumSha256",
      object.size_bytes as "sizeBytes",
      object.mime_type as "mimeType",
      object.safe_filename as "safeFilename"
    from application_final_artifact_objects as object
    inner join application_final_artifact_versions as version
      on version.id = object.artifact_version_id
     and version.application_id = object.application_id
     and version.organization_id = object.organization_id
    inner join application_signing_ceremonies as ceremony
      on ceremony.id = version.signing_ceremony_id
     and ceremony.application_id = version.application_id
     and ceremony.organization_id = version.organization_id
    where object.application_id = ${applicationId}
      and object.artifact_version_id = ${artifactVersionId}
      and object.organization_id = ${appContext.organization.id}
      and object.kind = ${kind}::application_final_artifact_object_kind
      and object.status = 'stored'
      and version.status = 'finalized'
      and version.finalized_at is not null
      and ceremony.status = 'finalized'
      and (
        select count(*) filter (
          where pair.status = 'stored'
            and (
              (pair.kind = 'signed_pdf'
                and pair.checksum_sha256 = version.signed_pdf_checksum_sha256)
              or (pair.kind = 'esignature_certificate'
                and pair.checksum_sha256 = version.certificate_checksum_sha256)
            )
        )
        from application_final_artifact_objects as pair
        where pair.artifact_version_id = version.id
          and pair.application_id = version.application_id
          and pair.organization_id = version.organization_id
      ) = 2
    limit 1
  `);
  const object = result.rows[0];

  if (!object) {
    return null;
  }

  const blob = await readVerifiedFiservFinalArtifactObject({
    storageKey: object.storageKey,
    checksumSha256: object.checksumSha256,
    sizeBytes: object.sizeBytes,
  });
  if (!blob) {
    return null;
  }

  return {
    bytes: blob.bytes,
    mimeType: object.mimeType,
    safeFilename: object.safeFilename,
    sizeBytes: object.sizeBytes,
  };
}

export async function voidFiservFinalArtifactVersion({
  appContext,
  applicationId,
  artifactVersionId,
}: {
  appContext: FiservFinalizationInput["appContext"];
  applicationId: string;
  artifactVersionId: string;
}) {
  if (!isAdmin(appContext)) {
    return {
      ok: false as const,
      status: 403 as const,
      code: "admin_required",
      message: "Only admins can void finalized Fiserv artifacts.",
    };
  }

  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId,
  });

  if (!activeApplication.ok) {
    return {
      ok: false as const,
      status: 400 as const,
      code: "application_archived",
      message: activeApplication.error,
    };
  }

  const application = await getApplicationForOrganization({
    applicationId,
    appContext,
  });

  if (!application) {
    return {
      ok: false as const,
      status: 404 as const,
      code: "application_not_found",
      message: "Application was not found.",
    };
  }

  const now = new Date();
  const [updated] = await getDb()
    .update(applicationFinalArtifactVersions)
    .set({
      status: "voided",
      updatedAt: now,
    })
    .where(
      and(
        eq(applicationFinalArtifactVersions.id, artifactVersionId),
        eq(applicationFinalArtifactVersions.applicationId, applicationId),
        eq(
          applicationFinalArtifactVersions.organizationId,
          appContext.organization.id,
        ),
      ),
    )
    .returning({ id: applicationFinalArtifactVersions.id });

  return updated
    ? { ok: true as const, artifactVersionId: updated.id }
    : {
        ok: false as const,
        status: 404 as const,
        code: "artifact_version_not_found",
        message: "Artifact version was not found.",
      };
}
