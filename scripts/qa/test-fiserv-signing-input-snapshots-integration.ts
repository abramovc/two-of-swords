import { ALLURA_SIGNATURE_APPEARANCE_VERSION } from "@/modules/applications/fiserv-final-artifacts/appearance-profile";
import { readSigningWriteAuthority } from "./read-signing-write-authority";
import { journeyRequest } from "./canonical-unsigned-journey-request";
import { acquireApplicationSignature } from "@/modules/applications/signature-acquisition";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { persistFullStandardPublicApplicationCompletion } from "@/modules/online-forms/full-standard-public-application-write";
import { addPinnedSessionBatch } from "./pinned-session-batch";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool, type PoolClient } from "@neondatabase/serverless";
import { config } from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { del, get, list, put } from "@vercel/blob";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import * as schema from "@/db/schema";
import {
  applicationCompletedCopyCredentials,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationFinalizationAttempts,
  applicationSigningCeremonies,
  applicationSigningInputSnapshotProtectedValues,
  applicationSigningInputSnapshots,
  applications,
  individualPacketCompletionLinks,
  organizationMemberships,
  organizations,
  operationalEmailNotifications,
  publicSubmissionBankAccounts,
  publicSubmissionDocuments,
  publicSubmissionOwnerIdentityRecords,
  publicSubmissionSessions,
  users,
  type ApplicationSigningInputSnapshotProvenance,
  type IndividualPacketSetupSnapshot,
} from "@/db/schema";
import { archiveApplicationForContext } from "@/modules/applications/application-archive-write";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { updateApplicationStatusForContext } from "@/modules/applications/application-status-write";
import {
  updateFiservApplicationDraftInputsForContext,
  updateFiservApplicationPricingForContext,
  updateFiservApplicationSetupForContext,
} from "@/modules/applications/application-signed-input-write";
import { hasAcceptedFiservExecution } from "@/modules/applications/fiserv-accepted-execution-authority";
import { DEFAULT_FISERV_SETUP } from "@/modules/applications/fiserv-setup";
import {
  finalizeAcceptedFiservApplicationArtifacts,
  finalizeFiservApplicationArtifacts,
  getFiservFinalArtifactDownload,
  getFiservFinalArtifactStatus,
  resolveAcceptedFiservFinalizationAuthority,
  resolveAcceptedFiservFinalizationInputs,
} from "@/modules/applications/fiserv-final-artifacts";
import type { FiservFinalizationFailurePoint } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization-service";
import { FISERV_FINALIZATION_ATTEMPT_LEASE_MS } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization-service";
import {
  renderFiservCertificatePdf,
  type FiservCertificatePayload,
} from "@/modules/applications/fiserv-final-artifacts/certificate";
import {
  fingerprint,
  sha256Hex,
} from "@/modules/applications/fiserv-final-artifacts/crypto";
import { uploadFiservFinalArtifactAttemptObject } from "@/modules/applications/fiserv-final-artifacts/storage";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";
import {
  FISERV_PDF_MAPPING_IDENTITY,
  FISERV_PDF_TEMPLATE_IDENTITY,
  FISERV_PDF_MAPPING_ENTRIES,
  hasCurrentFiservPdfMappingIdentity,
} from "@/modules/applications/fiserv-pdf-mapping";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/fill-fiserv-pdf";
import {
  FISERV_SIGNING_INPUT_BUILD_LEASE_MS,
  freezeFiservSigningInputs,
  getActiveFiservSigningInputProvenanceCompatibilityCounts,
  getActiveFiservSigningInputSnapshot,
  resolveActiveFiservSigningInputExecutionSnapshot,
  resolveActiveFiservSigningInputPdfValues,
  type FiservSigningInputSnapshotDb,
  type SignedReviewProvenance,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import {
  listSignableFiservSnapshotPdfKeys,
  deleteSignableFiservSnapshotPdf,
  legacySignableFiservSnapshotPdfStorageKey,
  signableFiservSnapshotAttemptPdfStorageKey,
  storeSignableFiservSnapshotPdf,
  sweepSignableFiservSnapshotPdfs,
  verifySignableFiservSnapshotPdf,
} from "@/modules/applications/fiserv-signing-input-snapshots/storage";
import {
  upsertPublicSubmissionBankAccount,
  upsertWritableFullStandardPublicSubmissionBankAccount,
} from "@/modules/online-forms/bank-account-records";
import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";
import { persistFullStandardPublicApplicationOwnerOne } from "@/modules/online-forms/full-standard-public-application-write";
import {
  upsertPublicSubmissionOwnerIdentityField,
  upsertWritableFullStandardPublicSubmissionOwnerIdentityField,
} from "@/modules/online-forms/owner-identity-records";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";
import { encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";
import { continueFiservSignedReviewToSignCore } from "@/modules/online-forms/fiserv-signed-review-action-core";
import { submitFiservSignedExecutionCore } from "@/modules/online-forms/fiserv-signed-execution-action-core";
import {
  downloadFiservCompletedCopy,
  issueFiservCompletedCopyCredential,
} from "@/modules/online-forms/fiserv-completed-copy-access";
import {
  FiservSignedExecutionUnavailableError,
  getAcceptedFiservSignedExecutionState,
  persistFiservSignedExecution,
} from "@/modules/online-forms/fiserv-signed-execution";
import {
  generatePublicCompletionLinkToken,
  generatePublicSessionToken,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
} from "@/modules/online-forms/session-tokens";
import { resolveFiservSignedReviewBaseRoute } from "@/modules/online-forms/fiserv-signed-review-base-route";
import {
  getFiservSignedReviewAcceptanceState,
  getFiservSignedReviewReadModel,
} from "@/modules/online-forms/fiserv-signed-review";
import { hasRequiredFiservSignedReviewDocuments } from "@/modules/online-forms/fiserv-signed-review-readiness";
import * as requestRows from "@/modules/online-forms/document-request-rows";
import { getFiservPacketDocumentRows, hasRequiredFiservPacketDocuments } from "@/modules/online-forms/fiserv-packet-documents";
import { acceptCanonicalSubmissionInTransaction } from "@/modules/online-forms/canonical-submission";
import { getFiservSignedReviewProvenance } from "@/modules/online-forms/fiserv-signed-review-resources";
import {
  getCurrentFiservSignedReviewRoutingSnapshot,
  getStrictCurrentFiservSignedReviewSnapshot,
  resolveStrictCurrentFiservSignedExecutionSnapshot,
  resolveStrictCurrentFiservSignedReviewSnapshot,
} from "@/modules/online-forms/fiserv-signed-review-snapshot";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const userAId = randomUUID();
const userBId = randomUUID();
const fixtureApplicationIds = new Set<string>();
const acquisitionOnly = process.env.FISERV_SIGNATURE_ACQUISITION_ONLY === "1";
const preflightOnly = process.env.FISERV_SIGNING_INPUT_PREFLIGHT_ONLY === "1";
const routingOnly = process.env.FISERV_SIGNED_REVIEW_ROUTING_ONLY === "1";
const packetDocumentRaceOnly = process.env.FISERV_PACKET_DOCUMENT_RACE_ONLY === "1";
const signedInputLockOnly =
  process.env.FISERV_SIGNED_INPUT_LOCK_ONLY === "1";
const applicationArchiveOnly =
  process.env.FISERV_APPLICATION_ARCHIVE_ONLY === "1";

const signedReviewProvenance = {
  contractVersion: "10N-578-integration-v1",
  resources: [],
} satisfies SignedReviewProvenance;

type FixtureOptions = {
  organizationId?: string;
  userId?: string;
  signatureRequired?: boolean;
  packetPackage?: string;
  processorTarget?: string | null;
  createdFrom?: "applications_detail" | "applications_new";
  sourceType?: "individual_packet" | "evergreen_online_form";
  applicationStatus?: "draft" | "in_progress" | "submitted";
  applicationArchived?: boolean;
  linkStatus?: string;
  linkRevoked?: boolean;
  linkExpired?: boolean;
  sessionStatus?: "in_progress" | "submitted" | "opened";
  sessionRevoked?: boolean;
  sessionExpired?: boolean;
  convertedApplicationId?: string | null;
  canonicalDocuments?: boolean;
  initializeRequiredDocumentRequests?: boolean;
  missingTitle?: boolean;
  missingProtected?: boolean;
  incompleteAutosave?: boolean;
  missingSigner?: boolean;
  signerIsOwner?: boolean;
  configuredOwnerCount?: number;
  fieldContractVersion?: "legacy" | 2 | 3;
  currentlyProcessesCreditCards?: boolean;
};

type Fixture = {
  organizationId: string;
  applicationId: string;
  recipientId: string;
  completionLinkId: string;
  sessionId: string;
  routeToken: string;
  rawSessionToken: string;
  target: FullStandardPublicApplicationEligibilityTarget;
};

async function publicWriterSession(fixture: Fixture) {
  const [application] = await getDb().select({ draftData: applications.draftData, signingWriteAuthority: signingWriteAuthoritySql(sql`applications.id`) }).from(applications).where(eq(applications.id, fixture.applicationId));
  return {
    applicationDraftData: application.draftData,
    signingWriteAuthority: application.signingWriteAuthority,
    id: fixture.sessionId,
    organizationId: fixture.organizationId,
    individualPacketCompletionLinkId: fixture.completionLinkId,
    sourceApplicationId: fixture.applicationId,
    convertedApplicationId: null,
    email: "owner@example.test",
    firstName: "Sample",
    lastName: "Owner",
  };
}

function reviewedAutosave(
  legalName: string,
  {
    fieldContractVersion = 3,
    currentlyProcessesCreditCards = true,
  }: Pick<
    FixtureOptions,
    "fieldContractVersion" | "currentlyProcessesCreditCards"
  > = {},
) {
  const autosave = {
    business: {
      legalName,
      dba: "Snapshot QA DBA",
      taxId: "12-3456789",
      businessStartDate: "2020-01-01",
      industry: "5812",
      businessAddress: {
        street: "1 QA Way",
        city: "Austin",
        state: "TX",
        zip: "78701",
      },
      legalAddressSameAsBusiness: true,
      legalAddress: {
        street: "1 QA Way",
        city: "Austin",
        state: "TX",
        zip: "78701",
      },
      email: "merchant@example.test",
      phone: "5125550100",
      website: "example.test",
      companyStructure: "LLC",
      stateFiled: "TX",
      productsServicesSold: "Test goods",
    },
    owners: [
      {
        firstName: "Sample",
        lastName: "Owner",
        email: "owner@example.test",
        phone: "5125550101",
        homeAddress: {
          street: "2 QA Way",
          city: "Austin",
          state: "TX",
          zip: "78702",
        },
        title: "Managing Member",
        ownershipPct: "100",
      },
    ],
    ownersMeta: { hasAdditionalOwners25Pct: "No" },
    processing: {
      grossMonthlySalesVolume: "10000",
      highestTicketAmount: "100",
      averageTransactionToDeliveryTimeframe: "0-7 days",
      refundPolicyType: "Refund within 30 days",
      saleTransactionMethod: {
        cardPresentSwipedInPerson: "100",
        keyed: "0",
        mailTelephoneOrder: "0",
        internetEcommerce: "0",
      },
    },
    review: {
      acknowledged: true,
      acknowledgedAt: "2026-08-05T00:00:00.000Z",
      packetPackage: "fiserv",
      showReviewLinks: false,
      reviewedResources: [],
    },
  };

  if (fieldContractVersion === 2 || fieldContractVersion === 3) {
    return {
      ...autosave,
      fiservApplicationFieldContractVersion: fieldContractVersion,
      processing: {
        ...autosave.processing,
        cardAcceptanceMethod: "in_person_and_phone_or_manually_keyed",
        saleTransactionMethod: {
          cardPresentSwipedInPerson: "50",
          keyed: "50",
          mailTelephoneOrder: "0",
          internetEcommerce: "0",
        },
        averageTicket: "85.25",
        currentlyProcessesCreditCards,
        ...(currentlyProcessesCreditCards
          ? { currentProcessor: "Synthetic Processor" }
          : {}),
      },
    };
  }

  return autosave;
}

function setupSnapshot({
  signatureRequired,
  packetPackage,
  createdFrom,
  fieldContractVersion = 3,
}: {
  signatureRequired: boolean;
  packetPackage: string;
  createdFrom: "applications_detail" | "applications_new";
  fieldContractVersion?: "legacy" | 2 | 3;
}): IndividualPacketSetupSnapshot {
  return {
    sourceType: "individual_packet",
    sourceLabel: "Full Standard signing snapshot QA",
    productType: "payment_processing",
    packetPackage,
    processorTarget: packetPackage === "fiserv" ? "fiserv" : null,
    signatureRequired,
    sourceMetadata: { createdFrom, mode: "individual_packet" },
    ...(fieldContractVersion === 2 || fieldContractVersion === 3
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
  };
}

async function insertProtectedRecords(fixture: Fixture) {
  const bank = await upsertWritableFullStandardPublicSubmissionBankAccount({
    target: { ...fixture.target, expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId) },
    organizationId: fixture.organizationId,
    publicSubmissionSessionId: fixture.sessionId,
    accountHolderName: "Sample Owner",
    bankName: "QA Bank",
    accountType: "checking",
    routingNumber: "021000021",
    accountNumber: "9876543210",
  });
  assert.equal(bank.ok, true);
  for (const [fieldKey, value] of [
    ["date_of_birth", "1980-01-02"],
    ["ssn", "987654321"],
  ] as const) {
    const result =
      await upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
        target: { ...fixture.target, expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId) },
        organizationId: fixture.organizationId,
        publicSubmissionSessionId: fixture.sessionId,
        ownerIndex: 0,
        fieldKey,
        value,
      });
    assert.equal(result.ok, true);
  }
}

async function seedProtectedRecords(fixture: Fixture) {
  await upsertPublicSubmissionBankAccount({
    organizationId: fixture.organizationId,
    publicSubmissionSessionId: fixture.sessionId,
    accountHolderName: "Sample Owner",
    bankName: "QA Bank",
    accountType: "checking",
    routingNumber: "021000021",
    accountNumber: "9876543210",
  });
  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: fixture.organizationId,
    publicSubmissionSessionId: fixture.sessionId,
    ownerIndex: 0,
    fieldKey: "date_of_birth",
    value: "1980-01-02",
  });
  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: fixture.organizationId,
    publicSubmissionSessionId: fixture.sessionId,
    ownerIndex: 0,
    fieldKey: "ssn",
    value: "987654321",
  });
}

async function createFixture(
  name: string,
  options: FixtureOptions = {},
): Promise<Fixture> {
  const db = getDb();
  const organizationId = options.organizationId ?? organizationAId;
  const userId = options.userId ?? userAId;
  const applicationId = randomUUID();
  const recipientId = randomUUID();
  const completionLinkId = randomUUID();
  const sessionId = randomUUID();
  const routeToken = generatePublicCompletionLinkToken();
  const rawSessionToken = generatePublicSessionToken();
  fixtureApplicationIds.add(applicationId);
  const signatureRequired = options.signatureRequired ?? true;
  const packetPackage = options.packetPackage ?? "fiserv";
  const createdFrom = options.createdFrom ?? "applications_detail";
  const sourceType = options.sourceType ?? "individual_packet";
  const applicationStatus = options.applicationStatus ?? "in_progress";
  const fieldContractVersion = options.fieldContractVersion ?? 3;
  const autosave = options.incompleteAutosave
    ? {}
    : reviewedAutosave(name, { ...options, fieldContractVersion });
  const pricing = getFullStandardDraftDefaultPricing(
    fieldContractVersion === 3 ? "fiserv_v3" : "fiserv_v2",
  );
  const snapshot = setupSnapshot({
    signatureRequired,
    packetPackage,
    createdFrom,
    fieldContractVersion,
  });

  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    processorTarget:
      options.processorTarget === undefined
        ? "fiserv"
        : options.processorTarget,
    productType: "payment_processing",
    status: applicationStatus,
    statusChangedAt: new Date(),
    archivedAt: options.applicationArchived ? new Date() : null,
    draftData: { ...getFiservDraftData(autosave), ...(options.canonicalDocuments ? {documentRequestOwnershipVersion: 1} : {}) },
  });
  await db.insert(applicationRecipients).values({
    id: recipientId,
    organizationId,
    applicationId,
    firstName: "Sample",
    lastName: "Owner",
    email: "owner@example.test",
    signerTitle: options.missingTitle ? null : "Managing Member",
    sortOrder: 0,
  });
  await db.insert(applicationPacketSetups).values({
    organizationId,
    applicationId,
    packetPackage,
    assignedAgentUserId: userId,
    signatureRequired,
    primarySignerRecipientId: options.missingSigner ? null : recipientId,
    signerIsOwner: options.signerIsOwner ?? true,
    configuredOwnerCount: options.configuredOwnerCount ?? 1,
  });
  await db.insert(applicationPricing).values({
    organizationId,
    applicationId,
    ...pricing,
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: completionLinkId,
    organizationId,
    applicationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    tokenHash: hashPublicCompletionLinkToken(routeToken),
    status: options.linkStatus ?? "active",
    revokedAt: options.linkRevoked ? new Date() : null,
    tokenExpiresAt: options.linkExpired
      ? new Date(Date.now() - 60_000)
      : new Date(Date.now() + 60 * 60_000),
    setupSnapshot: snapshot,
  });
  await db.insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    individualPacketCompletionLinkId: completionLinkId,
    sourceType,
    status: options.sessionStatus ?? "in_progress",
    sessionTokenHash: hashPublicSessionToken(rawSessionToken),
    tokenExpiresAt: options.sessionExpired
      ? new Date(Date.now() - 60_000)
      : new Date(Date.now() + 60 * 60_000),
    revokedAt: options.sessionRevoked ? new Date() : null,
    email: "owner@example.test",
    firstName: "Sample",
    lastName: "Owner",
    autosaveData: autosave,
    formSnapshot: snapshot,
    submittedAt: options.sessionStatus === "submitted" ? new Date() : null,
    convertedApplicationId: options.convertedApplicationId ?? null,
  });
  const target = {
    organizationId,
    applicationId,
    completionLinkId,
    publicSubmissionSessionId: sessionId,
  };
  const fixture = {
    organizationId,
    applicationId,
    recipientId,
    completionLinkId,
    sessionId,
    routeToken,
    rawSessionToken,
    target,
  };
  if (
    !options.missingProtected &&
    sourceType === "individual_packet" &&
    createdFrom === "applications_detail" &&
    packetPackage === "fiserv"
  ) {
    await seedProtectedRecords(fixture);
  }
  // the related implementation: model actual packet initialization and exact request-row ownership.
  const { getEffectiveDocumentRequestRowsForPublicSubmission } = await import("@/modules/online-forms/document-request-rows");
  if (options.initializeRequiredDocumentRequests) {
    assert.equal(options.canonicalDocuments, true);
    // Canonical reads/ensure calls must not initialize or repair persisted policy.
    await db.insert(schema.documentRequestRows).values(requestRows.buildPackageDefaultRows({
      organizationId,
      packetPackage,
      scope: { scopeType: "application", scopeId: applicationId, applicationId },
      now: new Date(),
    }));
  }
  if (options.canonicalDocuments) await requestRows.ensureApplicationDocumentRequestRows({ organizationId, applicationId, packetPackage });
  const packetDocumentRows = await getEffectiveDocumentRequestRowsForPublicSubmission({
    id: sessionId, organizationId, formSnapshot: snapshot,
  });
  for (const requirementKey of [
    "voided_check",
    "drivers_license",
    "articles_of_incorporation",
    "business_bank_statements_last_3_months",
  ]) {
    const request = packetDocumentRows.find((row) => row.requestKey === requirementKey);
    if (options.initializeRequiredDocumentRequests) {
      assert.ok(request, `Missing authoritative request for ${requirementKey}`);
      assert.equal(request.scopeType, "application");
      assert.equal(request.scopeId, applicationId);
      assert.equal(request.status, "active");
      assert.equal(request.requirementLevel, "required");
    }
    await db.insert(publicSubmissionDocuments).values({
      organizationId,
      publicSubmissionSessionId: sessionId,
      applicationId,
      documentRequestRowId: request?.id ?? null,
      requirementKey,
      documentType: requirementKey,
      safeDisplayFilename: `${requirementKey}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 16,
      storageKey: `qa-documents/${runId}/${sessionId}/${requirementKey}.pdf`,
      status: "uploaded",
      uploadedByType: "merchant",
      uploadedByPublicSessionId: sessionId,
      uploadedAt: new Date(),
    });
  }
  return fixture;
}

function placeholderProvenance(
  fixture: Fixture,
  revision: number,
): ApplicationSigningInputSnapshotProvenance {
  return {
    source: "full_standard_review",
    fiservApplicationFieldContractVersion: 3,
    organizationId: fixture.organizationId,
    applicationId: fixture.applicationId,
    applicationSigningInputRevision: revision,
    completionLinkId: fixture.completionLinkId,
    publicSubmissionSessionId: fixture.sessionId,
    packetSetupId: randomUUID(),
    primarySignerRecipientId: fixture.recipientId,
    signingContract: {
      signatureRequired: true,
      signerIsOwner: true,
      configuredOwnerCount: 1,
    },
    pricingId: null,
    pricingFingerprint: "fixture",
    template: {
      id: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
      version: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
      checksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
      pageCount: FISERV_PDF_TEMPLATE_IDENTITY.pageCount,
      inventoryFingerprint:
        FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
    },
    mapping: {
      id: FISERV_PDF_MAPPING_IDENTITY.mappingId,
      version: FISERV_PDF_MAPPING_IDENTITY.mappingVersion,
      checksumSha256: FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
    },
    signedReview: signedReviewProvenance,
    capturedAt: new Date().toISOString(),
  };
}

async function insertBuildingSnapshot(
  fixture: Fixture,
  updatedAt = new Date(),
) {
  const db = getDb();
  const [application] = await db
    .select({ revision: applications.signingInputRevision })
    .from(applications)
    .where(eq(applications.id, fixture.applicationId));
  assert.ok(application);
  const [snapshot] = await db
    .insert(applicationSigningInputSnapshots)
    .values({
      organizationId: fixture.organizationId,
      applicationId: fixture.applicationId,
      revision: application.revision,
      buildToken: randomUUID(),
      provenance: placeholderProvenance(fixture, application.revision),
      updatedAt,
    })
    .returning();
  return snapshot;
}

async function createResolverFixture({
  fixture,
  provenanceOverride = {},
  exactProvenance,
  logicalFingerprintOverride,
}: {
  fixture: Fixture;
  provenanceOverride?: Partial<ApplicationSigningInputSnapshotProvenance>;
  exactProvenance?: unknown;
  logicalFingerprintOverride?: string;
}) {
  const db = getDb();
  const snapshot = await insertBuildingSnapshot(fixture);
  const [setup] = await db
    .select()
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, fixture.applicationId));
  const [pricing] = await db
    .select()
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, fixture.applicationId));
  assert.ok(setup && pricing);
  const currentProvenance: ApplicationSigningInputSnapshotProvenance = {
    ...placeholderProvenance(fixture, snapshot.revision),
    packetSetupId: setup.id,
    pricingId: pricing.id,
    pricingFingerprint: fingerprint({
      pricingMode: pricing.pricingMode,
      selectedPricingTemplateKey: pricing.selectedPricingTemplateKey,
      pricingData: pricing.pricingData,
      modifiedFromTemplate: pricing.modifiedFromTemplate,
    }),
    ...provenanceOverride,
  };
  const provenance = (exactProvenance ??
    currentProvenance) as ApplicationSigningInputSnapshotProvenance;
  const ordinaryValues = { "business.legalName": "Resolver Fixture" };
  const protectedEntries = [
    ["owner_0_date_of_birth", "1980-01-02"],
    ["owner_0_ssn", "987654321"],
    ["bank_name", "Protected Snapshot Bank"],
    ["bank_account_type", "checking"],
    ["bank_routing_number", "021000021"],
    ["bank_account_number", "9876543210"],
  ] as const;
  for (const [valueKey, value] of protectedEntries) {
    const encrypted = encryptSensitiveJsonPayload({ value });
    await db.insert(applicationSigningInputSnapshotProtectedValues).values({
      organizationId: fixture.organizationId,
      applicationId: fixture.applicationId,
      snapshotId: snapshot.id,
      valueKey,
      encryptedPayload: encrypted.encryptedPayload,
      encryptionKeyId: encrypted.encryptionKeyId,
      encryptionVersion: encrypted.encryptionVersion,
      sourceRecordId: randomUUID(),
      sourceUpdatedAt: new Date(),
    });
  }
  const protectedMaterialFingerprint = fingerprint(
    protectedEntries.map(([valueKey, value]) => ({ valueKey, value })),
  );
  const objectBytes = Buffer.from("legacy-active-snapshot-object");
  const checksumSha256 = sha256Hex(objectBytes);
  const storageKey = legacySignableFiservSnapshotPdfStorageKey(
    fixture.applicationId,
    snapshot.id,
  );
  await db
    .update(applicationSigningInputSnapshots)
    .set({
      ordinaryValues,
      provenance,
      logicalFingerprint:
        logicalFingerprintOverride ??
        fingerprint({ ordinaryValues, provenance }),
      protectedMaterialFingerprint,
      signablePdfStorageKey: storageKey,
      signablePdfChecksumSha256: checksumSha256,
      signablePdfSizeBytes: objectBytes.byteLength,
      signablePdfStoredAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(applicationSigningInputSnapshots.id, snapshot.id));
  await db
    .update(applicationSigningInputSnapshots)
    .set({
      status: "active",
      activatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(applicationSigningInputSnapshots.id, snapshot.id));
  return {
    snapshotId: snapshot.id,
    revision: snapshot.revision,
    checksumSha256,
    storageKey,
    objectBytes,
  };
}

async function currentProvenanceIdentities(fixture: Fixture) {
  const db = getDb();
  const [setup] = await db
    .select({
      id: applicationPacketSetups.id,
      primarySignerRecipientId:
        applicationPacketSetups.primarySignerRecipientId,
    })
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, fixture.applicationId));
  const [pricing] = await db
    .select()
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, fixture.applicationId));
  assert.ok(setup?.primarySignerRecipientId && pricing);
  return {
    completionLinkId: fixture.completionLinkId,
    publicSubmissionSessionId: fixture.sessionId,
    packetSetupId: setup.id,
    primarySignerRecipientId: setup.primarySignerRecipientId,
    pricingId: pricing.id,
    pricingFingerprint: fingerprint({
      pricingMode: pricing.pricingMode,
      selectedPricingTemplateKey: pricing.selectedPricingTemplateKey,
      pricingData: pricing.pricingData,
      modifiedFromTemplate: pricing.modifiedFromTemplate,
    }),
  };
}

async function assertIncompatibleActiveProvenance(
  name: string,
  fixture: Fixture,
  provenanceOverride: Partial<ApplicationSigningInputSnapshotProvenance>,
) {
  const active = await createResolverFixture({ fixture, provenanceOverride });
  assert.deepEqual(
    await getActiveFiservSigningInputProvenanceCompatibilityCounts({
      applicationIds: [fixture.applicationId],
    }),
    { activeCount: 1, incompatibleCount: 1 },
    name,
  );
  return active;
}

async function runActiveProvenancePreflightProof() {
  const db = getDb();
  const scalarCorruptions: Array<
    [string, Partial<ApplicationSigningInputSnapshotProvenance>]
  > = [
    ["empty completionLinkId", { completionLinkId: "" }],
    ["malformed completionLinkId", { completionLinkId: "not-a-uuid" }],
    ["wrong completionLinkId", { completionLinkId: randomUUID() }],
    ["empty publicSubmissionSessionId", { publicSubmissionSessionId: "" }],
    [
      "wrong publicSubmissionSessionId",
      { publicSubmissionSessionId: randomUUID() },
    ],
    ["empty packetSetupId", { packetSetupId: "" }],
    ["wrong packetSetupId", { packetSetupId: randomUUID() }],
    ["empty primarySignerRecipientId", { primarySignerRecipientId: "" }],
    [
      "wrong primarySignerRecipientId",
      { primarySignerRecipientId: randomUUID() },
    ],
    ["null pricingId", { pricingId: null }],
    ["empty pricingId", { pricingId: "" }],
    ["wrong pricingId", { pricingId: randomUUID() }],
    ["empty pricingFingerprint", { pricingFingerprint: "" }],
    [
      "malformed pricingFingerprint",
      { pricingFingerprint: "not-a-fingerprint" },
    ],
    [
      "wrong canonical pricingFingerprint",
      { pricingFingerprint: "a".repeat(64) },
    ],
    ["invalid capturedAt", { capturedAt: "not-a-timestamp" }],
  ];

  for (const [name, override] of scalarCorruptions) {
    const fixture = await createFixture(`Provenance preflight ${name}`);
    const active = await assertIncompatibleActiveProvenance(
      name,
      fixture,
      override,
    );
    if (name === "invalid capturedAt") {
      assert.equal(
        await resolveActiveFiservSigningInputPdfValues({
          ...fixture.target,
          ...active,
          verifyPdf: async () => true,
        }),
        null,
        "runtime resolution must reject an invalid capturedAt timestamp",
      );
    }
  }

  const wrongApplicationReference = await createFixture(
    "Provenance preflight wrong Application reference",
  );
  const wrongApplicationIdentities = await currentProvenanceIdentities(
    wrongApplicationReference,
  );
  const wrongApplicationSubject = await createFixture(
    "Provenance preflight wrong Application subject",
  );
  await assertIncompatibleActiveProvenance(
    "correct-looking IDs bound to the wrong Application",
    wrongApplicationSubject,
    wrongApplicationIdentities,
  );

  const wrongOrganizationReference = await createFixture(
    "Provenance preflight wrong organization reference",
    { organizationId: organizationBId, userId: userBId },
  );
  const wrongOrganizationIdentities = await currentProvenanceIdentities(
    wrongOrganizationReference,
  );
  const wrongOrganizationSubject = await createFixture(
    "Provenance preflight wrong organization subject",
  );
  await assertIncompatibleActiveProvenance(
    "correct-looking IDs bound to the wrong organization",
    wrongOrganizationSubject,
    wrongOrganizationIdentities,
  );

  const wrongLinkReference = await createFixture(
    "Provenance preflight session wrong link reference",
  );
  const wrongLinkSubject = await createFixture(
    "Provenance preflight session wrong link subject",
  );
  await db
    .update(publicSubmissionSessions)
    .set({
      individualPacketCompletionLinkId: wrongLinkReference.completionLinkId,
    })
    .where(eq(publicSubmissionSessions.id, wrongLinkSubject.sessionId));
  await assertIncompatibleActiveProvenance(
    "session pointing to the wrong completion link",
    wrongLinkSubject,
    {},
  );

  const differentSignerSubject = await createFixture(
    "Provenance preflight setup different signer",
  );
  const differentSignerRecipientId = randomUUID();
  await db.insert(applicationRecipients).values({
    id: differentSignerRecipientId,
    organizationId: differentSignerSubject.organizationId,
    applicationId: differentSignerSubject.applicationId,
    firstName: "Different",
    lastName: "Signer",
    email: "different-signer@example.test",
    signerTitle: "President",
    sortOrder: 1,
  });
  await db
    .update(applicationPacketSetups)
    .set({ primarySignerRecipientId: differentSignerRecipientId })
    .where(
      eq(
        applicationPacketSetups.applicationId,
        differentSignerSubject.applicationId,
      ),
    );
  await assertIncompatibleActiveProvenance(
    "setup pointing to a different primary signer",
    differentSignerSubject,
    { primarySignerRecipientId: differentSignerSubject.recipientId },
  );

  const wrongPricingReference = await createFixture(
    "Provenance preflight pricing wrong Application reference",
  );
  const wrongPricingIdentities = await currentProvenanceIdentities(
    wrongPricingReference,
  );
  const wrongPricingSubject = await createFixture(
    "Provenance preflight pricing wrong Application subject",
  );
  await assertIncompatibleActiveProvenance(
    "pricing row belonging to a different Application",
    wrongPricingSubject,
    { pricingId: wrongPricingIdentities.pricingId },
  );

  const valid = await createFixture("Provenance preflight valid current row");
  const validActive = await createResolverFixture({ fixture: valid });
  assert.deepEqual(
    await getActiveFiservSigningInputProvenanceCompatibilityCounts({
      applicationIds: [valid.applicationId],
    }),
    { activeCount: 1, incompatibleCount: 0 },
    "fully valid current active provenance",
  );
  const validPdfValues = await resolveActiveFiservSigningInputPdfValues({
    ...valid.target,
    snapshotId: validActive.snapshotId,
    revision: validActive.revision,
    checksumSha256: validActive.checksumSha256,
    verifyPdf: async () => true,
  });
  assert.ok(validPdfValues);
  assert.equal("bank.name" in validPdfValues, false);
  assert.equal("bank.accountType" in validPdfValues, false);
  assert.deepEqual(
    await getActiveFiservSigningInputProvenanceCompatibilityCounts({
      applicationIds: [randomUUID()],
    }),
    { activeCount: 0, incompatibleCount: 0 },
    "zero active rows must remain distinct from incompatibility",
  );
}

async function assertInvalidatedBy(
  fixture: Fixture,
  mutate: () => Promise<unknown>,
) {
  const db = getDb();
  const snapshot = await insertBuildingSnapshot(fixture);
  const [before] = await db
    .select({ revision: applications.signingInputRevision })
    .from(applications)
    .where(eq(applications.id, fixture.applicationId));
  await mutate();
  const [after] = await db
    .select({ revision: applications.signingInputRevision })
    .from(applications)
    .where(eq(applications.id, fixture.applicationId));
  const [changed] = await db
    .select({ status: applicationSigningInputSnapshots.status })
    .from(applicationSigningInputSnapshots)
    .where(eq(applicationSigningInputSnapshots.id, snapshot.id));
  assert.equal(after.revision, before.revision + 1);
  assert.equal(changed.status, "invalidated");
}

type TestSession = {
  pool: Pool;
  client: PoolClient;
  db: FiservSigningInputSnapshotDb;
  applicationName: string;
  transactionOpen: boolean;
};
function errorChainIncludes(error: unknown, expected: string) {
  let current = error;
  const visited = new Set<unknown>();
  while (current && !visited.has(current)) {
    visited.add(current);
    if (current instanceof Error && current.message.includes(expected))
      return true;
    current =
      typeof current === "object" && "cause" in current
        ? (current as { cause?: unknown }).cause
        : undefined;
  }
  return false;
}
async function openSession(
  databaseUrl: string,
  applicationName: string,
): Promise<TestSession> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  await client.query("select set_config('application_name', $1, false)", [
    applicationName,
  ]);
  const session: TestSession = {
    pool,
    client,
    db: drizzle(client, { schema }) as unknown as FiservSigningInputSnapshotDb,
    applicationName,
    transactionOpen: false,
  };
  addPinnedSessionBatch(session.db, client, () => session.transactionOpen);
  return session;
}
async function beginSession(session: TestSession) {
  await session.client.query("begin");
  session.transactionOpen = true;
}
async function commitSession(session: TestSession) {
  await session.client.query("commit");
  session.transactionOpen = false;
}
async function waitForSessionLock(
  monitor: TestSession,
  blockedSession: TestSession,
) {
  const timeoutAt = Date.now() + 10_000;
  while (Date.now() < timeoutAt) {
    const result = await monitor.client.query<{ waitEventType: string | null }>(
      `select wait_event_type as "waitEventType"
       from pg_stat_activity
       where application_name = $1`,
      [blockedSession.applicationName],
    );
    if (result.rows[0]?.waitEventType === "Lock") return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(
    `${blockedSession.applicationName} did not reach the lock barrier.`,
  );
}
async function lockApplication(session: TestSession, applicationId: string) {
  await session.client.query(
    "select id from applications where id = $1 for update",
    [applicationId],
  );
}
async function closeSession(session: TestSession) {
  if (session.transactionOpen) await session.client.query("rollback");
  session.client.release();
  await session.pool.end();
}

async function countFixtureRows() {
  const db = getDb();
  const snapshotResult = await db.execute<{ count: number }>(sql`
    select count(*)::integer as count
    from application_signing_input_snapshots
    where organization_id in (${organizationAId}, ${organizationBId})
  `);
  const protectedResult = await db.execute<{ count: number }>(sql`
    select count(*)::integer as count
    from application_signing_input_snapshot_protected_values
    where organization_id in (${organizationAId}, ${organizationBId})
  `);
  const snapshotCount = snapshotResult.rows[0];
  const protectedCount = protectedResult.rows[0];
  const executionResult = await db.execute<{
    ceremonies: number;
    artifactVersions: number;
    artifactObjects: number;
    finalizationAttempts: number;
    notifications: number;
    documentRequests: number;
    documentReceipts: number;
  }>(sql`
    select
      (select count(*)::integer from application_signing_ceremonies
       where organization_id in (${organizationAId}, ${organizationBId})) as ceremonies,
      (select count(*)::integer from application_final_artifact_versions
       where organization_id in (${organizationAId}, ${organizationBId})) as "artifactVersions",
      (select count(*)::integer from application_final_artifact_objects
       where organization_id in (${organizationAId}, ${organizationBId})) as "artifactObjects",
      (select count(*)::integer from application_finalization_attempts
       where organization_id in (${organizationAId}, ${organizationBId})) as "finalizationAttempts",
      (select count(*)::integer from operational_email_notifications
       where organization_id in (${organizationAId}, ${organizationBId})) as notifications,
      (select count(*)::integer from document_request_rows
       where organization_id in (${organizationAId}, ${organizationBId})) as "documentRequests",
      (select count(*)::integer from public_submission_documents
       where organization_id in (${organizationAId}, ${organizationBId})) as "documentReceipts"
  `);
  const executionCount = executionResult.rows[0];
  return {
    snapshots: snapshotCount?.count ?? 0,
    protected: protectedCount?.count ?? 0,
    ceremonies: executionCount?.ceremonies ?? 0,
    artifactVersions: executionCount?.artifactVersions ?? 0,
    artifactObjects: executionCount?.artifactObjects ?? 0,
    finalizationAttempts: executionCount?.finalizationAttempts ?? 0,
    notifications: executionCount?.notifications ?? 0,
    documentRequests: executionCount?.documentRequests ?? 0,
    documentReceipts: executionCount?.documentReceipts ?? 0,
  };
}

async function readUnchangedNeighborState(fixture: Fixture) {
  const db = getDb();
  const [completionLink] = await db
    .select({ updatedAt: individualPacketCompletionLinks.updatedAt })
    .from(individualPacketCompletionLinks)
    .where(eq(individualPacketCompletionLinks.id, fixture.completionLinkId));
  const [pricing] = await db
    .select({ updatedAt: applicationPricing.updatedAt })
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, fixture.applicationId));
  const [bank] = await db
    .select({ updatedAt: publicSubmissionBankAccounts.updatedAt })
    .from(publicSubmissionBankAccounts)
    .where(
      eq(
        publicSubmissionBankAccounts.publicSubmissionSessionId,
        fixture.sessionId,
      ),
    );
  const identities = await db
    .select({
      fieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
      updatedAt: publicSubmissionOwnerIdentityRecords.updatedAt,
    })
    .from(publicSubmissionOwnerIdentityRecords)
    .where(
      eq(
        publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
        fixture.sessionId,
      ),
    );
  const documents = await db
    .select({ id: publicSubmissionDocuments.id })
    .from(publicSubmissionDocuments)
    .where(
      eq(
        publicSubmissionDocuments.publicSubmissionSessionId,
        fixture.sessionId,
      ),
    );
  assert.ok(completionLink && pricing && bank);
  return {
    completionLinkUpdatedAt: completionLink.updatedAt.getTime(),
    pricingUpdatedAt: pricing.updatedAt.getTime(),
    bankUpdatedAt: bank.updatedAt.getTime(),
    identities: identities
      .map((row) => [row.fieldKey, row.updatedAt.getTime()] as const)
      .sort(([first], [second]) => first.localeCompare(second)),
    documentIds: documents.map((row) => row.id).sort(),
  };
}

async function freezeReadyExecutionFixture(fixture: Fixture) {
  const signedReview = getFiservSignedReviewProvenance();
  const frozen = await freezeFiservSigningInputs({
    target: fixture.target,
    signedReviewProvenance: signedReview,
    createdByUserId:
      fixture.organizationId === organizationAId ? userAId : userBId,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  if (!frozen.ok)
    throw new Error("Execution fixture snapshot did not activate.");
  const active = await resolveActiveFiservSigningInputExecutionSnapshot({
    ...fixture.target,
    signedReviewProvenance: signedReview,
  });
  assert.ok(active);
  assert.equal(active.id, frozen.snapshot.id);
  assert.equal(active.revision, frozen.snapshot.revision);
  const strict = await resolveStrictCurrentFiservSignedExecutionSnapshot(
    fixture.target,
  );
  assert.ok(strict);
  assert.equal(strict.id, active.id);
  assert.equal("signablePdfStorageKey" in strict, false);
  return strict;
}

async function readExecutionResidue(applicationId: string) {
  const db = getDb();
  const [ceremonies, artifactVersions, artifactObjects, finalizationAttempts] =
    await Promise.all([
      db
        .select()
        .from(applicationSigningCeremonies)
        .where(eq(applicationSigningCeremonies.applicationId, applicationId)),
      db
        .select()
        .from(applicationFinalArtifactVersions)
        .where(
          eq(applicationFinalArtifactVersions.applicationId, applicationId),
        ),
      db
        .select()
        .from(applicationFinalArtifactObjects)
        .where(
          eq(applicationFinalArtifactObjects.applicationId, applicationId),
        ),
      db
        .select()
        .from(applicationFinalizationAttempts)
        .where(
          eq(applicationFinalizationAttempts.applicationId, applicationId),
        ),
    ]);

  return {
    ceremonies,
    artifactVersions,
    artifactObjects,
    finalizationAttempts,
  };
}

async function readSignedInputLockState(applicationId: string) {
  const db = getDb();
  const [application] = await db
    .select({
      draftData: applications.draftData,
      revision: applications.signingInputRevision,
    })
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [pricing] = await db
    .select({
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey:
        applicationPricing.selectedPricingTemplateKey,
      pricingData: applicationPricing.pricingData,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
    })
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, applicationId));
  const snapshots = await db
    .select({
      id: applicationSigningInputSnapshots.id,
      revision: applicationSigningInputSnapshots.revision,
      status: applicationSigningInputSnapshots.status,
      invalidatedAt: applicationSigningInputSnapshots.invalidatedAt,
      invalidationReason: applicationSigningInputSnapshots.invalidationReason,
    })
    .from(applicationSigningInputSnapshots)
    .where(eq(applicationSigningInputSnapshots.applicationId, applicationId));
  const ceremonies = await db
    .select({
      id: applicationSigningCeremonies.id,
      status: applicationSigningCeremonies.status,
      signingInputSnapshotId:
        applicationSigningCeremonies.signingInputSnapshotId,
      signingInputSnapshotRevision:
        applicationSigningCeremonies.signingInputSnapshotRevision,
      evidenceFingerprint: applicationSigningCeremonies.evidenceFingerprint,
      isSyntheticFixture: applicationSigningCeremonies.isSyntheticFixture,
    })
    .from(applicationSigningCeremonies)
    .where(eq(applicationSigningCeremonies.applicationId, applicationId));

  assert.ok(application);
  assert.ok(pricing);

  return {
    draftData: application.draftData,
    revision: application.revision,
    pricing,
    snapshots: snapshots.sort((first, second) =>
      first.id.localeCompare(second.id),
    ),
    ceremonies: ceremonies.sort((first, second) =>
      first.id.localeCompare(second.id),
    ),
  };
}

async function freezeSignedInputLockFixture(fixture: Fixture) {
  const signedReview = getFiservSignedReviewProvenance();
  const frozen = await freezeFiservSigningInputs({
    target: fixture.target,
    signedReviewProvenance: signedReview,
    createdByUserId: userAId,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  if (!frozen.ok) throw new Error("10N-583 fixture did not freeze.");

  const strict = await resolveStrictCurrentFiservSignedExecutionSnapshot(
    fixture.target,
  );
  assert.ok(strict);

  return strict;
}

async function runSignedInputLockIntegration() {
  const db = getDb();
  const fixture = await createFixture("10N-583 signed input lock", {
    fieldContractVersion: 3,
  });
  let currentSnapshot = await freezeSignedInputLockFixture(fixture);

  assert.equal(
    await hasAcceptedFiservExecution({
      applicationId: fixture.applicationId,
      organizationId: fixture.organizationId,
    }),
    false,
    "Frozen or started signing state must not be treated as accepted.",
  );

  const assertPreAcceptanceDraftWrite = async (
    label: string,
    updateDraft: (
      draft: ReturnType<typeof getFiservDraftData>,
    ) => ReturnType<typeof getFiservDraftData>,
  ) => {
    const before = await readSignedInputLockState(fixture.applicationId);
    const expectedDraft = getFiservDraftData(before.draftData);
    const nextDraft = updateDraft(expectedDraft);
    const activeSnapshot = before.snapshots.find(
      (snapshot) => snapshot.status === "active",
    );
    assert.ok(activeSnapshot, `${label}: active snapshot missing`);

    assert.deepEqual(
      await updateFiservApplicationDraftInputsForContext(db, {
        applicationId: fixture.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId),
        organizationId: fixture.organizationId,
        actorUserId: userAId,
        actorIsAdmin: true,
        expectedDraftData: expectedDraft,
        draftData: nextDraft,
      }),
      { ok: true, applicationId: fixture.applicationId },
      label,
    );

    const after = await readSignedInputLockState(fixture.applicationId);
    assert.equal(after.revision, before.revision + 1, label);
    // Match JSON persistence: optional undefined properties have no stored value.
    assert.deepEqual(after.draftData, JSON.parse(JSON.stringify(nextDraft)), label);
    assert.equal(
      after.snapshots.find((snapshot) => snapshot.id === activeSnapshot.id)
        ?.status,
      "invalidated",
      label,
    );

    currentSnapshot = await freezeSignedInputLockFixture(fixture);
    assert.notEqual(currentSnapshot.id, activeSnapshot.id, label);
    assert.equal(currentSnapshot.revision, after.revision, label);
  };

  await assertPreAcceptanceDraftWrite("Business edit before acceptance", (draft) => ({
    ...draft,
    business: {
      ...draft.business,
      legalName: "10N-583 Updated Business",
    },
  }));
  await assertPreAcceptanceDraftWrite("Owner edit before acceptance", (draft) => ({
    ...draft,
    owners: [
      {
        ...draft.owners[0],
        title: "President",
        ownershipPct: "99",
      },
    ],
  }));
  await assertPreAcceptanceDraftWrite(
    "Processing edit before acceptance",
    (draft) => ({
      ...draft,
      processing: {
        ...draft.processing,
        grossMonthlySalesVolume: "110000",
      },
    }),
  );

  const pricingBefore = await readSignedInputLockState(fixture.applicationId);
  const activePricingSnapshot = pricingBefore.snapshots.find(
    (snapshot) => snapshot.status === "active",
  );
  assert.ok(activePricingSnapshot);
  const changedPricing = getFullStandardDraftDefaultPricing("fiserv_v3");
  changedPricing.pricingData = {
    ...changedPricing.pricingData,
    authorization_fee: "0.11",
  };
  assert.deepEqual(
    await updateFiservApplicationPricingForContext(db, {
      applicationId: fixture.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId),
      organizationId: fixture.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      pricing: changedPricing,
      expectedPricingData: pricingBefore.pricing.pricingData,
    }),
    { ok: true, applicationId: fixture.applicationId },
  );
  const pricingAfter = await readSignedInputLockState(fixture.applicationId);
  assert.equal(pricingAfter.revision, pricingBefore.revision + 1);
  assert.equal(
    pricingAfter.snapshots.find(
      (snapshot) => snapshot.id === activePricingSnapshot.id,
    )?.status,
    "invalidated",
  );
  assert.equal(pricingAfter.pricing.pricingData.authorization_fee, "0.11");
  currentSnapshot = await freezeSignedInputLockFixture(fixture);
  assert.notEqual(currentSnapshot.id, activePricingSnapshot.id);

  const execution = await persistFiservSignedExecution({
    target: fixture.target,
    snapshot: currentSnapshot,
    input: {
      typedLegalName: "Sample Owner",
      confirmedInitials: "SO",
      acknowledgmentAccepted: true,
    },
    now: new Date("2026-08-25T20:00:00.000Z"),
  });
  assert.equal(execution.submittedTransitionOccurred, true);
  assert.equal(
    await hasAcceptedFiservExecution({
      applicationId: fixture.applicationId,
      organizationId: fixture.organizationId,
    }),
    true,
    "The real accepted path must persist production lock authority even when its business data is a marked QA fixture.",
  );

  const acceptedBefore = await readSignedInputLockState(fixture.applicationId);
  const acceptedDraft = getFiservDraftData(acceptedBefore.draftData);
  const deniedDrafts = [
    {
      label: "Business edit after acceptance",
      draft: {
        ...acceptedDraft,
        business: {
          ...acceptedDraft.business,
          legalName: "Denied Business Change",
        },
      },
    },
    {
      label: "Owner edit after acceptance",
      draft: {
        ...acceptedDraft,
        owners: [
          {
            ...acceptedDraft.owners[0],
            title: "Denied Owner Change",
            ownershipPct: "75",
          },
        ],
      },
    },
    {
      label: "Processing edit after acceptance",
      draft: {
        ...acceptedDraft,
        processing: {
          ...acceptedDraft.processing,
          grossMonthlySalesVolume: "120000",
        },
      },
    },
  ];

  for (const denied of deniedDrafts) {
    assert.deepEqual(
      await updateFiservApplicationDraftInputsForContext(db, {
        applicationId: fixture.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId),
        organizationId: fixture.organizationId,
        actorUserId: userAId,
        actorIsAdmin: true,
        expectedDraftData: acceptedDraft,
        draftData: denied.draft,
      }),
      { ok: false, code: "accepted_signed_input_lock" },
      denied.label,
    );
    assert.deepEqual(
      await readSignedInputLockState(fixture.applicationId),
      acceptedBefore,
      denied.label,
    );
  }

  const deniedPricing = getFullStandardDraftDefaultPricing();
  deniedPricing.pricingData = {
    ...deniedPricing.pricingData,
    authorization_fee: "0.12",
  };
  assert.deepEqual(
    await updateFiservApplicationPricingForContext(db, {
      applicationId: fixture.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId),
      organizationId: fixture.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      pricing: deniedPricing,
    }),
    { ok: false, code: "accepted_signed_input_lock" },
  );
  assert.deepEqual(
    await readSignedInputLockState(fixture.applicationId),
    acceptedBefore,
    "Denied pricing must preserve Application, pricing, snapshot, and ceremony authority.",
  );

  assert.deepEqual(
    await updateFiservApplicationDraftInputsForContext(db, {
      applicationId: fixture.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId),
      organizationId: organizationBId,
      actorUserId: userBId,
      actorIsAdmin: true,
      expectedDraftData: acceptedDraft,
      draftData: deniedDrafts[0].draft,
    }),
    { ok: false, code: "not_found" },
    "Organization isolation must precede accepted-state disclosure.",
  );

  const setup = {
    ...DEFAULT_FISERV_SETUP,
    adminDefaults: { ...DEFAULT_FISERV_SETUP.adminDefaults },
    equipment: {
      ...DEFAULT_FISERV_SETUP.equipment,
      equipmentUsed: "QA terminal",
      equipmentProvidedBy: "Two of Swords",
    },
  };
  assert.deepEqual(
    await updateFiservApplicationSetupForContext(db, {
      applicationId: fixture.applicationId,
      organizationId: fixture.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      setup,
    }),
    { ok: true, applicationId: fixture.applicationId },
  );
  const afterSetup = await readSignedInputLockState(fixture.applicationId);
  assert.equal(afterSetup.revision, acceptedBefore.revision);
  assert.deepEqual(afterSetup.pricing, acceptedBefore.pricing);
  assert.deepEqual(afterSetup.snapshots, acceptedBefore.snapshots);
  assert.deepEqual(afterSetup.ceremonies, acceptedBefore.ceremonies);
  assert.deepEqual(
    (afterSetup.draftData as Record<string, unknown>).fiservSetup,
    setup,
  );
  const beforeMaterialDraft = {
    ...(acceptedBefore.draftData as Record<string, unknown>),
  };
  const afterMaterialDraft = {
    ...(afterSetup.draftData as Record<string, unknown>),
  };
  delete beforeMaterialDraft.fiservSetup;
  delete afterMaterialDraft.fiservSetup;
  assert.deepEqual(afterMaterialDraft, beforeMaterialDraft);
  assert.ok(
    await resolveAcceptedFiservFinalizationAuthority({
      organizationId: fixture.organizationId,
      applicationId: fixture.applicationId,
    }),
    "Non-material setup must not strand exact-snapshot finalization authority.",
  );
}

async function readApplicationArchiveAuthorityState(applicationId: string) {
  const db = getDb();
  const [ceremonies, snapshots, versions, objects, attempts, credentials] =
    await Promise.all([
      db
        .select({
          id: applicationSigningCeremonies.id,
          status: applicationSigningCeremonies.status,
          snapshotId: applicationSigningCeremonies.signingInputSnapshotId,
          snapshotRevision:
            applicationSigningCeremonies.signingInputSnapshotRevision,
          evidenceFingerprint: applicationSigningCeremonies.evidenceFingerprint,
          completedAt: applicationSigningCeremonies.completedAt,
          updatedAt: applicationSigningCeremonies.updatedAt,
        })
        .from(applicationSigningCeremonies)
        .where(eq(applicationSigningCeremonies.applicationId, applicationId)),
      db
        .select({
          id: applicationSigningInputSnapshots.id,
          status: applicationSigningInputSnapshots.status,
          revision: applicationSigningInputSnapshots.revision,
          logicalFingerprint:
            applicationSigningInputSnapshots.logicalFingerprint,
          protectedMaterialFingerprint:
            applicationSigningInputSnapshots.protectedMaterialFingerprint,
          signablePdfChecksumSha256:
            applicationSigningInputSnapshots.signablePdfChecksumSha256,
          activatedAt: applicationSigningInputSnapshots.activatedAt,
          updatedAt: applicationSigningInputSnapshots.updatedAt,
        })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(applicationSigningInputSnapshots.applicationId, applicationId),
        ),
      db
        .select({
          id: applicationFinalArtifactVersions.id,
          signingCeremonyId: applicationFinalArtifactVersions.signingCeremonyId,
          status: applicationFinalArtifactVersions.status,
          finalizationFingerprint:
            applicationFinalArtifactVersions.finalizationFingerprint,
          signedPdfChecksumSha256:
            applicationFinalArtifactVersions.signedPdfChecksumSha256,
          certificateChecksumSha256:
            applicationFinalArtifactVersions.certificateChecksumSha256,
          finalizedAt: applicationFinalArtifactVersions.finalizedAt,
          updatedAt: applicationFinalArtifactVersions.updatedAt,
        })
        .from(applicationFinalArtifactVersions)
        .where(
          eq(applicationFinalArtifactVersions.applicationId, applicationId),
        ),
      db
        .select({
          id: applicationFinalArtifactObjects.id,
          artifactVersionId: applicationFinalArtifactObjects.artifactVersionId,
          kind: applicationFinalArtifactObjects.kind,
          status: applicationFinalArtifactObjects.status,
          checksumSha256: applicationFinalArtifactObjects.checksumSha256,
          sizeBytes: applicationFinalArtifactObjects.sizeBytes,
          storedAt: applicationFinalArtifactObjects.storedAt,
          updatedAt: applicationFinalArtifactObjects.updatedAt,
        })
        .from(applicationFinalArtifactObjects)
        .where(
          eq(applicationFinalArtifactObjects.applicationId, applicationId),
        ),
      db
        .select({
          id: applicationFinalizationAttempts.id,
          artifactVersionId: applicationFinalizationAttempts.artifactVersionId,
          status: applicationFinalizationAttempts.status,
          failureCode: applicationFinalizationAttempts.failureCode,
          completedAt: applicationFinalizationAttempts.completedAt,
          failedAt: applicationFinalizationAttempts.failedAt,
          updatedAt: applicationFinalizationAttempts.updatedAt,
        })
        .from(applicationFinalizationAttempts)
        .where(
          eq(applicationFinalizationAttempts.applicationId, applicationId),
        ),
      db
        .select({
          id: applicationCompletedCopyCredentials.id,
          signingCeremonyId:
            applicationCompletedCopyCredentials.signingCeremonyId,
          expiresAt: applicationCompletedCopyCredentials.expiresAt,
          revokedAt: applicationCompletedCopyCredentials.revokedAt,
          createdAt: applicationCompletedCopyCredentials.createdAt,
          updatedAt: applicationCompletedCopyCredentials.updatedAt,
        })
        .from(applicationCompletedCopyCredentials)
        .where(
          eq(applicationCompletedCopyCredentials.applicationId, applicationId),
        ),
    ]);

  const byId = <T extends { id: string }>(rows: T[]) =>
    rows.sort((first, second) => first.id.localeCompare(second.id));

  return {
    ceremonies: byId(ceremonies),
    snapshots: byId(snapshots),
    versions: byId(versions),
    objects: byId(objects),
    attempts: byId(attempts),
    credentials: byId(credentials),
  };
}

async function acceptApplicationArchiveFixture(
  fixture: Fixture,
  completedAt: Date,
) {
  const snapshot = await freezeSignedInputLockFixture(fixture);
  const execution = await persistFiservSignedExecution({
    target: fixture.target,
    snapshot,
    input: {
      typedLegalName: "Sample Owner",
      confirmedInitials: "SO",
      acknowledgmentAccepted: true,
    },
    now: completedAt,
  });
  assert.equal(execution.submittedTransitionOccurred, true);
  return { snapshot, execution };
}

async function runApplicationArchiveIntegration() {
  const db = getDb();
  const archiveInput = (fixture: Fixture, now = new Date()) => ({
    applicationId: fixture.applicationId,
    organizationId: fixture.organizationId,
    actorUserId: userAId,
    actorIsAdmin: true,
    now,
  });

  const preSign = await createFixture("10N-584 pre-sign archive", {
    fieldContractVersion: 3,
  });
  const preSignSnapshot = await freezeSignedInputLockFixture(preSign);
  const [preSignApplicationBefore] = await db
    .select({ status: applications.status })
    .from(applications)
    .where(eq(applications.id, preSign.applicationId));
  const preSignPublicRowsBefore = {
    links: await db
      .select({ id: individualPacketCompletionLinks.id })
      .from(individualPacketCompletionLinks)
      .where(
        eq(
          individualPacketCompletionLinks.applicationId,
          preSign.applicationId,
        ),
      ),
    sessions: await db
      .select({ id: publicSubmissionSessions.id })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, preSign.sessionId)),
  };
  const preSignArchivedAt = new Date("2026-08-26T01:00:00.000Z");
  const preSignArchive = await archiveApplicationForContext(
    db,
    archiveInput(preSign, preSignArchivedAt),
  );
  assert.equal(preSignArchive.ok, true);
  if (!preSignArchive.ok) throw new Error("Pre-sign archive was denied.");
  assert.equal(preSignArchive.application.changed, true);
  assert.equal(
    preSignArchive.application.archivedAt.toISOString(),
    preSignArchivedAt.toISOString(),
  );
  const [preSignApplicationAfter] = await db
    .select({
      status: applications.status,
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
    })
    .from(applications)
    .where(eq(applications.id, preSign.applicationId));
  assert.equal(preSignApplicationAfter.status, preSignApplicationBefore.status);
  assert.equal(
    preSignApplicationAfter.archivedAt?.toISOString(),
    preSignArchivedAt.toISOString(),
  );
  assert.equal(preSignApplicationAfter.archivedByUserId, userAId);
  assert.deepEqual(
    {
      links: await db
        .select({ id: individualPacketCompletionLinks.id })
        .from(individualPacketCompletionLinks)
        .where(
          eq(
            individualPacketCompletionLinks.applicationId,
            preSign.applicationId,
          ),
        ),
      sessions: await db
        .select({ id: publicSubmissionSessions.id })
        .from(publicSubmissionSessions)
        .where(eq(publicSubmissionSessions.id, preSign.sessionId)),
    },
    preSignPublicRowsBefore,
  );
  assert.equal(await getFiservSignedReviewReadModel(preSign.target), null);
  await assert.rejects(
    persistFiservSignedExecution({
      target: preSign.target,
      snapshot: preSignSnapshot,
      input: {
        typedLegalName: "Sample Owner",
        confirmedInitials: "SO",
        acknowledgmentAccepted: true,
      },
    }),
    FiservSignedExecutionUnavailableError,
  );
  assert.equal(
    (
      await db
        .select({ id: applicationSigningCeremonies.id })
        .from(applicationSigningCeremonies)
        .where(
          eq(applicationSigningCeremonies.applicationId, preSign.applicationId),
        )
    ).length,
    0,
  );
  const preSignRepeat = await archiveApplicationForContext(
    db,
    archiveInput(preSign, new Date("2026-08-26T02:00:00.000Z")),
  );
  assert.equal(preSignRepeat.ok, true);
  if (!preSignRepeat.ok) throw new Error("Idempotent archive failed.");
  assert.equal(preSignRepeat.application.changed, false);
  assert.equal(
    preSignRepeat.application.archivedAt.toISOString(),
    preSignArchivedAt.toISOString(),
  );
  assert.equal(preSignRepeat.application.archivedByUserId, userAId);

  const unsigned = await createFixture("10N-584 unsigned archive", {
    signatureRequired: false,
  });
  assert.equal(
    (await archiveApplicationForContext(db, archiveInput(unsigned))).ok,
    true,
  );
  const nonFiserv = await createFixture("10N-584 non-Fiserv archive", {
    packetPackage: "pre_application",
    processorTarget: null,
    signatureRequired: false,
  });
  assert.equal(
    (await archiveApplicationForContext(db, archiveInput(nonFiserv))).ok,
    true,
  );

  const authorization = await createFixture("10N-584 authorization", {
    signatureRequired: false,
  });
  assert.deepEqual(
    await archiveApplicationForContext(db, {
      ...archiveInput(authorization),
      actorIsAdmin: false,
    }),
    { ok: false, code: "not_authorized" },
  );
  assert.deepEqual(
    await archiveApplicationForContext(db, {
      ...archiveInput(authorization),
      organizationId: organizationBId,
    }),
    { ok: false, code: "not_found" },
  );
  assert.equal(
    (
      await db
        .select({ archivedAt: applications.archivedAt })
        .from(applications)
        .where(eq(applications.id, authorization.applicationId))
    )[0]?.archivedAt,
    null,
  );

  const pending = await createFixture("10N-584 accepted pending", {
    fieldContractVersion: 3,
  });
  await acceptApplicationArchiveFixture(
    pending,
    new Date("2026-08-26T03:00:00.000Z"),
  );
  const pendingAuthorityBefore = await readApplicationArchiveAuthorityState(
    pending.applicationId,
  );
  assert.deepEqual(
    await archiveApplicationForContext(db, archiveInput(pending)),
    { ok: false, code: "signed_finalization_incomplete" },
  );
  assert.deepEqual(
    await readApplicationArchiveAuthorityState(pending.applicationId),
    pendingAuthorityBefore,
  );
  const [pendingArchiveState] = await db
    .select({
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
    })
    .from(applications)
    .where(eq(applications.id, pending.applicationId));
  assert.equal(pendingArchiveState.archivedAt, null);
  assert.equal(pendingArchiveState.archivedByUserId, null);
  assert.ok(
    await resolveAcceptedFiservFinalizationAuthority({
      organizationId: pending.organizationId,
      applicationId: pending.applicationId,
    }),
  );

  const falseFinalized = await createFixture(
    "10N-584 ceremony marker without artifacts",
    { fieldContractVersion: 3 },
  );
  await acceptApplicationArchiveFixture(
    falseFinalized,
    new Date("2026-08-26T03:30:00.000Z"),
  );
  await db
    .update(applicationSigningCeremonies)
    .set({ status: "finalized", updatedAt: new Date() })
    .where(
      eq(
        applicationSigningCeremonies.applicationId,
        falseFinalized.applicationId,
      ),
    );
  assert.deepEqual(
    await archiveApplicationForContext(db, archiveInput(falseFinalized)),
    { ok: false, code: "signed_finalization_incomplete" },
    "A finalized ceremony marker without its correlated artifact pair must not permit archive.",
  );
  const [falseFinalizedArchiveState] = await db
    .select({
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
    })
    .from(applications)
    .where(eq(applications.id, falseFinalized.applicationId));
  assert.equal(falseFinalizedArchiveState.archivedAt, null);
  assert.equal(falseFinalizedArchiveState.archivedByUserId, null);

  const failed = await createFixture("10N-584 failed retry archive", {
    fieldContractVersion: 3,
  });
  await acceptApplicationArchiveFixture(
    failed,
    new Date("2026-08-26T04:00:00.000Z"),
  );
  const failedFinalization = await finalizeAcceptedFiservApplicationArtifacts({
    organizationId: failed.organizationId,
    applicationId: failed.applicationId,
    requestedByUserId: userAId,
    dependencies: {
      failurePoint: (point) => {
        if (point === "after_claim") {
          throw new Error("Injected 10N-584 finalization failure.");
        }
      },
    },
  });
  assert.equal(failedFinalization.ok, false);
  const failedAuthorityBefore = await readApplicationArchiveAuthorityState(
    failed.applicationId,
  );
  assert.equal(
    failedAuthorityBefore.ceremonies[0]?.status,
    "finalization_failed",
  );
  assert.deepEqual(
    await archiveApplicationForContext(db, archiveInput(failed)),
    { ok: false, code: "signed_finalization_incomplete" },
  );
  assert.deepEqual(
    await readApplicationArchiveAuthorityState(failed.applicationId),
    failedAuthorityBefore,
  );
  const [failedArchiveState] = await db
    .select({
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
    })
    .from(applications)
    .where(eq(applications.id, failed.applicationId));
  assert.equal(failedArchiveState.archivedAt, null);
  assert.equal(failedArchiveState.archivedByUserId, null);
  assert.ok(
    await resolveAcceptedFiservFinalizationAuthority({
      organizationId: failed.organizationId,
      applicationId: failed.applicationId,
    }),
  );

  const retried = await finalizeAcceptedFiservApplicationArtifacts({
    organizationId: failed.organizationId,
    applicationId: failed.applicationId,
    requestedByUserId: userAId,
  });
  assert.equal(retried.ok, true);
  if (!retried.ok) throw new Error("10N-584 finalization retry failed.");
  const credential = await issueFiservCompletedCopyCredential({
    routeToken: failed.routeToken,
    rawSessionToken: failed.rawSessionToken,
  });
  assert.ok(credential);
  const completedBefore = await downloadFiservCompletedCopy({
    rawToken: credential.rawToken,
    routeToken: failed.routeToken,
  });
  assert.ok(completedBefore);
  const completedChecksumBefore = sha256Hex(completedBefore.bytes);
  const finalizedAuthorityBefore = await readApplicationArchiveAuthorityState(
    failed.applicationId,
  );
  const [finalizedApplicationBefore] = await db
    .select({ status: applications.status, draftData: applications.draftData })
    .from(applications)
    .where(eq(applications.id, failed.applicationId));
  const finalizedArchivedAt = new Date("2026-08-26T05:00:00.000Z");
  const finalizedArchive = await archiveApplicationForContext(
    db,
    archiveInput(failed, finalizedArchivedAt),
  );
  assert.equal(finalizedArchive.ok, true);
  if (!finalizedArchive.ok) {
    throw new Error("Finalized signed Application archive was denied.");
  }
  assert.equal(finalizedArchive.application.changed, true);
  assert.deepEqual(
    await readApplicationArchiveAuthorityState(failed.applicationId),
    finalizedAuthorityBefore,
    "Archive must preserve ceremony, snapshot, attempt, artifact, object, and completed-copy credential authority.",
  );
  const [finalizedApplicationAfter] = await db
    .select({
      status: applications.status,
      archivedAt: applications.archivedAt,
    })
    .from(applications)
    .where(eq(applications.id, failed.applicationId));
  assert.equal(
    finalizedApplicationAfter.status,
    finalizedApplicationBefore.status,
  );
  assert.equal(
    finalizedApplicationAfter.archivedAt?.toISOString(),
    finalizedArchivedAt.toISOString(),
  );
  const completedAfter = await downloadFiservCompletedCopy({
    rawToken: credential.rawToken,
    routeToken: failed.routeToken,
  });
  assert.ok(completedAfter);
  assert.equal(sha256Hex(completedAfter.bytes), completedChecksumBefore);
  assert.equal(await getFiservSignedReviewReadModel(failed.target), null);

  const acceptedDraft = getFiservDraftData(
    finalizedApplicationBefore.draftData,
  );
  const deniedMaterialWrite =
    await updateFiservApplicationDraftInputsForContext(db, {
      applicationId: failed.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(failed.applicationId),
      organizationId: failed.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      expectedDraftData: acceptedDraft,
      draftData: {
        ...acceptedDraft,
        business: {
          ...acceptedDraft.business,
          legalName: "Denied after finalized archive",
        },
      },
    });
  assert.equal(deniedMaterialWrite.ok, false);
  const [applicationAfterDeniedMaterialWrite] = await db
    .select({ draftData: applications.draftData })
    .from(applications)
    .where(eq(applications.id, failed.applicationId));
  assert.deepEqual(
    applicationAfterDeniedMaterialWrite.draftData,
    finalizedApplicationBefore.draftData,
  );
  assert.equal(
    await hasAcceptedFiservExecution({
      applicationId: failed.applicationId,
      organizationId: failed.organizationId,
    }),
    true,
  );
  assert.deepEqual(
    await readApplicationArchiveAuthorityState(failed.applicationId),
    finalizedAuthorityBefore,
  );
}

async function listFixtureFinalArtifactKeys(applicationId: string) {
  const prefix = `applications/${applicationId}/fiserv-final-artifacts/`;
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({
      prefix,
      cursor,
      token: getBlobReadWriteToken(),
      limit: 1000,
    });
    keys.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return keys.sort();
}

async function deleteFixtureFinalArtifacts(applicationId: string) {
  const keys = await listFixtureFinalArtifactKeys(applicationId);
  if (keys.length > 0) {
    await del(keys, { token: getBlobReadWriteToken() });
  }
}

// Whole action module: only authenticated ambient context/cache are supplied.
// The barrier pauses immediately before the real writer, after real scope reads.
async function packetDocumentMutationHarness(beforeWrite?: () => Promise<void>) {
  const db = getDb();
  const [membership] = await db.select().from(organizationMemberships)
    .where(eq(organizationMemberships.userId, userAId));
  assert.ok(membership);
  const requireModule = createRequire(`${process.cwd()}/modules/online-forms/document-request-actions.ts`);
  const output = {};
  runInNewContext(ts.transpileModule(
    readFileSync("modules/online-forms/document-request-actions.ts", "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText, {
    exports: output, File, Date, Buffer, console,
    require: (name: string) => {
      if (name === "next/cache") return { revalidatePath: () => {} };
      if (name === "@/lib/app-context") return { getCurrentAppContext: async () => ({
        user: { id: userAId, email: `snapshot-a-${runId}@example.test`, name: "QA" },
        organization: { id: organizationAId, name: "QA" }, membership,
      }) };
      if (name === "@/modules/online-forms/document-request-rows") return {
        ...requestRows,
        updateDocumentRequestRowDetails: async (input: Parameters<typeof requestRows.updateDocumentRequestRowDetails>[0]) => {
          await beforeWrite?.(); return requestRows.updateDocumentRequestRowDetails(input);
        },
        softRemoveDocumentRequestRow: async (input: Parameters<typeof requestRows.softRemoveDocumentRequestRow>[0]) => {
          await beforeWrite?.(); return requestRows.softRemoveDocumentRequestRow(input);
        },
      };
      return requireModule(name);
    },
  });
  return output as typeof import("@/modules/online-forms/document-request-actions");
}

async function runPacketDocumentMutationRaces(databaseUrl: string) {
  const db = getDb();
  for (const signed of [false, true]) {
    for (const completionFirst of [false, true]) {
      const fixture = await createFixture(`730 row race ${signed}/${completionFirst}`, { signatureRequired: signed });
      // This unmarked v3 fixture retains session-owned requests. Reproduce its
      // first-Start prerequisite without converting it to Application ownership.
      await requestRows.snapshotApplicationDocumentRequestsToSession({
        organizationId: fixture.organizationId,
        applicationId: fixture.applicationId,
        publicSubmissionSessionId: fixture.sessionId,
        packetPackage: "fiserv",
        canonicalFiservPacket: true,
      });
      const rows = await getFiservPacketDocumentRows(fixture.target);
      assert.ok(rows.length > 0, "Document races require initialized packet requests");
      assert.ok(rows.every((row) => row.scopeType === "public_submission_session" &&
        row.scopeId === fixture.sessionId && row.publicSubmissionSessionId === fixture.sessionId));
      for (const row of rows) {
        assert.ok(await requestRows.updateDocumentRequestRowDetails({ organizationId: fixture.organizationId,
          rowId: row.id, label: row.label, requirementLevel: "requested" }));
      }
      await db.update(publicSubmissionDocuments).set({ deletedAt: new Date() })
        .where(eq(publicSubmissionDocuments.publicSubmissionSessionId, fixture.sessionId));
      const selected = rows[0];
      const [beforeRow] = await db.select().from(schema.documentRequestRows)
        .where(eq(schema.documentRequestRows.id, selected.id));
      const [uploadLink] = await db.insert(schema.publicDocumentUploadLinks).values({
        organizationId: fixture.organizationId, applicationId: fixture.applicationId,
        publicSubmissionSessionId: fixture.sessionId, requestScopeType: "public_submission_session",
        requestScopeId: fixture.sessionId, createdByUserId: userAId, tokenHash: randomUUID(),
      }).returning();
      const [round] = await db.insert(schema.documentRequestRounds).values({
        organizationId: fixture.organizationId, applicationId: fixture.applicationId,
        publicDocumentUploadLinkId: uploadLink.id, createdByUserId: userAId, status: "active",
      }).returning();
      const [membership] = await db.insert(schema.documentRequestRoundItems).values({
        organizationId: fixture.organizationId, documentRequestRoundId: round.id, documentRequestRowId: selected.id,
      }).returning();
      let snapshot: Awaited<ReturnType<typeof resolveStrictCurrentFiservSignedExecutionSnapshot>> = null;
      if (signed) {
        const frozen = await freezeFiservSigningInputs({ target: fixture.target,
          signedReviewProvenance: getFiservSignedReviewProvenance(), createdByUserId: userAId });
        assert.ok(frozen.ok);
        snapshot = await resolveStrictCurrentFiservSignedExecutionSnapshot(fixture.target);
        assert.ok(snapshot);
      }
      const actor = await openSession(databaseUrl, `730-completion-${runId}-${randomUUID()}`);
      const completePacket = async () => {
        if (signed) return persistFiservSignedExecution({ database: actor.db, target: fixture.target, snapshot: snapshot!,
          input: { typedLegalName: "Sample Owner", confirmedInitials: "SO", acknowledgmentAccepted: true } });
        const [application] = await db.select().from(applications).where(eq(applications.id, fixture.applicationId));
        await beginSession(actor);
        try {
          const result = await acceptCanonicalSubmissionInTransaction(
            actor.db as unknown as Parameters<typeof acceptCanonicalSubmissionInTransaction>[0], {
              target: fixture.target, completionTokenHash: hashPublicCompletionLinkToken(fixture.routeToken),
              reviewedAnswers: application.draftData, acknowledged: true,
            });
          assert.ok(!("error" in result), "Current unsigned acceptance must validate document readiness");
          await commitSession(actor);
          return result;
        } catch (error) {
          await actor.client.query("rollback");
          actor.transactionOpen = false;
          throw error;
        }
      };
      let release!: () => void;
      const released = new Promise<void>((resolve) => { release = resolve; });
      let reached!: () => void;
      const admitted = new Promise<void>((resolve) => { reached = resolve; });
      let pending: Promise<{ error: string | null }> | undefined;
      try {
        const actions = await packetDocumentMutationHarness(completionFirst ? async () => {
          reached(); await released;
        } : undefined);
        const input = { scopeType: "application" as const, scopeId: fixture.applicationId, rowId: selected.id };
        pending = signed && completionFirst
          ? actions.removeDocumentRequestRowAction(input)
          : actions.updateDocumentRequestRowAction({ ...input, label: selected.label, requirementLevel: "required" });
        if (completionFirst) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([admitted, new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Document mutation did not reach admission barrier")), 15_000);
            })]);
          } finally { clearTimeout(timer); }
          await completePacket();
          const [completedApplication] = await db.select().from(applications)
            .where(eq(applications.id, fixture.applicationId));
          release();
          assert.ok((await pending).error, "previously admitted mutation must be denied after completion");
          assert.deepEqual((await db.select().from(schema.documentRequestRows)
            .where(eq(schema.documentRequestRows.id, selected.id)))[0], beforeRow);
          assert.deepEqual((await db.select().from(applications)
            .where(eq(applications.id, fixture.applicationId)))[0], completedApplication,
          "denied action must not touch the Application parent");
          assert.equal(completedApplication.status, "submitted");
          assert.equal(await hasRequiredFiservPacketDocuments(fixture.target), true);
          assert.deepEqual((await db.select().from(schema.documentRequestRoundItems)
            .where(eq(schema.documentRequestRoundItems.id, membership.id)))[0], membership);
          assert.deepEqual((await db.select().from(schema.documentRequestRounds)
            .where(eq(schema.documentRequestRounds.id, round.id)))[0], round);
          assert.deepEqual((await db.select().from(schema.publicDocumentUploadLinks)
            .where(eq(schema.publicDocumentUploadLinks.id, uploadLink.id)))[0], uploadLink);
        } else {
          assert.equal((await pending).error, null);
          await assert.rejects(completePacket, "mutation-first must deny stale completion/signing");
          assert.equal((await db.select().from(applications)
            .where(eq(applications.id, fixture.applicationId)))[0].status, "in_progress");
          assert.equal((await db.select().from(applicationSigningCeremonies)
            .where(eq(applicationSigningCeremonies.applicationId, fixture.applicationId))).length, 0);
        }
      } finally {
        release();
        await pending?.catch(() => {});
        await closeSession(actor);
      }
    }
  }
  console.log("730 actual document actions: independent completion/signing actor, both orderings passed.");
}


// Exercise the actual 739 Start writers, not a relabelled historical fixture.
async function createAcquisitionStartFixture(online: boolean, submitted: boolean): Promise<Fixture> {
  const db = getDb();
  const { createFullStandardDraftForContext } = await import("@/modules/applications/full-standard-draft-write");
  const { persistFullStandardPacketSetup } = await import("@/modules/applications/full-standard-setup-write");
  const { ensureFullStandardCompletionLink } = await import("@/modules/applications/full-standard-completion-link-write");
  // Next's server bundler selects this entry; bare tsx otherwise loads client hooks.
  const localRequire = createRequire(import.meta.url);
  const navigationPath = localRequire.resolve("next/navigation");
  localRequire.cache[navigationPath] = { id:navigationPath, filename:navigationPath, loaded:true,
    exports:localRequire("next/dist/client/components/navigation.react-server"), children:[],paths:[] } as unknown as NodeJS.Module;
  const { startPublicSubmissionSessionWithEmail } = await import("@/modules/online-forms/actions");
  const { getActivePublicSubmissionSessionForSlug } = await import("@/modules/online-forms/queries");
  const { getFullStandardPublicApplicationEligibilityTarget } = await import("@/modules/online-forms/full-standard-public-application-eligibility");
  const { mutateWritableFullStandardPublicSession } = await import("@/modules/online-forms/full-standard-public-session-write");
  const { isRedirectError } = await import("next/dist/client/components/redirect-error");
  const { getURLFromRedirectError } = await import("next/dist/client/components/redirect");
  const organizationId = organizationAId;
  let slug: string;
  if (online) {
    const [form] = await db.insert(schema.onlineApplicationForms).values({
      organizationId, createdByUserId:userAId, assignedAgentUserId:userAId,
      name:"743 canonical Online", publicTitle:"743 canonical Online", slug:`qa-743-${randomUUID()}`,
      packetPackage:"fiserv", processorTarget:"fiserv", signatureRequired:false,
      ...getFullStandardDraftDefaultPricing("fiserv_v3"), status:"published",
    }).returning();
    assert.ok(form.slug);
    slug = form.slug;
  } else {
    const created = await createFullStandardDraftForContext({organizationId,userId:userAId,
      signatureRequired:false,startOperationId:randomUUID(),environment:{NODE_ENV:"development"}});
    assert.ok(created.applicationId);
    fixtureApplicationIds.add(created.applicationId);
    assert.equal((await persistFullStandardPacketSetup(db, {organizationId,applicationId:created.applicationId,
      recipientId:randomUUID(),legalBusinessName:"743 internal",primaryOwnerFirstName:"Sample",
      primaryOwnerLastName:"Owner",primaryOwnerEmail:"owner@example.test"})).ok,true);
    const routeToken=generatePublicCompletionLinkToken();
    const link=await ensureFullStandardCompletionLink(db,{organizationId,applicationId:created.applicationId,
      actorUserId:userAId,actorIsAdmin:true,tokenHash:hashPublicCompletionLinkToken(routeToken),
      publicPath:`/forms/packet/${routeToken}`,tokenExpiresAt:new Date(Date.now()+3600000),
      pricingData:getFullStandardDraftDefaultPricing("fiserv_v3").pricingData,now:new Date()});
    assert.ok(link.ok);
    slug=`packet/${routeToken}`;
  }
  const route=await journeyRequest(`/forms/${slug}`,async()=>{
    const data=new FormData(); data.set("slug",slug); data.set("email","owner@example.test");
    data.set("startOperationId",randomUUID());
    try { const result=await startPublicSubmissionSessionWithEmail(undefined,data); assert.fail(JSON.stringify(result)); }
    catch(error) { if (!isRedirectError(error)) throw error; return getURLFromRedirectError(error); }
  });
  assert.ok(route?.startsWith("/forms/packet/"));
  const routeToken=new URL(route,"http://localhost").pathname.split("/")[3];
  const session=await journeyRequest(`/forms/packet/${routeToken}`,()=>getActivePublicSubmissionSessionForSlug(`packet/${routeToken}`));
  assert.ok(session?.sourceApplicationId && session.individualPacketCompletionLinkId);
  const applicationId=session.sourceApplicationId;
  fixtureApplicationIds.add(applicationId);
  const [setup]=await db.select().from(applicationPacketSetups).where(eq(applicationPacketSetups.applicationId,applicationId));
  assert.ok(setup.primarySignerRecipientId);
  const target={organizationId,applicationId,completionLinkId:session.individualPacketCompletionLinkId,publicSubmissionSessionId:session.id};
  const fixture:Fixture={organizationId,applicationId,recipientId:setup.primarySignerRecipientId,
    completionLinkId:session.individualPacketCompletionLinkId,sessionId:session.id,routeToken,rawSessionToken:"unused-cookie-free-cohort",target};
  const writerTarget=getFullStandardPublicApplicationEligibilityTarget(session);
  assert.ok(writerTarget);
  assert.equal((await mutateWritableFullStandardPublicSession({target:writerTarget,
    mutation:{kind:"progress_save",autosaveData:reviewedAutosave(`743 ${online ? "Online" : "internal"}/${submitted}`)}})).ok,true);
  await persistFullStandardPublicApplicationOwnerOne({session:await publicWriterSession(fixture),
    autosaveData:reviewedAutosave("743 canonical"),now:new Date()});
  await seedProtectedRecords(fixture);
  const rows=await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId,applicationId));
  assert.ok(rows.length>=4,"actual Start must initialize nonempty Application requests");
  for(const row of rows.filter(row=>row.status==="active" && row.source==="package_default")) {
    await db.insert(publicSubmissionDocuments).values({organizationId,applicationId,publicSubmissionSessionId:session.id,
      documentRequestRowId:row.id,requirementKey:row.requestKey,documentType:row.requestKey,
      safeDisplayFilename:`${row.requestKey}.pdf`,mimeType:"application/pdf",sizeBytes:16,
      storageKey:`qa-documents/${runId}/${session.id}/${row.requestKey}.pdf`,status:"uploaded",
      uploadedByType:"merchant",uploadedByPublicSessionId:session.id,uploadedAt:new Date()});
  }
  const [app]=await db.select().from(applications).where(eq(applications.id,applicationId));
  if(online) {
    assert.equal((app.draftData.applicationEntry as {kind:string}).kind,"online_form");
    assert.ok((session.setupSnapshot as IndividualPacketSetupSnapshot).sourceMetadata?.onlineApplicationFormId);
    assert.equal((app.draftData.applicationEntry as {formId:string}).formId,(session.setupSnapshot as IndividualPacketSetupSnapshot).sourceMetadata?.onlineApplicationFormId);
  }
  return fixture;
}

async function proveAcquisitionFreezeStaleWriters(fixture: Fixture, databaseUrl: string, boundary: "acquisition" | "freeze") {
  const db=getDb();
  const source=await publicWriterSession(fixture);
  const target={...fixture.target,expectedApplicationDraftData:source.applicationDraftData,expectedSigningAuthority:source.signingWriteAuthority};
  const {mutateWritableFullStandardPublicSession}=await import("@/modules/online-forms/full-standard-public-session-write");
  const {updateCanonicalFiservPacketDocumentRow}=await import("@/modules/online-forms/fiserv-packet-documents");
  const {persistWritableFullStandardPublicSubmissionDocument}=await import("@/modules/online-forms/public-document-upload");
  const [request]=await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId,fixture.applicationId));
  assert.ok(request);
  const [pricing]=await db.select().from(applicationPricing).where(eq(applicationPricing.applicationId,fixture.applicationId));
  const context={applicationId:fixture.applicationId,organizationId:fixture.organizationId,actorUserId:userAId,actorIsAdmin:true};
  const historyState=async(database: Pick<FiservSigningInputSnapshotDb, "execute">)=> (await database.execute(sql`select
    (select row_to_json(app) from applications app where app.id=${fixture.applicationId}) app,
    (select row_to_json(pricing) from application_pricing pricing where application_id=${fixture.applicationId}) pricing,
    (select row_to_json(setup) from application_packet_setups setup where application_id=${fixture.applicationId}) setup,
    (select jsonb_agg(row_to_json(snapshot) order by id) from application_signing_input_snapshots snapshot where application_id=${fixture.applicationId}) snapshots,
    (select jsonb_agg(row_to_json(recipient) order by id) from application_recipients recipient where application_id=${fixture.applicationId}) recipients,
    (select jsonb_agg(row_to_json(owner) order by id) from public_submission_owner_identity_records owner where public_submission_session_id=${fixture.sessionId}) owners,
    (select jsonb_agg(row_to_json(bank) order by id) from public_submission_bank_accounts bank where public_submission_session_id=${fixture.sessionId}) banks,
    (select jsonb_agg(row_to_json(request) order by id) from document_request_rows request where application_id=${fixture.applicationId}) requests,
    (select jsonb_agg(row_to_json(doc) order by id) from public_submission_documents doc where application_id=${fixture.applicationId}) documents,
    (select row_to_json(session) from public_submission_sessions session where id=${fixture.sessionId}) session`)).rows;
  const attempts=await import("@/modules/online-forms/document-upload-attempts");
  const storage=await import("@/modules/online-forms/document-storage");
  const rounds=await import("@/modules/online-forms/document-request-rounds");
  const {documentUploadActionHarness}=await import("./document-upload-action-harness");
  const internalActions=(database= db as FiservSigningInputSnapshotDb)=>documentUploadActionHarness({
    ...schema,...attempts,...storage,...requestRows,...rounds,and,eq,getDb:()=>database,
    getMutableApplicationDocumentScope:async(id:string)=>{
      assert.equal(id,fixture.applicationId);
      return {scope:{organizationId:fixture.organizationId,scopeId:id,scopeType:"application"},
        application:{id,draftData:source.applicationDraftData},appContext:{user:{id:userAId}},publicSubmission:null};
    },
  });
  const uploadBytes=Buffer.from("%PDF-1.4\n743 stale requested receipt\n%%EOF");
  const prepared=await internalActions().prepareApplicationDocumentDirectUploadAction({applicationId:fixture.applicationId,
    rowId:request.id,kind:"requested",requestId:randomUUID(),filename:"stale.pdf",sizeBytes:uploadBytes.length});
  const blob=await put(prepared.pathname,uploadBytes,{token:getBlobReadWriteToken(),access:"private",contentType:"application/pdf",addRandomSuffix:false,allowOverwrite:false});
  const directBlob={...prepared,storageVersion:blob.etag,originalFilename:"stale.pdf",sizeBytes:uploadBytes.length,contentType:"application/pdf"};
  const {hashDocumentPublicUploadToken}=await import("@/modules/online-forms/session-tokens");
  const {resolveDocumentPublicUploadLinkByToken}=await import("@/modules/online-forms/document-public-upload-links");
  const publicToken=generatePublicCompletionLinkToken();
  const [uploadLink]=await db.insert(schema.publicDocumentUploadLinks).values({organizationId:fixture.organizationId,
    applicationId:fixture.applicationId,requestScopeType:"application",requestScopeId:fixture.applicationId,
    createdByUserId:userAId,tokenHash:hashDocumentPublicUploadToken(publicToken)}).returning();
  const [round]=await db.insert(schema.documentRequestRounds).values({organizationId:fixture.organizationId,
    applicationId:fixture.applicationId,publicDocumentUploadLinkId:uploadLink.id,createdByUserId:userAId,status:"active"}).returning();
  await db.insert(schema.documentRequestRoundItems).values({organizationId:fixture.organizationId,documentRequestRoundId:round.id,documentRequestRowId:request.id});
  const resolved=await resolveDocumentPublicUploadLinkByToken({token:publicToken});
  assert.ok("serverAccess" in resolved);
  const viewKey=resolved.public.documents.find(row=>row.label===request.label)?.viewKey;
  assert.ok(viewKey);
  const publicUpload=async(actor:TestSession)=>{
    const requireModule=createRequire(`${process.cwd()}/modules/online-forms/document-public-upload.ts`),exports={};
    runInNewContext(ts.transpileModule(readFileSync("modules/online-forms/document-public-upload.ts","utf8"),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
    }).outputText,{exports,File,Date,Buffer,Response,require:(name:string)=>name==="@/db/client"?{getDb:()=>actor.db}:requireModule(name)});
    const body=new FormData();body.set("documentKey",viewKey);body.set("uploadId",randomUUID());
    body.set("file",new File([uploadBytes],"stale.pdf",{type:"application/pdf"}));
    return (exports as typeof import("@/modules/online-forms/document-public-upload")).handleDocumentPublicUploadRequest({
      request:new Request("http://localhost/forms/documents/fixture/documents",{method:"POST",body}),token:publicToken});
  };
  const writers: Array<[string,(actor:TestSession)=>Promise<unknown>]>=[
    ["internal requested receipt",actor=>internalActions(actor.db).finalizeAgentDocumentUploadToRequestRowAction({applicationId:fixture.applicationId,rowId:request.id,blob:directBlob})],
    ["public requested receipt",publicUpload],
    ["internal ordinary",actor=>updateFiservApplicationDraftInputsForContext(actor.db,{...context,
      expectedSigningAuthority:source.signingWriteAuthority,expectedDraftData:source.applicationDraftData,
      expectedSubmissionId:null,draftData:source.applicationDraftData})],
    ["pricing",actor=>updateFiservApplicationPricingForContext(actor.db,{...context,
      expectedSigningAuthority:source.signingWriteAuthority,expectedPricingData:pricing.pricingData,
      pricing:getFullStandardDraftDefaultPricing("fiserv_v3")})],
    ["merchant ordinary",actor=>mutateWritableFullStandardPublicSession({database:actor.db,target,
      mutation:{kind:"progress_save",autosaveData:source.applicationDraftData}})],
    ["recipient identity",actor=>persistFullStandardPublicApplicationOwnerOne({database:actor.db,session:source,
      autosaveData:source.applicationDraftData,now:new Date()})],
    ["Review completion",actor=>persistFullStandardPublicApplicationCompletion({database:actor.db,session:source,
      autosaveData:source.applicationDraftData,now:new Date()})],
    ...(["date_of_birth","ssn"] as const).map(fieldKey=>[fieldKey,(actor:TestSession)=>upsertWritableFullStandardPublicSubmissionOwnerIdentityField({database:actor.db,target,
      organizationId:fixture.organizationId,publicSubmissionSessionId:fixture.sessionId,ownerIndex:0,fieldKey,
      value:fieldKey==="ssn"?"987654321":"1981-01-02"})] as [string,(actor:TestSession)=>Promise<unknown>]),
    ["Bank",actor=>upsertWritableFullStandardPublicSubmissionBankAccount({database:actor.db,target,
      organizationId:fixture.organizationId,publicSubmissionSessionId:fixture.sessionId,accountHolderName:"Sample Owner",
      bankName:"Barrier Bank",accountType:"checking",routingNumber:"021000021",accountNumber:"9876543210"})],
    ["canonical requirement",actor=>updateCanonicalFiservPacketDocumentRow({database:actor.db,
      organizationId:fixture.organizationId,rowId:request.id,values:{label:request.label,requirementLevel:"requested",updatedAt:new Date()}})],
    ["packet receipt finalization",actor=>persistWritableFullStandardPublicSubmissionDocument({database:actor.db,target,
      requestedDocument:request,documentType:request.requestKey,
      file:{safeDisplayFilename:"stale.pdf",mimeType:"application/pdf",sizeBytes:5,checksumSha256:sha256Hex(Buffer.from("%PDF-")),body:Buffer.from("%PDF-")},
      uploadedDocument:{storageKey:`qa-rejected/${runId}`,storageVersion:"rejected",attemptId:randomUUID(),supportingRowId:null}})],
  ];
  const first=await openSession(databaseUrl,`743-${boundary}-first-${runId}`);
  const observer=await openSession(databaseUrl,`743-${boundary}-observe-${runId}`);
  const blocked:Array<{actor:TestSession,name:string,result:Promise<{value?:unknown,error?:unknown}>}>=[];
  try {
    await beginSession(first);
    if(boundary==="acquisition") assert.ok(await acquireApplicationSignature(first.db,context));
    else {
      const frozen=await freezeFiservSigningInputs({db:first.db,target:fixture.target,
        signedReviewProvenance:getFiservSignedReviewProvenance(),createdByUserId:userAId});
      assert.ok(frozen.ok,JSON.stringify(frozen));
    }
    for(const [name,write] of writers) {
      const actor=await openSession(databaseUrl,`743-${boundary}-${blocked.length}-${runId}`);
      const result=write(actor).then(value=>({value}),error=>({error}));
      blocked.push({actor,name,result});
      await waitForSessionLock(observer,actor);
    }
    // Read the winner's own post-boundary state while every losing writer is
    // still blocked. A post-release baseline could accidentally include a loser.
    const expected=await historyState(first.db);
    await commitSession(first);
    for(const pending of blocked) {
      const result=await pending.result;
      if(pending.name==="recipient identity" || pending.name==="Review completion") assert.ok(result.error,pending.name);
      else if(pending.name==="internal requested receipt") assert.ok((result.value as {error?:string})?.error);
      else if(pending.name==="public requested receipt") assert.equal((result.value as Response)?.status,409);
      else if(pending.name==="canonical requirement") assert.deepEqual(result.value,{handled:true,row:null});
      else assert.equal((result.value as {ok?:boolean})?.ok,false,pending.name);
    }
    assert.deepEqual(await historyState(db),expected,"losing writers must leave values and identities unchanged");
    assert.equal(await storage.getPrivateDocumentAttachment(directBlob.pathname),null,"losing internal upload bytes cleaned");
    assert.equal((await attempts.getOwnedDocumentUploadAttempt(directBlob.attemptId,{organizationId:fixture.organizationId,applicationId:fixture.applicationId,actorKey:`internal_user:${userAId}`}))?.status,"abandoned");
    console.log(`743 pinned ${boundary}: ${writers.map(([name])=>name).join(", ")} stale commits rejected`);
  } finally {
    if(first.transactionOpen) {await first.client.query("rollback");first.transactionOpen=false;}
    for(const pending of blocked) {await pending.result; await closeSession(pending.actor);}
    await closeSession(first);await closeSession(observer);
    await storage.deletePrivatePublicSubmissionDocument({attemptId:directBlob.attemptId,
      owner:{organizationId:fixture.organizationId,applicationId:fixture.applicationId,actorKey:`internal_user:${userAId}`}});
    // This round is fixture scaffolding; keep the next barrier independent.
    await db.delete(schema.publicDocumentUploadLinks).where(eq(schema.publicDocumentUploadLinks.id,uploadLink.id));
  }
}

async function runSignatureAcquisitionProof(databaseUrl: string) {
  const db = getDb();
  const context = (fixture: Fixture) => ({ applicationId: fixture.applicationId,
    organizationId: fixture.organizationId, actorUserId: userAId, actorIsAdmin: true });
  const authority = async (fixture: Fixture) => (await db.select({ token: signingWriteAuthoritySql(sql`applications.id`) })
    .from(applications).where(eq(applications.id, fixture.applicationId)))[0].token;
  const history = async (fixture: Fixture) => (await db.select({ id: publicSubmissionSessions.id,
    submittedAt: publicSubmissionSessions.submittedAt, converted: publicSubmissionSessions.convertedApplicationId,
    email: publicSubmissionSessions.email, firstName: publicSubmissionSessions.firstName,
    lastName: publicSubmissionSessions.lastName, review: sql`autosave_data -> 'review'`,
  }).from(publicSubmissionSessions).where(eq(publicSubmissionSessions.id, fixture.sessionId)))[0];
  const submit = async (fixture: Fixture, actor: TestSession) => {
    const session = await publicWriterSession(fixture);
    return acceptCanonicalSubmissionInTransaction(actor.db as unknown as Parameters<typeof acceptCanonicalSubmissionInTransaction>[0], {
      target: fixture.target, reviewedAnswers: session.applicationDraftData,
      completionTokenHash: hashPublicCompletionLinkToken(fixture.routeToken), acknowledged: true,
    });
  };
  for (const online of [false, true]) for (const submitted of [false, true]) {
    const fixture = await createAcquisitionStartFixture(online, submitted);
    if (submitted) {
      const actor = await openSession(databaseUrl, `743-submit-${runId}`);
      try { await beginSession(actor); const result = await submit(fixture, actor);
        assert.ok("occurrence" in result, JSON.stringify(result)); await commitSession(actor);
      } finally { await closeSession(actor); }
    }
    if (submitted) {
      const oldKey=process.env.RESEND_API_KEY; process.env.RESEND_API_KEY="";
      try { await sendApplicationSubmittedNotification({applicationId:fixture.applicationId,organizationId:fixture.organizationId,
        source:"public_submit",submittedAt:new Date()}); } finally { if(oldKey===undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY=oldKey; }
    }
    const before = await history(fixture);
    const [beforeApp] = await db.select().from(applications).where(eq(applications.id, fixture.applicationId));
    const beforeIds = await readAcquisitionIdentities(fixture);
    assert.ok(Array.isArray(beforeIds[0].requests) && beforeIds[0].requests.length>0);
    assert.ok(Array.isArray(beforeIds[0].receipts) && beforeIds[0].receipts.length>0);
    assert.equal((await db.select().from(publicSubmissionDocuments).where(eq(publicSubmissionDocuments.applicationId,fixture.applicationId)))
      .every(row=>Boolean(row.documentRequestRowId)),true);
    const notificationHistory=await db.select().from(operationalEmailNotifications).where(eq(operationalEmailNotifications.applicationId,fixture.applicationId));
    if(submitted) assert.equal(notificationHistory.length,1);
    const staleToken = await authority(fixture);
    if(online && !submitted) await proveAcquisitionFreezeStaleWriters(fixture,databaseUrl,"acquisition");
    const acquired = await acquireApplicationSignature(db, context(fixture));
    assert.ok(acquired, "eligible acquisition must commit");
    assert.equal(acquired.addedByUserId, userAId);
    assert.deepEqual(await acquireApplicationSignature(db, context(fixture)), acquired, "lost response replay");
    assert.deepEqual(await history(fixture), before);
    assert.deepEqual(await readAcquisitionIdentities(fixture), beforeIds);
    const [afterApp] = await db.select().from(applications).where(eq(applications.id, fixture.applicationId));
    assert.equal(afterApp.status, "in_progress");
    assert.deepEqual(afterApp.draftData, beforeApp.draftData);
    const stale = await updateFiservApplicationDraftInputsForContext(db, { ...context(fixture),
      expectedSigningAuthority: staleToken, expectedSubmissionId: submitted ? fixture.sessionId : null,
      expectedDraftData: beforeApp.draftData, draftData: beforeApp.draftData });
    assert.deepEqual(stale, {ok:false,code:"stale_source"});
    assert.equal((await freezeFiservSigningInputs({target: fixture.target, signedReviewProvenance: getFiservSignedReviewProvenance(),createdByUserId:userAId})).ok, false,
      "original unsigned acknowledgement cannot freeze signing inputs");
    const session = await publicWriterSession(fixture);
    await persistFullStandardPublicApplicationCompletion({session,autosaveData: session.applicationDraftData,now:new Date()});
    const {getActivePublicSubmissionSessionForSlug}=await import("@/modules/online-forms/queries");
    const projected=await journeyRequest(`/forms/packet/${fixture.routeToken}`,()=>getActivePublicSubmissionSessionForSlug(`packet/${fixture.routeToken}`));
    assert.ok(projected);
    assert.equal(projected.status,"in_progress");
    assert.equal(projected.formSnapshot.signatureRequired,true);
    assert.ok(projected.autosaveData.review);
    const {getApplicationForOrganization,listApplicationsForOrganization}=await import("@/modules/applications/queries");
    const staffContext={organization:{id:fixture.organizationId},user:{id:userAId},membership:{role:"admin",status:"active"}} as Parameters<typeof getApplicationForOrganization>[0]["appContext"];
    const detail=await getApplicationForOrganization({applicationId:fixture.applicationId,appContext:staffContext});
    assert.ok(detail?.packetSetup?.signatureAddedAt);
    assert.equal(detail.packetSetup.signatureAddedByName,"Snapshot QA A");
    const listRows=await listApplicationsForOrganization(staffContext);
    assert.equal(listRows.find(row=>row.id===fixture.applicationId)?.signatureRequired,true);
    const beforeFreezeToken = await authority(fixture);
    if(online && !submitted) await proveAcquisitionFreezeStaleWriters(fixture,databaseUrl,"freeze");
    let snapshot = await freezeReadyExecutionFixture(fixture);
    assert.ok(snapshot.provenance.signatureAcquisition);
    assert.equal(snapshot.provenance.signatureAcquisition.priorSubmissionAt, before.submittedAt?.toISOString() ?? null);
    assert.deepEqual(await history(fixture), before, "fresh signing Review preserves unsigned acknowledgement");
    const frozenStale = await updateFiservApplicationDraftInputsForContext(db, { ...context(fixture),
      expectedSigningAuthority: beforeFreezeToken, expectedSubmissionId: submitted ? fixture.sessionId : null,
      expectedDraftData: afterApp.draftData, draftData: afterApp.draftData });
    assert.deepEqual(frozenStale, {ok:false,code:"stale_source"});
    const again = await freezeReadyExecutionFixture(fixture);
    assert.equal(again.id,snapshot.id);
    if (online && submitted) {
      await assert.rejects(db.update(applicationPacketSetups).set({signatureAddedByUserId:userBId})
        .where(eq(applicationPacketSetups.applicationId,fixture.applicationId)),"acquisition receipt is immutable");
      const staleBank=await upsertWritableFullStandardPublicSubmissionBankAccount({
        target:{...fixture.target,expectedSigningAuthority:beforeFreezeToken},organizationId:fixture.organizationId,
        publicSubmissionSessionId:fixture.sessionId,accountHolderName:"Sample Owner",bankName:"QA Bank",accountType:"checking",
        routingNumber:"021000021",accountNumber:"9876543210",
      });
      assert.equal(staleBank.ok,false,"stale Bank write cannot cross snapshot activation");
      const pricing=getFullStandardDraftDefaultPricing("fiserv_v3");
      const stalePricing=await updateFiservApplicationPricingForContext(db,{
        ...context(fixture),expectedSigningAuthority:beforeFreezeToken,expectedPricingData:pricing.pricingData,pricing,
      });
      assert.deepEqual(stalePricing,{ok:false,code:"stale_source"});
      const edited = await upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
        target: {...fixture.target, expectedSigningAuthority: await authority(fixture)},
        organizationId: fixture.organizationId, publicSubmissionSessionId:fixture.sessionId,
        ownerIndex:0,fieldKey:"date_of_birth",value:"1981-01-02",
      });
      assert.ok(edited.ok, "fresh protected edit remains allowed before acceptance");
      const previousSnapshotId=snapshot.id;
      snapshot=await freezeReadyExecutionFixture(fixture);
      assert.notEqual(snapshot.id,previousSnapshotId,"Online protected source invalidates and refreezes");
      assert.equal((await db.select().from(applicationSigningInputSnapshots).where(and(
        eq(applicationSigningInputSnapshots.applicationId,fixture.applicationId),
        eq(applicationSigningInputSnapshots.status,"active")))).length,1);
    }
    const execution = await persistFiservSignedExecution({target:fixture.target,snapshot,
      input:{typedLegalName:"Sample Owner",confirmedInitials:"SO",acknowledgmentAccepted:true}});
    assert.ok(execution);
    assert.ok(await getAcceptedFiservSignedExecutionState({target:fixture.target}));
    assert.ok(await resolveAcceptedFiservFinalizationAuthority({organizationId:fixture.organizationId,applicationId:fixture.applicationId}));
    if (submitted) assert.deepEqual(await history(fixture),before,"accepted execution preserves original occurrence");
    const replay = await persistFiservSignedExecution({target:fixture.target,snapshot,
      input:{typedLegalName:"Sample Owner",confirmedInitials:"SO",acknowledgmentAccepted:true}});
    assert.equal(replay.ceremonyId,execution.ceremonyId);
    const finalized=await finalizeAcceptedFiservApplicationArtifacts({organizationId:fixture.organizationId,applicationId:fixture.applicationId,requestedByUserId:userAId});
    assert.ok(finalized.ok);
    assert.ok(finalized.status === "finalized");
    const {getFiservSignedReviewPageState}=await import("@/modules/online-forms/fiserv-signed-review");
    const completed=await journeyRequest(`/forms/packet/${fixture.routeToken}/review`,()=>getFiservSignedReviewPageState(fixture.routeToken));
    assert.equal(completed?.kind,"submitted");
    assert.equal(completed && "signedCopyStatus" in completed && completed.signedCopyStatus,"ready");
    const credential=await issueFiservCompletedCopyCredential({routeToken:fixture.routeToken});
    assert.ok(credential,"same canonical bearer issues completed copy without old cookie");
    for(let replay=0;replay<2;replay++) {
      const download=await downloadFiservCompletedCopy({routeToken:fixture.routeToken,rawToken:credential.rawToken});
      assert.ok(download); assert.equal(sha256Hex(download.bytes),finalized.signedPdfChecksumSha256);
    }
    for(const kind of ["signed_pdf","esignature_certificate"] as const) {
      const artifact=await getFiservFinalArtifactDownload({appContext:staffContext,applicationId:fixture.applicationId,
        artifactVersionId:finalized.artifactVersionId,kind});
      assert.ok(artifact); assert.equal(sha256Hex(artifact.bytes),kind==="signed_pdf"?finalized.signedPdfChecksumSha256:finalized.certificateChecksumSha256);
    }
    assert.equal(await issueFiservCompletedCopyCredential({routeToken:generatePublicCompletionLinkToken()}),null);
    const {resolveFiservSignedCompletionAccess}=await import("@/modules/online-forms/fiserv-completed-copy-access");
    for(const denial of ["expiry","revocation"] as const) {
      const [beforeLink]=await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.id,fixture.completionLinkId));
      await db.update(individualPacketCompletionLinks).set(denial==="expiry"?{tokenExpiresAt:new Date(0)}:{revokedAt:new Date()}).where(eq(individualPacketCompletionLinks.id,fixture.completionLinkId));
      assert.equal(await resolveFiservSignedCompletionAccess({routeToken:fixture.routeToken}),null);
      assert.equal(await issueFiservCompletedCopyCredential({routeToken:fixture.routeToken}),null);
      await db.update(individualPacketCompletionLinks).set({tokenExpiresAt:beforeLink.tokenExpiresAt,revokedAt:beforeLink.revokedAt}).where(eq(individualPacketCompletionLinks.id,fixture.completionLinkId));
    }
    assert.deepEqual(await readAcquisitionIdentities(fixture),beforeIds);
    assert.deepEqual(await db.select().from(operationalEmailNotifications).where(eq(operationalEmailNotifications.applicationId,fixture.applicationId)),notificationHistory);
    if(submitted) assert.deepEqual(await history(fixture),before);
    console.log(`743 ${online ? "Online" : "internal"}/${submitted ? "submitted" : "unfinished"}: actual Start, bound requests, acquisition, Review, freeze, execution, finalization, cookie-free copy/checksums/replay/denials, identities/history passed`);
  }
  await db.insert(organizationMemberships).values({organizationId:organizationAId,userId:userBId,role:"admin",status:"active"});
  const fixture = await createFixture("743 concurrent acquisition",{signatureRequired:false,canonicalDocuments:true});
  const first = await openSession(databaseUrl,`743-first-${runId}`);
  const second = await openSession(databaseUrl,`743-second-${runId}`);
  const monitor = await openSession(databaseUrl,`743-monitor-${runId}`);
  let pending: ReturnType<typeof acquireApplicationSignature> | undefined;
  try {
    await beginSession(first);
    const winner = await acquireApplicationSignature(first.db, context(fixture));
    assert.ok(winner);
    pending = acquireApplicationSignature(second.db,{...context(fixture),actorUserId:userBId});
    await waitForSessionLock(monitor,second);
    await commitSession(first);
    assert.deepEqual(await pending,winner);
  } finally { if(first.transactionOpen) { await first.client.query("rollback");first.transactionOpen=false; }
    await pending?.catch(()=>{}); await closeSession(first); await closeSession(second); await closeSession(monitor); }
  for (const writer of ["edit", "submit"] as const) for (const acquisitionFirst of [false,true]) {
    const race = await createFixture(`743 ${writer}/${acquisitionFirst}`, {signatureRequired:false,canonicalDocuments:true});
    const source = await publicWriterSession(race);
    const firstActor = await openSession(databaseUrl,`743-order-first-${runId}`);
    const secondActor = await openSession(databaseUrl,`743-order-second-${runId}`);
    const observer = await openSession(databaseUrl,`743-order-observer-${runId}`);
    let blocked: Promise<unknown> | undefined;
    const edit = (actor: TestSession) => updateFiservApplicationDraftInputsForContext(actor.db,{
      ...context(race),expectedSigningAuthority:source.signingWriteAuthority,
      expectedDraftData:source.applicationDraftData,draftData:{...source.applicationDraftData,
        business:{...getFiservDraftData(source.applicationDraftData).business,dba:"743 edited before acquisition"}},
    });
    const sourceWrite = (actor: TestSession) => writer === "edit" ? edit(actor) : submit(race,actor);
    try {
      await beginSession(firstActor);
      const firstResult = acquisitionFirst ? await acquireApplicationSignature(firstActor.db,context(race)) : await sourceWrite(firstActor);
      assert.ok(firstResult);
      await beginSession(secondActor);
      // Capture rejection immediately to avoid unhandled rejection while the barrier resolves.
      blocked = (acquisitionFirst ? sourceWrite(secondActor) : acquireApplicationSignature(secondActor.db,context(race)))
        .then(value=>({value}),error=>({error}));
      await waitForSessionLock(observer,secondActor);
      await commitSession(firstActor);
      const outcome=await blocked as {value?:unknown,error?:unknown};
      if(acquisitionFirst && writer === "submit") assert.ok(outcome.error,"stale unsigned submission must lose");
      else { assert.equal(outcome.error,undefined);
        if(acquisitionFirst) assert.deepEqual(outcome.value,{ok:false,code:"stale_source"});
        else assert.ok(outcome.value);
        await commitSession(secondActor);
      }
      const [current]=await db.select().from(applications).where(eq(applications.id,race.applicationId));
      assert.equal(current.status,"in_progress");
      const occurrence=await history(race);
      assert.equal(Boolean(occurrence.submittedAt),writer === "submit" && !acquisitionFirst);
      console.log(`743 pinned ${writer}/${acquisitionFirst ? "acquisition first" : "writer first"}: passed`);
    } finally {
      if(firstActor.transactionOpen) {await firstActor.client.query("rollback");firstActor.transactionOpen=false;}
      await blocked?.catch(()=>{}); await closeSession(firstActor);await closeSession(secondActor);await closeSession(observer);
    }
  }
  for (const status of ["draft","in_review","needs_information","pending","approved","boarded","dormant"] as const) {
    const candidate=await createFixture(`743 status ${status}`,{signatureRequired:false,canonicalDocuments:true});
    await db.update(applications).set({status}).where(eq(applications.id,candidate.applicationId));
    const result=await acquireApplicationSignature(db,context(candidate));
    assert.equal(Boolean(result),status === "draft");
    assert.equal((await db.select({status:applications.status}).from(applications).where(eq(applications.id,candidate.applicationId)))[0].status,status);
  }
  for (const version of ["legacy",2] as const) {
    const historical = await createFixture(`743 reject ${version}`,{signatureRequired:false,fieldContractVersion:version});
    assert.equal(await acquireApplicationSignature(db,context(historical)),null);
  }
  const unmarked = await createFixture("743 reject unmarked documents",{signatureRequired:false});
  assert.equal(await acquireApplicationSignature(db,context(unmarked)),null);
  console.log("743 pinned concurrent acquisition, response-loss replay and historical rejection passed");
}

async function readAcquisitionIdentities(fixture: Fixture) {
  const result = await getDb().execute(sql`select
    (select jsonb_agg(id order by id) from application_recipients where application_id=${fixture.applicationId}) recipients,
    (select jsonb_agg(id order by id) from application_pricing where application_id=${fixture.applicationId}) pricing,
    (select jsonb_agg(id order by id) from document_request_rows where application_id=${fixture.applicationId}) requests,
    (select jsonb_agg(jsonb_build_array(id, document_request_row_id, document_request_round_id, document_request_round_item_id) order by id) from public_submission_documents where application_id=${fixture.applicationId}) receipts,
    (select jsonb_agg(id order by id) from public_submission_owner_identity_records where public_submission_session_id=${fixture.sessionId}) owner,
    (select jsonb_agg(id order by id) from public_submission_bank_accounts where public_submission_session_id=${fixture.sessionId}) bank,
    (select jsonb_build_array(id, public_path, token_hash, setup_snapshot) from individual_packet_completion_links where id=${fixture.completionLinkId}) provenance,
    (select draft_data -> 'applicationEntry' from applications where id=${fixture.applicationId}) entry`);
  return result.rows;
}

async function main() {
  const verified = await verifyFullStandardSetupIntegrationTarget(
    acquisitionOnly || signedInputLockOnly || applicationArchiveOnly
      ? {
          ...process.env,
          FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:
            process.env.DATABASE_URL,
        }
      : process.env,
  );
  console.log(
    `Verified ${describeFullStandardSetupIntegrationTarget(verified.target)}.`,
  );
  if (acquisitionOnly) {
    const { verifyDocumentUploadIntegrationTarget } = await import("./document-upload-integration-target");
    console.log("Verified acquisition Blob target", await verifyDocumentUploadIntegrationTarget());
  }
  const db = getDb();
  const baselineRows = await countFixtureRows();
  let complete = false;
  try {
    assert.equal(
      fingerprint(FISERV_PDF_MAPPING_ENTRIES),
      FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
    );
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Signing snapshot QA A",
        slug: `signing-snapshot-a-${runId}`,
      },
      {
        id: organizationBId,
        name: "Signing snapshot QA B",
        slug: `signing-snapshot-b-${runId}`,
      },
    ]);
    await db.insert(users).values([
      {
        id: userAId,
        email: `snapshot-a-${runId}@example.test`,
        name: "Snapshot QA A",
      },
      {
        id: userBId,
        email: `snapshot-b-${runId}@example.test`,
        name: "Snapshot QA B",
      },
    ]);
    await db.insert(organizationMemberships).values([
      {
        organizationId: organizationAId,
        userId: userAId,
        role: "admin",
        status: "active",
      },
      {
        organizationId: organizationBId,
        userId: userBId,
        role: "admin",
        status: "active",
      },
    ]);

    if (acquisitionOnly) {
      await runSignatureAcquisitionProof(verified.databaseUrl);
      complete = true;
      return;
    }

    if (packetDocumentRaceOnly) {
      await runPacketDocumentMutationRaces(verified.databaseUrl);
      complete = true;
      return;
    }

    if (signedInputLockOnly) {
      await runSignedInputLockIntegration();
      complete = true;
      console.log(
        "10N-583 signed-input writer integration checks passed on verified Development.",
      );
      return;
    }

    if (applicationArchiveOnly) {
      await runApplicationArchiveIntegration();
      complete = true;
      console.log(
        "10N-584 Application archive integration checks passed on verified Development.",
      );
      return;
    }

    await runActiveProvenancePreflightProof();
    if (preflightOnly) {
      complete = true;
      console.log(
        "Fiserv active-provenance Production preflight compatibility checks passed on verified Development.",
      );
      return;
    }

    assert.equal(
      hasCurrentFiservPdfMappingIdentity({
        mappingId: FISERV_PDF_MAPPING_IDENTITY.mappingId,
        mappingVersion: "v1",
        checksumSha256: FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
      }),
      false,
    );
    assert.equal(
      hasCurrentFiservPdfMappingIdentity({
        mappingId: FISERV_PDF_MAPPING_IDENTITY.mappingId,
        mappingVersion: FISERV_PDF_MAPPING_IDENTITY.mappingVersion,
        checksumSha256: FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
      }),
      true,
    );

    const v2True = await createFixture("Snapshot QA v2 true", {
      fieldContractVersion: 2,
      currentlyProcessesCreditCards: true,
    });
    const v2TrueFreeze = await freezeFiservSigningInputs({
      target: v2True.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.deepEqual(v2TrueFreeze, {
      ok: false,
      code: "INCOMPLETE",
      message: "Reviewed Full Standard inputs are incomplete.",
    });

    const v3 = await createFixture("Snapshot QA v3", {
      fieldContractVersion: 3,
      currentlyProcessesCreditCards: true,
    });
    const v3Freeze = await freezeFiservSigningInputs({
      target: v3.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.equal(v3Freeze.ok, true, JSON.stringify(v3Freeze));
    if (!v3Freeze.ok) throw new Error("v3 snapshot did not activate.");
    const [v3Row] = await db
      .select()
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, v3Freeze.snapshot.id));
    assert.ok(v3Row);
    assert.equal(v3Row.provenance.fiservApplicationFieldContractVersion, 3);
    assert.equal(
      v3Row.provenance.pricingFingerprint,
      (await currentProvenanceIdentities(v3)).pricingFingerprint,
    );
    assert.equal(
      v3Row.ordinaryValues["pricing.chargebackRetrievalFee"],
      "25.00",
    );
    assert.equal(
      Object.hasOwn(v3Row.ordinaryValues, "pricing.chargebackFee"),
      false,
    );
    assert.equal(
      Object.hasOwn(v3Row.ordinaryValues, "pricing.retrievalFee"),
      false,
    );

    const v2False = await createFixture("Snapshot QA v2 false", {
      fieldContractVersion: 2,
      currentlyProcessesCreditCards: false,
    });
    const v2FalseFreeze = await freezeFiservSigningInputs({
      target: v2False.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.equal(v2FalseFreeze.ok, false);

    const legacySigning = await createFixture("Snapshot QA legacy", {
      fieldContractVersion: "legacy",
    });
    const legacySigningFreeze = await freezeFiservSigningInputs({
      target: legacySigning.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.equal(legacySigningFreeze.ok, false);

    const primary = await createFixture("Snapshot QA Primary");
    const first = await freezeFiservSigningInputs({
      target: primary.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.equal(first.ok, true, JSON.stringify(first));
    if (!first.ok) throw new Error("Primary snapshot did not activate.");
    const [activeRow] = await db
      .select()
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, first.snapshot.id));
    assert.ok(activeRow?.signablePdfChecksumSha256);
    assert.equal(
      activeRow.provenance.completionLinkId,
      primary.completionLinkId,
    );
    assert.equal(
      activeRow.provenance.publicSubmissionSessionId,
      primary.sessionId,
    );
    assert.equal(
      activeRow.provenance.primarySignerRecipientId,
      primary.recipientId,
    );
    assert.equal(
      activeRow.provenance.mapping.checksumSha256,
      FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
    );
    assert.equal(
      (
        await db
          .select()
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.snapshotId,
              first.snapshot.id,
            ),
          )
      ).length,
      6,
    );
    const resolved = await resolveActiveFiservSigningInputPdfValues({
      ...primary.target,
      snapshotId: first.snapshot.id,
      revision: first.snapshot.revision,
      checksumSha256: activeRow.signablePdfChecksumSha256,
      signedReviewProvenance,
    });
    assert.ok(resolved);
    const repeated = await freezeFiservSigningInputs({
      target: primary.target,
      signedReviewProvenance,
      createdByUserId: userAId,
    });
    assert.deepEqual(repeated, {
      ok: true,
      snapshot: first.snapshot,
      reused: true,
    });
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshots.id })
          .from(applicationSigningInputSnapshots)
          .where(
            and(
              eq(
                applicationSigningInputSnapshots.applicationId,
                primary.applicationId,
              ),
              eq(applicationSigningInputSnapshots.status, "active"),
            ),
          )
      ).length,
      1,
    );
    assert.deepEqual(
      await getActiveFiservSigningInputSnapshot({
        ...primary.target,
        signedReviewProvenance,
      }),
      first.snapshot,
    );

    const productReview = await createFixture("10N-471 product action", {
      canonicalDocuments: true,
      initializeRequiredDocumentRequests: true,
    });
    const productProvenance = getFiservSignedReviewProvenance();
    await db
      .update(applicationRecipients)
      .set({
        firstName: "Authoritative",
        lastName: "Signer",
        email: "authoritative-signer@example.test",
        signerTitle: "Authoritative President",
        updatedAt: new Date(),
      })
      .where(eq(applicationRecipients.id, productReview.recipientId));
    const [productApplicationBefore] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, productReview.applicationId));
    assert.ok(productApplicationBefore);
    const productReadModel = await getFiservSignedReviewReadModel(
      productReview.target,
    );
    assert.ok(productReadModel);
    assert.equal(productReadModel.presentationFingerprint.length, 64);
    assert.deepEqual(
      productReadModel.resources.map((resource) => resource.resourceId),
      ["fiserv-citizens-mpa", "fiserv_program_guide"],
    );
    assert.equal(
      productReadModel.application.ownerRows.find(
        (row) => row.label === "Title",
      )?.value,
      "Authoritative President",
    );
    assert.equal(
      productReadModel.application.ownerRows.find(
        (row) => row.label === "First Name",
      )?.value,
      "Authoritative",
    );
    assert.equal(
      productReadModel.application.ownerRows.find(
        (row) => row.label === "Last Name",
      )?.value,
      "Signer",
    );
    assert.equal(
      productReadModel.application.ownerRows.find(
        (row) => row.label === "Email",
      )?.value,
      "authoritative-signer@example.test",
    );
    const serializedProductReadModel = JSON.stringify(productReadModel);
    assert.doesNotMatch(serializedProductReadModel, /987654321/);
    assert.doesNotMatch(serializedProductReadModel, /021000021/);
    assert.doesNotMatch(
      serializedProductReadModel,
      /encryptedPayload|storageKey/,
    );

    let productGeneratedValues: Readonly<
      Record<string, string | number | boolean | null | undefined>
    > | null = null;
    const runProductAction = () =>
      continueFiservSignedReviewToSignCore({
        routeToken: "server-replaced-route-token",
        presentedFingerprint: productReadModel.presentationFingerprint,
        signedReviewProvenance: productProvenance,
        dependencies: {
          resolveTarget: async () => productReview.target,
          getCurrentPresentationState: getFiservSignedReviewAcceptanceState,
          hasRequiredDocuments: (target) =>
            hasRequiredFiservSignedReviewDocuments({ target }),
          freeze: (target, provenance, expectedApplicationRevision) =>
            freezeFiservSigningInputs({
              target,
              signedReviewProvenance: provenance,
              expectedApplicationRevision,
              dependencies: {
                generatePdf: async (input) => {
                  productGeneratedValues = input.valuesByCanonicalKey;
                  return generateFiservPdfFromCanonicalValues(input);
                },
              },
            }),
          getStrictCurrent: getStrictCurrentFiservSignedReviewSnapshot,
        },
      });
    assert.deepEqual(await runProductAction(), { ok: true });
    assert.ok(productGeneratedValues);
    assert.equal(productGeneratedValues["owner[].firstName"], "Authoritative");
    assert.equal(productGeneratedValues["owner[].lastName"], "Signer");
    assert.equal(
      productGeneratedValues["owner[].fullName"],
      "Authoritative Signer",
    );
    assert.equal(
      productGeneratedValues["owner[].email"],
      "authoritative-signer@example.test",
    );
    assert.equal(
      productGeneratedValues["owner[].title"],
      "Authoritative President",
    );
    assert.equal(productGeneratedValues["owner[].phone"], "5125550101");
    assert.equal(
      productGeneratedValues["owner[].homeAddress.street"],
      "2 QA Way",
    );
    assert.equal(productGeneratedValues["owner[].ownershipPercent"], "100");
    const productSnapshot = await getStrictCurrentFiservSignedReviewSnapshot(
      productReview.target,
    );
    assert.ok(productSnapshot);
    const [productSnapshotRow] = await db
      .select()
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, productSnapshot.id));
    assert.ok(productSnapshotRow?.signablePdfChecksumSha256);
    assert.deepEqual(
      productSnapshotRow?.provenance.signedReview,
      productProvenance,
    );
    assert.equal(
      productSnapshotRow?.ordinaryValues["owner[].title"],
      "Authoritative President",
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshotProtectedValues.id })
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.snapshotId,
              productSnapshot.id,
            ),
          )
      ).length,
      6,
    );
    assert.deepEqual(await runProductAction(), { ok: true });
    const [productApplicationAfter] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, productReview.applicationId));
    assert.equal(
      productApplicationAfter?.revision,
      productApplicationBefore.revision,
      "Unchanged Continue and replay must not advance the Application revision.",
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshots.id })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(
              applicationSigningInputSnapshots.applicationId,
              productReview.applicationId,
            ),
          )
      ).length,
      1,
    );
    assert.equal(
      (
        await listSignableFiservSnapshotPdfKeys({
          applicationId: productReview.applicationId,
        })
      ).length,
      1,
    );

    const readProductPersistence = async () => {
      const [application] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, productReview.applicationId));
      const snapshots = await db
        .select({
          id: applicationSigningInputSnapshots.id,
          revision: applicationSigningInputSnapshots.revision,
          status: applicationSigningInputSnapshots.status,
        })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(
            applicationSigningInputSnapshots.applicationId,
            productReview.applicationId,
          ),
        );
      const protectedRows = await db
        .select({ id: applicationSigningInputSnapshotProtectedValues.id })
        .from(applicationSigningInputSnapshotProtectedValues)
        .where(
          eq(
            applicationSigningInputSnapshotProtectedValues.snapshotId,
            productSnapshot.id,
          ),
        );

      return {
        revision: application?.revision ?? null,
        snapshots: snapshots
          .map((snapshot) => ({ ...snapshot }))
          .sort((first, second) => first.id.localeCompare(second.id)),
        protectedRowIds: protectedRows
          .map((row) => row.id)
          .sort((first, second) => first.localeCompare(second)),
        blobKeys: (
          await listSignableFiservSnapshotPdfKeys({
            applicationId: productReview.applicationId,
          })
        ).sort(),
      };
    };
    const productPersistenceBeforeDocumentGap = await readProductPersistence();

    const [requiredDocument] = await db
      .select({
        id: publicSubmissionDocuments.id,
        requestId: publicSubmissionDocuments.documentRequestRowId,
      })
      .from(publicSubmissionDocuments)
      .where(
        and(
          eq(
            publicSubmissionDocuments.publicSubmissionSessionId,
            productReview.sessionId,
          ),
          eq(publicSubmissionDocuments.requirementKey, "voided_check"),
        ),
      )
      .limit(1);
    assert.ok(requiredDocument);
    assert.ok(requiredDocument.requestId);
    const requiredRequest = (await getFiservPacketDocumentRows(productReview.target))
      .find((row) => row.id === requiredDocument.requestId);
    assert.ok(requiredRequest);
    assert.equal(requiredRequest.status, "active");
    assert.equal(requiredRequest.requirementLevel, "required");
    assert.equal(requiredRequest.requestKey, "voided_check");
    assert.equal(requiredRequest.applicationId, productReview.applicationId);
    assert.equal(requiredRequest.organizationId, productReview.organizationId);
    assert.equal(await hasRequiredFiservPacketDocuments(productReview.target), true);
    assert.ok(await resolveStrictCurrentFiservSignedExecutionSnapshot(productReview.target));
    const executionBeforeDocumentGap = await readExecutionResidue(productReview.applicationId);
    await db
      .update(publicSubmissionDocuments)
      .set({ deletedAt: new Date() })
      .where(eq(publicSubmissionDocuments.id, requiredDocument.id));
    assert.equal(
      await getStrictCurrentFiservSignedReviewSnapshot(productReview.target),
      null,
    );
    assert.equal(
      await resolveStrictCurrentFiservSignedReviewSnapshot({
        target: productReview.target,
        snapshot: productSnapshot,
        checksumSha256: productSnapshotRow.signablePdfChecksumSha256,
      }),
      null,
    );
    assert.deepEqual(
      await getCurrentFiservSignedReviewRoutingSnapshot(productReview.target),
      productSnapshot,
    );
    assert.equal(
      await getFiservSignedReviewReadModel(productReview.target),
      null,
    );
    assert.equal(await hasRequiredFiservPacketDocuments(productReview.target), false);
    assert.equal(
      await resolveStrictCurrentFiservSignedExecutionSnapshot(productReview.target),
      null,
    );
    let signingPersistenceReached = false;
    const unavailableExecution = await submitFiservSignedExecutionCore({
      routeToken: "server-replaced-route-token",
      presentedSnapshot: productSnapshot,
      ceremonyInput: {
        typedLegalName: "Authoritative Signer",
        confirmedInitials: "AS",
        acknowledgmentAccepted: true,
      },
      dependencies: {
        resolveTarget: async () => productReview.target,
        getAccepted: (target) => getAcceptedFiservSignedExecutionState({ target }),
        getStrictSnapshot: resolveStrictCurrentFiservSignedExecutionSnapshot,
        persist: async () => {
          signingPersistenceReached = true;
          assert.fail("Missing required document must reject before signing persistence.");
        },
        notify: async () => assert.fail("Rejected signing must not notify."),
      },
    });
    assert.equal(unavailableExecution.ok, false);
    if (!unavailableExecution.ok) assert.equal(unavailableExecution.code, "UNAVAILABLE");
    assert.equal(signingPersistenceReached, false);
    assert.deepEqual(await readExecutionResidue(productReview.applicationId), executionBeforeDocumentGap);
    assert.deepEqual(await readProductPersistence(), productPersistenceBeforeDocumentGap);
    let editableIntakeReconciliationReached = false;
    const baseRouteDecision = await resolveFiservSignedReviewBaseRoute({
      routeToken: "route token",
      continueEditableIntake: async () => {
        editableIntakeReconciliationReached = true;
        return productReview.sessionId;
      },
      dependencies: {
        resolveTarget: async () => productReview.target,
      },
    });
    assert.deepEqual(baseRouteDecision, {
      kind: "redirect",
      location: "/forms/packet/route%20token/review",
    });
    assert.equal(editableIntakeReconciliationReached, false);
    await db
      .update(publicSubmissionDocuments)
      .set({ deletedAt: null })
      .where(eq(publicSubmissionDocuments.id, requiredDocument.id));
    assert.deepEqual(
      await getStrictCurrentFiservSignedReviewSnapshot(productReview.target),
      productSnapshot,
    );
    const restoredStrictSnapshot =
      await resolveStrictCurrentFiservSignedReviewSnapshot({
        target: productReview.target,
        snapshot: productSnapshot,
        checksumSha256: productSnapshotRow.signablePdfChecksumSha256,
      });
    assert.equal(restoredStrictSnapshot?.snapshot.id, productSnapshot.id);
    assert.equal(
      restoredStrictSnapshot?.snapshot.revision,
      productSnapshot.revision,
    );
    assert.equal(await hasRequiredFiservPacketDocuments(productReview.target), true);
    assert.ok(await resolveStrictCurrentFiservSignedExecutionSnapshot(productReview.target));
    assert.deepEqual(
      await readProductPersistence(),
      productPersistenceBeforeDocumentGap,
      "Restoring required-document readiness must reuse the unchanged Application revision, snapshot, protected rows, and private Blob.",
    );

    if (routingOnly) {
      complete = true;
      console.log(
        "Fiserv signed-Review base-route document-readiness integration checks passed on verified Development.",
      );
      return;
    }

    const preSignApplicationState = await db
      .select({
        status: applications.status,
        statusChangedAt: applications.statusChangedAt,
        updatedAt: applications.updatedAt,
      })
      .from(applications)
      .where(eq(applications.id, productReview.applicationId));
    assert.deepEqual(
      await updateApplicationStatusForContext(db, {
        applicationId: productReview.applicationId,
        organizationId: productReview.organizationId,
        actorUserId: userAId,
        actorIsAdmin: true,
        status: "submitted",
      }),
      { ok: false, code: "signed_submission_boundary" },
    );
    assert.deepEqual(
      await db
        .select({
          status: applications.status,
          statusChangedAt: applications.statusChangedAt,
          updatedAt: applications.updatedAt,
        })
        .from(applications)
        .where(eq(applications.id, productReview.applicationId)),
      preSignApplicationState,
      "Rejected manual submission must not change Application state.",
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningCeremonies.id })
          .from(applicationSigningCeremonies)
          .where(
            eq(
              applicationSigningCeremonies.applicationId,
              productReview.applicationId,
            ),
          )
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select({ id: operationalEmailNotifications.id })
          .from(operationalEmailNotifications)
          .where(
            eq(
              operationalEmailNotifications.applicationId,
              productReview.applicationId,
            ),
          )
      ).length,
      0,
      "Rejected manual submission must not create its one-time notification marker.",
    );

    const productExecutionSnapshot =
      await resolveStrictCurrentFiservSignedExecutionSnapshot(
        productReview.target,
      );
    assert.ok(productExecutionSnapshot);
    const productExecution = await persistFiservSignedExecution({
      target: productReview.target,
      snapshot: productExecutionSnapshot,
      input: {
        typedLegalName: "  AUTHORITATIVE   SIGNER ",
        confirmedInitials: "AS",
        acknowledgmentAccepted: true,
      },
      now: new Date("2026-08-06T16:00:00.000Z"),
    });
    assert.equal(productExecution.submittedTransitionOccurred, true);
    const [submittedApplication] = await db
      .select({
        status: applications.status,
        signingInputRevision: applications.signingInputRevision,
      })
      .from(applications)
      .where(eq(applications.id, productReview.applicationId));
    const [submittedSession] = await db
      .select({
        status: publicSubmissionSessions.status,
        submittedAt: publicSubmissionSessions.submittedAt,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, productReview.sessionId));
    assert.equal(submittedApplication?.status, "submitted");
    assert.equal(
      submittedApplication?.signingInputRevision,
      productExecutionSnapshot.provenance.applicationSigningInputRevision,
    );
    assert.equal(submittedSession?.status, "submitted");
    assert.equal(
      submittedSession?.submittedAt?.toISOString(),
      "2026-08-06T16:00:00.000Z",
    );
    assert.equal(
      submittedSession?.convertedApplicationId,
      productReview.applicationId,
    );
    const [submittedSnapshotRow] = await db
      .select({
        status: applicationSigningInputSnapshots.status,
        invalidationReason: applicationSigningInputSnapshots.invalidationReason,
        storageKey: applicationSigningInputSnapshots.signablePdfStorageKey,
        checksumSha256:
          applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, productSnapshot.id));
    assert.equal(submittedSnapshotRow?.status, "active");
    assert.equal(submittedSnapshotRow?.invalidationReason, null);
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshotProtectedValues.id })
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.snapshotId,
              productSnapshot.id,
            ),
          )
      ).length,
      6,
    );
    assert.ok(submittedSnapshotRow?.storageKey);
    const submittedSnapshotBlob = await get(submittedSnapshotRow.storageKey, {
      access: "private",
      token: getBlobReadWriteToken(),
      useCache: false,
    });
    assert.equal(submittedSnapshotBlob?.statusCode, 200);
    assert.equal(
      submittedSnapshotRow.checksumSha256,
      productExecutionSnapshot.signablePdfChecksumSha256,
    );
    assert.equal(
      await verifySignableFiservSnapshotPdf({
        storageKey: submittedSnapshotRow.storageKey,
        checksumSha256: productExecutionSnapshot.signablePdfChecksumSha256,
        sizeBytes: productExecutionSnapshot.signablePdfSizeBytes,
      }),
      true,
    );

    const productResidue = await readExecutionResidue(
      productReview.applicationId,
    );
    assert.equal(productResidue.ceremonies.length, 1);
    const productCeremony = productResidue.ceremonies[0];
    assert.ok(productCeremony);
    assert.equal(productCeremony.status, "signed_pending_finalization");
    assert.equal(productCeremony.signingMode, "typed");
    assert.equal(productCeremony.signerTypedLegalName, "AUTHORITATIVE SIGNER");
    assert.equal(productCeremony.confirmedInitials, "AS");
    assert.equal(
      productCeremony.signerEmail,
      "authoritative-signer@example.test",
    );
    assert.equal(productCeremony.signerTitle, "Authoritative President");
    assert.equal(productCeremony.signerAuthority, "owner");
    assert.equal(productCeremony.signerAuthorityOtherExplanation, null);
    assert.equal(
      productCeremony.disclosureVersion,
      "fiserv_full_standard_authority_esign_v1",
    );
    assert.equal(
      productCeremony.ceremonyVersion,
      "fiserv_full_standard_ceremony_v1",
    );
    assert.equal(productCeremony.timezone, "UTC");
    assert.equal(productCeremony.isSyntheticFixture, false);
    assert.equal(
      productCeremony.authorityAffirmedAt.toISOString(),
      productCeremony.completedAt.toISOString(),
    );
    assert.equal(
      productCeremony.esignConsentAcceptedAt.toISOString(),
      productCeremony.completedAt.toISOString(),
    );
    assert.equal(productCeremony.evidenceSnapshot.source, "production");
    if (productCeremony.evidenceSnapshot.source !== "production") {
      throw new Error("Product ceremony did not persist production evidence.");
    }
    assert.equal(
      productCeremony.evidenceSnapshot.fullStandard.contractVersion,
      "fiserv_full_standard_accepted_execution_v1",
    );
    assert.equal(
      productCeremony.evidenceSnapshot.fullStandard.snapshot.id,
      productSnapshot.id,
    );
    assert.equal(
      productCeremony.evidenceSnapshot.fullStandard.snapshot.revision,
      productSnapshot.revision,
    );
    assert.equal(
      productCeremony.evidenceSnapshot.fullStandard.snapshot
        .signablePdfChecksumSha256,
      productSnapshotRow.signablePdfChecksumSha256,
    );
    assert.equal(
      productCeremony.evidenceSnapshot.fullStandard.signer.name,
      "Authoritative Signer",
    );
    assert.equal(productCeremony.evidenceSnapshot.signatureAppearanceVersion, ALLURA_SIGNATURE_APPEARANCE_VERSION);
    assert.equal(
      productCeremony.evidenceFingerprint,
      fingerprint({
        contractVersion: "fiserv_full_standard_accepted_execution_v1",
        organizationId: productReview.organizationId,
        applicationId: productReview.applicationId,
        completionLinkId: productReview.completionLinkId,
        publicSubmissionSessionId: productReview.sessionId,
        packetSetupId:
          productCeremony.evidenceSnapshot.fullStandard.packetSetupId,
        primarySignerRecipientId:
          productCeremony.evidenceSnapshot.fullStandard
            .primarySignerRecipientId,
        snapshot: {
          id: productSnapshot.id,
          revision: productSnapshot.revision,
          checksumSha256: productSnapshotRow.signablePdfChecksumSha256,
        },
        disclosureVersion: "fiserv_full_standard_authority_esign_v1",
        ceremonyVersion: "fiserv_full_standard_ceremony_v1",
        signerTypedLegalName: "AUTHORITATIVE SIGNER",
        confirmedInitials: "AS",
        signerAuthority: "owner",
        signatureAppearanceVersion: ALLURA_SIGNATURE_APPEARANCE_VERSION,
      }),
    );
    const serializedExecutionEvidence = JSON.stringify(
      productCeremony.evidenceSnapshot,
    );
    for (const forbiddenEvidenceKey of [
      "ssn",
      "dateOfBirth",
      "routingNumber",
      "accountNumber",
      "encryptedPayload",
      "signablePdfStorageKey",
      "tokenHash",
      "userAgent",
      "ipAddress",
    ]) {
      assert.equal(
        serializedExecutionEvidence.includes(forbiddenEvidenceKey),
        false,
      );
    }
    assert.equal(productResidue.artifactVersions.length, 0);
    assert.equal(productResidue.artifactObjects.length, 0);
    assert.equal(productResidue.finalizationAttempts.length, 0);

    const acceptedProduct = await getAcceptedFiservSignedExecutionState({
      target: productReview.target,
    });
    assert.ok(acceptedProduct);
    assert.equal(acceptedProduct.ceremonyId, productCeremony.id);
    assert.match(acceptedProduct.completion.signedBy, /AUTHORITATIVE SIGNER/);

    const submittedNoop = await updateApplicationStatusForContext(db, {
      applicationId: productReview.applicationId,
      organizationId: productReview.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      status: "submitted",
    });
    assert.equal(submittedNoop.ok, true);
    if (!submittedNoop.ok) {
      throw new Error("Legitimate submitted no-op was rejected.");
    }
    assert.equal(submittedNoop.application.changed, false);

    const movedDownstream = await updateApplicationStatusForContext(db, {
      applicationId: productReview.applicationId,
      organizationId: productReview.organizationId,
      actorUserId: userAId,
      actorIsAdmin: true,
      status: "in_review",
    });
    assert.equal(movedDownstream.ok, true);
    if (!movedDownstream.ok) {
      throw new Error("Accepted Application did not move downstream.");
    }
    assert.equal(movedDownstream.application.changed, true);
    assert.equal(movedDownstream.application.status, "in_review");
    assert.ok(
      await getAcceptedFiservSignedExecutionState({
        target: productReview.target,
      }),
      "Accepted authority must survive an approved downstream status.",
    );
    assert.ok(
      await resolveAcceptedFiservFinalizationAuthority({
        organizationId: productReview.organizationId,
        applicationId: productReview.applicationId,
      }),
      "Finalization authority must survive an approved downstream status.",
    );
    assert.deepEqual(
      await updateApplicationStatusForContext(db, {
        applicationId: productReview.applicationId,
        organizationId: productReview.organizationId,
        actorUserId: userAId,
        actorIsAdmin: true,
        status: "submitted",
      }),
      { ok: false, code: "signed_submission_boundary" },
    );
    for (const backwardStatus of ["draft", "in_progress"] as const) {
      assert.deepEqual(
        await updateApplicationStatusForContext(db, {
          applicationId: productReview.applicationId,
          organizationId: productReview.organizationId,
          actorUserId: userAId,
          actorIsAdmin: true,
          status: backwardStatus,
        }),
        { ok: false, code: "signed_pre_submission_boundary" },
      );
    }
    const [statusAfterRejectedMoves] = await db
      .select({ status: applications.status })
      .from(applications)
      .where(eq(applications.id, productReview.applicationId));
    assert.equal(statusAfterRejectedMoves?.status, "in_review");

    const assertAcceptedMutationRejected = async (
      label: string,
      mutate: (session: TestSession) => Promise<void>,
    ) => {
      const mutationSession = await openSession(
        verified.databaseUrl,
        `accepted-mutation-${runId}-${randomUUID()}`,
      );
      try {
        await beginSession(mutationSession);
        try {
          await mutate(mutationSession);
        } catch (error) {
          assert.match(
            error instanceof Error ? error.message : String(error),
            /Accepted signing ceremony evidence is immutable\./,
            label,
          );
          return;
        }
        assert.equal(
          await getAcceptedFiservSignedExecutionState({
            target: productReview.target,
            database: mutationSession.db,
          }),
          null,
          label,
        );
        const rejectedFinalization =
          await finalizeAcceptedFiservApplicationArtifacts({
            organizationId: productReview.organizationId,
            applicationId: productReview.applicationId,
            dependencies: { database: mutationSession.db },
          });
        assert.equal(rejectedFinalization.ok, false, label);
        const finalizationRows = await mutationSession.client.query<{
          versions: number;
          attempts: number;
          objects: number;
        }>(
          `select
             (select count(*)::integer from application_final_artifact_versions where application_id = $1) as versions,
             (select count(*)::integer from application_finalization_attempts where application_id = $1) as attempts,
             (select count(*)::integer from application_final_artifact_objects where application_id = $1) as objects`,
          [productReview.applicationId],
        );
        assert.deepEqual(
          finalizationRows.rows[0],
          { versions: 0, attempts: 0, objects: 0 },
          label,
        );
      } finally {
        await closeSession(mutationSession);
      }
    };

    await assertAcceptedMutationRejected(
      "A submitted Application without its accepted ceremony must fail closed.",
      async (session) => {
        await session.client.query(
          "delete from application_signing_ceremonies where id = $1",
          [productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "An in-progress public session must not resolve as accepted.",
      async (session) => {
        await session.client.query(
          "update public_submission_sessions set status = 'in_progress' where id = $1",
          [productReview.sessionId],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A synthetic ceremony must not resolve as accepted.",
      async (session) => {
        await session.client.query(
          "update application_signing_ceremonies set is_synthetic_fixture = true where id = $1",
          [productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A ceremony for the wrong recipient must fail closed.",
      async (session) => {
        await session.client.query(
          "update application_signing_ceremonies set application_recipient_id = $1 where id = $2",
          [primary.recipientId, productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A ceremony for the wrong session and link must fail closed.",
      async (session) => {
        await session.client.query(
          `update application_signing_ceremonies
              set public_submission_session_id = $1,
                  individual_packet_completion_link_id = $2
            where id = $3`,
          [primary.sessionId, primary.completionLinkId, productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A wrong accepted-execution contract version must fail closed.",
      async (session) => {
        await session.client.query(
          `update application_signing_ceremonies
              set evidence_snapshot = jsonb_set(
                evidence_snapshot,
                '{fullStandard,contractVersion}',
                to_jsonb('wrong-contract-version'::text),
                true
              )
            where id = $1`,
          [productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A ceremony bound to the wrong frozen snapshot must fail closed.",
      async (session) => {
        await session.client.query(
          `update application_signing_ceremonies
              set evidence_snapshot = jsonb_set(
                evidence_snapshot,
                '{fullStandard,snapshot,id}',
                to_jsonb($1::text),
                true
              )
            where id = $2`,
          [first.snapshot.id, productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "A mismatched evidence fingerprint must fail closed.",
      async (session) => {
        await session.client.query(
          "update application_signing_ceremonies set evidence_fingerprint = $1 where id = $2",
          ["0".repeat(64), productCeremony.id],
        );
      },
    );
    await assertAcceptedMutationRejected(
      "An invalidated accepted snapshot must fail closed.",
      async (session) => {
        await session.client.query(
          `update application_signing_input_snapshots
              set status = 'invalidated',
                  invalidated_at = clock_timestamp(),
                  invalidation_reason = 'accepted-resolver-adversarial-proof'
            where id = $1`,
          [productSnapshot.id],
        );
      },
    );
    const postAcceptanceMaterialState = await readSignedInputLockState(
      productReview.applicationId,
    );
    const postAcceptanceDraft = getFiservDraftData(
      postAcceptanceMaterialState.draftData,
    );
    assert.deepEqual(
      await updateFiservApplicationDraftInputsForContext(db, {
        applicationId: productReview.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(productReview.applicationId),
        organizationId: productReview.organizationId,
        actorUserId: userAId,
        actorIsAdmin: true,
        expectedDraftData: postAcceptanceDraft,
        draftData: {
          ...postAcceptanceDraft,
          business: {
            ...postAcceptanceDraft.business,
            legalName: "Denied post-acceptance material change",
          },
        },
      }),
      { ok: false, code: "accepted_signed_input_lock" },
      "A real internal post-acceptance material writer must fail closed.",
    );
    assert.deepEqual(
      await readSignedInputLockState(productReview.applicationId),
      postAcceptanceMaterialState,
      "The permanent lock must preserve material values, revision, accepted snapshot, pricing, and ceremony.",
    );

    const notificationEnvironmentKeys = [
      "RESEND_API_KEY",
      "PAYLINE_EMAIL_FROM",
      "PAYLINE_EMAIL_REPLY_TO",
      "PAYLINE_INTERNAL_NOTIFICATION_TO",
      "APP_BASE_URL",
    ] as const;
    const notificationEnvironment = Object.fromEntries(
      notificationEnvironmentKeys.map((key) => [key, process.env[key]]),
    );
    try {
      for (const key of notificationEnvironmentKeys) delete process.env[key];
      const firstNotification = await sendApplicationSubmittedNotification({
        applicationId: acceptedProduct.applicationId,
        organizationId: productReview.organizationId,
        submittedAt: acceptedProduct.submittedAt,
        source: "public_submit",
      });
      assert.equal(firstNotification.status, "skipped");
      if (firstNotification.status !== "skipped") {
        throw new Error("Submission notification did not produce a marker.");
      }
      assert.equal(firstNotification.reason, "missing_config");
      assert.ok(firstNotification.markerId);
      assert.deepEqual(
        await sendApplicationSubmittedNotification({
          applicationId: acceptedProduct.applicationId,
          organizationId: productReview.organizationId,
          submittedAt: acceptedProduct.submittedAt,
          source: "public_submit",
        }),
        { status: "skipped", reason: "duplicate" },
      );
    } finally {
      for (const key of notificationEnvironmentKeys) {
        const value = notificationEnvironment[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    assert.equal(
      (
        await db
          .select({ id: operationalEmailNotifications.id })
          .from(operationalEmailNotifications)
          .where(
            and(
              eq(
                operationalEmailNotifications.applicationId,
                productReview.applicationId,
              ),
              eq(
                operationalEmailNotifications.notificationType,
                "application_submitted",
              ),
            ),
          )
      ).length,
      1,
    );
    assert.equal(
      await resolveStrictCurrentFiservSignedExecutionSnapshot(
        productReview.target,
      ),
      null,
      "Submitted execution must no longer resolve as a mutable signing entry.",
    );
    const productReplay = await persistFiservSignedExecution({
      target: productReview.target,
      snapshot: productExecutionSnapshot,
      input: {
        typedLegalName: "Authoritative Signer",
        confirmedInitials: "AS",
        acknowledgmentAccepted: true,
      },
    });
    assert.equal(productReplay.submittedTransitionOccurred, false);
    assert.equal(productReplay.ceremonyId, productCeremony.id);
    assert.equal(
      (await readExecutionResidue(productReview.applicationId)).ceremonies
        .length,
      1,
    );

    let submittedIntakeReached = false;
    assert.deepEqual(
      await resolveFiservSignedReviewBaseRoute({
        routeToken: "submitted route token",
        continueEditableIntake: async () => {
          submittedIntakeReached = true;
          return productReview.sessionId;
        },
        dependencies: { resolveTarget: async () => productReview.target },
      }),
      {
        kind: "redirect",
        location: "/forms/packet/submitted%20route%20token/review",
      },
    );
    assert.equal(submittedIntakeReached, false);

    const acceptedAuthority = await resolveAcceptedFiservFinalizationAuthority({
      organizationId: productReview.organizationId,
      applicationId: productReview.applicationId,
    });
    assert.ok(acceptedAuthority);
    assert.equal(acceptedAuthority.snapshot.id, productSnapshot.id);
    assert.equal(
      acceptedAuthority.snapshot.signablePdfChecksumSha256,
      productSnapshotRow.signablePdfChecksumSha256,
    );
    const acceptedInputs = await resolveAcceptedFiservFinalizationInputs({
      authority: acceptedAuthority,
    });
    assert.ok(acceptedInputs);
    assert.equal(
      sha256Hex(acceptedInputs.sourcePdfBytes),
      productSnapshotRow.signablePdfChecksumSha256,
    );
    const productAdminContext = {
      user: {
        id: userAId,
        email: `snapshot-a-${runId}@example.test`,
        name: "Snapshot QA A",
      },
      organization: {
        id: organizationAId,
        name: "Signing snapshot QA A",
      },
      membership: {
        id: randomUUID(),
        role: "admin" as const,
        status: "active" as const,
      },
    };
    const acceptedNotFinalizedStatus = await getFiservFinalArtifactStatus({
      appContext: productAdminContext,
      applicationId: productReview.applicationId,
    });
    assert.equal(acceptedNotFinalizedStatus?.relevant, true);
    assert.equal(acceptedNotFinalizedStatus?.state, "not_finalized");
    assert.equal(acceptedNotFinalizedStatus?.artifactVersion, null);

    const generatedChecksums = {
      signed_pdf: [] as string[],
      esignature_certificate: [] as string[],
    };
    const certificatePayloads: FiservCertificatePayload[] = [];
    const renderCertificateAndRecord = (payload: FiservCertificatePayload) => {
      certificatePayloads.push(payload);
      return renderFiservCertificatePdf(payload);
    };
    const uploadAndRecord = async (
      input: Parameters<typeof uploadFiservFinalArtifactAttemptObject>[0],
    ) => {
      generatedChecksums[input.kind].push(sha256Hex(input.bytes));
      return uploadFiservFinalArtifactAttemptObject(input);
    };
    const preActivationFailurePoints: FiservFinalizationFailurePoint[] = [
      "after_claim",
      "after_pdf_generation",
      "after_signed_pdf_upload",
      "after_certificate_upload",
      "before_activation",
    ];
    for (const injectedPoint of preActivationFailurePoints) {
      const failed = await finalizeAcceptedFiservApplicationArtifacts({
        organizationId: productReview.organizationId,
        applicationId: productReview.applicationId,
        requestedByUserId: userAId,
        dependencies: {
          uploadObject: uploadAndRecord,
          renderCertificate: renderCertificateAndRecord,
          failurePoint: (point) => {
            if (point === injectedPoint) {
              throw new Error(`injected ${injectedPoint}`);
            }
          },
        },
      });
      assert.equal(failed.ok, false, injectedPoint);
      if (failed.ok)
        throw new Error(`${injectedPoint} unexpectedly finalized.`);
      assert.equal(failed.code, "finalization_failed", injectedPoint);
      assert.deepEqual(
        await listFixtureFinalArtifactKeys(productReview.applicationId),
        [],
        `${injectedPoint} left Blob residue.`,
      );
      const failedResidue = await readExecutionResidue(
        productReview.applicationId,
      );
      assert.equal(failedResidue.artifactVersions.length, 1, injectedPoint);
      assert.equal(failedResidue.artifactObjects.length, 0, injectedPoint);
      assert.equal(
        failedResidue.finalizationAttempts.filter(
          (attempt) => attempt.status === "failed",
        ).length,
        preActivationFailurePoints.indexOf(injectedPoint) + 1,
        injectedPoint,
      );
      assert.equal(
        failedResidue.ceremonies[0]?.status,
        "finalization_failed",
        injectedPoint,
      );
      const failedStatus = await getFiservFinalArtifactStatus({
        appContext: productAdminContext,
        applicationId: productReview.applicationId,
      });
      assert.equal(failedStatus?.state, "failed", injectedPoint);
      assert.equal(
        failedStatus?.artifactVersion?.failureCode,
        "finalization_failed",
        injectedPoint,
      );
      assert.equal(
        failedStatus?.artifactVersion?.signedApplication.available,
        false,
        injectedPoint,
      );
      assert.equal(
        failedStatus?.artifactVersion?.signatureCertificate.available,
        false,
        injectedPoint,
      );
      assert.equal(
        failedStatus?.versions[0]?.failureMessage,
        "Finalization failed; the accepted signature remains valid.",
        injectedPoint,
      );
      const [stillInReview] = await db
        .select({ status: applications.status })
        .from(applications)
        .where(eq(applications.id, productReview.applicationId));
      assert.equal(stillInReview?.status, "in_review", injectedPoint);
    }

    const finalizedAfterResponseLoss =
      await finalizeAcceptedFiservApplicationArtifacts({
        organizationId: productReview.organizationId,
        applicationId: productReview.applicationId,
        requestedByUserId: userAId,
        dependencies: {
          uploadObject: uploadAndRecord,
          renderCertificate: renderCertificateAndRecord,
          failurePoint: (point) => {
            if (point === "after_activation_commit") {
              throw new Error("injected committed activation response loss");
            }
          },
        },
      });
    assert.equal(
      finalizedAfterResponseLoss.ok,
      true,
      JSON.stringify({
        result: finalizedAfterResponseLoss,
        residue: await readExecutionResidue(productReview.applicationId),
      }),
    );
    if (
      !finalizedAfterResponseLoss.ok ||
      finalizedAfterResponseLoss.status !== "finalized"
    ) {
      throw new Error("Committed finalization did not reconcile.");
    }
    assert.equal(finalizedAfterResponseLoss.reusedExisting, true);
    assert.equal(new Set(generatedChecksums.signed_pdf).size, 1);
    assert.equal(new Set(generatedChecksums.esignature_certificate).size, 1);
    assert.equal(
      generatedChecksums.signed_pdf.at(-1),
      finalizedAfterResponseLoss.signedPdfChecksumSha256,
    );
    assert.equal(
      generatedChecksums.esignature_certificate.at(-1),
      finalizedAfterResponseLoss.certificateChecksumSha256,
    );
    assert.ok(certificatePayloads.length > 0);
    for (const payload of certificatePayloads) {
      assert.equal(
        payload.templateIdentity,
        `${acceptedAuthority.snapshot.provenance.template.id} ${acceptedAuthority.snapshot.provenance.template.version} ${acceptedAuthority.snapshot.provenance.template.checksumSha256}`,
      );
      assert.equal(
        payload.mappingIdentity,
        `${acceptedAuthority.snapshot.provenance.mapping.id} ${acceptedAuthority.snapshot.provenance.mapping.version} ${acceptedAuthority.snapshot.provenance.mapping.checksumSha256}`,
      );
    }

    const finalizedResidue = await readExecutionResidue(
      productReview.applicationId,
    );
    assert.equal(finalizedResidue.artifactVersions.length, 1);
    assert.equal(finalizedResidue.artifactVersions[0]?.status, "finalized");
    assert.equal(finalizedResidue.artifactObjects.length, 2);
    assert.equal(finalizedResidue.finalizationAttempts.length, 6);
    assert.equal(
      finalizedResidue.finalizationAttempts.filter(
        (attempt) => attempt.status === "failed",
      ).length,
      5,
    );
    assert.equal(
      finalizedResidue.finalizationAttempts.filter(
        (attempt) => attempt.status === "succeeded",
      ).length,
      1,
    );
    assert.equal(finalizedResidue.ceremonies[0]?.status, "finalized");
    assert.doesNotMatch(
      JSON.stringify(finalizedResidue.artifactVersions[0]?.metadataSnapshot),
      /987654321|021000021/,
    );
    const finalBlobKeys = await listFixtureFinalArtifactKeys(
      productReview.applicationId,
    );
    assert.equal(finalBlobKeys.length, 2);
    assert.deepEqual(
      finalBlobKeys,
      finalizedResidue.artifactObjects
        .map((object) => object.storageKey)
        .sort(),
    );

    const adminAContext = {
      user: {
        id: userAId,
        email: `snapshot-a-${runId}@example.test`,
        name: "Snapshot QA A",
      },
      organization: { id: organizationAId, name: "Signing snapshot QA A" },
      membership: {
        id: randomUUID(),
        role: "admin" as const,
        status: "active" as const,
      },
    };
    const adminBContext = {
      user: {
        id: userBId,
        email: `snapshot-b-${runId}@example.test`,
        name: "Snapshot QA B",
      },
      organization: { id: organizationBId, name: "Signing snapshot QA B" },
      membership: {
        id: randomUUID(),
        role: "admin" as const,
        status: "active" as const,
      },
    };
    const unassignedStandardContext = {
      ...adminAContext,
      user: adminBContext.user,
      membership: {
        id: randomUUID(),
        role: "standard" as const,
        status: "active" as const,
      },
    };
    const assignedStandardContext = {
      ...adminAContext,
      membership: {
        id: randomUUID(),
        role: "standard" as const,
        status: "active" as const,
      },
    };
    const finalStatus = await getFiservFinalArtifactStatus({
      appContext: adminAContext,
      applicationId: productReview.applicationId,
    });
    assert.equal(finalStatus?.state, "finalized");
    assert.equal(
      finalStatus?.artifactVersion?.signedApplication.available,
      true,
    );
    assert.equal(
      finalStatus?.artifactVersion?.signatureCertificate.available,
      true,
    );
    assert.equal(
      (
        await getFiservFinalArtifactStatus({
          appContext: assignedStandardContext,
          applicationId: productReview.applicationId,
        })
      )?.state,
      "finalized",
    );
    assert.doesNotMatch(
      JSON.stringify(finalStatus),
      /storageKey|checksumSha256|protectedMaterial|signablePdf/,
    );
    assert.equal(finalStatus?.versions[0]?.failureMessage, null);
    assert.equal(
      await getFiservFinalArtifactStatus({
        appContext: adminBContext,
        applicationId: productReview.applicationId,
      }),
      null,
    );
    assert.equal(
      await getFiservFinalArtifactStatus({
        appContext: unassignedStandardContext,
        applicationId: productReview.applicationId,
      }),
      null,
    );
    const downloadedArtifacts = new Map<string, Buffer>();
    for (const kind of ["signed_pdf", "esignature_certificate"] as const) {
      const downloaded = await getFiservFinalArtifactDownload({
        appContext: adminAContext,
        applicationId: productReview.applicationId,
        artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
        kind,
      });
      assert.ok(downloaded);
      assert.equal(downloaded.mimeType, "application/pdf");
      assert.equal(downloaded.bytes.subarray(0, 5).toString("ascii"), "%PDF-");
      assert.equal(
        sha256Hex(downloaded.bytes),
        kind === "signed_pdf"
          ? finalizedAfterResponseLoss.signedPdfChecksumSha256
          : finalizedAfterResponseLoss.certificateChecksumSha256,
      );
      downloadedArtifacts.set(kind, downloaded.bytes);
      if (process.env.FISERV_FINAL_ARTIFACT_QA_OUTPUT_DIR) {
        await mkdir(process.env.FISERV_FINAL_ARTIFACT_QA_OUTPUT_DIR, {
          recursive: true,
        });
        await writeFile(
          path.join(
            process.env.FISERV_FINAL_ARTIFACT_QA_OUTPUT_DIR,
            `${kind}.pdf`,
          ),
          downloaded.bytes,
        );
      }
      assert.equal(
        (
          await getFiservFinalArtifactDownload({
            appContext: assignedStandardContext,
            applicationId: productReview.applicationId,
            artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
            kind,
          })
        )?.sizeBytes,
        downloaded.sizeBytes,
      );
      assert.equal(
        await getFiservFinalArtifactDownload({
          appContext: adminBContext,
          applicationId: productReview.applicationId,
          artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
          kind,
        }),
        null,
      );
      assert.equal(
        await getFiservFinalArtifactDownload({
          appContext: unassignedStandardContext,
          applicationId: productReview.applicationId,
          artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
          kind,
        }),
        null,
      );
    }
    const signedPdfDownload = downloadedArtifacts.get("signed_pdf");
    const certificateDownload = downloadedArtifacts.get(
      "esignature_certificate",
    );
    assert.ok(signedPdfDownload && certificateDownload);
    assert.notDeepEqual(
      signedPdfDownload,
      certificateDownload,
      "the signed PDF and eSignature certificate must remain distinct artifacts",
    );
    assert.notEqual(
      finalizedAfterResponseLoss.signedPdfChecksumSha256,
      finalizedAfterResponseLoss.certificateChecksumSha256,
      "the signed PDF and eSignature certificate must retain distinct checksums",
    );
    assert.equal(
      await getFiservFinalArtifactDownload({
        appContext: adminAContext,
        applicationId: productReview.applicationId,
        artifactVersionId: randomUUID(),
        kind: "signed_pdf",
      }),
      null,
    );
    assert.equal(
      await getFiservFinalArtifactDownload({
        appContext: adminAContext,
        applicationId: primary.applicationId,
        artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
        kind: "signed_pdf",
      }),
      null,
      "an otherwise valid artifact version must be denied for the wrong Application",
    );

    const signedPdfObject = finalizedResidue.artifactObjects.find(
      (object) => object.kind === "signed_pdf",
    );
    const signedPdfBytes = downloadedArtifacts.get("signed_pdf");
    assert.ok(signedPdfObject && signedPdfBytes);
    await put(
      signedPdfObject.storageKey,
      Buffer.from("corrupt synthetic artifact"),
      {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/pdf",
        token: getBlobReadWriteToken(),
      },
    );
    assert.equal(
      await getFiservFinalArtifactDownload({
        appContext: adminAContext,
        applicationId: productReview.applicationId,
        artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
        kind: "signed_pdf",
      }),
      null,
    );
    await put(signedPdfObject.storageKey, signedPdfBytes, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/pdf",
      token: getBlobReadWriteToken(),
    });
    assert.ok(
      await getFiservFinalArtifactDownload({
        appContext: adminAContext,
        applicationId: productReview.applicationId,
        artifactVersionId: finalizedAfterResponseLoss.artifactVersionId,
        kind: "signed_pdf",
      }),
    );

    const attemptsBeforeReplay = finalizedResidue.finalizationAttempts.length;
    const finalizedReplay = await finalizeAcceptedFiservApplicationArtifacts({
      organizationId: productReview.organizationId,
      applicationId: productReview.applicationId,
      requestedByUserId: userAId,
    });
    assert.equal(finalizedReplay.ok, true);
    if (!finalizedReplay.ok || finalizedReplay.status !== "finalized") {
      throw new Error("Finalized replay did not reconcile.");
    }
    assert.equal(finalizedReplay.reusedExisting, true);
    assert.equal(
      finalizedReplay.artifactVersionId,
      finalizedAfterResponseLoss.artifactVersionId,
    );
    assert.equal(
      (await readExecutionResidue(productReview.applicationId))
        .finalizationAttempts.length,
      attemptsBeforeReplay,
    );

    const assertFinalArtifactMutationRejected = async ({
      label,
      query,
      values,
      expected,
    }: {
      label: string;
      query: string;
      values: unknown[];
      expected: string;
    }) => {
      const session = await openSession(
        verified.databaseUrl,
        `final-artifact-immutability-${runId}-${randomUUID()}`,
      );
      try {
        await beginSession(session);
        await assert.rejects(
          session.client.query(query, values),
          (error) => errorChainIncludes(error, expected),
          label,
        );
      } finally {
        await closeSession(session);
      }
    };
    await assertFinalArtifactMutationRejected({
      label: "Finalized source identity must be immutable.",
      query:
        "update application_final_artifact_versions set template_id = template_id || '-changed' where id = $1",
      values: [finalizedAfterResponseLoss.artifactVersionId],
      expected: "Final artifact source identity is immutable.",
    });
    await assertFinalArtifactMutationRejected({
      label: "Finalized artifact checksums must be immutable.",
      query:
        "update application_final_artifact_versions set signed_pdf_checksum_sha256 = repeat('0', 64) where id = $1",
      values: [finalizedAfterResponseLoss.artifactVersionId],
      expected:
        "Finalized artifact bytes and completion evidence are immutable.",
    });
    await assertFinalArtifactMutationRejected({
      label: "Stored artifact object identity must be immutable.",
      query:
        "update application_final_artifact_objects set checksum_sha256 = repeat('0', 64) where artifact_version_id = $1 and kind = 'signed_pdf'",
      values: [finalizedAfterResponseLoss.artifactVersionId],
      expected: "Final artifact object identity and checksum are immutable.",
    });
    await assertFinalArtifactMutationRejected({
      label: "Only one finalized artifact version may exist per Application.",
      query: `insert into application_final_artifact_versions (
        id, organization_id, application_id, signing_ceremony_id,
        artifact_version, status, finalization_fingerprint,
        template_id, template_version, template_checksum_sha256,
        mapping_fingerprint, disclosure_version, ceremony_version,
        signature_renderer_version, signature_appearance_fingerprint,
        application_data_snapshot_fingerprint, signer_evidence_fingerprint,
        signed_pdf_checksum_sha256, certificate_checksum_sha256,
        metadata_snapshot, finalized_at, finalized_by_user_id,
        created_at, updated_at
      )
      select $2::uuid, organization_id, application_id, signing_ceremony_id,
        artifact_version + 100, status, $3,
        template_id, template_version, template_checksum_sha256,
        mapping_fingerprint, disclosure_version, ceremony_version,
        signature_renderer_version, signature_appearance_fingerprint,
        application_data_snapshot_fingerprint, signer_evidence_fingerprint,
        signed_pdf_checksum_sha256, certificate_checksum_sha256,
        metadata_snapshot, finalized_at, finalized_by_user_id,
        clock_timestamp(), clock_timestamp()
      from application_final_artifact_versions
      where id = $1`,
      values: [
        finalizedAfterResponseLoss.artifactVersionId,
        randomUUID(),
        sha256Hex(Buffer.from(randomUUID())),
      ],
      expected: "duplicate key value violates unique constraint",
    });

    const syntheticVersionFixture = await createFixture(
      "10N-473 synthetic compatibility v1",
    );
    const previousSyntheticFlag =
      process.env.FISERV_FINAL_ARTIFACT_FIXTURE_ENABLED;
    process.env.FISERV_FINAL_ARTIFACT_FIXTURE_ENABLED = "1";
    try {
      const firstSynthetic = await finalizeFiservApplicationArtifacts({
        appContext: adminAContext,
        applicationId: syntheticVersionFixture.applicationId,
        useSyntheticEvidence: true,
      });
      assert.equal(firstSynthetic.ok, true);
      if (!firstSynthetic.ok || firstSynthetic.status !== "finalized") {
        throw new Error("First synthetic finalization failed.");
      }
      assert.equal(firstSynthetic.artifactVersion, 1);

      await db
        .update(applications)
        .set({
          draftData: getFiservDraftData(
            reviewedAutosave("10N-473 synthetic compatibility v2"),
          ),
        })
        .where(eq(applications.id, syntheticVersionFixture.applicationId));
      const secondSynthetic = await finalizeFiservApplicationArtifacts({
        appContext: adminAContext,
        applicationId: syntheticVersionFixture.applicationId,
        useSyntheticEvidence: true,
      });
      assert.equal(secondSynthetic.ok, true);
      if (!secondSynthetic.ok || secondSynthetic.status !== "finalized") {
        throw new Error("Second synthetic finalization failed.");
      }
      assert.equal(secondSynthetic.artifactVersion, 2);
      const syntheticResidue = await readExecutionResidue(
        syntheticVersionFixture.applicationId,
      );
      assert.equal(syntheticResidue.artifactVersions.length, 2);
      const syntheticV1 = syntheticResidue.artifactVersions.find(
        (version) => version.artifactVersion === 1,
      );
      const syntheticV2 = syntheticResidue.artifactVersions.find(
        (version) => version.artifactVersion === 2,
      );
      assert.equal(syntheticV1?.status, "superseded");
      assert.equal(
        syntheticV1?.supersededByArtifactVersionId,
        secondSynthetic.artifactVersionId,
      );
      assert.equal(syntheticV2?.status, "finalized");
      assert.equal(
        syntheticV2?.supersedesArtifactVersionId,
        firstSynthetic.artifactVersionId,
      );
      assert.equal(syntheticResidue.artifactObjects.length, 4);
      assert.equal(syntheticResidue.finalizationAttempts.length, 2);
    } finally {
      if (previousSyntheticFlag === undefined) {
        delete process.env.FISERV_FINAL_ARTIFACT_FIXTURE_ENABLED;
      } else {
        process.env.FISERV_FINAL_ARTIFACT_FIXTURE_ENABLED =
          previousSyntheticFlag;
      }
    }

    const allocationFixture = await createFixture(
      "10N-473 concurrent first allocation",
    );
    const allocationSnapshot =
      await freezeReadyExecutionFixture(allocationFixture);
    await persistFiservSignedExecution({
      target: allocationFixture.target,
      snapshot: allocationSnapshot,
      input: {
        typedLegalName: "Sample Owner",
        confirmedInitials: "SO",
        acknowledgmentAccepted: true,
      },
    });
    const allocationBarrier = await openSession(
      verified.databaseUrl,
      `finalization-allocation-barrier-${runId}`,
    );
    const allocationFirst = await openSession(
      verified.databaseUrl,
      `finalization-allocation-first-${runId}`,
    );
    const allocationSecond = await openSession(
      verified.databaseUrl,
      `finalization-allocation-second-${runId}`,
    );
    const allocationMonitor = await openSession(
      verified.databaseUrl,
      `finalization-allocation-monitor-${runId}`,
    );
    let allocationRuns: Array<
      ReturnType<typeof finalizeAcceptedFiservApplicationArtifacts>
    > = [];
    try {
      await beginSession(allocationBarrier);
      await lockApplication(allocationBarrier, allocationFixture.applicationId);
      allocationRuns = [allocationFirst, allocationSecond].map((session) =>
        finalizeAcceptedFiservApplicationArtifacts({
          organizationId: allocationFixture.organizationId,
          applicationId: allocationFixture.applicationId,
          dependencies: { database: session.db },
        }),
      );
      await Promise.all([
        waitForSessionLock(allocationMonitor, allocationFirst),
        waitForSessionLock(allocationMonitor, allocationSecond),
      ]);
      await commitSession(allocationBarrier);
      const allocationResults = await Promise.all(allocationRuns);
      assert.equal(
        allocationResults.every((result) => result.ok),
        true,
      );
      assert.equal(
        allocationResults.some(
          (result) => result.ok && result.status === "finalized",
        ),
        true,
      );
      const allocationResidue = await readExecutionResidue(
        allocationFixture.applicationId,
      );
      assert.equal(allocationResidue.artifactVersions.length, 1);
      assert.equal(allocationResidue.artifactVersions[0]?.artifactVersion, 1);
      assert.equal(allocationResidue.artifactVersions[0]?.status, "finalized");
      assert.equal(allocationResidue.artifactObjects.length, 2);
      assert.equal(allocationResidue.finalizationAttempts.length, 1);
      assert.equal(
        allocationResidue.finalizationAttempts[0]?.status,
        "succeeded",
      );
      const allocationAttempt = allocationResidue.finalizationAttempts[0];
      assert.ok(allocationAttempt?.completedAt);
      assert.ok(
        allocationAttempt.completedAt.getTime() -
          allocationAttempt.startedAt.getTime() <
          FISERV_FINALIZATION_ATTEMPT_LEASE_MS,
      );
    } finally {
      await closeSession(allocationBarrier);
      await Promise.allSettled(allocationRuns);
      await closeSession(allocationFirst);
      await closeSession(allocationSecond);
      await closeSession(allocationMonitor);
    }

    const concurrentFixture = await createFixture("10N-473 concurrent owner");
    const concurrentSnapshot =
      await freezeReadyExecutionFixture(concurrentFixture);
    await persistFiservSignedExecution({
      target: concurrentFixture.target,
      snapshot: concurrentSnapshot,
      input: {
        typedLegalName: "Sample Owner",
        confirmedInitials: "SO",
        acknowledgmentAccepted: true,
      },
    });
    const concurrentFirst = await openSession(
      verified.databaseUrl,
      `finalization-concurrent-first-${runId}`,
    );
    const concurrentSecond = await openSession(
      verified.databaseUrl,
      `finalization-concurrent-second-${runId}`,
    );
    let releaseConcurrentOwner: () => void = () => undefined;
    const concurrentOwnerReleased = new Promise<void>((resolve) => {
      releaseConcurrentOwner = resolve;
    });
    let signalConcurrentClaimed: () => void = () => undefined;
    const concurrentClaimed = new Promise<void>((resolve) => {
      signalConcurrentClaimed = resolve;
    });
    try {
      const firstFinalization = finalizeAcceptedFiservApplicationArtifacts({
        organizationId: concurrentFixture.organizationId,
        applicationId: concurrentFixture.applicationId,
        dependencies: {
          database: concurrentFirst.db,
          failurePoint: async (point) => {
            if (point === "after_claim") {
              signalConcurrentClaimed();
              await concurrentOwnerReleased;
            }
          },
        },
      });
      await concurrentClaimed;
      const concurrentFollower =
        await finalizeAcceptedFiservApplicationArtifacts({
          organizationId: concurrentFixture.organizationId,
          applicationId: concurrentFixture.applicationId,
          dependencies: { database: concurrentSecond.db },
        });
      assert.equal(concurrentFollower.ok, true);
      if (!concurrentFollower.ok)
        throw new Error("Concurrent follower failed.");
      assert.equal(concurrentFollower.status, "preparing");
      const preparingStatus = await getFiservFinalArtifactStatus({
        appContext: adminAContext,
        applicationId: concurrentFixture.applicationId,
      });
      assert.equal(preparingStatus?.state, "preparing");
      assert.equal(
        preparingStatus?.artifactVersion?.signedApplication.available,
        false,
      );
      assert.equal(
        preparingStatus?.artifactVersion?.signatureCertificate.available,
        false,
      );
      assert.equal(
        await getFiservFinalArtifactDownload({
          appContext: adminAContext,
          applicationId: concurrentFixture.applicationId,
          artifactVersionId: concurrentFollower.artifactVersionId,
          kind: "signed_pdf",
        }),
        null,
      );
      releaseConcurrentOwner();
      const concurrentWinner = await firstFinalization;
      assert.equal(concurrentWinner.ok, true);
      if (!concurrentWinner.ok) throw new Error("Concurrent owner failed.");
      assert.equal(concurrentWinner.status, "finalized");
      const concurrentResidue = await readExecutionResidue(
        concurrentFixture.applicationId,
      );
      assert.equal(concurrentResidue.artifactVersions.length, 1);
      assert.equal(concurrentResidue.artifactObjects.length, 2);
      assert.equal(concurrentResidue.finalizationAttempts.length, 1);
      assert.equal(
        concurrentResidue.finalizationAttempts[0]?.status,
        "succeeded",
      );
    } finally {
      releaseConcurrentOwner();
      await closeSession(concurrentFirst);
      await closeSession(concurrentSecond);
    }

    const takeoverFixture = await createFixture(
      "10N-473 expired owner takeover",
    );
    const takeoverSnapshot = await freezeReadyExecutionFixture(takeoverFixture);
    await persistFiservSignedExecution({
      target: takeoverFixture.target,
      snapshot: takeoverSnapshot,
      input: {
        typedLegalName: "Sample Owner",
        confirmedInitials: "SO",
        acknowledgmentAccepted: true,
      },
    });
    const takeoverFirst = await openSession(
      verified.databaseUrl,
      `finalization-takeover-first-${runId}`,
    );
    const takeoverSecond = await openSession(
      verified.databaseUrl,
      `finalization-takeover-second-${runId}`,
    );
    let releaseExpiredOwner: () => void = () => undefined;
    const expiredOwnerReleased = new Promise<void>((resolve) => {
      releaseExpiredOwner = resolve;
    });
    let signalExpiredOwnerClaimed: () => void = () => undefined;
    const expiredOwnerClaimed = new Promise<void>((resolve) => {
      signalExpiredOwnerClaimed = resolve;
    });
    try {
      const losingFinalization = finalizeAcceptedFiservApplicationArtifacts({
        organizationId: takeoverFixture.organizationId,
        applicationId: takeoverFixture.applicationId,
        dependencies: {
          database: takeoverFirst.db,
          deleteAttemptObjects: async () => {
            throw new Error("injected losing-owner cleanup outage");
          },
          failurePoint: async (point) => {
            if (point === "after_claim") {
              signalExpiredOwnerClaimed();
              await expiredOwnerReleased;
            }
          },
        },
      });
      await expiredOwnerClaimed;
      const expired = await takeoverSecond.client.query(
        `update application_finalization_attempts
            set lease_expires_at = clock_timestamp() - interval '1 second',
                updated_at = clock_timestamp()
          where application_id = $1
            and status = 'started'
          returning id`,
        [takeoverFixture.applicationId],
      );
      assert.equal(expired.rowCount, 1);
      const takeoverWinner = await finalizeAcceptedFiservApplicationArtifacts({
        organizationId: takeoverFixture.organizationId,
        applicationId: takeoverFixture.applicationId,
        dependencies: { database: takeoverSecond.db },
      });
      assert.equal(takeoverWinner.ok, true);
      if (!takeoverWinner.ok) throw new Error("Takeover owner failed.");
      assert.equal(takeoverWinner.status, "finalized");
      releaseExpiredOwner();
      const reconciledLoser = await losingFinalization;
      assert.equal(reconciledLoser.ok, true);
      if (!reconciledLoser.ok)
        throw new Error("Expired owner did not reconcile.");
      assert.equal(reconciledLoser.status, "finalized");
      assert.equal(reconciledLoser.reusedExisting, true);
      const takeoverResidue = await readExecutionResidue(
        takeoverFixture.applicationId,
      );
      assert.equal(takeoverResidue.artifactVersions.length, 1);
      assert.equal(takeoverResidue.artifactVersions[0]?.status, "finalized");
      assert.equal(takeoverResidue.artifactObjects.length, 2);
      assert.equal(takeoverResidue.finalizationAttempts.length, 2);
      assert.deepEqual(
        takeoverResidue.finalizationAttempts
          .map((attempt) => [attempt.status, attempt.failureCode])
          .sort(),
        [
          ["failed", "lease_expired"],
          ["succeeded", null],
        ],
      );
      const orphanedTakeoverKeys = await listFixtureFinalArtifactKeys(
        takeoverFixture.applicationId,
      );
      assert.equal(orphanedTakeoverKeys.length, 4);
      assert.equal(
        orphanedTakeoverKeys.filter((key) =>
          takeoverResidue.artifactObjects.some(
            (object) => object.storageKey === key,
          ),
        ).length,
        2,
      );
      const cleanupReplay = await finalizeAcceptedFiservApplicationArtifacts({
        organizationId: takeoverFixture.organizationId,
        applicationId: takeoverFixture.applicationId,
      });
      assert.equal(cleanupReplay.ok, true);
      if (!cleanupReplay.ok || cleanupReplay.status !== "finalized") {
        throw new Error("Finalized cleanup replay failed.");
      }
      assert.equal(cleanupReplay.reusedExisting, true);
      assert.deepEqual(
        await listFixtureFinalArtifactKeys(takeoverFixture.applicationId),
        takeoverResidue.artifactObjects
          .map((object) => object.storageKey)
          .sort(),
      );
    } finally {
      releaseExpiredOwner();
      await closeSession(takeoverFirst);
      await closeSession(takeoverSecond);
    }

    const rollbackFixture = await createFixture("10N-472 atomic rollback");
    const rollbackSnapshot = await freezeReadyExecutionFixture(rollbackFixture);
    await assert.rejects(
      persistFiservSignedExecution({
        target: rollbackFixture.target,
        snapshot: rollbackSnapshot,
        input: {
          typedLegalName: "Sample Owner",
          confirmedInitials: "SO",
          acknowledgmentAccepted: true,
        },
        testHooks: { forceRollbackAfterCeremonyInsert: true },
      }),
      /unavailable/i,
    );
    const [rollbackApplication] = await db
      .select({ status: applications.status })
      .from(applications)
      .where(eq(applications.id, rollbackFixture.applicationId));
    const [rollbackSession] = await db
      .select({
        status: publicSubmissionSessions.status,
        submittedAt: publicSubmissionSessions.submittedAt,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, rollbackFixture.sessionId));
    assert.equal(rollbackApplication?.status, "in_progress");
    assert.equal(rollbackSession?.status, "in_progress");
    assert.equal(rollbackSession?.submittedAt, null);
    assert.equal(rollbackSession?.convertedApplicationId, null);
    const [rollbackSnapshotAfter] = await db
      .select({ status: applicationSigningInputSnapshots.status })
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, rollbackSnapshot.id));
    assert.equal(rollbackSnapshotAfter?.status, "active");
    assert.equal(
      (await readExecutionResidue(rollbackFixture.applicationId)).ceremonies
        .length,
      0,
    );

    const documentRace = await createFixture("10N-472 document race");
    const documentRaceSnapshot =
      await freezeReadyExecutionFixture(documentRace);
    await db
      .update(publicSubmissionDocuments)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(
            publicSubmissionDocuments.publicSubmissionSessionId,
            documentRace.sessionId,
          ),
          eq(publicSubmissionDocuments.requirementKey, "voided_check"),
        ),
      );
    assert.equal(
      await resolveStrictCurrentFiservSignedExecutionSnapshot(
        documentRace.target,
      ),
      null,
    );
    await assert.rejects(
      persistFiservSignedExecution({
        target: documentRace.target,
        snapshot: documentRaceSnapshot,
        input: {
          typedLegalName: "Sample Owner",
          confirmedInitials: "SO",
          acknowledgmentAccepted: true,
        },
      }),
      /unavailable/i,
    );
    assert.equal(
      (await readExecutionResidue(documentRace.applicationId)).ceremonies
        .length,
      0,
    );

    const revokedRace = await createFixture("10N-472 revoked link race");
    const revokedRaceSnapshot = await freezeReadyExecutionFixture(revokedRace);
    await db
      .update(individualPacketCompletionLinks)
      .set({ revokedAt: new Date() })
      .where(
        eq(individualPacketCompletionLinks.id, revokedRace.completionLinkId),
      );
    await assert.rejects(
      persistFiservSignedExecution({
        target: revokedRace.target,
        snapshot: revokedRaceSnapshot,
        input: {
          typedLegalName: "Sample Owner",
          confirmedInitials: "SO",
          acknowledgmentAccepted: true,
        },
      }),
      /unavailable/i,
    );
    assert.equal(
      (await readExecutionResidue(revokedRace.applicationId)).ceremonies.length,
      0,
    );

    const lostResponse = await createFixture("10N-472 response lost");
    const lostResponseSnapshot =
      await freezeReadyExecutionFixture(lostResponse);
    let lostResponseNotifications = 0;
    const runLostResponseAction = (loseResponse: boolean) =>
      submitFiservSignedExecutionCore({
        routeToken: "server-only route token",
        presentedSnapshot: {
          id: lostResponseSnapshot.id,
          revision: lostResponseSnapshot.revision,
        },
        ceremonyInput: {
          typedLegalName: "Sample Owner",
          confirmedInitials: "SO",
          acknowledgmentAccepted: true,
        },
        dependencies: {
          resolveTarget: async () => lostResponse.target,
          getAccepted: (target) =>
            getAcceptedFiservSignedExecutionState({ target }),
          getStrictSnapshot: (target) =>
            resolveStrictCurrentFiservSignedExecutionSnapshot(target),
          persist: ({ target, snapshot, ceremonyInput }) =>
            persistFiservSignedExecution({
              target,
              snapshot,
              input: ceremonyInput,
            }),
          finalizeAccepted: ({ state, target }) =>
            finalizeAcceptedFiservApplicationArtifacts({
              organizationId: target.organizationId,
              applicationId: state.applicationId,
            }),
          notify: async () => {
            lostResponseNotifications += 1;
            return { status: "skipped", reason: "missing_config" };
          },
          afterPersist: loseResponse
            ? () => {
                throw new Error("injected committed response loss");
              }
            : undefined,
        },
      });
    await assert.rejects(
      runLostResponseAction(true),
      /injected committed response loss/,
    );
    assert.equal(lostResponseNotifications, 0);
    assert.equal(
      (await readExecutionResidue(lostResponse.applicationId)).ceremonies
        .length,
      1,
    );
    const lostResponseBeforeRetry = await readExecutionResidue(
      lostResponse.applicationId,
    );
    const lostResponseCeremonyBeforeRetry =
      lostResponseBeforeRetry.ceremonies[0];
    assert.ok(lostResponseCeremonyBeforeRetry);
    assert.equal(lostResponseCeremonyBeforeRetry.status, "finalized");
    assert.equal(lostResponseBeforeRetry.artifactVersions.length, 1);
    assert.equal(
      lostResponseBeforeRetry.artifactVersions[0]?.status,
      "finalized",
    );
    assert.equal(lostResponseBeforeRetry.artifactObjects.length, 2);
    assert.equal(lostResponseBeforeRetry.finalizationAttempts.length, 1);
    assert.equal(
      lostResponseBeforeRetry.finalizationAttempts[0]?.status,
      "succeeded",
    );
    const [lostResponseSessionBeforeRetry] = await db
      .select({
        status: publicSubmissionSessions.status,
        submittedAt: publicSubmissionSessions.submittedAt,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, lostResponse.sessionId));
    assert.deepEqual(await runLostResponseAction(false), {
      ok: true,
      replayed: true,
    });
    assert.equal(lostResponseNotifications, 1);
    assert.equal(
      (await readExecutionResidue(lostResponse.applicationId)).ceremonies
        .length,
      1,
    );
    const lostResponseAfterRetry = await readExecutionResidue(
      lostResponse.applicationId,
    );
    const lostResponseCeremonyAfterRetry = lostResponseAfterRetry.ceremonies[0];
    assert.ok(lostResponseCeremonyAfterRetry);
    assert.equal(lostResponseAfterRetry.artifactVersions.length, 1);
    assert.equal(lostResponseAfterRetry.artifactObjects.length, 2);
    assert.equal(lostResponseAfterRetry.finalizationAttempts.length, 1);
    assert.equal(
      lostResponseCeremonyAfterRetry.id,
      lostResponseCeremonyBeforeRetry.id,
    );
    assert.equal(
      lostResponseCeremonyAfterRetry.completedAt.toISOString(),
      lostResponseCeremonyBeforeRetry.completedAt.toISOString(),
    );
    assert.equal(
      lostResponseCeremonyAfterRetry.authorityAffirmedAt.toISOString(),
      lostResponseCeremonyBeforeRetry.authorityAffirmedAt.toISOString(),
    );
    assert.equal(
      lostResponseCeremonyAfterRetry.esignConsentAcceptedAt.toISOString(),
      lostResponseCeremonyBeforeRetry.esignConsentAcceptedAt.toISOString(),
    );
    const [lostResponseSessionAfterRetry] = await db
      .select({
        status: publicSubmissionSessions.status,
        submittedAt: publicSubmissionSessions.submittedAt,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, lostResponse.sessionId));
    assert.deepEqual(
      lostResponseSessionAfterRetry,
      lostResponseSessionBeforeRetry,
    );

    const runConcurrentExecution = async ({
      label,
      secondInitials,
    }: {
      label: string;
      secondInitials: string;
    }) => {
      const fixture = await createFixture(label);
      const executionSnapshot = await freezeReadyExecutionFixture(fixture);
      const barrier = await openSession(
        verified.databaseUrl,
        `execution-barrier-${runId}-${randomUUID()}`,
      );
      const firstSession = await openSession(
        verified.databaseUrl,
        `execution-first-${runId}-${randomUUID()}`,
      );
      const secondSession = await openSession(
        verified.databaseUrl,
        `execution-second-${runId}-${randomUUID()}`,
      );
      const monitor = await openSession(
        verified.databaseUrl,
        `execution-monitor-${runId}-${randomUUID()}`,
      );
      try {
        await beginSession(barrier);
        await lockApplication(barrier, fixture.applicationId);
        const firstPromise = persistFiservSignedExecution({
          target: fixture.target,
          snapshot: executionSnapshot,
          input: {
            typedLegalName: "Sample Owner",
            confirmedInitials: "SO",
            acknowledgmentAccepted: true,
          },
          database: firstSession.db,
        });
        const secondPromise = persistFiservSignedExecution({
          target: fixture.target,
          snapshot: executionSnapshot,
          input: {
            typedLegalName: "Sample Owner",
            confirmedInitials: secondInitials,
            acknowledgmentAccepted: true,
          },
          database: secondSession.db,
        });
        await waitForSessionLock(monitor, firstSession);
        await waitForSessionLock(monitor, secondSession);
        await commitSession(barrier);
        const results = await Promise.all([firstPromise, secondPromise]);
        assert.deepEqual(
          results.map((result) => result.submittedTransitionOccurred).sort(),
          [false, true],
        );
        assert.equal(results[0]?.ceremonyId, results[1]?.ceremonyId);
        const residue = await readExecutionResidue(fixture.applicationId);
        assert.equal(residue.ceremonies.length, 1);
        assert.equal(residue.artifactVersions.length, 0);
        assert.equal(residue.artifactObjects.length, 0);
        assert.equal(residue.finalizationAttempts.length, 0);
        const [applicationAfter] = await db
          .select({
            status: applications.status,
            signingInputRevision: applications.signingInputRevision,
          })
          .from(applications)
          .where(eq(applications.id, fixture.applicationId));
        const [sessionAfter] = await db
          .select({
            status: publicSubmissionSessions.status,
            submittedAt: publicSubmissionSessions.submittedAt,
            convertedApplicationId:
              publicSubmissionSessions.convertedApplicationId,
          })
          .from(publicSubmissionSessions)
          .where(eq(publicSubmissionSessions.id, fixture.sessionId));
        const [snapshotAfter] = await db
          .select({ status: applicationSigningInputSnapshots.status })
          .from(applicationSigningInputSnapshots)
          .where(eq(applicationSigningInputSnapshots.id, executionSnapshot.id));
        assert.equal(applicationAfter?.status, "submitted");
        assert.equal(
          applicationAfter?.signingInputRevision,
          executionSnapshot.revision,
        );
        assert.equal(sessionAfter?.status, "submitted");
        assert.ok(sessionAfter?.submittedAt);
        assert.equal(
          sessionAfter?.convertedApplicationId,
          fixture.applicationId,
        );
        assert.equal(snapshotAfter?.status, "active");
      } finally {
        await closeSession(barrier);
        await closeSession(firstSession);
        await closeSession(secondSession);
        await closeSession(monitor);
      }
    };
    await runConcurrentExecution({
      label: "10N-472 concurrent same input",
      secondInitials: "SO",
    });
    await runConcurrentExecution({
      label: "10N-472 concurrent changed input",
      secondInitials: "SX",
    });

    const stalePresentation = await createFixture("10N-471 stale presentation");
    const [stalePresentationApplication] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, stalePresentation.applicationId));
    assert.ok(stalePresentationApplication);
    const stalePresentationFreeze = await freezeFiservSigningInputs({
      target: stalePresentation.target,
      signedReviewProvenance: productProvenance,
      expectedApplicationRevision: stalePresentationApplication.revision - 1,
    });
    assert.equal(stalePresentationFreeze.ok, false);
    if (!stalePresentationFreeze.ok) {
      assert.equal(stalePresentationFreeze.code, "STALE");
    }
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshots.id })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(
              applicationSigningInputSnapshots.applicationId,
              stalePresentation.applicationId,
            ),
          )
      ).length,
      0,
    );

    const cascadeFixture = await createFixture("Protected-value FK cascade");
    const cascadeActive = await createResolverFixture({
      fixture: cascadeFixture,
    });
    await assert.rejects(
      db
        .delete(applicationSigningInputSnapshotProtectedValues)
        .where(
          eq(
            applicationSigningInputSnapshotProtectedValues.snapshotId,
            cascadeActive.snapshotId,
          ),
        ),
      (error) =>
        errorChainIncludes(
          error,
          "Frozen signing-input protected values are immutable.",
        ),
    );
    await assert.rejects(
      db
        .update(applicationSigningInputSnapshotProtectedValues)
        .set({ sourceUpdatedAt: new Date() })
        .where(
          eq(
            applicationSigningInputSnapshotProtectedValues.snapshotId,
            cascadeActive.snapshotId,
          ),
        ),
      (error) =>
        errorChainIncludes(
          error,
          "Frozen signing-input protected values are immutable.",
        ),
    );
    const nestedDeleteSession = await openSession(
      verified.databaseUrl,
      `snapshot-nested-delete-${runId}`,
    );
    const nestedDeleteFunction = `qa_nested_protected_delete_${runId}`;
    const nestedDeleteTable = `qa_nested_protected_delete_source_${runId}`;
    try {
      await beginSession(nestedDeleteSession);
      await nestedDeleteSession.client.query(`
        create function public.${nestedDeleteFunction}()
        returns trigger language plpgsql as $$
        begin
          delete from application_signing_input_snapshot_protected_values
          where snapshot_id = TG_ARGV[0]::uuid;
          return NEW;
        end;
        $$
      `);
      await nestedDeleteSession.client.query(
        `create temporary table ${nestedDeleteTable} (id integer)`,
      );
      await nestedDeleteSession.client.query(`
        create trigger ${nestedDeleteFunction}_trigger
        after insert on ${nestedDeleteTable}
        for each row execute function public.${nestedDeleteFunction}('${cascadeActive.snapshotId}')
      `);
      await assert.rejects(
        nestedDeleteSession.client.query(
          `insert into ${nestedDeleteTable} (id) values (1)`,
        ),
        (error) =>
          errorChainIncludes(
            error,
            "Frozen signing-input protected values are immutable.",
          ),
      );
    } finally {
      await closeSession(nestedDeleteSession);
    }
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshotProtectedValues.id })
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.snapshotId,
              cascadeActive.snapshotId,
            ),
          )
      ).length,
      6,
    );
    await db
      .delete(applications)
      .where(eq(applications.id, cascadeFixture.applicationId));
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshots.id })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(applicationSigningInputSnapshots.id, cascadeActive.snapshotId),
          )
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshotProtectedValues.id })
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.snapshotId,
              cascadeActive.snapshotId,
            ),
          )
      ).length,
      0,
    );

    await db.execute(
      sql`update applications set signing_input_revision = signing_input_revision + 1 where id = ${primary.applicationId}`,
    );
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...primary.target,
        snapshotId: first.snapshot.id,
        revision: first.snapshot.revision,
        checksumSha256: activeRow.signablePdfChecksumSha256,
        signedReviewProvenance,
      }),
      null,
    );

    const fingerprintFixture = await createFixture(
      "Resolver fingerprint mismatch",
    );
    const badFingerprint = await createResolverFixture({
      fixture: fingerprintFixture,
      logicalFingerprintOverride: "b".repeat(64),
    });
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...fingerprintFixture.target,
        ...badFingerprint,
      }),
      null,
    );
    const templateFixture = await createFixture("Resolver template mismatch");
    const badTemplate = await createResolverFixture({
      fixture: templateFixture,
      provenanceOverride: {
        template: {
          ...placeholderProvenance(templateFixture, 0).template,
          checksumSha256: "c".repeat(64),
        },
      },
    });
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...templateFixture.target,
        ...badTemplate,
      }),
      null,
    );
    const mappingFixture = await createFixture("Resolver mapping mismatch");
    const badMapping = await createResolverFixture({
      fixture: mappingFixture,
      provenanceOverride: {
        mapping: {
          ...placeholderProvenance(mappingFixture, 0).mapping,
          checksumSha256: "d".repeat(64),
        },
      },
    });
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...mappingFixture.target,
        ...badMapping,
      }),
      null,
    );
    const oldKeyFixture = await createFixture("Resolver old key compatibility");
    const oldKey = await createResolverFixture({ fixture: oldKeyFixture });
    await put(oldKey.storageKey, oldKey.objectBytes, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/pdf",
      token: getBlobReadWriteToken(),
    });
    const oldKeyResolved = await resolveActiveFiservSigningInputPdfValues({
      ...oldKeyFixture.target,
      ...oldKey,
    });
    assert.ok(oldKeyResolved);
    assert.equal(
      (
        await get(oldKey.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );

    const priorVersionFixture = await createFixture(
      "Resolver actual 0031 provenance halt",
    );
    const [priorSetup] = await db
      .select({ id: applicationPacketSetups.id })
      .from(applicationPacketSetups)
      .where(
        eq(
          applicationPacketSetups.applicationId,
          priorVersionFixture.applicationId,
        ),
      );
    assert.ok(priorSetup);
    const priorVersion = await createResolverFixture({
      fixture: priorVersionFixture,
      exactProvenance: {
        source: "full_standard_review",
        applicationId: priorVersionFixture.applicationId,
        organizationId: organizationAId,
        publicSubmissionSessionId: priorVersionFixture.sessionId,
        packetSetupId: priorSetup.id,
        pricingId: null,
        template: {
          id: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
          version: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
          checksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
        },
        capturedAt: new Date().toISOString(),
      },
    });
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...priorVersionFixture.target,
        ...priorVersion,
        verifyPdf: async () => true,
      }),
      null,
    );
    const malformedPriorVersionFixture = await createFixture(
      "Resolver superficially current malformed provenance halt",
    );
    const malformedPriorVersion = await createResolverFixture({
      fixture: malformedPriorVersionFixture,
      exactProvenance: {
        ...placeholderProvenance(malformedPriorVersionFixture, 0),
        signedReview: {
          contractVersion: "malformed-but-keyed",
          resources: [
            {
              resourceId: "terms",
              displayName: "Terms",
              legalTitle: null,
              version: "v1",
              pageCount: "1",
              checksumSha256: "not-a-checksum",
            },
          ],
        },
      },
    });
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...malformedPriorVersionFixture.target,
        ...malformedPriorVersion,
        verifyPdf: async () => true,
      }),
      null,
    );
    assert.deepEqual(
      await getActiveFiservSigningInputProvenanceCompatibilityCounts({
        applicationIds: [
          priorVersionFixture.applicationId,
          malformedPriorVersionFixture.applicationId,
          oldKeyFixture.applicationId,
        ],
      }),
      { activeCount: 3, incompatibleCount: 2 },
    );
    assert.deepEqual(
      await getActiveFiservSigningInputProvenanceCompatibilityCounts({
        applicationIds: [randomUUID()],
      }),
      { activeCount: 0, incompatibleCount: 0 },
    );

    const invalidationCases: Array<
      [string, (fixture: Fixture) => Promise<unknown>]
    > = [
      [
        "draft",
        (fixture) =>
          db
            .update(applications)
            .set({
              draftData: getFiservDraftData(reviewedAutosave("Changed draft")),
            })
            .where(eq(applications.id, fixture.applicationId)),
      ],
      [
        "pricing",
        (fixture) =>
          db
            .update(applicationPricing)
            .set({
              pricingData: {
                ...getFullStandardDraftDefaultPricing().pricingData,
                authorization_fee: "0.11",
              },
            })
            .where(eq(applicationPricing.applicationId, fixture.applicationId)),
      ],
      [
        "setup",
        (fixture) =>
          db
            .update(applicationPacketSetups)
            .set({ signatureRequired: false })
            .where(
              eq(applicationPacketSetups.applicationId, fixture.applicationId),
            ),
      ],
      [
        "recipient first",
        (fixture) =>
          db
            .update(applicationRecipients)
            .set({ firstName: "Changed" })
            .where(eq(applicationRecipients.id, fixture.recipientId)),
      ],
      [
        "recipient last",
        (fixture) =>
          db
            .update(applicationRecipients)
            .set({ lastName: "Changed" })
            .where(eq(applicationRecipients.id, fixture.recipientId)),
      ],
      [
        "recipient email",
        (fixture) =>
          db
            .update(applicationRecipients)
            .set({ email: "changed@example.test" })
            .where(eq(applicationRecipients.id, fixture.recipientId)),
      ],
      [
        "recipient title",
        (fixture) =>
          db
            .update(applicationRecipients)
            .set({ signerTitle: "President" })
            .where(eq(applicationRecipients.id, fixture.recipientId)),
      ],
      [
        "autosave",
        (fixture) =>
          db
            .update(publicSubmissionSessions)
            .set({ autosaveData: reviewedAutosave("Changed autosave") })
            .where(eq(publicSubmissionSessions.id, fixture.sessionId)),
      ],
      [
        "bank",
        async (fixture) =>
          upsertWritableFullStandardPublicSubmissionBankAccount({
            target: { ...fixture.target, expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId) },
            organizationId: organizationAId,
            publicSubmissionSessionId: fixture.sessionId,
            accountHolderName: "Sample Owner",
            bankName: "Changed Bank",
            accountType: "checking",
            routingNumber: "021000021",
            accountNumber: "9876543210",
          }),
      ],
      [
        "dob",
        async (fixture) =>
          upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
            target: { ...fixture.target, expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId) },
            organizationId: organizationAId,
            publicSubmissionSessionId: fixture.sessionId,
            ownerIndex: 0,
            fieldKey: "date_of_birth",
            value: "1981-01-02",
          }),
      ],
      [
        "ssn",
        async (fixture) =>
          upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
            target: { ...fixture.target, expectedSigningAuthority: await readSigningWriteAuthority(fixture.applicationId) },
            organizationId: organizationAId,
            publicSubmissionSessionId: fixture.sessionId,
            ownerIndex: 0,
            fieldKey: "ssn",
            value: "987654322",
          }),
      ],
    ];
    for (const [name, mutate] of invalidationCases) {
      const fixture = await createFixture(`Invalidation ${name}`);
      await assertInvalidatedBy(fixture, () => mutate(fixture));
    }

    for (const name of ["business only", "owner identity and title"] as const) {
      const fixtureName = `Coupled writer ${name}`;
      const fixture = await createFixture(fixtureName);
      const autosaveData = reviewedAutosave(fixtureName);
      if (name === "business only") {
        autosaveData.business.legalName = "Coupled business changed";
      } else {
        autosaveData.owners[0] = {
          ...autosaveData.owners[0],
          firstName: "Changed",
          title: "President",
        };
      }
      const initialFreeze = await freezeFiservSigningInputs({
        target: fixture.target,
        signedReviewProvenance,
      });
      assert.equal(initialFreeze.ok, true, name);
      if (!initialFreeze.ok) throw new Error(`${name} initial freeze failed.`);
      const [initialActiveRow] = await db
        .select({
          checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
        })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(applicationSigningInputSnapshots.id, initialFreeze.snapshot.id),
        );
      assert.ok(initialActiveRow?.checksum);
      const [before] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      const neighborsBefore = await readUnchangedNeighborState(fixture);
      await persistFullStandardPublicApplicationOwnerOne({
        session: await publicWriterSession(fixture),
        autosaveData,
        now: new Date(),
      });
      const [after] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      const [changedSnapshot] = await db
        .select({ status: applicationSigningInputSnapshots.status })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(applicationSigningInputSnapshots.id, initialFreeze.snapshot.id),
        );
      assert.equal(after.revision, before.revision + 1, name);
      assert.equal(changedSnapshot.status, "invalidated", name);
      assert.deepEqual(
        await readUnchangedNeighborState(fixture),
        neighborsBefore,
        name,
      );
      assert.equal(
        await resolveActiveFiservSigningInputPdfValues({
          ...fixture.target,
          snapshotId: initialFreeze.snapshot.id,
          revision: initialFreeze.snapshot.revision,
          checksumSha256: initialActiveRow.checksum,
          signedReviewProvenance,
        }),
        null,
        name,
      );
      const refreeze = await freezeFiservSigningInputs({
        target: fixture.target,
        signedReviewProvenance,
      });
      assert.equal(refreeze.ok, true, name);
      if (!refreeze.ok) throw new Error(`${name} refreeze failed.`);
      assert.equal(refreeze.reused, false, name);
      assert.equal(refreeze.snapshot.revision, after.revision, name);
      assert.notEqual(refreeze.snapshot.id, initialFreeze.snapshot.id, name);
      const [refrozenRow] = await db
        .select({
          checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
        })
        .from(applicationSigningInputSnapshots)
        .where(eq(applicationSigningInputSnapshots.id, refreeze.snapshot.id));
      assert.ok(refrozenRow?.checksum);
      assert.ok(
        await resolveActiveFiservSigningInputPdfValues({
          ...fixture.target,
          snapshotId: refreeze.snapshot.id,
          revision: refreeze.snapshot.revision,
          checksumSha256: refrozenRow.checksum,
          signedReviewProvenance,
        }),
      );
      const durableSnapshots = await db
        .select({ status: applicationSigningInputSnapshots.status })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(
            applicationSigningInputSnapshots.applicationId,
            fixture.applicationId,
          ),
        );
      assert.deepEqual(
        durableSnapshots.map((row) => row.status).sort(),
        ["active", "invalidated"],
        name,
      );
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.applicationId,
                fixture.applicationId,
              ),
            )
        ).length,
        12,
        name,
      );
    }

    const sequentialOperations = await createFixture(
      "Sequential coupled writer operations",
    );
    const sequentialActive = await freezeFiservSigningInputs({
      target: sequentialOperations.target,
      signedReviewProvenance,
    });
    assert.equal(sequentialActive.ok, true);
    if (!sequentialActive.ok)
      throw new Error("Sequential-operation snapshot did not activate.");
    const sequentialSession = await openSession(
      verified.databaseUrl,
      `snapshot-sequential-writer-${runId}`,
    );
    try {
      const [sequentialBefore] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, sequentialOperations.applicationId));
      const firstAutosave = reviewedAutosave(
        "Sequential coupled writer operations",
      );
      firstAutosave.business.legalName = "Sequential operation one";
      await persistFullStandardPublicApplicationOwnerOne({
        database: sequentialSession.db,
        session: await publicWriterSession(sequentialOperations),
        autosaveData: firstAutosave,
        now: new Date(),
      });
      const [sequentialAfterFirst] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, sequentialOperations.applicationId));
      assert.equal(
        sequentialAfterFirst.revision,
        sequentialBefore.revision + 1,
      );
      assert.equal(
        (
          await sequentialSession.client.query<{ value: string | null }>(
            "select current_setting('tennickels.signing_input_invalidated_applications', true) as value",
          )
        ).rows[0]?.value ?? "",
        "",
      );
      const secondAutosave = reviewedAutosave(
        "Sequential coupled writer operations",
      );
      secondAutosave.business.legalName = "Sequential operation two";
      await persistFullStandardPublicApplicationOwnerOne({
        database: sequentialSession.db,
        session: await publicWriterSession(sequentialOperations),
        autosaveData: secondAutosave,
        now: new Date(),
      });
      const [sequentialAfterSecond] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, sequentialOperations.applicationId));
      assert.equal(
        sequentialAfterSecond.revision,
        sequentialAfterFirst.revision + 1,
      );
      assert.equal(
        (
          await sequentialSession.client.query<{ value: string | null }>(
            "select current_setting('tennickels.signing_input_invalidated_applications', true) as value",
          )
        ).rows[0]?.value ?? "",
        "",
      );
      assert.equal(
        (
          await db
            .select({ status: applicationSigningInputSnapshots.status })
            .from(applicationSigningInputSnapshots)
            .where(
              eq(
                applicationSigningInputSnapshots.id,
                sequentialActive.snapshot.id,
              ),
            )
        )[0]?.status,
        "invalidated",
      );
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshots.id })
            .from(applicationSigningInputSnapshots)
            .where(
              eq(
                applicationSigningInputSnapshots.applicationId,
                sequentialOperations.applicationId,
              ),
            )
        ).length,
        1,
      );
    } finally {
      await closeSession(sequentialSession);
    }

    const reviewOnly = await createFixture("Coupled writer review only");
    const reviewActive = await freezeFiservSigningInputs({
      target: reviewOnly.target,
      signedReviewProvenance,
    });
    assert.equal(reviewActive.ok, true);
    if (!reviewActive.ok)
      throw new Error("Review-only snapshot did not activate.");
    const [reviewActiveRow] = await db
      .select({
        checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, reviewActive.snapshot.id));
    assert.ok(reviewActiveRow?.checksum);
    const [reviewBefore] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, reviewOnly.applicationId));
    const reviewNeighborsBefore = await readUnchangedNeighborState(reviewOnly);
    const reviewAutosave = reviewedAutosave("Coupled writer review only");
    reviewAutosave.review = { ...reviewAutosave.review, acknowledged: false };
    await persistFullStandardPublicApplicationOwnerOne({
      session: await publicWriterSession(reviewOnly),
      autosaveData: reviewAutosave,
      now: new Date(),
    });
    const [reviewAfter] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, reviewOnly.applicationId));
    assert.equal(reviewAfter.revision, reviewBefore.revision);
    assert.deepEqual(
      await readUnchangedNeighborState(reviewOnly),
      reviewNeighborsBefore,
    );
    assert.equal(
      (
        await db
          .select({ status: applicationSigningInputSnapshots.status })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(applicationSigningInputSnapshots.id, reviewActive.snapshot.id),
          )
      )[0]?.status,
      "active",
    );
    assert.notEqual(
      await resolveActiveFiservSigningInputPdfValues({
        ...reviewOnly.target,
        snapshotId: reviewActive.snapshot.id,
        revision: reviewActive.snapshot.revision,
        checksumSha256: reviewActiveRow.checksum,
        signedReviewProvenance,
      }),
      null,
    );
    assert.equal(
      (
        await freezeFiservSigningInputs({
          target: reviewOnly.target,
          signedReviewProvenance,
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshots.id })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(
              applicationSigningInputSnapshots.applicationId,
              reviewOnly.applicationId,
            ),
          )
      ).length,
      1,
    );
    assert.equal(
      (
        await db
          .select({ id: applicationSigningInputSnapshotProtectedValues.id })
          .from(applicationSigningInputSnapshotProtectedValues)
          .where(
            eq(
              applicationSigningInputSnapshotProtectedValues.applicationId,
              reviewOnly.applicationId,
            ),
          )
      ).length,
      6,
    );

    const noops = await createFixture("Protected noops");
    const noopSnapshot = await insertBuildingSnapshot(noops);
    const [noopBefore] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, noops.applicationId));
    const [bankBefore] = await db
      .select({ updatedAt: publicSubmissionBankAccounts.updatedAt })
      .from(publicSubmissionBankAccounts)
      .where(
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          noops.sessionId,
        ),
      );
    const identitiesBefore = await db
      .select({
        fieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
        updatedAt: publicSubmissionOwnerIdentityRecords.updatedAt,
      })
      .from(publicSubmissionOwnerIdentityRecords)
      .where(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          noops.sessionId,
        ),
      );
    await insertProtectedRecords(noops);
    const [noopAfter] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, noops.applicationId));
    const [bankAfter] = await db
      .select({ updatedAt: publicSubmissionBankAccounts.updatedAt })
      .from(publicSubmissionBankAccounts)
      .where(
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          noops.sessionId,
        ),
      );
    const identitiesAfter = await db
      .select({
        fieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
        updatedAt: publicSubmissionOwnerIdentityRecords.updatedAt,
      })
      .from(publicSubmissionOwnerIdentityRecords)
      .where(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          noops.sessionId,
        ),
      );
    assert.equal(noopAfter.revision, noopBefore.revision);
    assert.equal(bankAfter.updatedAt.getTime(), bankBefore.updatedAt.getTime());
    assert.deepEqual(
      identitiesAfter.map((row) => [row.fieldKey, row.updatedAt.getTime()]),
      identitiesBefore.map((row) => [row.fieldKey, row.updatedAt.getTime()]),
    );
    assert.equal(
      (
        await db
          .select({ status: applicationSigningInputSnapshots.status })
          .from(applicationSigningInputSnapshots)
          .where(eq(applicationSigningInputSnapshots.id, noopSnapshot.id))
      )[0]?.status,
      "building",
    );

    const conflictSource = await createFixture("Conflicting source");
    const conflictConverted = await createFixture("Conflicting converted");
    const sourceActive = await freezeFiservSigningInputs({
      target: conflictSource.target,
      signedReviewProvenance,
    });
    assert.equal(sourceActive.ok, true);
    if (!sourceActive.ok)
      throw new Error("Conflict source snapshot did not activate.");
    const [sourceActiveRow] = await db
      .select({
        checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, sourceActive.snapshot.id));
    assert.ok(sourceActiveRow?.checksum);
    const convertedBuilding = await insertBuildingSnapshot(conflictConverted);
    const [sourceRevisionBefore] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, conflictSource.applicationId));
    const [convertedRevisionBefore] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, conflictConverted.applicationId));
    await db
      .update(publicSubmissionSessions)
      .set({ convertedApplicationId: conflictConverted.applicationId })
      .where(eq(publicSubmissionSessions.id, conflictSource.sessionId));
    const [sourceRevisionAfter] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, conflictSource.applicationId));
    const [convertedRevisionAfter] = await db
      .select({ revision: applications.signingInputRevision })
      .from(applications)
      .where(eq(applications.id, conflictConverted.applicationId));
    assert.equal(
      sourceRevisionAfter.revision,
      sourceRevisionBefore.revision + 1,
    );
    assert.equal(
      convertedRevisionAfter.revision,
      convertedRevisionBefore.revision,
    );
    const conflictSnapshots = await db
      .select({
        id: applicationSigningInputSnapshots.id,
        status: applicationSigningInputSnapshots.status,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        sql`${applicationSigningInputSnapshots.id} in (${sourceActive.snapshot.id}, ${convertedBuilding.id})`,
      );
    assert.equal(conflictSnapshots.length, 2);
    assert.equal(
      conflictSnapshots.find(
        (snapshot) => snapshot.id === sourceActive.snapshot.id,
      )?.status,
      "invalidated",
    );
    assert.equal(
      conflictSnapshots.find((snapshot) => snapshot.id === convertedBuilding.id)
        ?.status,
      "building",
    );
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...conflictSource.target,
        snapshotId: sourceActive.snapshot.id,
        revision: sourceActive.snapshot.revision,
        checksumSha256: sourceActiveRow.checksum,
        signedReviewProvenance,
      }),
      null,
    );
    const conflictFreezeBefore = await countFixtureRows();
    assert.equal(
      (
        await freezeFiservSigningInputs({
          target: conflictSource.target,
          signedReviewProvenance,
        })
      ).ok,
      false,
    );
    assert.deepEqual(await countFixtureRows(), conflictFreezeBefore);

    const negativeOptions: Array<[string, FixtureOptions]> = [
      [
        "legacy applications new",
        { createdFrom: "applications_new", fieldContractVersion: "legacy" },
      ],
      ["unsigned", { signatureRequired: false }],
      [
        "reusable",
        { sourceType: "evergreen_online_form", fieldContractVersion: "legacy" },
      ],
      [
        "non fiserv",
        { packetPackage: "pre_application", processorTarget: null },
      ],
      ["incomplete", { incompleteAutosave: true }],
      ["missing title", { missingTitle: true }],
      ["missing signer", { missingSigner: true }],
      ["signer not owner", { signerIsOwner: false }],
      ["multiple owners", { configuredOwnerCount: 2 }],
      ["expired link", { linkExpired: true }],
      ["revoked link", { linkRevoked: true }],
      ["expired session", { sessionExpired: true }],
      ["revoked session", { sessionRevoked: true }],
      ["submitted session", { sessionStatus: "submitted" }],
      ["submitted application", { applicationStatus: "submitted" }],
      ["archived application", { applicationArchived: true }],
      ["missing protected", { missingProtected: true }],
    ];
    for (const [name, options] of negativeOptions) {
      const fixture = await createFixture(`Negative ${name}`, options);
      const before = await countFixtureRows();
      const [applicationBefore] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      const blobsBefore = await listSignableFiservSnapshotPdfKeys({
        applicationId: fixture.applicationId,
      });
      const result = await freezeFiservSigningInputs({
        target: fixture.target,
        signedReviewProvenance,
        createdByUserId: userAId,
      });
      assert.equal(result.ok, false, name);
      const finalization = await finalizeAcceptedFiservApplicationArtifacts({
        organizationId: fixture.organizationId,
        applicationId: fixture.applicationId,
        requestedByUserId: userAId,
      });
      assert.equal(finalization.ok, false, name);
      assert.deepEqual(
        await readExecutionResidue(fixture.applicationId),
        {
          ceremonies: [],
          artifactVersions: [],
          artifactObjects: [],
          finalizationAttempts: [],
        },
        name,
      );
      assert.deepEqual(
        await listFixtureFinalArtifactKeys(fixture.applicationId),
        [],
        name,
      );
      assert.deepEqual(await countFixtureRows(), before, name);
      const [applicationAfter] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      assert.equal(applicationAfter.revision, applicationBefore.revision, name);
      assert.deepEqual(
        await listSignableFiservSnapshotPdfKeys({
          applicationId: fixture.applicationId,
        }),
        blobsBefore,
        name,
      );
      if (["legacy applications new", "unsigned", "reusable"].includes(name)) {
        const unchangedManualStatus = await updateApplicationStatusForContext(
          db,
          {
            applicationId: fixture.applicationId,
            organizationId: fixture.organizationId,
            actorUserId: userAId,
            actorIsAdmin: true,
            status: "submitted",
          },
        );
        assert.equal(unchangedManualStatus.ok, true, name);
        if (!unchangedManualStatus.ok) {
          throw new Error(`${name} manual status behavior changed.`);
        }
        assert.equal(unchangedManualStatus.application.changed, true, name);
        assert.equal(
          unchangedManualStatus.application.status,
          "submitted",
          name,
        );
      }
    }
    const mismatch = await createFixture("Mismatched target");
    for (const target of [
      { ...mismatch.target, organizationId: organizationBId },
      { ...mismatch.target, applicationId: randomUUID() },
      { ...mismatch.target, completionLinkId: randomUUID() },
      { ...mismatch.target, publicSubmissionSessionId: randomUUID() },
    ]) {
      const mismatchBefore = await countFixtureRows();
      const mismatchResult = await freezeFiservSigningInputs({
        target,
        signedReviewProvenance,
        createdByUserId: userAId,
      });
      assert.equal(mismatchResult.ok, false);
      assert.deepEqual(await countFixtureRows(), mismatchBefore);
    }

    const dualFreeze = await createFixture("Independent dual freeze");
    const dualFreezeA = await openSession(
      verified.databaseUrl,
      `snapshot-dual-freeze-a-${runId}`,
    );
    const dualFreezeB = await openSession(
      verified.databaseUrl,
      `snapshot-dual-freeze-b-${runId}`,
    );
    const dualFreezeMonitor = await openSession(
      verified.databaseUrl,
      `snapshot-dual-freeze-monitor-${runId}`,
    );
    try {
      assert.notEqual(dualFreezeA.client, dualFreezeB.client);
      await beginSession(dualFreezeA);
      const firstBuilder = await freezeFiservSigningInputs({
        target: dualFreeze.target,
        signedReviewProvenance,
        db: dualFreezeA.db,
      });
      assert.equal(firstBuilder.ok, true);
      if (!firstBuilder.ok)
        throw new Error("First dual-freeze builder did not activate.");

      await beginSession(dualFreezeB);
      const secondBuilderPromise = freezeFiservSigningInputs({
        target: dualFreeze.target,
        signedReviewProvenance,
        db: dualFreezeB.db,
      });
      await waitForSessionLock(dualFreezeMonitor, dualFreezeB);
      await commitSession(dualFreezeA);
      const secondBuilder = await secondBuilderPromise;
      await commitSession(dualFreezeB);

      assert.equal(secondBuilder.ok, true);
      if (!secondBuilder.ok)
        throw new Error("Second dual-freeze builder did not reuse.");
      assert.equal(secondBuilder.snapshot.id, firstBuilder.snapshot.id);
      assert.equal(secondBuilder.reused, true);
      const dualRows = await db
        .select({ id: applicationSigningInputSnapshots.id })
        .from(applicationSigningInputSnapshots)
        .where(
          and(
            eq(
              applicationSigningInputSnapshots.applicationId,
              dualFreeze.applicationId,
            ),
            eq(applicationSigningInputSnapshots.status, "active"),
          ),
        );
      assert.equal(dualRows.length, 1);
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.snapshotId,
                firstBuilder.snapshot.id,
              ),
            )
        ).length,
        6,
      );
      assert.equal(
        (
          await listSignableFiservSnapshotPdfKeys({
            applicationId: dualFreeze.applicationId,
            snapshotId: firstBuilder.snapshot.id,
          })
        ).length,
        1,
      );
    } finally {
      await closeSession(dualFreezeA);
      await closeSession(dualFreezeB);
      await closeSession(dualFreezeMonitor);
    }

    const freezeVsUpdate = await createFixture("Freeze versus coupled writer");
    const freezeSession = await openSession(
      verified.databaseUrl,
      `snapshot-freeze-barrier-${runId}`,
    );
    const updateSession = await openSession(
      verified.databaseUrl,
      `snapshot-update-barrier-${runId}`,
    );
    assert.notEqual(freezeSession.client, updateSession.client);
    let releaseCaptured!: () => void;
    let reportCaptured!: () => void;
    const capturedBarrier = new Promise<void>((resolve) => {
      reportCaptured = resolve;
    });
    const releaseBarrier = new Promise<void>((resolve) => {
      releaseCaptured = resolve;
    });
    try {
      const freezePromise = freezeFiservSigningInputs({
        target: freezeVsUpdate.target,
        signedReviewProvenance,
        db: freezeSession.db,
        dependencies: {
          afterCapture: async () => {
            reportCaptured();
            await releaseBarrier;
          },
        },
      });
      await capturedBarrier;
      const [revisionBeforeUpdate] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, freezeVsUpdate.applicationId));
      const changedAutosave = reviewedAutosave("Freeze versus coupled writer");
      changedAutosave.business.legalName = "Freeze update winner";
      await persistFullStandardPublicApplicationOwnerOne({
        database: updateSession.db,
        session: await publicWriterSession(freezeVsUpdate),
        autosaveData: changedAutosave,
        now: new Date(),
      });
      releaseCaptured();
      const freezeResult = await freezePromise;
      assert.equal(freezeResult.ok, false);
      if (!freezeResult.ok) assert.equal(freezeResult.code, "STALE");
      const [revisionAfterUpdate] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, freezeVsUpdate.applicationId));
      assert.equal(
        revisionAfterUpdate.revision,
        revisionBeforeUpdate.revision + 1,
      );
      assert.equal(
        (
          await db
            .select()
            .from(applicationSigningInputSnapshots)
            .where(
              eq(
                applicationSigningInputSnapshots.applicationId,
                freezeVsUpdate.applicationId,
              ),
            )
        ).length,
        0,
      );
      assert.equal(
        (
          await db
            .select()
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.applicationId,
                freezeVsUpdate.applicationId,
              ),
            )
        ).length,
        0,
      );
      assert.deepEqual(
        await listSignableFiservSnapshotPdfKeys({
          applicationId: freezeVsUpdate.applicationId,
        }),
        [],
      );
    } finally {
      releaseCaptured();
      await closeSession(freezeSession);
      await closeSession(updateSession);
    }

    const resolverBinding = await createFixture(
      "Resolver versus coupled writer",
    );
    const resolverActive = await freezeFiservSigningInputs({
      target: resolverBinding.target,
      signedReviewProvenance,
    });
    assert.equal(resolverActive.ok, true);
    if (!resolverActive.ok)
      throw new Error("Resolver binding snapshot did not activate.");
    const [resolverActiveRow] = await db
      .select({
        checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        eq(applicationSigningInputSnapshots.id, resolverActive.snapshot.id),
      );
    assert.ok(resolverActiveRow?.checksum);
    const resolverSession = await openSession(
      verified.databaseUrl,
      `snapshot-resolver-binding-${runId}`,
    );
    const resolverUpdateSession = await openSession(
      verified.databaseUrl,
      `snapshot-resolver-update-${runId}`,
    );
    const resolverMonitor = await openSession(
      verified.databaseUrl,
      `snapshot-resolver-monitor-${runId}`,
    );
    try {
      assert.notEqual(resolverSession.client, resolverUpdateSession.client);
      await beginSession(resolverUpdateSession);
      await lockApplication(
        resolverUpdateSession,
        resolverBinding.applicationId,
      );
      await beginSession(resolverSession);
      const resolverLock = lockApplication(
        resolverSession,
        resolverBinding.applicationId,
      );
      await waitForSessionLock(resolverMonitor, resolverSession);
      const resolverAutosave = reviewedAutosave(
        "Resolver versus coupled writer",
      );
      resolverAutosave.business.legalName = "Resolver update winner";
      await persistFullStandardPublicApplicationOwnerOne({
        database: resolverUpdateSession.db,
        session: await publicWriterSession(resolverBinding),
        autosaveData: resolverAutosave,
        now: new Date(),
      });
      await commitSession(resolverUpdateSession);
      await resolverLock;

      assert.equal(
        await resolveActiveFiservSigningInputPdfValues({
          ...resolverBinding.target,
          snapshotId: resolverActive.snapshot.id,
          revision: resolverActive.snapshot.revision,
          checksumSha256: resolverActiveRow.checksum,
          signedReviewProvenance,
          db: resolverSession.db,
        }),
        null,
      );
      await commitSession(resolverSession);
      const [invalidatedResolverSnapshot] = await db
        .select({ status: applicationSigningInputSnapshots.status })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(applicationSigningInputSnapshots.id, resolverActive.snapshot.id),
        );
      assert.equal(invalidatedResolverSnapshot?.status, "invalidated");
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.snapshotId,
                resolverActive.snapshot.id,
              ),
            )
        ).length,
        6,
      );
    } finally {
      await closeSession(resolverSession);
      await closeSession(resolverUpdateSession);
      await closeSession(resolverMonitor);
    }

    const resolverBlobRace = await createFixture(
      "Resolver update during Blob verification",
    );
    const resolverBlobActive = await freezeFiservSigningInputs({
      target: resolverBlobRace.target,
      signedReviewProvenance,
    });
    assert.equal(resolverBlobActive.ok, true);
    if (!resolverBlobActive.ok)
      throw new Error("Resolver Blob-race snapshot did not activate.");
    const [resolverBlobRow] = await db
      .select({
        checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        eq(applicationSigningInputSnapshots.id, resolverBlobActive.snapshot.id),
      );
    assert.ok(resolverBlobRow?.checksum);
    const resolverBlobSession = await openSession(
      verified.databaseUrl,
      `snapshot-resolver-blob-${runId}`,
    );
    const resolverBlobUpdateSession = await openSession(
      verified.databaseUrl,
      `snapshot-resolver-blob-update-${runId}`,
    );
    let releaseVerifiedBlob!: () => void;
    let reportVerifiedBlob!: () => void;
    const verifiedBlobBarrier = new Promise<void>((resolve) => {
      reportVerifiedBlob = resolve;
    });
    const releaseVerifiedBlobBarrier = new Promise<void>((resolve) => {
      releaseVerifiedBlob = resolve;
    });
    try {
      const resolverPromise = resolveActiveFiservSigningInputPdfValues({
        ...resolverBlobRace.target,
        snapshotId: resolverBlobActive.snapshot.id,
        revision: resolverBlobActive.snapshot.revision,
        checksumSha256: resolverBlobRow.checksum,
        signedReviewProvenance,
        db: resolverBlobSession.db,
        verifyPdf: async (input) => {
          const valid = await verifySignableFiservSnapshotPdf(input);
          assert.equal(valid, true);
          reportVerifiedBlob();
          await releaseVerifiedBlobBarrier;
          return valid;
        },
      });
      await verifiedBlobBarrier;
      const [resolverBlobRevisionBefore] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, resolverBlobRace.applicationId));
      const resolverBlobAutosave = reviewedAutosave(
        "Resolver update during Blob verification",
      );
      resolverBlobAutosave.business.legalName =
        "Committed during Blob verification";
      await persistFullStandardPublicApplicationOwnerOne({
        database: resolverBlobUpdateSession.db,
        session: await publicWriterSession(resolverBlobRace),
        autosaveData: resolverBlobAutosave,
        now: new Date(),
      });
      releaseVerifiedBlob();
      assert.equal(await resolverPromise, null);
      const [resolverBlobRevisionAfter] = await db
        .select({ revision: applications.signingInputRevision })
        .from(applications)
        .where(eq(applications.id, resolverBlobRace.applicationId));
      assert.equal(
        resolverBlobRevisionAfter.revision,
        resolverBlobRevisionBefore.revision + 1,
      );
      assert.equal(
        (
          await db
            .select({ status: applicationSigningInputSnapshots.status })
            .from(applicationSigningInputSnapshots)
            .where(
              eq(
                applicationSigningInputSnapshots.id,
                resolverBlobActive.snapshot.id,
              ),
            )
        )[0]?.status,
        "invalidated",
      );
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.snapshotId,
                resolverBlobActive.snapshot.id,
              ),
            )
        ).length,
        6,
      );
    } finally {
      releaseVerifiedBlob();
      await closeSession(resolverBlobSession);
      await closeSession(resolverBlobUpdateSession);
    }

    const failedRetry = await createFixture("Failed retry");
    const failed = await freezeFiservSigningInputs({
      target: failedRetry.target,
      signedReviewProvenance,
      dependencies: {
        generatePdf: async () => {
          throw new Error("injected generation failure");
        },
      },
    });
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.equal(failed.code, "PDF_FAILED");
    const retried = await freezeFiservSigningInputs({
      target: failedRetry.target,
      signedReviewProvenance,
    });
    assert.equal(retried.ok, true);

    const cleanupRetry = await createFixture("Cleanup failure retry");
    const cleanupStaleSnapshot = await insertBuildingSnapshot(
      cleanupRetry,
      new Date(Date.now() - FISERV_SIGNING_INPUT_BUILD_LEASE_MS - 5_000),
    );
    const cleanupAbandonedObject = await storeSignableFiservSnapshotPdf({
      applicationId: cleanupRetry.applicationId,
      snapshotId: cleanupStaleSnapshot.id,
      buildToken: cleanupStaleSnapshot.buildToken,
      bytes: Buffer.from("cleanup-failure-abandoned-object"),
    });
    const cleanupFailed = await freezeFiservSigningInputs({
      target: cleanupRetry.target,
      signedReviewProvenance,
      dependencies: {
        sweepPdfs: async () => {
          throw new Error("injected cleanup failure");
        },
      },
    });
    assert.equal(cleanupFailed.ok, false);
    if (!cleanupFailed.ok) assert.equal(cleanupFailed.code, "CLEANUP_FAILED");
    assert.equal(
      (
        await db
          .select({ status: applicationSigningInputSnapshots.status })
          .from(applicationSigningInputSnapshots)
          .where(
            eq(applicationSigningInputSnapshots.id, cleanupStaleSnapshot.id),
          )
      )[0]?.status,
      "failed",
    );
    assert.equal(
      (
        await listSignableFiservSnapshotPdfKeys({
          applicationId: cleanupRetry.applicationId,
        })
      ).includes(cleanupAbandonedObject.storageKey),
      true,
    );
    const cleanupRetried = await freezeFiservSigningInputs({
      target: cleanupRetry.target,
      signedReviewProvenance,
    });
    assert.equal(cleanupRetried.ok, true);
    if (!cleanupRetried.ok)
      throw new Error("Cleanup failure did not remain retryable.");
    const cleanupRetryKeys = await listSignableFiservSnapshotPdfKeys({
      applicationId: cleanupRetry.applicationId,
      snapshotId: cleanupRetried.snapshot.id,
    });
    assert.equal(
      cleanupRetryKeys.includes(cleanupAbandonedObject.storageKey),
      false,
    );
    assert.equal(cleanupRetryKeys.length, 1);

    const contractChange = await createFixture("Signed review contract change");
    const contractV1 = await freezeFiservSigningInputs({
      target: contractChange.target,
      signedReviewProvenance,
    });
    assert.equal(contractV1.ok, true);
    const contractV2 = await freezeFiservSigningInputs({
      target: contractChange.target,
      signedReviewProvenance: {
        contractVersion: "10N-578-integration-v2",
        resources: [],
      },
    });
    assert.equal(contractV2.ok, true);
    if (contractV1.ok && contractV2.ok) {
      assert.notEqual(contractV2.snapshot.id, contractV1.snapshot.id);
      assert.equal(
        contractV2.snapshot.revision,
        contractV1.snapshot.revision + 1,
      );
    }

    const stale = await createFixture("Stale reclaim");
    const staleSnapshot = await insertBuildingSnapshot(
      stale,
      new Date(Date.now() - FISERV_SIGNING_INPUT_BUILD_LEASE_MS - 5_000),
    );
    const abandonedArtifact = await storeSignableFiservSnapshotPdf({
      applicationId: stale.applicationId,
      snapshotId: staleSnapshot.id,
      buildToken: staleSnapshot.buildToken,
      bytes: Buffer.from("abandoned-attempt-object"),
    });
    let releaseGenerator!: () => void;
    const generatorGate = new Promise<void>((resolve) => {
      releaseGenerator = resolve;
    });
    const sessionA = await openSession(
      verified.databaseUrl,
      `snapshot-reclaim-a-${runId}`,
    );
    const sessionB = await openSession(
      verified.databaseUrl,
      `snapshot-reclaim-b-${runId}`,
    );
    let winnerPromise: ReturnType<typeof freezeFiservSigningInputs> | null =
      null;
    try {
      winnerPromise = freezeFiservSigningInputs({
        target: stale.target,
        signedReviewProvenance,
        db: sessionA.db,
        dependencies: {
          generatePdf: async () => {
            await generatorGate;
            throw new Error("injected gate failure");
          },
        },
      });
      while (true) {
        const [current] = await db
          .select({
            buildToken: applicationSigningInputSnapshots.buildToken,
            updatedAt: applicationSigningInputSnapshots.updatedAt,
          })
          .from(applicationSigningInputSnapshots)
          .where(eq(applicationSigningInputSnapshots.id, staleSnapshot.id));
        if (
          current &&
          current.buildToken !== staleSnapshot.buildToken &&
          current.updatedAt.getTime() > staleSnapshot.updatedAt.getTime()
        )
          break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const sweepDeadline = Date.now() + 5_000;
      while (
        (
          await listSignableFiservSnapshotPdfKeys({
            applicationId: stale.applicationId,
          })
        ).includes(abandonedArtifact.storageKey) &&
        Date.now() < sweepDeadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(
        (
          await listSignableFiservSnapshotPdfKeys({
            applicationId: stale.applicationId,
          })
        ).includes(abandonedArtifact.storageKey),
        false,
      );
      const loser = await freezeFiservSigningInputs({
        target: stale.target,
        signedReviewProvenance,
        db: sessionB.db,
      });
      assert.equal(loser.ok, false);
      if (!loser.ok) assert.equal(loser.code, "BUILDING");
      releaseGenerator();
      await winnerPromise;
    } finally {
      releaseGenerator();
      await winnerPromise?.catch(() => undefined);
      await closeSession(sessionA);
      await closeSession(sessionB);
    }

    const protectedOwnership = await createFixture(
      "Reclaimed protected capture ownership",
    );
    const protectedLoserSession = await openSession(
      verified.databaseUrl,
      `snapshot-protected-loser-${runId}`,
    );
    const protectedWinnerSession = await openSession(
      verified.databaseUrl,
      `snapshot-protected-winner-${runId}`,
    );
    let releaseProtectedLoser!: () => void;
    let reportProtectedLoser!: () => void;
    let releaseProtectedWinner!: () => void;
    let reportProtectedWinner!: () => void;
    const protectedLoserBarrier = new Promise<void>((resolve) => {
      reportProtectedLoser = resolve;
    });
    const releaseProtectedLoserBarrier = new Promise<void>((resolve) => {
      releaseProtectedLoser = resolve;
    });
    const protectedWinnerBarrier = new Promise<void>((resolve) => {
      reportProtectedWinner = resolve;
    });
    const releaseProtectedWinnerBarrier = new Promise<void>((resolve) => {
      releaseProtectedWinner = resolve;
    });
    let protectedLoserPromise: ReturnType<
      typeof freezeFiservSigningInputs
    > | null = null;
    let protectedWinnerPromise: ReturnType<
      typeof freezeFiservSigningInputs
    > | null = null;
    try {
      protectedLoserPromise = freezeFiservSigningInputs({
        target: protectedOwnership.target,
        signedReviewProvenance,
        db: protectedLoserSession.db,
        dependencies: {
          beforeProtectedCapture: async () => {
            reportProtectedLoser();
            await releaseProtectedLoserBarrier;
          },
        },
      });
      await protectedLoserBarrier;
      const [loserClaim] = await db
        .select({
          id: applicationSigningInputSnapshots.id,
          buildToken: applicationSigningInputSnapshots.buildToken,
        })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(
            applicationSigningInputSnapshots.applicationId,
            protectedOwnership.applicationId,
          ),
        );
      assert.ok(loserClaim);
      await db
        .update(applicationSigningInputSnapshots)
        .set({
          updatedAt: new Date(
            Date.now() - FISERV_SIGNING_INPUT_BUILD_LEASE_MS - 5_000,
          ),
        })
        .where(
          and(
            eq(applicationSigningInputSnapshots.id, loserClaim.id),
            eq(
              applicationSigningInputSnapshots.buildToken,
              loserClaim.buildToken,
            ),
          ),
        );
      protectedWinnerPromise = freezeFiservSigningInputs({
        target: protectedOwnership.target,
        signedReviewProvenance,
        db: protectedWinnerSession.db,
        dependencies: {
          beforeProtectedCapture: async () => {
            reportProtectedWinner();
            await releaseProtectedWinnerBarrier;
          },
        },
      });
      await protectedWinnerBarrier;
      const [winnerClaim] = await db
        .select({ buildToken: applicationSigningInputSnapshots.buildToken })
        .from(applicationSigningInputSnapshots)
        .where(eq(applicationSigningInputSnapshots.id, loserClaim.id));
      assert.ok(winnerClaim);
      assert.notEqual(winnerClaim.buildToken, loserClaim.buildToken);
      releaseProtectedLoser();
      const protectedLoserResult = await protectedLoserPromise;
      assert.equal(protectedLoserResult.ok, false);
      if (!protectedLoserResult.ok)
        assert.equal(protectedLoserResult.code, "STALE");
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.snapshotId,
                loserClaim.id,
              ),
            )
        ).length,
        0,
      );
      releaseProtectedWinner();
      const protectedWinnerResult = await protectedWinnerPromise;
      assert.equal(protectedWinnerResult.ok, true);
      if (!protectedWinnerResult.ok)
        throw new Error("Reclaimed protected capture did not activate.");
      assert.equal(protectedWinnerResult.snapshot.id, loserClaim.id);
      assert.equal(
        (
          await db
            .select({ id: applicationSigningInputSnapshotProtectedValues.id })
            .from(applicationSigningInputSnapshotProtectedValues)
            .where(
              eq(
                applicationSigningInputSnapshotProtectedValues.snapshotId,
                loserClaim.id,
              ),
            )
        ).length,
        6,
      );
    } finally {
      releaseProtectedLoser();
      releaseProtectedWinner();
      await protectedLoserPromise?.catch(() => undefined);
      await protectedWinnerPromise?.catch(() => undefined);
      await closeSession(protectedLoserSession);
      await closeSession(protectedWinnerSession);
    }

    const lostOwnership = await createFixture("Lost builder ownership");
    let releaseLosingStore!: () => void;
    let reportLosingUpload!: () => void;
    const losingStoreGate = new Promise<void>((resolve) => {
      releaseLosingStore = resolve;
    });
    const losingUpload = new Promise<void>((resolve) => {
      reportLosingUpload = resolve;
    });
    let losingStorageKey: string | null = null;
    let losingBuildToken: string | null = null;
    const losingBuilder = freezeFiservSigningInputs({
      target: lostOwnership.target,
      signedReviewProvenance,
      dependencies: {
        storePdf: async (input) => {
          const stored = await storeSignableFiservSnapshotPdf(input);
          losingStorageKey = stored.storageKey;
          losingBuildToken = input.buildToken;
          await db
            .update(applicationSigningInputSnapshots)
            .set({
              updatedAt: new Date(
                Date.now() - FISERV_SIGNING_INPUT_BUILD_LEASE_MS - 5_000,
              ),
            })
            .where(
              and(
                eq(applicationSigningInputSnapshots.id, input.snapshotId),
                eq(
                  applicationSigningInputSnapshots.buildToken,
                  input.buildToken,
                ),
              ),
            );
          reportLosingUpload();
          await losingStoreGate;
          return stored;
        },
      },
    });
    await losingUpload;
    try {
      const winningBuilder = await freezeFiservSigningInputs({
        target: lostOwnership.target,
        signedReviewProvenance,
      });
      assert.equal(winningBuilder.ok, true);
      if (!winningBuilder.ok)
        throw new Error("Reclaimed builder did not activate.");
      releaseLosingStore();
      const losingResult = await losingBuilder;
      assert.equal(losingResult.ok, false);
      if (!losingResult.ok) assert.equal(losingResult.code, "STALE");
      const [winningSnapshot] = await db
        .select({
          buildToken: applicationSigningInputSnapshots.buildToken,
          storageKey: applicationSigningInputSnapshots.signablePdfStorageKey,
        })
        .from(applicationSigningInputSnapshots)
        .where(
          eq(applicationSigningInputSnapshots.id, winningBuilder.snapshot.id),
        );
      assert.ok(
        losingBuildToken && losingStorageKey && winningSnapshot?.storageKey,
      );
      assert.notEqual(winningSnapshot.buildToken, losingBuildToken);
      assert.notEqual(winningSnapshot.storageKey, losingStorageKey);
      assert.equal(
        (
          await get(winningSnapshot.storageKey, {
            access: "private",
            token: getBlobReadWriteToken(),
            useCache: false,
          })
        )?.statusCode,
        200,
      );
      assert.equal(
        (
          await listSignableFiservSnapshotPdfKeys({
            applicationId: lostOwnership.applicationId,
          })
        ).includes(losingStorageKey),
        false,
      );
    } finally {
      releaseLosingStore();
      await losingBuilder.catch(() => undefined);
    }

    const activationFailure = await createFixture("Activation cleanup");
    let uploadedKey: string | null = null;
    const activationResult = await freezeFiservSigningInputs({
      target: activationFailure.target,
      signedReviewProvenance,
      dependencies: {
        storePdf: async (input) => {
          const { storeSignableFiservSnapshotPdf } =
            await import("@/modules/applications/fiserv-signing-input-snapshots/storage");
          const stored = await storeSignableFiservSnapshotPdf(input);
          uploadedKey = stored.storageKey;
          await db
            .update(applications)
            .set({
              draftData: getFiservDraftData(
                reviewedAutosave("Activation race changed"),
              ),
            })
            .where(eq(applications.id, activationFailure.applicationId));
          return stored;
        },
      },
    });
    assert.equal(activationResult.ok, false);
    assert.ok(uploadedKey);
    assert.equal(
      (
        await listSignableFiservSnapshotPdfKeys({
          applicationId: activationFailure.applicationId,
        })
      ).includes(uploadedKey!),
      false,
    );

    const activationResponseLost = await createFixture(
      "Activation response lost",
    );
    const committedButLost = await freezeFiservSigningInputs({
      target: activationResponseLost.target,
      signedReviewProvenance,
      dependencies: {
        afterActivationCommit: () => {
          throw new Error("injected committed activation response loss");
        },
      },
    });
    assert.equal(committedButLost.ok, true);
    if (!committedButLost.ok)
      throw new Error("Committed activation was not reconciled.");
    const [committedRow] = await db
      .select({
        status: applicationSigningInputSnapshots.status,
        storageKey: applicationSigningInputSnapshots.signablePdfStorageKey,
        checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        eq(applicationSigningInputSnapshots.id, committedButLost.snapshot.id),
      );
    assert.equal(committedRow?.status, "active");
    assert.ok(committedRow?.storageKey && committedRow.checksum);
    assert.equal(
      (
        await get(committedRow.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );
    assert.ok(
      await resolveActiveFiservSigningInputPdfValues({
        ...activationResponseLost.target,
        snapshotId: committedButLost.snapshot.id,
        revision: committedButLost.snapshot.revision,
        checksumSha256: committedRow.checksum,
        signedReviewProvenance,
      }),
    );

    const indeterminateActivation = await createFixture(
      "Indeterminate activation reconciliation",
    );
    const indeterminateResult = await freezeFiservSigningInputs({
      target: indeterminateActivation.target,
      signedReviewProvenance,
      dependencies: {
        afterActivationCommit: () => {
          throw new Error("injected committed activation response loss");
        },
        readActivationState: async () => null,
      },
    });
    assert.equal(indeterminateResult.ok, false);
    if (!indeterminateResult.ok)
      assert.equal(indeterminateResult.code, "STALE");
    const [indeterminateRow] = await db
      .select({
        id: applicationSigningInputSnapshots.id,
        revision: applicationSigningInputSnapshots.revision,
        status: applicationSigningInputSnapshots.status,
        storageKey: applicationSigningInputSnapshots.signablePdfStorageKey,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        eq(
          applicationSigningInputSnapshots.applicationId,
          indeterminateActivation.applicationId,
        ),
      );
    assert.equal(indeterminateRow?.status, "active");
    assert.ok(indeterminateRow?.storageKey);
    assert.equal(
      (
        await get(indeterminateRow.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );
    const indeterminateRetry = await freezeFiservSigningInputs({
      target: indeterminateActivation.target,
      signedReviewProvenance,
    });
    assert.equal(indeterminateRetry.ok, true);
    if (!indeterminateRetry.ok)
      throw new Error("Indeterminate activation was not retryable.");
    assert.equal(indeterminateRetry.reused, true);
    assert.equal(indeterminateRetry.snapshot.id, indeterminateRow.id);
    assert.equal(
      indeterminateRetry.snapshot.revision,
      indeterminateRow.revision,
    );

    const wrongTokenActivation = await createFixture(
      "Wrong-token activation reconciliation",
    );
    const wrongTokenResult = await freezeFiservSigningInputs({
      target: wrongTokenActivation.target,
      signedReviewProvenance,
      dependencies: {
        afterActivationCommit: () => {
          throw new Error("injected committed activation response loss");
        },
        readActivationState: async (database, snapshotId) => {
          const persisted = await database.execute<{
            status: string;
            buildToken: string;
            storageKey: string | null;
            checksumSha256: string | null;
            sizeBytes: number | null;
          }>(sql`
            select
              status::text,
              build_token as "buildToken",
              signable_pdf_storage_key as "storageKey",
              signable_pdf_checksum_sha256 as "checksumSha256",
              signable_pdf_size_bytes as "sizeBytes"
            from application_signing_input_snapshots
            where id = ${snapshotId}
          `);
          return persisted.rows[0]
            ? { ...persisted.rows[0], buildToken: randomUUID() }
            : null;
        },
      },
    });
    assert.equal(wrongTokenResult.ok, false);
    if (!wrongTokenResult.ok) assert.equal(wrongTokenResult.code, "STALE");
    const [wrongTokenRow] = await db
      .select({
        id: applicationSigningInputSnapshots.id,
        status: applicationSigningInputSnapshots.status,
        storageKey: applicationSigningInputSnapshots.signablePdfStorageKey,
      })
      .from(applicationSigningInputSnapshots)
      .where(
        eq(
          applicationSigningInputSnapshots.applicationId,
          wrongTokenActivation.applicationId,
        ),
      );
    assert.equal(wrongTokenRow?.status, "active");
    assert.ok(wrongTokenRow?.storageKey);
    assert.equal(
      (
        await get(wrongTokenRow.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );
    const wrongTokenRetry = await freezeFiservSigningInputs({
      target: wrongTokenActivation.target,
      signedReviewProvenance,
    });
    assert.equal(wrongTokenRetry.ok, true);
    if (!wrongTokenRetry.ok)
      throw new Error("Wrong-token reconciliation did not remain retryable.");
    assert.equal(wrongTokenRetry.reused, true);
    assert.equal(wrongTokenRetry.snapshot.id, wrongTokenRow.id);

    await deleteSignableFiservSnapshotPdf(committedRow.storageKey);
    assert.equal(
      await resolveActiveFiservSigningInputPdfValues({
        ...activationResponseLost.target,
        snapshotId: committedButLost.snapshot.id,
        revision: committedButLost.snapshot.revision,
        checksumSha256: committedRow.checksum,
        signedReviewProvenance,
      }),
      null,
    );
    const missingObjectReuse = await freezeFiservSigningInputs({
      target: activationResponseLost.target,
      signedReviewProvenance,
      dependencies: {
        generatePdf: async () => {
          throw new Error("missing-object reuse must not report success");
        },
      },
    });
    assert.equal(missingObjectReuse.ok, false);

    const ownershipSnapshotId = randomUUID();
    const losingToken = randomUUID();
    const winningToken = randomUUID();
    const losingObject = await storeSignableFiservSnapshotPdf({
      applicationId: activationFailure.applicationId,
      snapshotId: ownershipSnapshotId,
      buildToken: losingToken,
      bytes: Buffer.from("losing-attempt"),
    });
    const winningObject = await storeSignableFiservSnapshotPdf({
      applicationId: activationFailure.applicationId,
      snapshotId: ownershipSnapshotId,
      buildToken: winningToken,
      bytes: Buffer.from("winning-attempt"),
    });
    assert.notEqual(losingObject.storageKey, winningObject.storageKey);
    await sweepSignableFiservSnapshotPdfs({
      applicationId: activationFailure.applicationId,
      snapshotId: ownershipSnapshotId,
      retainStorageKeys: [winningObject.storageKey],
    });
    assert.notEqual(
      (
        await get(losingObject.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );
    assert.equal(
      (
        await get(winningObject.storageKey, {
          access: "private",
          token: getBlobReadWriteToken(),
          useCache: false,
        })
      )?.statusCode,
      200,
    );
    assert.equal(
      winningObject.storageKey,
      signableFiservSnapshotAttemptPdfStorageKey({
        applicationId: activationFailure.applicationId,
        snapshotId: ownershipSnapshotId,
        buildToken: winningToken,
      }),
    );

    complete = true;
    console.log(
      "Fiserv signing-input snapshot integration checks passed on verified Development.",
    );
  } finally {
    for (const applicationId of fixtureApplicationIds) {
      const keys = await listSignableFiservSnapshotPdfKeys({
        applicationId,
      }).catch(() => []);
      for (const key of keys) {
        await deleteSignableFiservSnapshotPdf(key).catch(() => undefined);
      }
      await deleteFixtureFinalArtifacts(applicationId).catch(() => undefined);
    }
    // Actual Online Start owns published source forms. Remove this run's sources
    // before organization membership cascade, whose lifecycle guard rejects them.
    await db.delete(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId,organizationAId));
    await db.delete(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId,organizationBId));
    await db.delete(organizations).where(eq(organizations.id, organizationAId));
    await db.delete(organizations).where(eq(organizations.id, organizationBId));
    await db.delete(users).where(eq(users.id, userAId));
    await db.delete(users).where(eq(users.id, userBId));
    const afterRows = await countFixtureRows();
    assert.deepEqual(afterRows, baselineRows);
    for (const applicationId of fixtureApplicationIds) {
      assert.deepEqual(
        await listSignableFiservSnapshotPdfKeys({ applicationId }),
        [],
      );
      assert.deepEqual(await listFixtureFinalArtifactKeys(applicationId), []);
    }
    const residueResult = await db.execute<{ count: number }>(sql`
      select ((
        select count(*) from organizations
        where id in (${organizationAId}, ${organizationBId})
           or slug like ${`signing-snapshot-%-${runId}`}
      ) + (
        select count(*) from users
        where id in (${userAId}, ${userBId})
           or email in (${`snapshot-a-${runId}@example.test`}, ${`snapshot-b-${runId}@example.test`})
      ))::integer as count
    `);
    const residue = residueResult.rows[0];
    assert.equal(residue?.count ?? 0, 0);
    if (!complete)
      console.error(
        "Fiserv signing-input snapshot integration checks did not complete.",
      );
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error
      ? (error.stack ?? error.message)
      : "Snapshot integration QA failed.",
  );
  process.exit(1);
});
