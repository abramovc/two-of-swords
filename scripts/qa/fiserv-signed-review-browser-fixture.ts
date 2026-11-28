import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";

import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { del, list } from "@vercel/blob";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationCompletedCopyCredentials,
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationFinalizationAttempts,
  applicationSigningCeremonies,
  applicationSigningInputSnapshotProtectedValues,
  applicationSigningInputSnapshots,
  applications,
  individualPacketCompletionLinks,
  operationalEmailNotifications,
  organizationMemberships,
  organizations,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users,
  type IndividualPacketSetupSnapshot,
} from "@/db/schema";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";
import {
  deleteSignableFiservSnapshotPdf,
  listSignableFiservSnapshotPdfKeys,
} from "@/modules/applications/fiserv-signing-input-snapshots/storage";
import { upsertPublicSubmissionBankAccount } from "@/modules/online-forms/bank-account-records";
import { upsertPublicSubmissionOwnerIdentityField } from "@/modules/online-forms/owner-identity-records";
import {
  generatePublicCompletionLinkToken,
  hashPublicCompletionLinkToken,
} from "@/modules/online-forms/session-tokens";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const statePath =
  process.env.FISERV_SIGNED_REVIEW_BROWSER_FIXTURE_PATH ??
  "/tmp/fiserv-signed-review-browser-fixture.json";

type FixtureState = {
  runId: string;
  organizationId: string;
  userId: string;
  applicationId: string;
  recipientId: string;
  completionLinkId: string;
  token: string;
};

function reviewedAutosave(runId: string) {
  return {
    business: {
      legalName: `10N-471 Browser QA ${runId} LLC`,
      dba: "Northstar Coffee",
      taxId: "12-3456789",
      businessStartDate: "2020-01-01",
      industry: "5812",
      businessAddress: {
        street: "100 Test Avenue",
        city: "Austin",
        state: "TX",
        zip: "78701",
      },
      legalAddressSameAsBusiness: true,
      legalAddress: {
        street: "100 Test Avenue",
        city: "Austin",
        state: "TX",
        zip: "78701",
      },
      email: `browser-${runId}@example.test`,
      phone: "5125550100",
      website: "northstar.example.test",
      companyStructure: "LLC",
      stateFiled: "TX",
      productsServicesSold: "Synthetic coffee and pastries",
    },
    owners: [
      {
        firstName: "Avery",
        lastName: "Merchant",
        email: `browser-${runId}@example.test`,
        phone: "5125550101",
        homeAddress: {
          street: "200 Test Avenue",
          city: "Austin",
          state: "TX",
          zip: "78702",
        },
        title: "President",
        ownershipPct: "100",
        role: "signer",
      },
    ],
    ownersMeta: { hasAdditionalOwners25Pct: "No" },
    processing: {
      grossMonthlySalesVolume: "25000",
      highestTicketAmount: "500",
      averageTransactionToDeliveryTimeframe: "0-7 days",
      refundPolicyType: "Refund within 30 days",
      saleTransactionMethod: {
        cardPresentSwipedInPerson: "75",
        keyed: "5",
        mailTelephoneOrder: "0",
        internetEcommerce: "20",
      },
    },
    review: {
      acknowledged: true,
      acknowledgedAt: new Date().toISOString(),
      packetPackage: "fiserv",
      showReviewLinks: false,
      reviewedResources: [],
    },
  };
}

function setupSnapshot(): IndividualPacketSetupSnapshot {
  return {
    sourceType: "individual_packet",
    sourceLabel: "Full Standard browser QA",
    productType: "payment_processing",
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired: true,
    sourceMetadata: {
      createdFrom: "applications_detail",
      mode: "individual_packet",
    },
  };
}

async function readState() {
  return JSON.parse(await readFile(statePath, "utf8")) as FixtureState;
}

async function createFixture() {
  assert.equal(existsSync(statePath), false, `Fixture state already exists at ${statePath}.`);
  const db = getDb();
  const state: FixtureState = {
    runId: randomUUID().slice(0, 8),
    organizationId: randomUUID(),
    userId: randomUUID(),
    applicationId: randomUUID(),
    recipientId: randomUUID(),
    completionLinkId: randomUUID(),
    token: generatePublicCompletionLinkToken(),
  };
  const autosave = reviewedAutosave(state.runId);

  await db.insert(organizations).values({
    id: state.organizationId,
    name: `10N-471 Browser QA ${state.runId}`,
    slug: `10n-471-browser-${state.runId}`,
  });
  await db.insert(users).values({
    id: state.userId,
    email: `browser-agent-${state.runId}@example.test`,
    name: "10N-471 Browser Agent",
  });
  await db.insert(organizationMemberships).values({
    organizationId: state.organizationId,
    userId: state.userId,
    role: "admin",
    status: "active",
  });
  await db.insert(applications).values({
    id: state.applicationId,
    organizationId: state.organizationId,
    createdByUserId: state.userId,
    ownerUserId: state.userId,
    assigneeUserId: state.userId,
    processorTarget: "fiserv",
    productType: "payment_processing",
    status: "in_progress",
    statusChangedAt: new Date(),
    draftData: getFiservDraftData(autosave),
  });
  await db.insert(applicationRecipients).values({
    id: state.recipientId,
    organizationId: state.organizationId,
    applicationId: state.applicationId,
    firstName: "Avery",
    lastName: "Merchant",
    email: `browser-${state.runId}@example.test`,
    signerTitle: "President",
    sortOrder: 0,
  });
  await db.insert(applicationPacketSetups).values({
    organizationId: state.organizationId,
    applicationId: state.applicationId,
    packetPackage: "fiserv",
    assignedAgentUserId: state.userId,
    signatureRequired: true,
    primarySignerRecipientId: state.recipientId,
    signerIsOwner: true,
    configuredOwnerCount: 1,
  });
  await db.insert(applicationPricing).values({
    organizationId: state.organizationId,
    applicationId: state.applicationId,
    ...getFullStandardDraftDefaultPricing(),
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: state.completionLinkId,
    organizationId: state.organizationId,
    applicationId: state.applicationId,
    createdByUserId: state.userId,
    assignedAgentUserId: state.userId,
    tokenHash: hashPublicCompletionLinkToken(state.token),
    status: "active",
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    setupSnapshot: setupSnapshot(),
  });
  await writeFile(statePath, `${JSON.stringify(state)}\n`, { flag: "wx" });

  console.log(
    JSON.stringify({
      runId: state.runId,
      url: `http://localhost:3000/forms/packet/${state.token}`,
    }),
  );
}

async function completeFixture() {
  const db = getDb();
  const state = await readState();
  const [session] = await db
    .select()
    .from(publicSubmissionSessions)
    .where(
      eq(
        publicSubmissionSessions.individualPacketCompletionLinkId,
        state.completionLinkId,
      ),
    );
  assert.ok(session, "Start-email must create the cookie-bound public session first.");
  const autosave = reviewedAutosave(state.runId);

  await db
    .update(publicSubmissionSessions)
    .set({
      status: "in_progress",
      email: `browser-${state.runId}@example.test`,
      firstName: "Avery",
      lastName: "Merchant",
      autosaveData: autosave,
      formSnapshot: setupSnapshot(),
      submittedAt: null,
      convertedApplicationId: null,
      updatedAt: new Date(),
    })
    .where(eq(publicSubmissionSessions.id, session.id));
  await db
    .update(applications)
    .set({ draftData: getFiservDraftData(autosave), updatedAt: new Date() })
    .where(eq(applications.id, state.applicationId));

  await upsertPublicSubmissionBankAccount({
    organizationId: state.organizationId,
    publicSubmissionSessionId: session.id,
    accountHolderName: "Avery Merchant",
    bankName: "Synthetic QA Bank",
    accountType: "checking",
    routingNumber: "021000021",
    accountNumber: "9876543210",
  });
  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: state.organizationId,
    publicSubmissionSessionId: session.id,
    ownerIndex: 0,
    fieldKey: "date_of_birth",
    value: "1980-01-02",
  });
  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: state.organizationId,
    publicSubmissionSessionId: session.id,
    ownerIndex: 0,
    fieldKey: "ssn",
    value: "987654321",
  });
  for (const requirementKey of [
    "voided_check",
    "drivers_license",
    "articles_of_incorporation",
    "business_bank_statements_last_3_months",
  ]) {
    await db.insert(publicSubmissionDocuments).values({
      organizationId: state.organizationId,
      publicSubmissionSessionId: session.id,
      applicationId: state.applicationId,
      requirementKey,
      documentType: requirementKey,
      safeDisplayFilename: `${requirementKey}-${state.runId}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 32,
      storageKey: `qa-browser/${state.runId}/${requirementKey}.pdf`,
      status: "uploaded",
      uploadedByType: "merchant",
      uploadedByPublicSessionId: session.id,
      uploadedAt: new Date(),
    });
  }

  console.log(
    JSON.stringify({
      runId: state.runId,
      reviewUrl: `http://localhost:3000/forms/packet/${state.token}/review`,
    }),
  );
}

async function inspectFixture() {
  const db = getDb();
  const state = await readState();
  const [application] = await db
    .select({
      revision: applications.signingInputRevision,
      status: applications.status,
    })
    .from(applications)
    .where(eq(applications.id, state.applicationId));
  const keys = await listSignableFiservSnapshotPdfKeys({
    applicationId: state.applicationId,
  });
  const snapshots = await db
    .select({
      id: applicationSigningInputSnapshots.id,
      revision: applicationSigningInputSnapshots.revision,
      status: applicationSigningInputSnapshots.status,
      provenance: applicationSigningInputSnapshots.provenance,
    })
    .from(applicationSigningInputSnapshots)
    .where(
      eq(applicationSigningInputSnapshots.applicationId, state.applicationId),
    );
  const protectedRows = await db
    .select({ id: applicationSigningInputSnapshotProtectedValues.id })
    .from(applicationSigningInputSnapshotProtectedValues)
    .where(
      eq(
        applicationSigningInputSnapshotProtectedValues.applicationId,
        state.applicationId,
      ),
    );
  const notifications = await db
    .select({ id: operationalEmailNotifications.id })
    .from(operationalEmailNotifications)
    .where(eq(operationalEmailNotifications.applicationId, state.applicationId));
  const ceremonies = await db
    .select({ id: applicationSigningCeremonies.id })
    .from(applicationSigningCeremonies)
    .where(eq(applicationSigningCeremonies.applicationId, state.applicationId));
  const finalArtifactVersions = await db
    .select({ id: applicationFinalArtifactVersions.id })
    .from(applicationFinalArtifactVersions)
    .where(eq(applicationFinalArtifactVersions.applicationId, state.applicationId));
  const finalArtifactObjects = await db
    .select({ id: applicationFinalArtifactObjects.id })
    .from(applicationFinalArtifactObjects)
    .where(eq(applicationFinalArtifactObjects.applicationId, state.applicationId));
  const finalizationAttempts = await db
    .select({ id: applicationFinalizationAttempts.id })
    .from(applicationFinalizationAttempts)
    .where(eq(applicationFinalizationAttempts.applicationId, state.applicationId));
  const completedCopyCredentials = await db
    .select({ id: applicationCompletedCopyCredentials.id })
    .from(applicationCompletedCopyCredentials)
    .where(eq(applicationCompletedCopyCredentials.applicationId, state.applicationId));
  const [session] = await db
    .select({
      status: publicSubmissionSessions.status,
      submittedAt: publicSubmissionSessions.submittedAt,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
    })
    .from(publicSubmissionSessions)
    .where(
      eq(
        publicSubmissionSessions.individualPacketCompletionLinkId,
        state.completionLinkId,
      ),
    );
  console.log(
    JSON.stringify({
      runId: state.runId,
      applicationRevision: application?.revision ?? null,
      applicationStatus: application?.status ?? null,
      sessionStatus: session?.status ?? null,
      sessionSubmittedAt: session?.submittedAt ?? null,
      convertedApplicationId: session?.convertedApplicationId ?? null,
      snapshotCount: snapshots.length,
      activeSnapshotCount: snapshots.filter(
        (snapshot) => snapshot.status === "active",
      ).length,
      protectedRowCount: protectedRows.length,
      signedReviewContractVersion:
        snapshots[0]?.provenance.signedReview?.contractVersion ?? null,
      signedReviewResourceIds:
        snapshots[0]?.provenance.signedReview?.resources.map(
          (resource) => resource.resourceId,
        ) ?? [],
      blobObjectCount: keys.length,
      blobKeyScopeValid: keys.every((key) =>
        key.startsWith(
          `applications/${state.applicationId}/fiserv-signing-input-snapshots/`,
        ),
      ),
      notificationCount: notifications.length,
      ceremonyCount: ceremonies.length,
      finalArtifactVersionCount: finalArtifactVersions.length,
      finalArtifactObjectCount: finalArtifactObjects.length,
      finalizationAttemptCount: finalizationAttempts.length,
      completedCopyCredentialCount: completedCopyCredentials.length,
    }),
  );
}

async function cleanupFixture() {
  const db = getDb();
  const state = await readState();
  const keys = await listSignableFiservSnapshotPdfKeys({
    applicationId: state.applicationId,
  }).catch(() => []);
  for (const key of keys) {
    await deleteSignableFiservSnapshotPdf(key);
  }
  const finalArtifactKeys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({
      prefix: `applications/${state.applicationId}/fiserv-final-artifacts/`,
      cursor,
      token: getBlobReadWriteToken(),
      limit: 1000,
    });
    finalArtifactKeys.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (finalArtifactKeys.length > 0) {
    await del(finalArtifactKeys, { token: getBlobReadWriteToken() });
  }
  await db
    .delete(applicationCompletedCopyCredentials)
    .where(eq(applicationCompletedCopyCredentials.applicationId, state.applicationId));
  await db
    .delete(applicationFinalArtifactObjects)
    .where(eq(applicationFinalArtifactObjects.applicationId, state.applicationId));
  await db
    .delete(applicationFinalizationAttempts)
    .where(eq(applicationFinalizationAttempts.applicationId, state.applicationId));
  await db
    .delete(applicationFinalArtifactVersions)
    .where(eq(applicationFinalArtifactVersions.applicationId, state.applicationId));
  await db
    .delete(applicationSigningCeremonies)
    .where(eq(applicationSigningCeremonies.applicationId, state.applicationId));
  await db.delete(organizations).where(eq(organizations.id, state.organizationId));
  await db.delete(users).where(eq(users.id, state.userId));
  const [remainingOrganization] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, state.organizationId));
  assert.equal(remainingOrganization, undefined);
  assert.deepEqual(
    await listSignableFiservSnapshotPdfKeys({
      applicationId: state.applicationId,
    }),
    [],
  );
  assert.deepEqual(
    (
      await list({
        prefix: `applications/${state.applicationId}/fiserv-final-artifacts/`,
        token: getBlobReadWriteToken(),
        limit: 1000,
      })
    ).blobs,
    [],
  );
  for (const [name, rows] of [
    [
      "completed-copy credentials",
      await db
        .select({ id: applicationCompletedCopyCredentials.id })
        .from(applicationCompletedCopyCredentials)
        .where(eq(applicationCompletedCopyCredentials.applicationId, state.applicationId)),
    ],
    [
      "applications",
      await db
        .select({ id: applications.id })
        .from(applications)
        .where(eq(applications.id, state.applicationId)),
    ],
    [
      "completion links",
      await db
        .select({ id: individualPacketCompletionLinks.id })
        .from(individualPacketCompletionLinks)
        .where(eq(individualPacketCompletionLinks.id, state.completionLinkId)),
    ],
    [
      "public sessions",
      await db
        .select({ id: publicSubmissionSessions.id })
        .from(publicSubmissionSessions)
        .where(
          eq(
            publicSubmissionSessions.individualPacketCompletionLinkId,
            state.completionLinkId,
          ),
        ),
    ],
    [
      "documents",
      await db
        .select({ id: publicSubmissionDocuments.id })
        .from(publicSubmissionDocuments)
        .where(eq(publicSubmissionDocuments.applicationId, state.applicationId)),
    ],
    [
      "snapshots",
      await db
        .select({ id: applicationSigningInputSnapshots.id })
        .from(applicationSigningInputSnapshots)
        .where(eq(applicationSigningInputSnapshots.applicationId, state.applicationId)),
    ],
    [
      "protected rows",
      await db
        .select({ id: applicationSigningInputSnapshotProtectedValues.id })
        .from(applicationSigningInputSnapshotProtectedValues)
        .where(
          eq(
            applicationSigningInputSnapshotProtectedValues.applicationId,
            state.applicationId,
          ),
        ),
    ],
    [
      "notifications",
      await db
        .select({ id: operationalEmailNotifications.id })
        .from(operationalEmailNotifications)
        .where(eq(operationalEmailNotifications.applicationId, state.applicationId)),
    ],
    [
      "ceremonies",
      await db
        .select({ id: applicationSigningCeremonies.id })
        .from(applicationSigningCeremonies)
        .where(eq(applicationSigningCeremonies.applicationId, state.applicationId)),
    ],
    [
      "final artifact versions",
      await db
        .select({ id: applicationFinalArtifactVersions.id })
        .from(applicationFinalArtifactVersions)
        .where(eq(applicationFinalArtifactVersions.applicationId, state.applicationId)),
    ],
    [
      "final artifact objects",
      await db
        .select({ id: applicationFinalArtifactObjects.id })
        .from(applicationFinalArtifactObjects)
        .where(eq(applicationFinalArtifactObjects.applicationId, state.applicationId)),
    ],
    [
      "finalization attempts",
      await db
        .select({ id: applicationFinalizationAttempts.id })
        .from(applicationFinalizationAttempts)
        .where(eq(applicationFinalizationAttempts.applicationId, state.applicationId)),
    ],
  ] as const) {
    assert.equal(rows.length, 0, `${name} residue must be zero.`);
  }
  await unlink(statePath);
  console.log(JSON.stringify({ runId: state.runId, residue: 0 }));
}

async function main() {
  const verified = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW:
      process.env.FULL_STANDARD_SETUP_INTEGRATION_ALLOW,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.error(
    `Verified ${describeFullStandardSetupIntegrationTarget(verified.target)}.`,
  );
  const operation = process.argv[2];

  if (operation === "create") return createFixture();
  if (operation === "complete") return completeFixture();
  if (operation === "inspect") return inspectFixture();
  if (operation === "cleanup") return cleanupFixture();
  throw new Error("Expected create, complete, inspect, or cleanup.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
