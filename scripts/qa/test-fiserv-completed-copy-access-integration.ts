import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { del, list, put } from "@vercel/blob";
import { config } from "dotenv";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import {
  applicationCompletedCopyCredentials,
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationPacketSetups,
  applicationRecipients,
  applicationSigningCeremonies,
  applicationSigningInputSnapshots,
  applications,
  individualPacketCompletionLinks,
  onlineApplicationForms,
  organizationMemberships,
  organizations,
  publicSubmissionSessions,
  users,
  type ApplicationFinalArtifactMetadataSnapshot,
  type ApplicationSigningCeremonyEvidenceSnapshot,
  type ApplicationSigningInputSnapshotProvenance,
  type IndividualPacketSetupSnapshot,
} from "@/db/schema";
import { canCreateFullStandardDraftPilot } from "@/modules/applications/full-standard-draft-pilot";
import { sha256Hex } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { getFiservCompletedCopyArtifactState } from "@/modules/applications/fiserv-final-artifacts/completed-copy";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";
import {
  downloadFiservCompletedCopy as downloadFiservCompletedCopyForRoute,
  getFiservCompletedCopyBrowserHandoff,
  issueFiservCompletedCopyCredential,
  reissueFiservCompletedCopyCredential,
  resolveFiservSignedCompletionAccess,
  revokeAllFiservCompletedCopyCredentials,
  revokeFiservCompletedCopyCredential,
} from "@/modules/online-forms/fiserv-completed-copy-access";
import {
  COMPLETED_COPY_COOKIE_NAME,
  generatePublicCompletionLinkToken,
  generatePublicSessionToken,
  hashCompletedCopyToken,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
  isCompletedCopyToken,
} from "@/modules/online-forms/session-tokens";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

type ArtifactState =
  | "preparing"
  | "failed"
  | "ready"
  | "inconsistent"
  | "stale";

type LineageFixture = {
  organizationId: string;
  applicationId: string;
  ceremonyId: string;
  completionLinkId: string;
  sessionId: string;
  snapshotId: string;
  artifactVersionId: string | null;
  routeToken: string;
  sessionToken: string;
  signedPdfBytes: Buffer;
  certificateBytes: Buffer;
  signedPdfStorageKey: string | null;
  certificateStorageKey: string | null;
};

const runId = randomUUID();
const organizationId = randomUUID();
const userId = randomUUID();
const blobKeys = new Set<string>();
const db = getDb();

function setupSnapshot({
  signatureRequired,
  packetPackage,
  createdFrom,
}: {
  signatureRequired: boolean;
  packetPackage: string;
  createdFrom: "applications_new" | "applications_detail";
}): IndividualPacketSetupSnapshot {
  return {
    sourceType: "individual_packet",
    sourceLabel: `10N-557 ${runId}`,
    productType: "payment_processing",
    packetPackage,
    processorTarget: packetPackage === "fiserv" ? "fiserv" : "other",
    signatureRequired,
    sourceMetadata: { createdFrom, mode: "individual_packet" },
  };
}

async function uploadPrivatePdf(storageKey: string, bytes: Buffer) {
  const result = await put(storageKey, bytes, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/pdf",
    token: getBlobReadWriteToken(),
  });
  blobKeys.add(result.pathname);
  return result;
}

function artifactMetadata({
  snapshotId,
  snapshotRevision,
  logicalFingerprint,
  protectedFingerprint,
  sourceChecksum,
  sourceSize,
  evidenceFingerprint,
  provenance,
}: {
  snapshotId: string;
  snapshotRevision: number;
  logicalFingerprint: string;
  protectedFingerprint: string;
  sourceChecksum: string;
  sourceSize: number;
  evidenceFingerprint: string;
  provenance: ApplicationSigningInputSnapshotProvenance;
}): ApplicationFinalArtifactMetadataSnapshot {
  return {
    sourceSnapshot: {
      id: snapshotId,
      revision: snapshotRevision,
      logicalFingerprint,
      protectedMaterialFingerprint: protectedFingerprint,
      signablePdfChecksumSha256: sourceChecksum,
      signablePdfSizeBytes: sourceSize,
    },
    template: {
      id: provenance.template.id,
      version: provenance.template.version,
      checksumSha256: provenance.template.checksumSha256,
    },
    mapping: {
      id: provenance.mapping.id,
      version: provenance.mapping.version,
      checksumSha256: provenance.mapping.checksumSha256,
      fingerprint: provenance.mapping.checksumSha256,
    },
    acceptedExecutionContractVersion:
      "fiserv_full_standard_accepted_execution_v1",
    ceremonyVersion: "qa-ceremony-v1",
    disclosureVersion: "qa-disclosure-v1",
    signatureRendererVersion: "qa-signature-renderer-v1",
    certificateFormatVersion: "qa-certificate-v1",
    signedDateFormatterVersion: "qa-signed-date-v1",
    finalCompositionVersion: "qa-composition-v1",
    signatureAppearanceFingerprint: sha256Hex(`appearance:${runId}`),
    applicationDataSnapshotFingerprint: sha256Hex(`application:${runId}`),
    signerEvidenceFingerprint: evidenceFingerprint,
    productionGates: {
      cursiveFontApproved: false,
      fiservAcceptanceApproved: false,
      legalDisclosureApproved: false,
      ipUserAgentPostureApproved: false,
    },
  };
}

async function createLineageFixture(
  state: ArtifactState,
  options: {
    artifactVersion?: number;
    priorMetadataShape?: boolean;
    syntheticCeremony?: boolean;
    inconsistentLineage?: boolean;
  } = {},
): Promise<LineageFixture> {
  const applicationId = randomUUID();
  const recipientId = randomUUID();
  const completionLinkId = randomUUID();
  const sessionId = randomUUID();
  const snapshotId = randomUUID();
  const ceremonyId = randomUUID();
  const artifactVersionId = state === "preparing" ? null : randomUUID();
  const routeToken = generatePublicCompletionLinkToken();
  const sessionToken = generatePublicSessionToken();
  const snapshotRevision = 7;
  const completedAt = new Date("2026-08-07T14:00:00.000Z");
  const sourceBytes = Buffer.from(`%PDF-1.4\n10N-557 source ${applicationId}\n%%EOF`);
  const sourceChecksum = sha256Hex(sourceBytes);
  const logicalFingerprint = sha256Hex(`logical:${applicationId}`);
  const protectedFingerprint = sha256Hex(`protected:${applicationId}`);
  const evidenceFingerprint = sha256Hex(`evidence:${applicationId}`);
  const templateChecksum = sha256Hex(`template:${applicationId}`);
  const mappingChecksum = sha256Hex(`mapping:${applicationId}`);
  const provenance: ApplicationSigningInputSnapshotProvenance = {
    source: "full_standard_review",
    fiservApplicationFieldContractVersion: 3,
    applicationId,
    organizationId,
    applicationSigningInputRevision: snapshotRevision,
    completionLinkId,
    publicSubmissionSessionId: sessionId,
    packetSetupId: applicationId,
    primarySignerRecipientId: recipientId,
    signingContract: {
      signatureRequired: true,
      signerIsOwner: true,
      configuredOwnerCount: 1,
    },
    pricingId: null,
    pricingFingerprint: sha256Hex(`pricing:${applicationId}`),
    template: {
      id: "historic-template",
      version: "historic-v1",
      checksumSha256: templateChecksum,
      pageCount: 9,
      inventoryFingerprint: sha256Hex(`inventory:${applicationId}`),
    },
    mapping: {
      id: "historic-mapping",
      version: "historic-v1",
      checksumSha256: mappingChecksum,
    },
    signedReview: {
      contractVersion: "historic-review-v1",
      resources: [],
    },
    capturedAt: completedAt.toISOString(),
  };
  const evidence: ApplicationSigningCeremonyEvidenceSnapshot = {
    source: "production",
    signingMode: "typed",
    signerTypedLegalName: "Avery Merchant",
    confirmedInitials: "AM",
    signerEmail: `merchant-${applicationId}@example.test`,
    signerTitle: "President",
    signerAuthority: "owner",
    signerAuthorityOtherExplanation: null,
    authorityAffirmed: true,
    esignConsentAccepted: true,
    disclosureVersion: "qa-disclosure-v1",
    ceremonyVersion: "qa-ceremony-v1",
    completedAt: completedAt.toISOString(),
    timezone: "America/New_York",
    fullStandard: {
      contractVersion: "fiserv_full_standard_accepted_execution_v1",
      organizationId,
      applicationId,
      completionLinkId,
      publicSubmissionSessionId: sessionId,
      packetSetupId: applicationId,
      primarySignerRecipientId: recipientId,
      applicationReference: `QA-${applicationId.slice(0, 8)}`,
      businessName: `10N-557 ${state} Merchant LLC`,
      snapshot: {
        id: snapshotId,
        revision: snapshotRevision,
        applicationSigningInputRevision: snapshotRevision,
        signablePdfChecksumSha256: sourceChecksum,
        signablePdfSizeBytes: sourceBytes.byteLength,
        logicalFingerprint,
        protectedMaterialFingerprint: protectedFingerprint,
      },
      template: provenance.template,
      mapping: provenance.mapping,
      signedReview: provenance.signedReview,
      signer: {
        name: "Avery Merchant",
        email: `merchant-${applicationId}@example.test`,
        title: "President",
        authority: "owner",
      },
    },
  };
  if (options.inconsistentLineage && evidence.source === "production") {
    evidence.fullStandard.snapshot.logicalFingerprint = sha256Hex(
      `mismatched-logical:${applicationId}`,
    );
  }

  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    processorTarget: "later-mutated-non-fiserv",
    status: "closed",
    signingInputRevision: snapshotRevision + 4,
  });
  await db.insert(applicationRecipients).values({
    id: recipientId,
    organizationId,
    applicationId,
    firstName: "Avery",
    lastName: "Merchant",
    email: `merchant-${applicationId}@example.test`,
    signerTitle: "President",
  });
  await db.insert(applicationPacketSetups).values({
    id: applicationId,
    organizationId,
    applicationId,
    packetPackage: "later-mutated-package",
    assignedAgentUserId: userId,
    signatureRequired: false,
    primarySignerRecipientId: recipientId,
    signerIsOwner: false,
    configuredOwnerCount: 2,
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: completionLinkId,
    organizationId,
    applicationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    tokenHash: hashPublicCompletionLinkToken(routeToken),
    status: "active",
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    setupSnapshot: setupSnapshot({
      signatureRequired: true,
      packetPackage: "fiserv",
      createdFrom: "applications_detail",
    }),
  });
  await db.insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    individualPacketCompletionLinkId: completionLinkId,
    sourceType: "individual_packet",
    status: "submitted",
    sessionTokenHash: hashPublicSessionToken(sessionToken),
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    submittedAt: completedAt,
    convertedApplicationId: applicationId,
  });
  await db.insert(applicationSigningInputSnapshots).values({
    id: snapshotId,
    organizationId,
    applicationId,
    revision: snapshotRevision,
    status: "invalidated",
    buildToken: randomUUID(),
    ordinaryValues: {},
    provenance,
    logicalFingerprint,
    protectedMaterialFingerprint: protectedFingerprint,
    signablePdfStorageKey: `private/source/${snapshotId}.pdf`,
    signablePdfChecksumSha256: sourceChecksum,
    signablePdfSizeBytes: sourceBytes.byteLength,
    signablePdfStoredAt: completedAt,
    activatedAt: completedAt,
    invalidatedAt: new Date("2026-08-07T15:00:00.000Z"),
    invalidationReason: "post-finalization mutable change",
  });
  await db.insert(applicationSigningCeremonies).values({
    id: ceremonyId,
    organizationId,
    applicationId,
    applicationRecipientId: recipientId,
    publicSubmissionSessionId: sessionId,
    individualPacketCompletionLinkId: completionLinkId,
    signingInputSnapshotId: snapshotId,
    signingInputSnapshotRevision: snapshotRevision,
    status:
      state === "preparing"
        ? "signed_pending_finalization"
        : state === "failed"
          ? "finalization_failed"
          : "finalized",
    signerTypedLegalName: "Avery Merchant",
    confirmedInitials: "AM",
    signerEmail: `merchant-${applicationId}@example.test`,
    signerTitle: "President",
    signerAuthority: "owner",
    authorityAffirmedAt: completedAt,
    esignConsentAcceptedAt: completedAt,
    disclosureVersion: "qa-disclosure-v1",
    ceremonyVersion: "qa-ceremony-v1",
    completedAt,
    timezone: "America/New_York",
    evidenceFingerprint,
    evidenceSnapshot: evidence,
    isSyntheticFixture: options.syntheticCeremony ?? false,
    createdByUserId: userId,
  });

  let signedPdfStorageKey: string | null = null;
  let certificateStorageKey: string | null = null;
  const signedPdfBytes = Buffer.from(
    `%PDF-1.4\n10N-557 signed ${applicationId}\n%%EOF`,
  );
  const certificateBytes = Buffer.from(
    `%PDF-1.4\n10N-557 certificate ${applicationId}\n%%EOF`,
  );

  if (artifactVersionId) {
    const metadata = artifactMetadata({
      snapshotId,
      snapshotRevision,
      logicalFingerprint,
      protectedFingerprint,
      sourceChecksum,
      sourceSize: sourceBytes.byteLength,
      evidenceFingerprint,
      provenance,
    });
    if (options.priorMetadataShape) {
      delete metadata.sourceSnapshot;
      delete metadata.acceptedExecutionContractVersion;
      delete metadata.mapping.id;
      delete metadata.mapping.version;
      delete metadata.mapping.checksumSha256;
    }
    const signedChecksum = sha256Hex(signedPdfBytes);
    const certificateChecksum = sha256Hex(certificateBytes);
    await db.insert(applicationFinalArtifactVersions).values({
      id: artifactVersionId,
      organizationId,
      applicationId,
      signingCeremonyId: ceremonyId,
      artifactVersion: options.artifactVersion ?? 1,
      status:
        state === "failed"
          ? "finalization_failed"
          : state === "stale"
            ? "superseded"
            : "finalized",
      finalizationFingerprint: sha256Hex(`finalization:${applicationId}`),
      templateId: provenance.template.id,
      templateVersion: provenance.template.version,
      templateChecksumSha256: provenance.template.checksumSha256,
      mappingFingerprint: provenance.mapping.checksumSha256,
      disclosureVersion: "qa-disclosure-v1",
      ceremonyVersion: "qa-ceremony-v1",
      signatureRendererVersion: metadata.signatureRendererVersion,
      signatureAppearanceFingerprint: metadata.signatureAppearanceFingerprint,
      applicationDataSnapshotFingerprint:
        metadata.applicationDataSnapshotFingerprint,
      signerEvidenceFingerprint: evidenceFingerprint,
      signedPdfChecksumSha256: state === "failed" ? null : signedChecksum,
      certificateChecksumSha256:
        state === "failed" ? null : certificateChecksum,
      metadataSnapshot: metadata,
      finalizedAt: state === "failed" ? null : completedAt,
      failureCode: state === "failed" ? "qa_failure" : null,
      failureMessage: state === "failed" ? "Synthetic failure" : null,
    });

    if (state === "ready" || state === "inconsistent" || state === "stale") {
      signedPdfStorageKey = `applications/${applicationId}/fiserv-final-artifacts/${artifactVersionId}/attempts/${randomUUID()}/signed-fiserv-mpa.pdf`;
      certificateStorageKey = `applications/${applicationId}/fiserv-final-artifacts/${artifactVersionId}/attempts/${randomUUID()}/esignature-certificate.pdf`;
      const signedBlob = await uploadPrivatePdf(
        signedPdfStorageKey,
        signedPdfBytes,
      );
      await db.insert(applicationFinalArtifactObjects).values({
        organizationId,
        applicationId,
        artifactVersionId,
        kind: "signed_pdf",
        storageKey: signedBlob.pathname,
        storageVersion: signedBlob.etag,
        mimeType: "application/pdf",
        safeFilename: `internal-${applicationId}.pdf`,
        sizeBytes: signedPdfBytes.byteLength,
        checksumSha256: signedChecksum,
        status: "stored",
        storedAt: completedAt,
      });

      if (state === "ready" || state === "stale") {
        const certificateBlob = await uploadPrivatePdf(
          certificateStorageKey,
          certificateBytes,
        );
        await db.insert(applicationFinalArtifactObjects).values({
          organizationId,
          applicationId,
          artifactVersionId,
          kind: "esignature_certificate",
          storageKey: certificateBlob.pathname,
          storageVersion: certificateBlob.etag,
          mimeType: "application/pdf",
          safeFilename: `internal-certificate-${applicationId}.pdf`,
          sizeBytes: certificateBytes.byteLength,
          checksumSha256: certificateChecksum,
          status: "stored",
          storedAt: completedAt,
        });
      }
    }
  }

  return {
    organizationId,
    applicationId,
    ceremonyId,
    completionLinkId,
    sessionId,
    snapshotId,
    artifactVersionId,
    routeToken,
    sessionToken,
    signedPdfBytes,
    certificateBytes,
    signedPdfStorageKey,
    certificateStorageKey,
  };
}

async function createUnacceptedPacket({
  signatureRequired,
  packetPackage,
  createdFrom,
}: {
  signatureRequired: boolean;
  packetPackage: string;
  createdFrom: "applications_new" | "applications_detail";
}) {
  const applicationId = randomUUID();
  const completionLinkId = randomUUID();
  const sessionId = randomUUID();
  const routeToken = generatePublicCompletionLinkToken();
  const sessionToken = generatePublicSessionToken();
  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    processorTarget: packetPackage === "fiserv" ? "fiserv" : "other",
    status: "submitted",
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: completionLinkId,
    organizationId,
    applicationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    tokenHash: hashPublicCompletionLinkToken(routeToken),
    status: "active",
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    setupSnapshot: setupSnapshot({
      signatureRequired,
      packetPackage,
      createdFrom,
    }),
  });
  await db.insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    individualPacketCompletionLinkId: completionLinkId,
    sourceType: "individual_packet",
    status: "submitted",
    sessionTokenHash: hashPublicSessionToken(sessionToken),
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    submittedAt: new Date(),
    convertedApplicationId: applicationId,
  });
  return { routeToken, sessionToken, applicationId };
}

async function createReusableSession() {
  const formId = randomUUID();
  const applicationId = randomUUID();
  const sessionToken = generatePublicSessionToken();
  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    processorTarget: "fiserv",
    status: "submitted",
  });
  await db.insert(onlineApplicationForms).values({
    id: formId,
    organizationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    name: `10N-557 reusable ${runId}`,
    slug: `10n-557-${runId}`,
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired: true,
    status: "published",
  });
  await db.insert(publicSubmissionSessions).values({
    organizationId,
    onlineApplicationFormId: formId,
    sourceType: "evergreen_online_form",
    status: "submitted",
    sessionTokenHash: hashPublicSessionToken(sessionToken),
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    submittedAt: new Date(),
    convertedApplicationId: applicationId,
  });
  return { routeToken: generatePublicCompletionLinkToken(), sessionToken };
}

async function credentialRows(applicationId: string) {
  return db
    .select()
    .from(applicationCompletedCopyCredentials)
    .where(eq(applicationCompletedCopyCredentials.applicationId, applicationId));
}

async function cleanup() {
  if (blobKeys.size > 0) {
    await del([...blobKeys], { token: getBlobReadWriteToken() }).catch(
      () => undefined,
    );
  }
  await db
    .delete(applicationCompletedCopyCredentials)
    .where(eq(applicationCompletedCopyCredentials.organizationId, organizationId));
  await db
    .delete(applicationFinalArtifactObjects)
    .where(eq(applicationFinalArtifactObjects.organizationId, organizationId));
  await db
    .delete(applicationFinalArtifactVersions)
    .where(eq(applicationFinalArtifactVersions.organizationId, organizationId));
  await db
    .delete(applicationSigningCeremonies)
    .where(eq(applicationSigningCeremonies.organizationId, organizationId));
  await db
    .delete(onlineApplicationForms)
    .where(eq(onlineApplicationForms.organizationId, organizationId));
  await db.delete(organizations).where(eq(organizations.id, organizationId));
  await db.delete(users).where(eq(users.id, userId));

  assert.equal(
    (
      await db
        .select({ id: applications.id })
        .from(applications)
        .where(eq(applications.organizationId, organizationId))
    ).length,
    0,
  );
  assert.equal(
    (
      await db
        .select({ id: applicationCompletedCopyCredentials.id })
        .from(applicationCompletedCopyCredentials)
        .where(
          eq(
            applicationCompletedCopyCredentials.organizationId,
            organizationId,
          ),
        )
    ).length,
    0,
  );
  assert.equal(
    (
      await db
        .select({ id: applicationFinalArtifactVersions.id })
        .from(applicationFinalArtifactVersions)
        .where(eq(applicationFinalArtifactVersions.organizationId, organizationId))
    ).length,
    0,
  );
  assert.equal(
    (
      await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
    ).length,
    0,
  );
  const remainingBlobKeys: string[] = [];
  for (const prefix of [...blobKeys].map((key) => key.split("/attempts/")[0])) {
    const page = await list({
      prefix,
      token: getBlobReadWriteToken(),
      limit: 1000,
    });
    remainingBlobKeys.push(...page.blobs.map((blob) => blob.pathname));
  }
  assert.deepEqual(remainingBlobKeys, []);
}

async function main() {
  assert.equal(
    process.env.FISERV_COMPLETED_COPY_INTEGRATION_ALLOW,
    "1",
    "Set FISERV_COMPLETED_COPY_INTEGRATION_ALLOW=1 for Development-only proof.",
  );
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.error(`Verified ${describeFullStandardSetupIntegrationTarget(target.target)}.`);

  await db.insert(organizations).values({
    id: organizationId,
    name: `10N-557 QA ${runId}`,
    slug: `10n-557-${runId}`,
  });
  await db.insert(users).values({
    id: userId,
    email: `10n-557-${runId}@example.test`,
    name: "10N-557 QA Agent",
  });
  await db.insert(organizationMemberships).values({
    organizationId,
    userId,
    role: "admin",
    status: "active",
  });

  try {
    const ready = await createLineageFixture("ready");
    const downloadFiservCompletedCopy = (
      input: Omit<
        Parameters<typeof downloadFiservCompletedCopyForRoute>[0],
        "routeToken"
      >,
    ) =>
      downloadFiservCompletedCopyForRoute({
        ...input,
        routeToken: ready.routeToken,
      });
    const preparing = await createLineageFixture("preparing");
    const failed = await createLineageFixture("failed");
    const inconsistent = await createLineageFixture("inconsistent");
    const stale = await createLineageFixture("stale");
    const previousShape = await createLineageFixture("ready", {
      artifactVersion: 7,
      priorMetadataShape: true,
    });
    const syntheticCeremony = await createLineageFixture("ready", {
      syntheticCeremony: true,
    });
    const inconsistentLineage = await createLineageFixture("ready", {
      inconsistentLineage: true,
    });

    // 743 same-link access belongs only to acquired canonical Applications.
    // Existing signing and prior artifact metadata retain the cookie boundary.
    for (const historical of [ready, previousShape]) {
      assert.equal(await resolveFiservSignedCompletionAccess({ routeToken: historical.routeToken }), null);
      assert.equal(await issueFiservCompletedCopyCredential({ routeToken: historical.routeToken }), null);
    }
    const mutableIndependentState = await resolveFiservSignedCompletionAccess({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.equal(mutableIndependentState?.signedCopyStatus, "ready");
    assert.equal(
      (
        await getFiservCompletedCopyArtifactState({
          scope: mutableIndependentState!.scope,
        })
      )?.status,
      "ready",
    );
    assert.equal(
      (
        await resolveFiservSignedCompletionAccess({
          routeToken: preparing.routeToken,
          rawSessionToken: preparing.sessionToken,
        })
      )?.signedCopyStatus,
      "preparing",
    );
    assert.equal(
      await issueFiservCompletedCopyCredential({
        routeToken: preparing.routeToken,
        rawSessionToken: preparing.sessionToken,
      }),
      null,
    );
    assert.equal(
      (
        await resolveFiservSignedCompletionAccess({
          routeToken: failed.routeToken,
          rawSessionToken: failed.sessionToken,
        })
      )?.signedCopyStatus,
      "issue",
    );
    assert.equal(
      await issueFiservCompletedCopyCredential({
        routeToken: failed.routeToken,
        rawSessionToken: failed.sessionToken,
      }),
      null,
    );
    assert.equal(
      (
        await resolveFiservSignedCompletionAccess({
          routeToken: inconsistent.routeToken,
          rawSessionToken: inconsistent.sessionToken,
        })
      )?.signedCopyStatus,
      "issue",
    );
    assert.equal(
      await issueFiservCompletedCopyCredential({
        routeToken: inconsistent.routeToken,
        rawSessionToken: inconsistent.sessionToken,
      }),
      null,
    );
    assert.equal(
      (
        await resolveFiservSignedCompletionAccess({
          routeToken: stale.routeToken,
          rawSessionToken: stale.sessionToken,
        })
      )?.signedCopyStatus,
      "issue",
    );
    assert.equal(
      await issueFiservCompletedCopyCredential({
        routeToken: stale.routeToken,
        rawSessionToken: stale.sessionToken,
      }),
      null,
    );
    const previousShapeIssued = await issueFiservCompletedCopyCredential({
      routeToken: previousShape.routeToken,
      rawSessionToken: previousShape.sessionToken,
    });
    assert.ok(previousShapeIssued);
    assert.deepEqual(
      (
        await downloadFiservCompletedCopyForRoute({
          rawToken: previousShapeIssued.rawToken,
          routeToken: previousShape.routeToken,
        })
      )?.bytes,
      previousShape.signedPdfBytes,
    );
    for (const deniedAcceptedLooking of [
      syntheticCeremony,
      inconsistentLineage,
    ]) {
      assert.equal(
        await issueFiservCompletedCopyCredential({
          routeToken: deniedAcceptedLooking.routeToken,
          rawSessionToken: deniedAcceptedLooking.sessionToken,
        }),
        null,
      );
    }

    for (const denied of [
      await createUnacceptedPacket({
        signatureRequired: false,
        packetPackage: "fiserv",
        createdFrom: "applications_detail",
      }),
      await createUnacceptedPacket({
        signatureRequired: true,
        packetPackage: "standard",
        createdFrom: "applications_detail",
      }),
      await createUnacceptedPacket({
        signatureRequired: true,
        packetPackage: "fiserv",
        createdFrom: "applications_new",
      }),
      await createReusableSession(),
    ]) {
      assert.equal(
        await issueFiservCompletedCopyCredential({
          routeToken: denied.routeToken,
          rawSessionToken: denied.sessionToken,
        }),
        null,
      );
    }

    const firstIssued = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(firstIssued);
    assert.equal(isCompletedCopyToken(firstIssued.rawToken), true);
    assert.equal(isCompletedCopyToken(`${"A".repeat(42)}B`), false);
    const firstRows = await credentialRows(ready.applicationId);
    assert.equal(firstRows.length, 1);
    assert.equal(firstRows[0].tokenHash, hashCompletedCopyToken(firstIssued.rawToken));
    assert.notEqual(firstRows[0].tokenHash, firstIssued.rawToken);
    assert.equal(
      Math.round(
        (firstRows[0].expiresAt.getTime() - firstRows[0].createdAt.getTime()) /
          86_400_000,
      ),
      30,
    );

    const readyHandoff = getFiservCompletedCopyBrowserHandoff({
      routeToken: ready.routeToken,
      rawToken: firstIssued.rawToken,
      expiresAt: firstIssued.expiresAt,
      secure: true,
    });
    const previousShapeHandoff = getFiservCompletedCopyBrowserHandoff({
      routeToken: previousShape.routeToken,
      rawToken: previousShapeIssued.rawToken,
      expiresAt: previousShapeIssued.expiresAt,
      secure: true,
    });
    const readyDownloadPath = readyHandoff.downloadPath;
    const previousShapeDownloadPath = previousShapeHandoff.downloadPath;
    assert.notEqual(readyDownloadPath, previousShapeDownloadPath);
    assert.notEqual(readyDownloadPath, "/forms/completed-copy/download");
    assert.notEqual(firstIssued.rawToken, previousShapeIssued.rawToken);
    assert.equal(readyDownloadPath.includes(firstIssued.rawToken), false);
    assert.equal(
      previousShapeDownloadPath.includes(previousShapeIssued.rawToken),
      false,
    );
    assert.equal(readyHandoff.cookie.path, readyHandoff.downloadPath);
    assert.equal(
      previousShapeHandoff.cookie.path,
      previousShapeHandoff.downloadPath,
    );
    assert.equal(readyHandoff.cookie.httpOnly, true);
    assert.equal(readyHandoff.cookie.secure, true);
    const sameBrowserCookies = [
      readyHandoff.cookie,
      previousShapeHandoff.cookie,
    ];
    assert.equal(
      new Set(sameBrowserCookies.map((cookie) => `${cookie.name}:${cookie.path}`))
        .size,
      2,
    );
    const cookieForPath = (requestPath: string) =>
      sameBrowserCookies.filter(
        (cookie) =>
          cookie.name === COMPLETED_COPY_COOKIE_NAME &&
          cookie.path === requestPath,
      );
    assert.deepEqual(cookieForPath(readyDownloadPath), [
      sameBrowserCookies[0],
    ]);
    assert.deepEqual(cookieForPath(previousShapeDownloadPath), [
      sameBrowserCookies[1],
    ]);
    assert.deepEqual(
      (
        await downloadFiservCompletedCopyForRoute({
          rawToken: firstIssued.rawToken,
          routeToken: ready.routeToken,
        })
      )?.bytes,
      ready.signedPdfBytes,
    );
    assert.deepEqual(
      (
        await downloadFiservCompletedCopyForRoute({
          rawToken: previousShapeIssued.rawToken,
          routeToken: previousShape.routeToken,
        })
      )?.bytes,
      previousShape.signedPdfBytes,
    );
    assert.equal(
      await downloadFiservCompletedCopyForRoute({
        rawToken: firstIssued.rawToken,
        routeToken: previousShape.routeToken,
      }),
      null,
    );
    assert.equal(
      await downloadFiservCompletedCopyForRoute({
        rawToken: previousShapeIssued.rawToken,
        routeToken: ready.routeToken,
      }),
      null,
    );
    const arbitraryCreatedAt = new Date();
    await assert.rejects(
      db.insert(applicationCompletedCopyCredentials).values({
        organizationId,
        applicationId: ready.applicationId,
        signingCeremonyId: ready.ceremonyId,
        tokenHash: hashCompletedCopyToken(generatePublicSessionToken()),
        expiresAt: new Date(
          arbitraryCreatedAt.getTime() + 31 * 86_400_000,
        ),
        createdAt: arbitraryCreatedAt,
        updatedAt: arbitraryCreatedAt,
      }),
    );

    const downloaded = await downloadFiservCompletedCopy({
      rawToken: firstIssued.rawToken,
    });
    assert.deepEqual(downloaded?.bytes, ready.signedPdfBytes);
    assert.notDeepEqual(downloaded?.bytes, ready.certificateBytes);
    assert.equal(await downloadFiservCompletedCopy({ rawToken: "malformed" }), null);
    assert.equal(
      await downloadFiservCompletedCopy({
        rawToken: generatePublicCompletionLinkToken(),
      }),
      null,
    );

    const beforePreCommitFailure = (
      await credentialRows(ready.applicationId)
    ).length;
    await assert.rejects(
      issueFiservCompletedCopyCredential({
        routeToken: ready.routeToken,
        rawSessionToken: ready.sessionToken,
        testHooks: {
          beforePersist: () => {
            throw new Error("Synthetic failure before credential commit.");
          },
        },
      }),
      /before credential commit/,
    );
    assert.equal(
      (await credentialRows(ready.applicationId)).length,
      beforePreCommitFailure,
    );

    let responseLossExecuteCount = 0;
    const responseLossDatabase = {
      execute: async <T extends Record<string, unknown>>(
        query: Parameters<typeof db.execute>[0],
      ) => {
        const result = await db.execute<T>(query);
        responseLossExecuteCount += 1;
        if (responseLossExecuteCount === 3) {
          throw new Error("Synthetic response loss after credential commit.");
        }
        return result;
      },
    } as Pick<typeof db, "execute">;
    await assert.rejects(
      issueFiservCompletedCopyCredential({
        routeToken: ready.routeToken,
        rawSessionToken: ready.sessionToken,
        database: responseLossDatabase,
      }),
      /Synthetic response loss after credential commit/,
    );
    const responseLossRetry = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(responseLossRetry);
    assert.equal(responseLossExecuteCount, 3);
    assert.equal((await credentialRows(ready.applicationId)).length, 3);

    let arrivals = 0;
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let bothArrived!: () => void;
    const arrivalBarrier = new Promise<void>((resolve) => {
      bothArrived = resolve;
    });
    const concurrentDbA = drizzle(neon(target.databaseUrl), { schema });
    const concurrentDbB = drizzle(neon(target.databaseUrl), { schema });
    const beforePersist = async () => {
      arrivals += 1;
      if (arrivals === 2) bothArrived();
      await released;
    };
    const concurrentA = issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
      database: concurrentDbA,
      testHooks: { beforePersist },
    });
    const concurrentB = issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
      database: concurrentDbB,
      testHooks: { beforePersist },
    });
    await arrivalBarrier;
    assert.equal(arrivals, 2);
    release();
    const concurrentResults = await Promise.all([concurrentA, concurrentB]);
    const concurrentResultA = concurrentResults[0];
    const concurrentResultB = concurrentResults[1];
    assert.ok(concurrentResultA);
    assert.ok(concurrentResultB);
    assert.notEqual(concurrentResultA.rawToken, concurrentResultB.rawToken);

    const reissueRaceSource = (
      await credentialRows(ready.applicationId)
    ).find(
      (row) =>
        row.tokenHash === hashCompletedCopyToken(concurrentResultA.rawToken),
    );
    assert.ok(reissueRaceSource);
    let reissueArrivals = 0;
    let releaseReissues!: () => void;
    const reissuesReleased = new Promise<void>((resolve) => {
      releaseReissues = resolve;
    });
    let bothReissuesArrived!: () => void;
    const reissueArrivalBarrier = new Promise<void>((resolve) => {
      bothReissuesArrived = resolve;
    });
    const beforeReissuePersist = async () => {
      reissueArrivals += 1;
      if (reissueArrivals === 2) bothReissuesArrived();
      await reissuesReleased;
    };
    const reissueScope = {
      organizationId,
      applicationId: ready.applicationId,
      ceremonyId: ready.ceremonyId,
      completionLinkId: ready.completionLinkId,
      publicSubmissionSessionId: ready.sessionId,
    };
    const concurrentReissueA = reissueFiservCompletedCopyCredential({
      credentialId: reissueRaceSource.id,
      scope: reissueScope,
      database: concurrentDbA,
      testHooks: { beforePersist: beforeReissuePersist },
    });
    const concurrentReissueB = reissueFiservCompletedCopyCredential({
      credentialId: reissueRaceSource.id,
      scope: reissueScope,
      database: concurrentDbB,
      testHooks: { beforePersist: beforeReissuePersist },
    });
    await reissueArrivalBarrier;
    assert.equal(reissueArrivals, 2);
    releaseReissues();
    const concurrentReissues = await Promise.all([
      concurrentReissueA,
      concurrentReissueB,
    ]);
    assert.ok(concurrentReissues[0]);
    assert.ok(concurrentReissues[1]);
    assert.notEqual(
      concurrentReissues[0].rawToken,
      concurrentReissues[1].rawToken,
    );
    assert.equal(
      await downloadFiservCompletedCopy({
        rawToken: concurrentResultA.rawToken,
      }),
      null,
    );
    assert.ok(
      await downloadFiservCompletedCopy({
        rawToken: concurrentReissues[0].rawToken,
      }),
    );
    assert.ok(
      await downloadFiservCompletedCopy({
        rawToken: concurrentReissues[1].rawToken,
      }),
    );

    const activeBeforeRevoke = await credentialRows(ready.applicationId);
    const firstCredential = activeBeforeRevoke.find(
      (row) => row.tokenHash === hashCompletedCopyToken(firstIssued.rawToken),
    );
    assert.ok(firstCredential);
    assert.equal(
      await revokeFiservCompletedCopyCredential({
        credentialId: firstCredential.id,
        scope: {
          organizationId,
          applicationId: ready.applicationId,
          ceremonyId: ready.ceremonyId,
        },
      }),
      true,
    );
    assert.equal(
      await downloadFiservCompletedCopy({ rawToken: firstIssued.rawToken }),
      null,
    );
    await assert.rejects(
      db
        .update(applicationCompletedCopyCredentials)
        .set({ revokedAt: null })
        .where(eq(applicationCompletedCopyCredentials.id, firstCredential.id)),
    );

    const reissued = await reissueFiservCompletedCopyCredential({
      credentialId: firstCredential.id,
      scope: {
        organizationId,
        applicationId: ready.applicationId,
        ceremonyId: ready.ceremonyId,
        completionLinkId: ready.completionLinkId,
        publicSubmissionSessionId: ready.sessionId,
      },
    });
    assert.ok(reissued);
    assert.ok(await downloadFiservCompletedCopy({ rawToken: reissued.rawToken }));
    const ambiguousReissueRetry = await reissueFiservCompletedCopyCredential({
      credentialId: firstCredential.id,
      scope: {
        organizationId,
        applicationId: ready.applicationId,
        ceremonyId: ready.ceremonyId,
        completionLinkId: ready.completionLinkId,
        publicSubmissionSessionId: ready.sessionId,
      },
    });
    assert.ok(ambiguousReissueRetry);
    assert.notEqual(reissued.rawToken, ambiguousReissueRetry.rawToken);

    const revokeReissueSourceIssued =
      await issueFiservCompletedCopyCredential({
        routeToken: ready.routeToken,
        rawSessionToken: ready.sessionToken,
      });
    assert.ok(revokeReissueSourceIssued);
    const revokeReissueSource = (
      await credentialRows(ready.applicationId)
    ).find(
      (row) =>
        row.tokenHash ===
        hashCompletedCopyToken(revokeReissueSourceIssued.rawToken),
    );
    assert.ok(revokeReissueSource);
    let reissueReached!: () => void;
    const reissueReachedBarrier = new Promise<void>((resolve) => {
      reissueReached = resolve;
    });
    let releaseRevokedReissue!: () => void;
    const revokedReissueReleased = new Promise<void>((resolve) => {
      releaseRevokedReissue = resolve;
    });
    const revokeRacingReissue = reissueFiservCompletedCopyCredential({
      credentialId: revokeReissueSource.id,
      scope: reissueScope,
      database: concurrentDbA,
      testHooks: {
        beforePersist: async () => {
          reissueReached();
          await revokedReissueReleased;
        },
      },
    });
    await reissueReachedBarrier;
    assert.equal(
      await revokeFiservCompletedCopyCredential({
        credentialId: revokeReissueSource.id,
        scope: {
          organizationId,
          applicationId: ready.applicationId,
          ceremonyId: ready.ceremonyId,
        },
      }),
      true,
    );
    releaseRevokedReissue();
    const revokeRaceReissued = await revokeRacingReissue;
    assert.ok(revokeRaceReissued);
    assert.equal(
      await downloadFiservCompletedCopy({
        rawToken: revokeReissueSourceIssued.rawToken,
      }),
      null,
    );
    assert.ok(
      await downloadFiservCompletedCopy({
        rawToken: revokeRaceReissued.rawToken,
      }),
    );

    const expiredRaw = generatePublicSessionToken();
    const expiredCreatedAt = new Date(Date.now() - 31 * 86_400_000);
    await db.insert(applicationCompletedCopyCredentials).values({
      organizationId,
      applicationId: ready.applicationId,
      signingCeremonyId: ready.ceremonyId,
      tokenHash: hashCompletedCopyToken(expiredRaw),
      expiresAt: new Date(expiredCreatedAt.getTime() + 30 * 86_400_000),
      createdAt: expiredCreatedAt,
      updatedAt: expiredCreatedAt,
    });
    assert.equal(await downloadFiservCompletedCopy({ rawToken: expiredRaw }), null);

    const raceIssued = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(raceIssued);
    const raceCredential = (await credentialRows(ready.applicationId)).find(
      (row) => row.tokenHash === hashCompletedCopyToken(raceIssued.rawToken),
    );
    assert.ok(raceCredential);
    let blobReadReached!: () => void;
    const blobReadBarrier = new Promise<void>((resolve) => {
      blobReadReached = resolve;
    });
    let releaseDownload!: () => void;
    const downloadReleased = new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    const racingDownload = downloadFiservCompletedCopy({
      rawToken: raceIssued.rawToken,
      testHooks: {
        afterBlobRead: async () => {
          blobReadReached();
          await downloadReleased;
        },
      },
    });
    await blobReadBarrier;
    await revokeFiservCompletedCopyCredential({
      credentialId: raceCredential.id,
      scope: {
        organizationId,
        applicationId: ready.applicationId,
        ceremonyId: ready.ceremonyId,
      },
    });
    releaseDownload();
    assert.equal(await racingDownload, null);

    const expiryRaceIssued = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(expiryRaceIssued);
    let expiryRaceNow = new Date(expiryRaceIssued.expiresAt.getTime() - 1);
    const expiryRacingDownload = await downloadFiservCompletedCopy({
      rawToken: expiryRaceIssued.rawToken,
      now: () => expiryRaceNow,
      testHooks: {
        afterBlobRead: () => {
          expiryRaceNow = new Date(expiryRaceIssued.expiresAt);
        },
      },
    });
    assert.equal(expiryRacingDownload, null);

    const identityIssued = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(identityIssued);
    let identityReadReached!: () => void;
    const identityReadBarrier = new Promise<void>((resolve) => {
      identityReadReached = resolve;
    });
    let releaseIdentityDownload!: () => void;
    const identityDownloadReleased = new Promise<void>((resolve) => {
      releaseIdentityDownload = resolve;
    });
    const identityRacingDownload = downloadFiservCompletedCopy({
      rawToken: identityIssued.rawToken,
      testHooks: {
        afterBlobRead: async () => {
          identityReadReached();
          await identityDownloadReleased;
        },
      },
    });
    await identityReadBarrier;
    const [persistedSignedPdf] = await db
      .select()
      .from(applicationFinalArtifactObjects)
      .where(
        and(
          eq(applicationFinalArtifactObjects.applicationId, ready.applicationId),
          eq(applicationFinalArtifactObjects.kind, "signed_pdf"),
        ),
      );
    assert.ok(persistedSignedPdf);
    await db
      .delete(applicationFinalArtifactObjects)
      .where(eq(applicationFinalArtifactObjects.id, persistedSignedPdf.id));
    const [replacementSignedPdf] = await db
      .insert(applicationFinalArtifactObjects)
      .values({
        organizationId: persistedSignedPdf.organizationId,
        applicationId: persistedSignedPdf.applicationId,
        artifactVersionId: persistedSignedPdf.artifactVersionId,
        kind: persistedSignedPdf.kind,
        storageProvider: persistedSignedPdf.storageProvider,
        storageKey: persistedSignedPdf.storageKey,
        storageVersion: persistedSignedPdf.storageVersion,
        mimeType: persistedSignedPdf.mimeType,
        safeFilename: persistedSignedPdf.safeFilename,
        sizeBytes: persistedSignedPdf.sizeBytes,
        checksumSha256: persistedSignedPdf.checksumSha256,
        status: persistedSignedPdf.status,
        storedAt: persistedSignedPdf.storedAt,
      })
      .returning({ id: applicationFinalArtifactObjects.id });
    assert.ok(replacementSignedPdf);
    assert.notEqual(replacementSignedPdf.id, persistedSignedPdf.id);
    releaseIdentityDownload();
    assert.equal(await identityRacingDownload, null);

    const blobIssued = await issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
    });
    assert.ok(blobIssued);
    assert.ok(ready.signedPdfStorageKey);
    await del(ready.signedPdfStorageKey, { token: getBlobReadWriteToken() });
    assert.equal(
      (
        await resolveFiservSignedCompletionAccess({
          routeToken: ready.routeToken,
          rawSessionToken: ready.sessionToken,
        })
      )?.signedCopyStatus,
      "ready",
    );
    assert.equal(
      await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken }),
      null,
    );
    await uploadPrivatePdf(ready.signedPdfStorageKey, ready.signedPdfBytes);
    await uploadPrivatePdf(
      ready.signedPdfStorageKey,
      Buffer.alloc(ready.signedPdfBytes.byteLength, 0x58),
    );
    assert.equal(
      await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken }),
      null,
    );
    await uploadPrivatePdf(
      ready.signedPdfStorageKey,
      Buffer.concat([ready.signedPdfBytes, Buffer.from("size-mismatch")]),
    );
    assert.equal(
      await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken }),
      null,
    );
    await uploadPrivatePdf(ready.signedPdfStorageKey, ready.signedPdfBytes);
    assert.deepEqual(
      (
        await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken })
      )?.bytes,
      ready.signedPdfBytes,
    );

    assert.equal(
      canCreateFullStandardDraftPilot(userId, {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        FULL_STANDARD_DRAFT_PILOT_ENABLED: "0",
        FULL_STANDARD_DRAFT_PILOT_USER_IDS: "",
      }),
      true,
    );
    assert.ok(
      await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken }),
    );

    assert.equal(
      await revokeFiservCompletedCopyCredential({
        credentialId: firstCredential.id,
        scope: {
          organizationId: randomUUID(),
          applicationId: ready.applicationId,
          ceremonyId: ready.ceremonyId,
        },
      }),
      false,
    );
    const crossScopeCreatedAt = new Date();
    await assert.rejects(
      db.insert(applicationCompletedCopyCredentials).values({
        organizationId,
        applicationId: preparing.applicationId,
        signingCeremonyId: ready.ceremonyId,
        tokenHash: hashCompletedCopyToken(generatePublicSessionToken()),
        expiresAt: new Date(
          crossScopeCreatedAt.getTime() + 30 * 86_400_000,
        ),
        createdAt: crossScopeCreatedAt,
        updatedAt: crossScopeCreatedAt,
      }),
    );

    const issuanceRevokeSource = (
      await credentialRows(ready.applicationId)
    ).find(
      (row) => row.tokenHash === hashCompletedCopyToken(blobIssued.rawToken),
    );
    assert.ok(issuanceRevokeSource);
    let issuanceReached!: () => void;
    const issuanceReachedBarrier = new Promise<void>((resolve) => {
      issuanceReached = resolve;
    });
    let releaseIssuance!: () => void;
    const issuanceReleased = new Promise<void>((resolve) => {
      releaseIssuance = resolve;
    });
    const issuanceRacingRevoke = issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
      database: concurrentDbB,
      testHooks: {
        beforePersist: async () => {
          issuanceReached();
          await issuanceReleased;
        },
      },
    });
    await issuanceReachedBarrier;
    assert.equal(
      await revokeFiservCompletedCopyCredential({
        credentialId: issuanceRevokeSource.id,
        scope: {
          organizationId,
          applicationId: ready.applicationId,
          ceremonyId: ready.ceremonyId,
        },
      }),
      true,
    );
    releaseIssuance();
    const issuanceAfterRevoke = await issuanceRacingRevoke;
    assert.ok(issuanceAfterRevoke);
    assert.equal(
      await downloadFiservCompletedCopy({ rawToken: blobIssued.rawToken }),
      null,
    );
    assert.ok(
      await downloadFiservCompletedCopy({
        rawToken: issuanceAfterRevoke.rawToken,
      }),
    );

    let issueReached!: () => void;
    const issueReachedBarrier = new Promise<void>((resolve) => {
      issueReached = resolve;
    });
    let releaseRacingIssue!: () => void;
    const racingIssueReleased = new Promise<void>((resolve) => {
      releaseRacingIssue = resolve;
    });
    const issueRacingRevokeAll = issueFiservCompletedCopyCredential({
      routeToken: ready.routeToken,
      rawSessionToken: ready.sessionToken,
      database: concurrentDbA,
      testHooks: {
        beforePersist: async () => {
          issueReached();
          await racingIssueReleased;
        },
      },
    });
    await issueReachedBarrier;
    const firstRevokeAll = await revokeAllFiservCompletedCopyCredentials({
      scope: {
        organizationId,
        applicationId: ready.applicationId,
        ceremonyId: ready.ceremonyId,
      },
    });
    assert.ok(firstRevokeAll > 0);
    releaseRacingIssue();
    const racingIssue = await issueRacingRevokeAll;
    assert.ok(racingIssue);
    assert.ok(
      await downloadFiservCompletedCopy({ rawToken: racingIssue.rawToken }),
    );

    const revokedAll = await revokeAllFiservCompletedCopyCredentials({
      scope: {
        organizationId,
        applicationId: ready.applicationId,
        ceremonyId: ready.ceremonyId,
      },
    });
    assert.ok(revokedAll > 0);
    const remainingActive = (await credentialRows(ready.applicationId)).filter(
      (row) => !row.revokedAt && row.expiresAt > new Date(),
    );
    assert.equal(remainingActive.length, 0);

    console.log(
      JSON.stringify({
        runId,
        authoritativeDownload: true,
        mutableCurrentStateIndependent: true,
        negativeCohortsDenied: 4,
        responseLossActiveCredentials: 2,
        applicationCorrelatedHandoff: true,
        concurrentCredentials: 2,
        revokeRaceFailedClosed: true,
        artifactIdentityRaceFailedClosed: true,
        expiryRaceFailedClosed: true,
        concurrentReissueCredentials: 2,
        revokeReissueRaceOldCredentialFailedClosed: true,
        revokeIssuanceRaceOldCredentialFailedClosed: true,
        revokeAllRaceReconciled: true,
        staleArtifactDenied: true,
        priorMetadataShapeCompatible: true,
        syntheticAndInconsistentLineageDenied: 2,
        blobIntegrityFailedClosed: true,
        creationGateIndependent: true,
      }),
    );
  } finally {
    await cleanup();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
