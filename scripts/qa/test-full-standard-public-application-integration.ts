import { readSigningWriteAuthority } from "./read-signing-write-authority";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { config } from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationFinalArtifactVersions,
  applicationSigningCeremonies,
  applicationSigningInputSnapshots,
  applications,
  individualPacketCompletionLinks,
  operationalEmailNotifications,
  organizationMemberships,
  organizations,
  publicSubmissionBankAccounts,
  publicSubmissionOwnerIdentityRecords,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import {
  FullStandardPublicApplicationUnavailableError,
  persistFullStandardPublicApplicationCompletion,
  persistFullStandardPublicApplicationOwnerOne,
} from "@/modules/online-forms/full-standard-public-application-write";
import {
  getFullStandardSubmittedByName,
  isApplicationDetailFullStandard,
  isApplicationDetailFullStandardSignedReviewHandoff,
  resolvePublicPacketCompletionSession,
} from "@/modules/online-forms/full-standard-public-application";
import { upsertPublicSubmissionBankAccount } from "@/modules/online-forms/bank-account-records";
import { upsertPublicSubmissionOwnerIdentityField } from "@/modules/online-forms/owner-identity-records";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import { getPacketCompletionContextKey } from "@/modules/online-forms/public-paths";
import { handleFullStandardPublicSubmissionPreflight } from "@/modules/online-forms/full-standard-public-submission-action-core";
import { getFullStandardPublicApplicationEligibilityCtes } from "@/modules/online-forms/full-standard-public-application-eligibility";
import {
  generatePublicCompletionLinkToken,
  generatePublicSessionToken,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
} from "@/modules/online-forms/session-tokens";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationId = randomUUID();
const userId = randomUUID();
const protectedDob = "1980-01-02";
const protectedSsn = "123456789";
const protectedRoutingNumber = "021000021";
const protectedAccountNumber = "1234567890";

function getAutosaveData(label: string) {
  return {
    fiservApplicationFieldContractVersion: 3 as const,
    business: {
      legalName: `Public Application QA ${label} ${runId}`,
      dba: "",
    },
    owners: [
      {
        firstName: `${label}Avery`,
        lastName: `${label}Merchant`,
        email: `merchant-${label.toLowerCase()}-${runId}@example.test`,
        title: `${label} President`,
      },
    ],
    processing: {},
  };
}

const autosaveData = getAutosaveData("A");
const changedAutosaveData = getAutosaveData("B");

type CompletionSession = Parameters<
  typeof persistFullStandardPublicApplicationCompletion
>[0]["session"];

type PacketFixture = Awaited<ReturnType<typeof createPacket>>;

function createIndependentDb(databaseUrl: string) {
  return drizzle(neon(databaseUrl), { schema });
}

async function createPacket({
  signatureRequired,
  createdFrom = "applications_detail",
  fieldContractVersion = createdFrom === "applications_new" ? 2 : 3,
}: {
  signatureRequired: boolean;
  createdFrom?: "applications_detail" | "applications_new";
  fieldContractVersion?: 2 | 3;
}) {
  const db = getDb();
  const applicationId = randomUUID();
  const recipientId = randomUUID();
  const linkId = randomUUID();
  const sessionId = randomUUID();
  const linkToken = generatePublicCompletionLinkToken();
  const sessionToken = generatePublicSessionToken();
  const sessionEmail = `merchant-${sessionId}@example.test`;
  const pricingContract =
    fieldContractVersion === 3 ? "fiserv_v3" : "fiserv_v2";
  const versionedAutosaveData = {
    ...autosaveData,
    fiservApplicationFieldContractVersion: fieldContractVersion,
  };

  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    productType: "payment_processing",
    processorTarget: "fiserv",
    status: "in_progress",
    statusChangedAt: new Date(),
    externalReference: `QA-${applicationId}`,
    draftData: versionedAutosaveData,
  });
  await db.insert(applicationPricing).values({
    organizationId,
    applicationId,
    pricingMode: "custom",
    pricingData: { pricingContract },
  });
  await db.insert(applicationRecipients).values({
    id: recipientId,
    organizationId,
    applicationId,
    firstName: "Avery",
    lastName: "Merchant",
    email: sessionEmail,
    signerTitle: null,
    sortOrder: 0,
  });
  await db.insert(applicationPacketSetups).values({
    organizationId,
    applicationId,
    packetPackage: "fiserv",
    signatureRequired,
    primarySignerRecipientId: recipientId,
    signerIsOwner: true,
    configuredOwnerCount: 1,
    ownerOneInitializedAt: new Date(),
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: linkId,
    organizationId,
    applicationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    tokenHash: hashPublicCompletionLinkToken(linkToken),
    publicPath: `/forms/packet/${linkToken}`,
    setupSnapshot: {
      sourceType: "individual_packet",
      sourceLabel: "Fiserv packet",
      processorTarget: "fiserv",
      productType: "payment_processing",
      packetPackage: "fiserv",
      signatureRequired,
      fiservApplicationFieldContractVersion: fieldContractVersion,
      sourceMetadata: { createdFrom, mode: "individual_packet" },
    },
  });
  await db.insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    individualPacketCompletionLinkId: linkId,
    sourceType: "individual_packet",
    status: "in_progress",
    sessionTokenHash: hashPublicSessionToken(sessionToken),
    email: sessionEmail,
    firstName: "Avery",
    lastName: "Merchant",
      formSnapshot: {
        packetPackage: "fiserv",
        signatureRequired,
        fiservApplicationFieldContractVersion: fieldContractVersion,
        sourceMetadata: { createdFrom, mode: "individual_packet" },
      },
    autosaveData: versionedAutosaveData,
  });

  return {
    applicationId,
    recipientId,
    linkId,
    linkToken,
    sessionToken,
    slug: getPacketCompletionContextKey(linkToken),
    setupSnapshot: {
      sourceType: "individual_packet" as const,
      sourceLabel: "Fiserv packet",
      processorTarget: "fiserv",
      productType: "payment_processing",
      packetPackage: "fiserv",
      signatureRequired,
      fiservApplicationFieldContractVersion: fieldContractVersion,
      sourceMetadata: { createdFrom, mode: "individual_packet" as const },
    },
    sessionId,
    session: {
      id: sessionId,
      organizationId,
      sourceType: "individual_packet",
      status: "in_progress",
      individualPacketCompletionLinkId: linkId,
      sourceApplicationId: applicationId,
      convertedApplicationId: null,
      formSnapshot: {
        packetPackage: "fiserv",
        signatureRequired,
        fiservApplicationFieldContractVersion: fieldContractVersion,
        sourceMetadata: { createdFrom, mode: "individual_packet" },
      },
      applicationDraftData: fieldContractVersion === 3 ? versionedAutosaveData : undefined,
      signingWriteAuthority: await readSigningWriteAuthority(applicationId),
      autosaveData: versionedAutosaveData,
      email: sessionEmail,
      firstName: "Avery",
      lastName: "Merchant",
    } as unknown as CompletionSession,
  };
}

async function createPacketSession({
  packet,
  status,
  submittedAt = null,
}: {
  packet: PacketFixture;
  status: "in_progress" | "submitted";
  submittedAt?: Date | null;
}) {
  const sessionId = randomUUID();
  const sessionToken = generatePublicSessionToken();
  const email = `merchant-${sessionId}@example.test`;

  await getDb().insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    individualPacketCompletionLinkId: packet.linkId,
    sourceType: "individual_packet",
    status,
    submittedAt,
    sessionTokenHash: hashPublicSessionToken(sessionToken),
    email,
    firstName: "Avery",
    lastName: "Merchant",
    formSnapshot: {
      packetPackage: "fiserv",
      signatureRequired: packet.setupSnapshot.signatureRequired,
      fiservApplicationFieldContractVersion:
        packet.setupSnapshot.fiservApplicationFieldContractVersion,
      sourceMetadata: packet.setupSnapshot.sourceMetadata,
    },
    autosaveData: {
      ...autosaveData,
      fiservApplicationFieldContractVersion:
        packet.setupSnapshot.fiservApplicationFieldContractVersion,
    },
  });

  return { sessionId, sessionToken };
}

async function getCoupledState({
  applicationId,
  recipientId,
  sessionId,
}: {
  applicationId: string;
  recipientId: string;
  sessionId: string;
}) {
  const db = getDb();
  const [application] = await db
    .select({
      draftData: applications.draftData,
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [recipient] = await db
    .select({
      firstName: applicationRecipients.firstName,
      lastName: applicationRecipients.lastName,
      email: applicationRecipients.email,
      signerTitle: applicationRecipients.signerTitle,
      updatedAt: applicationRecipients.updatedAt,
    })
    .from(applicationRecipients)
    .where(eq(applicationRecipients.id, recipientId));
  const [session] = await db
    .select({
      autosaveData: publicSubmissionSessions.autosaveData,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      status: publicSubmissionSessions.status,
      submittedAt: publicSubmissionSessions.submittedAt,
      updatedAt: publicSubmissionSessions.updatedAt,
    })
    .from(publicSubmissionSessions)
    .where(eq(publicSubmissionSessions.id, sessionId));

  return { application, recipient, session };
}

function assertCoupledStateUnchanged(
  before: Awaited<ReturnType<typeof getCoupledState>>,
  after: Awaited<ReturnType<typeof getCoupledState>>,
) {
  assert.deepEqual(after, before);
}

class SubmittedReplayRedirect extends Error {
  constructor(readonly slug: string) {
    super("submitted replay redirect");
  }
}

function invokeFullStandardSubmissionPreflight({
  slug,
  status,
  sourceType,
  setupSnapshot,
  sourceApplicationId,
  convertedApplicationId,
}: {
  slug: string;
  status: string;
  sourceType: string | null;
  setupSnapshot: Parameters<
    typeof handleFullStandardPublicSubmissionPreflight
  >[0]["session"]["setupSnapshot"];
  sourceApplicationId: string | null;
  convertedApplicationId: string | null;
}) {
  try {
    return {
      result: handleFullStandardPublicSubmissionPreflight(
        {
          slug,
          session: {
            status,
            sourceType,
            setupSnapshot,
            sourceApplicationId,
            convertedApplicationId,
          },
        },
        {
          unavailableMessage: "unavailable",
          redirectToSubmitted: (redirectSlug) => {
            throw new SubmittedReplayRedirect(redirectSlug);
          },
        },
      ),
      redirectSlug: null,
    };
  } catch (error) {
    if (!(error instanceof SubmittedReplayRedirect)) {
      throw error;
    }

    return { result: null, redirectSlug: error.slug };
  }
}

async function getSubmittedReplayState({
  applicationId,
  recipientId,
  sessionId,
}: {
  applicationId: string;
  recipientId: string;
  sessionId: string;
}) {
  const db = getDb();
  const [application] = await db
    .select({
      status: applications.status,
      draftData: applications.draftData,
      externalReference: applications.externalReference,
      updatedAt: applications.updatedAt,
      statusChangedAt: applications.statusChangedAt,
    })
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [setup] = await db
    .select()
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, applicationId));
  const [recipient] = await db
    .select()
    .from(applicationRecipients)
    .where(eq(applicationRecipients.id, recipientId));
  const [session] = await db
    .select({
      status: publicSubmissionSessions.status,
      autosaveData: publicSubmissionSessions.autosaveData,
      submittedAt: publicSubmissionSessions.submittedAt,
      convertedApplicationId:
        publicSubmissionSessions.convertedApplicationId,
      email: publicSubmissionSessions.email,
      firstName: publicSubmissionSessions.firstName,
      lastName: publicSubmissionSessions.lastName,
      lastSeenAt: publicSubmissionSessions.lastSeenAt,
      updatedAt: publicSubmissionSessions.updatedAt,
    })
    .from(publicSubmissionSessions)
    .where(eq(publicSubmissionSessions.id, sessionId));
  const notifications = await db
    .select()
    .from(operationalEmailNotifications)
    .where(
      and(
        eq(operationalEmailNotifications.applicationId, applicationId),
        eq(
          operationalEmailNotifications.notificationType,
          "application_submitted",
        ),
      ),
    );
  const signingSnapshots = await db
    .select()
    .from(applicationSigningInputSnapshots)
    .where(eq(applicationSigningInputSnapshots.applicationId, applicationId));
  const signingCeremonies = await db
    .select()
    .from(applicationSigningCeremonies)
    .where(eq(applicationSigningCeremonies.applicationId, applicationId));
  const artifacts = await db
    .select()
    .from(applicationFinalArtifactVersions)
    .where(eq(applicationFinalArtifactVersions.applicationId, applicationId));

  return {
    application,
    setup,
    recipient,
    session,
    notifications,
    signingSnapshots,
    signingCeremonies,
    artifacts,
  };
}

async function createSkippedSubmissionNotification({
  applicationId,
  submittedAt,
}: {
  applicationId: string;
  submittedAt: Date;
}) {
  const keys = [
    "RESEND_API_KEY",
    "PAYLINE_EMAIL_FROM",
    "PAYLINE_EMAIL_REPLY_TO",
    "PAYLINE_INTERNAL_NOTIFICATION_TO",
    "APP_BASE_URL",
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  try {
    for (const key of keys) {
      delete process.env[key];
    }

    await sendApplicationSubmittedNotification({
      applicationId,
      organizationId,
      source: "public_submit",
      submittedAt,
    });
  } finally {
    for (const key of keys) {
      const value = previous[key];

      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Full Standard public-application integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`,
  );
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();
  const { getSubmittedPacketSessionForApplication } = await import(
    "@/modules/online-forms/queries"
  );

  try {
    assert.equal(
      isApplicationDetailFullStandard({
        sourceType: "individual_packet",
        setupSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Fiserv packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          sourceMetadata: {
            createdFrom: "applications_detail",
            mode: "individual_packet",
          },
        },
      }),
      true,
    );
    for (const setupSnapshot of [
      {
        sourceType: "individual_packet" as const,
        sourceLabel: "Legacy Fiserv packet",
        productType: "payment_processing",
        packetPackage: "fiserv",
        sourceMetadata: {
          createdFrom: "applications_new" as const,
          mode: "individual_packet" as const,
        },
      },
      {
        sourceType: "individual_packet" as const,
        sourceLabel: "Other packet",
        productType: "payment_processing",
        packetPackage: "pre_application",
        sourceMetadata: {
          createdFrom: "applications_detail" as const,
          mode: "individual_packet" as const,
        },
      },
    ]) {
      assert.equal(
        isApplicationDetailFullStandard({
          sourceType: "individual_packet",
          setupSnapshot,
        }),
        false,
      );
    }
    assert.equal(
      isApplicationDetailFullStandard({
        sourceType: "evergreen_online_form",
        setupSnapshot: null,
      }),
      false,
    );
    assert.equal(
      getFullStandardSubmittedByName({
        autosaveData: {
          owners: [
            {
              firstName: "Avery",
              lastName: "Merchant",
              email: "not-displayed@example.test",
            },
          ],
        },
        firstName: "Session",
        lastName: "Name",
      }),
      "Avery Merchant",
    );
    assert.equal(
      getFullStandardSubmittedByName({
        autosaveData: {},
        firstName: "Session",
        lastName: "Name",
      }),
      "Session Name",
    );
    assert.equal(
      isApplicationDetailFullStandardSignedReviewHandoff({
        sourceType: "individual_packet",
        setupSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Fiserv packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          signatureRequired: true,
          sourceMetadata: {
            createdFrom: "applications_detail",
            mode: "individual_packet",
          },
        },
        signatureRequired: true,
        sessionStatus: "in_progress",
        applicationStatus: "in_progress",
      }),
      true,
    );
    for (const applicationStatus of ["submitted", "in_review"]) {
      assert.equal(
        isApplicationDetailFullStandardSignedReviewHandoff({
          sourceType: "individual_packet",
          setupSnapshot: {
            sourceType: "individual_packet",
            sourceLabel: "Fiserv packet",
            productType: "payment_processing",
            packetPackage: "fiserv",
            signatureRequired: true,
            sourceMetadata: {
              createdFrom: "applications_detail",
              mode: "individual_packet",
            },
          },
          signatureRequired: true,
          sessionStatus: "in_progress",
          applicationStatus,
        }),
        false,
      );
    }
    assert.equal(
      isApplicationDetailFullStandardSignedReviewHandoff({
        sourceType: "individual_packet",
        setupSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Legacy Fiserv packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          signatureRequired: true,
          sourceMetadata: {
            createdFrom: "applications_new",
            mode: "individual_packet",
          },
        },
        signatureRequired: true,
        sessionStatus: "in_progress",
        applicationStatus: "in_progress",
      }),
      false,
    );
    assert.equal(
      isApplicationDetailFullStandardSignedReviewHandoff({
        sourceType: "individual_packet",
        setupSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Unsigned Fiserv packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          signatureRequired: false,
          sourceMetadata: {
            createdFrom: "applications_detail",
            mode: "individual_packet",
          },
        },
        signatureRequired: false,
        sessionStatus: "in_progress",
        applicationStatus: "in_progress",
      }),
      false,
    );
    await db.insert(organizations).values({
      id: organizationId,
      name: "Public Application QA",
      slug: `public-application-qa-${runId}`,
    });
    await db.insert(users).values({
      id: userId,
      name: "Public Application QA",
      email: `public-application-${runId}@example.test`,
    });
    await db.insert(organizationMemberships).values({
      organizationId,
      userId,
      role: "admin",
      status: "active",
    });

    const normalOwnerSave = await createPacket({ signatureRequired: true });
    const normalOwnerEligibility = await db.execute(sql`
      with ${getFullStandardPublicApplicationEligibilityCtes({
        organizationId,
        applicationId: normalOwnerSave.applicationId,
        expectedSigningAuthority: await readSigningWriteAuthority(normalOwnerSave.applicationId),
        completionLinkId: normalOwnerSave.linkId,
        publicSubmissionSessionId: normalOwnerSave.sessionId,
      })}
      select * from eligible
    `);
    assert.equal(normalOwnerEligibility.rows.length, 1);
    await persistFullStandardPublicApplicationOwnerOne({
      session: normalOwnerSave.session,
      autosaveData: changedAutosaveData,
      now: new Date(),
    });
    const normalOwnerState = await getCoupledState(normalOwnerSave);
    assert.equal(
      (normalOwnerState.application?.draftData as { business?: { legalName?: string } })
        .business?.legalName,
      changedAutosaveData.business.legalName,
    );
    assert.equal(
      normalOwnerState.recipient?.firstName,
      changedAutosaveData.owners[0]?.firstName,
    );
    assert.equal(
      normalOwnerState.recipient?.email,
      changedAutosaveData.owners[0]?.email,
    );
    assert.equal(
      normalOwnerState.recipient?.signerTitle,
      changedAutosaveData.owners[0]?.title,
    );
    assert.deepEqual(
      normalOwnerState.session?.autosaveData,
      autosaveData,
    );

    const pointedOwnerSave = await createPacket({ signatureRequired: true });
    const pointedRecipientId = randomUUID();
    await db.insert(applicationRecipients).values({
      id: pointedRecipientId,
      organizationId,
      applicationId: pointedOwnerSave.applicationId,
      firstName: "Pointed",
      lastName: "Recipient",
      email: `pointed-${runId}@example.test`,
      signerTitle: "Original",
      sortOrder: 1,
    });
    await db
      .update(applicationPacketSetups)
      .set({ primarySignerRecipientId: pointedRecipientId })
      .where(eq(applicationPacketSetups.applicationId, pointedOwnerSave.applicationId));
    const originalRecipientBefore = await db
      .select()
      .from(applicationRecipients)
      .where(eq(applicationRecipients.id, pointedOwnerSave.recipientId));
    await persistFullStandardPublicApplicationOwnerOne({
      session: { ...pointedOwnerSave.session, signingWriteAuthority: await readSigningWriteAuthority(pointedOwnerSave.applicationId) },
      autosaveData: changedAutosaveData,
      now: new Date(),
    });
    const [originalRecipientAfter] = await db
      .select()
      .from(applicationRecipients)
      .where(eq(applicationRecipients.id, pointedOwnerSave.recipientId));
    const [pointedRecipientAfter] = await db
      .select()
      .from(applicationRecipients)
      .where(eq(applicationRecipients.id, pointedRecipientId));
    assert.deepEqual(originalRecipientAfter, originalRecipientBefore[0]);
    assert.equal(
      pointedRecipientAfter?.firstName,
      changedAutosaveData.owners[0]?.firstName,
    );
    assert.equal(
      pointedRecipientAfter?.email,
      changedAutosaveData.owners[0]?.email,
    );
    assert.equal(
      pointedRecipientAfter?.signerTitle,
      changedAutosaveData.owners[0]?.title,
    );

    const legacyOwnerSave = await createPacket({
      signatureRequired: true,
      createdFrom: "applications_new",
    });
    const legacyOwnerBefore = await getCoupledState(legacyOwnerSave);
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationOwnerOne({
          session: legacyOwnerSave.session,
          autosaveData: changedAutosaveData,
          now: new Date(),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      legacyOwnerBefore,
      await getCoupledState(legacyOwnerSave),
    );

    const missingPointer = await createPacket({ signatureRequired: true });
    await db
      .update(applicationPacketSetups)
      .set({ primarySignerRecipientId: null })
      .where(eq(applicationPacketSetups.applicationId, missingPointer.applicationId));
    const missingPointerBefore = await getCoupledState(missingPointer);
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationOwnerOne({
          session: missingPointer.session,
          autosaveData: changedAutosaveData,
          now: new Date(),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      missingPointerBefore,
      await getCoupledState(missingPointer),
    );

    const signatureMismatch = await createPacket({ signatureRequired: true });
    await db
      .update(individualPacketCompletionLinks)
      .set({
        setupSnapshot: {
          ...signatureMismatch.setupSnapshot,
          signatureRequired: false,
        },
      })
      .where(eq(individualPacketCompletionLinks.id, signatureMismatch.linkId));
    const signatureMismatchBefore = await getCoupledState(signatureMismatch);
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationCompletion({
          session: signatureMismatch.session,
          autosaveData,
          now: new Date(),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      signatureMismatchBefore,
      await getCoupledState(signatureMismatch),
    );
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationCompletion({
          session: missingPointer.session,
          autosaveData,
          now: new Date(),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      missingPointerBefore,
      await getCoupledState(missingPointer),
    );

    const pointerScope = await createPacket({ signatureRequired: true });
    const outsideRecipient = await createPacket({ signatureRequired: true });
    const pointerScopeBefore = await getCoupledState(pointerScope);
    await assert.rejects(() =>
      db
        .update(applicationPacketSetups)
        .set({ primarySignerRecipientId: outsideRecipient.recipientId })
        .where(eq(applicationPacketSetups.applicationId, pointerScope.applicationId)),
    );
    await assert.rejects(() =>
      db
        .update(applicationPacketSetups)
        .set({ primarySignerRecipientId: randomUUID() })
        .where(eq(applicationPacketSetups.applicationId, pointerScope.applicationId)),
    );
    assertCoupledStateUnchanged(
      pointerScopeBefore,
      await getCoupledState(pointerScope),
    );

    const mismatchedApplication = await createPacket({ signatureRequired: true });
    const mismatchedBefore = await getCoupledState(mismatchedApplication);
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationOwnerOne({
          session: {
            ...mismatchedApplication.session,
            sourceApplicationId: outsideRecipient.applicationId,
          },
          autosaveData: changedAutosaveData,
          now: new Date(),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      mismatchedBefore,
      await getCoupledState(mismatchedApplication),
    );

    const ownerRace = await createPacket({ signatureRequired: true });
    const ownerRaceBefore = await getCoupledState(ownerRace);
    const statusDb = createIndependentDb(verifiedTarget.databaseUrl);
    const ownerDb = createIndependentDb(verifiedTarget.databaseUrl);
    const statusNow = new Date(Date.now() + 30_000);
    const statusTransition = statusDb.batch([
      statusDb.execute(sql`
        select id
        from applications
        where id = ${ownerRace.applicationId}
        for update
      `),
      statusDb.execute(sql`select pg_sleep(0.4)`),
      statusDb
        .update(applications)
        .set({
          status: "submitted",
          statusChangedAt: statusNow,
          updatedAt: statusNow,
        })
        .where(eq(applications.id, ownerRace.applicationId)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const losingOwnerSave = persistFullStandardPublicApplicationOwnerOne({
      database: ownerDb,
      session: ownerRace.session,
      autosaveData: changedAutosaveData,
      now: new Date(Date.now() + 60_000),
    });
    const losingOwnerRejection = assert.rejects(
      () => losingOwnerSave,
      FullStandardPublicApplicationUnavailableError,
    );
    await statusTransition;
    await losingOwnerRejection;
    const ownerRaceAfter = await getCoupledState(ownerRace);
    assert.equal(ownerRaceAfter.application?.status, "submitted");
    assert.deepEqual(
      ownerRaceAfter.application?.draftData,
      ownerRaceBefore.application?.draftData,
    );
    assert.deepEqual(ownerRaceAfter.recipient, ownerRaceBefore.recipient);
    assert.deepEqual(ownerRaceAfter.session, ownerRaceBefore.session);

    const signed = await createPacket({ signatureRequired: true });
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: signed.sessionId,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
      value: protectedDob,
    });
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: signed.sessionId,
      ownerIndex: 0,
      fieldKey: "ssn",
      value: protectedSsn,
    });
    await upsertPublicSubmissionBankAccount({
      organizationId,
      publicSubmissionSessionId: signed.sessionId,
      accountHolderName: "Avery Merchant",
      bankName: "QA Bank",
      accountType: "checking",
      routingNumber: protectedRoutingNumber,
      accountNumber: protectedAccountNumber,
    });
    const signedResult = await persistFullStandardPublicApplicationCompletion({
      session: { ...signed.session, signingWriteAuthority: await readSigningWriteAuthority(signed.applicationId) },
      autosaveData,
      now: new Date(),
    });
    assert.equal(signedResult.signatureRequired, true);
    assert.equal(signedResult.submittedTransitionOccurred, false);
    const [signedApplication] = await db
      .select({ status: applications.status, draftData: applications.draftData })
      .from(applications)
      .where(eq(applications.id, signed.applicationId));
    const [signedSession] = await db
      .select({ status: publicSubmissionSessions.status, submittedAt: publicSubmissionSessions.submittedAt, autosaveData: publicSubmissionSessions.autosaveData })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.id, signed.sessionId));
    const [signedRecipient] = await db
      .select({ firstName: applicationRecipients.firstName, lastName: applicationRecipients.lastName, email: applicationRecipients.email, signerTitle: applicationRecipients.signerTitle })
      .from(applicationRecipients)
      .where(eq(applicationRecipients.id, signed.recipientId));
    assert.equal(signedApplication?.status, "in_progress");
    assert.equal(signedSession?.status, "in_progress");
    assert.equal(signedSession?.submittedAt, null);
    assert.equal(signedRecipient?.signerTitle, autosaveData.owners[0]?.title);
    assert.equal(signedRecipient?.firstName, autosaveData.owners[0]?.firstName);
    assert.equal(signedRecipient?.email, autosaveData.owners[0]?.email);
    assert.equal(JSON.stringify(signedApplication?.draftData).includes(protectedDob), false);
    assert.equal(JSON.stringify(signedApplication?.draftData).includes(protectedSsn), false);
    assert.equal(JSON.stringify(signedSession?.autosaveData).includes(protectedRoutingNumber), false);
    assert.equal(JSON.stringify(signedSession?.autosaveData).includes(protectedAccountNumber), false);
    assert.equal((await db.select().from(publicSubmissionOwnerIdentityRecords).where(eq(publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId, signed.sessionId))).length, 2);
    assert.equal((await db.select().from(publicSubmissionBankAccounts).where(eq(publicSubmissionBankAccounts.publicSubmissionSessionId, signed.sessionId))).length, 1);
    assert.equal((await db.select().from(applicationSigningInputSnapshots).where(eq(applicationSigningInputSnapshots.applicationId, signed.applicationId))).length, 0);
    assert.equal((await db.select().from(applicationSigningCeremonies).where(eq(applicationSigningCeremonies.applicationId, signed.applicationId))).length, 0);
    assert.equal((await db.select().from(applicationFinalArtifactVersions).where(eq(applicationFinalArtifactVersions.applicationId, signed.applicationId))).length, 0);

    const secondSignedSessionId = randomUUID();
    const [signedLink] = await db
      .select({ id: individualPacketCompletionLinks.id })
      .from(individualPacketCompletionLinks)
      .where(eq(individualPacketCompletionLinks.applicationId, signed.applicationId));
    assert.ok(signedLink);
    await db.insert(publicSubmissionSessions).values({
      id: secondSignedSessionId,
      organizationId,
      individualPacketCompletionLinkId: signedLink.id,
      sourceType: "individual_packet",
      status: "in_progress",
      sessionTokenHash: `session-${secondSignedSessionId}`,
      email: `merchant-${secondSignedSessionId}@example.test`,
      firstName: "Avery",
      lastName: "Merchant",
      formSnapshot: {
        packetPackage: "fiserv",
        signatureRequired: true,
        fiservApplicationFieldContractVersion: 3,
        sourceMetadata: {
          createdFrom: "applications_detail",
          mode: "individual_packet",
        },
      },
      autosaveData,
    });
    // the related implementation: historical sibling sessions are now unavailable, including
    // signed handoff. Preserve both sessions and all coupled state.
    const signedAmbiguityBefore = await getCoupledState(signed);
    await Promise.all([
      assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        session: signed.session, autosaveData, now: new Date(Date.now() + 60_000),
      }), FullStandardPublicApplicationUnavailableError),
      assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        session: { ...signed.session, id: secondSignedSessionId },
        autosaveData, now: new Date(Date.now() + 120_000),
      }), FullStandardPublicApplicationUnavailableError),
    ]);
    assertCoupledStateUnchanged(signedAmbiguityBefore, await getCoupledState(signed));
    const signedSessions = await db
      .select({
        id: publicSubmissionSessions.id,
        status: publicSubmissionSessions.status,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.individualPacketCompletionLinkId, signedLink.id));
    assert.equal(signedSessions.length, 2);
    assert.deepEqual(
      signedSessions.map((session) => session.status).sort(),
      ["in_progress", "in_progress"],
    );
    assert.deepEqual(
      signedSessions.map((session) => session.convertedApplicationId),
      [null, null],
    );
    const [signedApplicationAfterHandoff] = await db
      .select({ status: applications.status })
      .from(applications)
      .where(eq(applications.id, signed.applicationId));
    assert.equal(signedApplicationAfterHandoff?.status, "in_progress");
    assert.equal(
      (
        await db
          .select()
          .from(operationalEmailNotifications)
          .where(
            and(
              eq(operationalEmailNotifications.applicationId, signed.applicationId),
              eq(
                operationalEmailNotifications.notificationType,
                "application_submitted",
              ),
            ),
          )
      ).length,
      0,
    );

    for (const signatureRequired of [true, false]) {
      const legacy = await createPacket({
        signatureRequired,
        createdFrom: "applications_new",
      });
      await assert.rejects(
        () =>
          persistFullStandardPublicApplicationCompletion({
            session: legacy.session,
            autosaveData,
            now: new Date(),
          }),
        FullStandardPublicApplicationUnavailableError,
      );
      const [legacySession] = await db
        .select({
          status: publicSubmissionSessions.status,
          convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
        })
        .from(publicSubmissionSessions)
        .where(eq(publicSubmissionSessions.id, legacy.sessionId));
      assert.deepEqual(legacySession, {
        status: "in_progress",
        convertedApplicationId: null,
      });
    }

    const v2Persistence = await createPacket({ signatureRequired: false });
    const v2SetupSnapshot = {
      ...v2Persistence.setupSnapshot,
      fiservApplicationFieldContractVersion: 2 as const,
    };
    const v2AutosaveData = {
      ...autosaveData,
      fiservApplicationFieldContractVersion: 2 as const,
      processing: {
        cardAcceptanceMethod: "online_ecommerce_only",
        saleTransactionMethod: {
          cardPresentSwipedInPerson: "91",
          keyed: "3",
          mailTelephoneOrder: "2",
          internetEcommerce: "4",
        },
        grossMonthlySalesVolume: "540000.00",
        averageTicket: "85.25",
        highestTicketAmount: "500.00",
        currentlyProcessesCreditCards: false,
        currentProcessor: "Must be cleared",
        averageTransactionToDeliveryTimeframe: "0-7 days",
        refundPolicyType: "Refund within 30 days",
      },
    };
    await db
      .update(applications)
      .set({ draftData: { fiservApplicationFieldContractVersion: 2 } })
      .where(eq(applications.id, v2Persistence.applicationId));
    await db
      .update(applicationPricing)
      .set({ pricingData: { pricingContract: "fiserv_v2" } })
      .where(eq(applicationPricing.applicationId, v2Persistence.applicationId));
    await db
      .update(individualPacketCompletionLinks)
      .set({ setupSnapshot: v2SetupSnapshot })
      .where(eq(individualPacketCompletionLinks.id, v2Persistence.linkId));
    await db
      .update(publicSubmissionSessions)
      .set({
        formSnapshot: v2SetupSnapshot,
        autosaveData: v2AutosaveData,
      })
      .where(eq(publicSubmissionSessions.id, v2Persistence.sessionId));
    const v2Before = await getSubmittedReplayState(v2Persistence);
    for (const session of [
      v2Persistence.session,
      { ...v2Persistence.session, applicationDraftData: { fiservApplicationFieldContractVersion: 2 }, autosaveData: v2AutosaveData },
    ]) {
      await assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        session, autosaveData: v2AutosaveData, now: new Date(),
      }), FullStandardPublicApplicationUnavailableError);
      assert.deepEqual(await getSubmittedReplayState(v2Persistence), v2Before);
    }
    // Historical v2 projection still normalizes values without granting writes.
    const v2InputBefore = structuredClone(v2AutosaveData);
    const v2HistoricalProjection = getFiservDraftData(v2AutosaveData);
    assert.deepEqual(v2AutosaveData, v2InputBefore);
    assert.equal(v2HistoricalProjection.fiservApplicationFieldContractVersion, 2);
    assert.equal(
      v2HistoricalProjection.processing?.cardAcceptanceMethod,
      "online_ecommerce_only",
    );
    assert.deepEqual(v2HistoricalProjection.processing?.saleTransactionMethod, {
      cardPresentSwipedInPerson: "0",
      keyed: "0",
      mailTelephoneOrder: "0",
      internetEcommerce: "100",
    });
    assert.equal(
      v2HistoricalProjection.processing?.currentlyProcessesCreditCards,
      false,
    );
    assert.equal(v2HistoricalProjection.processing?.currentProcessor, "");

    const canonicalUnsigned = await createPacket({ signatureRequired: false });
    const canonicalUnsignedBefore = await getCoupledState(canonicalUnsigned);
    await assert.rejects(() => persistFullStandardPublicApplicationCompletion({
      session: canonicalUnsigned.session, autosaveData, now: new Date(),
    }), FullStandardPublicApplicationUnavailableError);
    assertCoupledStateUnchanged(canonicalUnsignedBefore, await getCoupledState(canonicalUnsigned));

    // Actual canonical acceptance/replay is retained in the internal/Online Form
    // loop in test-canonical-submission-integration. The old writer denies v2,
    // including retries with changed answers, without creating an occurrence.
    const unsigned = await createPacket({ signatureRequired: false, fieldContractVersion: 2 });
    const unsignedBefore = await getSubmittedReplayState(unsigned);
    for (const answers of [autosaveData, changedAutosaveData]) {
      await assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        session: unsigned.session,
        autosaveData: { ...answers, fiservApplicationFieldContractVersion: 2 },
        now: new Date(),
      }), FullStandardPublicApplicationUnavailableError);
      assert.deepEqual(await getSubmittedReplayState(unsigned), unsignedBefore);
    }
    assert.equal(unsignedBefore.notifications.length, 0);
    assert.equal(unsignedBefore.signingSnapshots.length, 0);
    assert.equal(unsignedBefore.signingCeremonies.length, 0);
    assert.equal(unsignedBefore.artifacts.length, 0);

    // Seed an already-submitted historical record explicitly. Historical readers
    // remain supported; creating it through the retired writer is not supported.
    const actionReplay = await createPacket({ signatureRequired: false, fieldContractVersion: 2 });
    const actionReplaySubmittedAt = new Date(Date.now() + 75_000);
    const historicalAnswers = { ...autosaveData, fiservApplicationFieldContractVersion: 2 };
    await db.update(applications).set({
      draftData: historicalAnswers, status: "submitted",
      statusChangedAt: actionReplaySubmittedAt, updatedAt: actionReplaySubmittedAt,
    }).where(eq(applications.id, actionReplay.applicationId));
    await db.update(publicSubmissionSessions).set({
      autosaveData: historicalAnswers, status: "submitted",
      convertedApplicationId: actionReplay.applicationId,
      submittedAt: actionReplaySubmittedAt, updatedAt: actionReplaySubmittedAt,
    }).where(eq(publicSubmissionSessions.id, actionReplay.sessionId));
    await createSkippedSubmissionNotification({
      applicationId: actionReplay.applicationId,
      submittedAt: actionReplaySubmittedAt,
    });
    const actionReplayBefore = await getSubmittedReplayState(actionReplay);
    assert.equal(actionReplayBefore.application?.status, "submitted");
    assert.equal(
      actionReplayBefore.application?.externalReference,
      `QA-${actionReplay.applicationId}`,
    );
    assert.equal(
      actionReplayBefore.session?.submittedAt?.toISOString(),
      actionReplaySubmittedAt.toISOString(),
    );
    assert.equal(actionReplayBefore.notifications.length, 1);
    const actionReplayResult = invokeFullStandardSubmissionPreflight({
      slug: actionReplay.slug,
      status: "submitted",
      sourceType: "individual_packet",
      setupSnapshot: actionReplay.setupSnapshot,
      sourceApplicationId: actionReplay.applicationId,
      convertedApplicationId: actionReplay.applicationId,
    });
    assert.equal(actionReplayResult.redirectSlug, actionReplay.slug);
    assert.equal(actionReplayResult.result, null);
    const actionReplayAfter = await getSubmittedReplayState(actionReplay);
    assert.deepEqual(actionReplayAfter, actionReplayBefore);
    assert.equal(actionReplayAfter.notifications.length, 1);
    assert.equal(actionReplayAfter.signingSnapshots.length, 0);
    assert.equal(actionReplayAfter.signingCeremonies.length, 0);
    assert.equal(actionReplayAfter.artifacts.length, 0);
    const submittedUnsignedLookup =
      await getSubmittedPacketSessionForApplication({
        organizationId,
        individualPacketCompletionLinkId: actionReplay.linkId,
        applicationId: actionReplay.applicationId,
      });
    const submittedUnsignedSelection = resolvePublicPacketCompletionSession({
      sourceType: "individual_packet",
      setupSnapshot: actionReplay.setupSnapshot,
      currentSession: null,
      submittedSession: submittedUnsignedLookup,
    });
    assert.equal(submittedUnsignedSelection.unavailable, false);
    const submittedUnsignedEffectiveSession =
      submittedUnsignedSelection.effectiveSession as typeof submittedUnsignedLookup;
    assert.equal(
      submittedUnsignedEffectiveSession?.id,
      actionReplay.sessionId,
    );
    assert.equal(
      submittedUnsignedEffectiveSession?.submittedAt?.toISOString(),
      actionReplaySubmittedAt.toISOString(),
    );
    assert.equal(
      actionReplayAfter.application?.externalReference,
      `QA-${actionReplay.applicationId}`,
    );
    assert.equal(
      getFullStandardSubmittedByName({
        autosaveData: submittedUnsignedEffectiveSession?.autosaveData,
        firstName: submittedUnsignedEffectiveSession?.firstName ?? null,
        lastName: submittedUnsignedEffectiveSession?.lastName ?? null,
      }),
      `${autosaveData.owners[0]?.firstName} ${autosaveData.owners[0]?.lastName}`,
    );

    const submittedSignedReplay = await createPacket({ signatureRequired: true });
    const submittedSignedAt = new Date(Date.now() + 80_000);
    await db
      .update(publicSubmissionSessions)
      .set({
        status: "submitted",
        submittedAt: submittedSignedAt,
      })
      .where(eq(publicSubmissionSessions.id, submittedSignedReplay.sessionId));
    const submittedSignedBefore =
      await getSubmittedReplayState(submittedSignedReplay);
    const submittedSignedResult = invokeFullStandardSubmissionPreflight({
      slug: submittedSignedReplay.slug,
      status: "submitted",
      sourceType: "individual_packet",
      setupSnapshot: submittedSignedReplay.setupSnapshot,
      sourceApplicationId: submittedSignedReplay.applicationId,
      convertedApplicationId: null,
    });
    assert.equal(submittedSignedResult.redirectSlug, null);
    assert.deepEqual(submittedSignedResult.result, {
      handled: true,
      state: { formError: "unavailable" },
    });
    assert.deepEqual(
      await getSubmittedReplayState(submittedSignedReplay),
      submittedSignedBefore,
    );

    const submittedSignedLookup =
      await getSubmittedPacketSessionForApplication({
        organizationId,
        individualPacketCompletionLinkId: submittedSignedReplay.linkId,
        applicationId: submittedSignedReplay.applicationId,
      });
    const submittedSignedSelection = resolvePublicPacketCompletionSession({
      sourceType: "individual_packet",
      setupSnapshot: submittedSignedReplay.setupSnapshot,
      currentSession: null,
      submittedSession: submittedSignedLookup,
    });
    assert.deepEqual(submittedSignedSelection, {
      unavailable: true,
      effectiveSession: null,
    });
    assert.deepEqual(
      resolvePublicPacketCompletionSession({
        sourceType: "individual_packet",
        setupSnapshot: submittedSignedReplay.setupSnapshot,
        currentSession: {
          id: submittedSignedReplay.sessionId,
          status: "submitted",
        },
        submittedSession: null,
      }),
      { unavailable: true, effectiveSession: null },
    );

    const signedSiblingReplay = await createPacket({
      signatureRequired: true,
    });
    const signedSubmittedSibling = await createPacketSession({
      packet: signedSiblingReplay,
      status: "submitted",
      submittedAt: new Date(Date.now() + 82_000),
    });
    const signedSiblingLookup = await getSubmittedPacketSessionForApplication({
      organizationId,
      individualPacketCompletionLinkId: signedSiblingReplay.linkId,
      applicationId: signedSiblingReplay.applicationId,
      excludeSessionId: signedSiblingReplay.sessionId,
    });
    assert.equal(signedSiblingLookup?.id, signedSubmittedSibling.sessionId);
    assert.deepEqual(
      resolvePublicPacketCompletionSession({
        sourceType: "individual_packet",
        setupSnapshot: signedSiblingReplay.setupSnapshot,
        currentSession: {
          id: signedSiblingReplay.sessionId,
          status: "in_progress",
        },
        submittedSession: signedSiblingLookup,
      }),
      { unavailable: true, effectiveSession: null },
    );

    const submittedLegacyReplay = await createPacket({
      signatureRequired: true,
      createdFrom: "applications_new",
    });
    await db
      .update(publicSubmissionSessions)
      .set({
        status: "submitted",
        submittedAt: new Date(Date.now() + 85_000),
      })
      .where(eq(publicSubmissionSessions.id, submittedLegacyReplay.sessionId));
    const submittedLegacyBefore =
      await getSubmittedReplayState(submittedLegacyReplay);
    const submittedLegacyResult = invokeFullStandardSubmissionPreflight({
      slug: submittedLegacyReplay.slug,
      status: "submitted",
      sourceType: "individual_packet",
      setupSnapshot: submittedLegacyReplay.setupSnapshot,
      sourceApplicationId: submittedLegacyReplay.applicationId,
      convertedApplicationId: null,
    });
    assert.equal(submittedLegacyResult.redirectSlug, null);
    assert.deepEqual(submittedLegacyResult.result, {
      handled: false,
      signatureRequired: null,
    });
    assert.deepEqual(
      await getSubmittedReplayState(submittedLegacyReplay),
      submittedLegacyBefore,
    );

    const submittedLegacyLookup =
      await getSubmittedPacketSessionForApplication({
        organizationId,
        individualPacketCompletionLinkId: submittedLegacyReplay.linkId,
        applicationId: submittedLegacyReplay.applicationId,
      });
    const submittedLegacyNoCookieSelection =
      resolvePublicPacketCompletionSession({
        sourceType: "individual_packet",
        setupSnapshot: submittedLegacyReplay.setupSnapshot,
        currentSession: null,
        submittedSession: submittedLegacyLookup,
      });
    assert.equal(submittedLegacyNoCookieSelection.unavailable, false);
    assert.equal(
      (
        submittedLegacyNoCookieSelection.effectiveSession as typeof submittedLegacyLookup
      )?.id,
      submittedLegacyReplay.sessionId,
    );
    const submittedLegacyCurrentSelection =
      resolvePublicPacketCompletionSession({
        sourceType: "individual_packet",
        setupSnapshot: submittedLegacyReplay.setupSnapshot,
        currentSession: {
          id: submittedLegacyReplay.sessionId,
          status: "submitted",
        },
        submittedSession: null,
    });
    assert.equal(submittedLegacyCurrentSelection.unavailable, false);
    assert.equal(
      (
        submittedLegacyCurrentSelection.effectiveSession as {
          id: string;
          status: string;
        } | null
      )?.id,
      submittedLegacyReplay.sessionId,
    );

    const legacySiblingReplay = await createPacket({
      signatureRequired: true,
      createdFrom: "applications_new",
    });
    const legacySubmittedSibling = await createPacketSession({
      packet: legacySiblingReplay,
      status: "submitted",
      submittedAt: new Date(Date.now() + 87_000),
    });
    const legacySiblingLookup = await getSubmittedPacketSessionForApplication({
      organizationId,
      individualPacketCompletionLinkId: legacySiblingReplay.linkId,
      applicationId: legacySiblingReplay.applicationId,
      excludeSessionId: legacySiblingReplay.sessionId,
    });
    const legacySiblingSelection = resolvePublicPacketCompletionSession({
      sourceType: "individual_packet",
      setupSnapshot: legacySiblingReplay.setupSnapshot,
      currentSession: {
        id: legacySiblingReplay.sessionId,
        status: "in_progress",
      },
      submittedSession: legacySiblingLookup,
    });
    assert.equal(legacySiblingSelection.unavailable, false);
    assert.equal(
      legacySiblingSelection.effectiveSession?.id,
      legacySubmittedSibling.sessionId,
    );

    const unsignedSiblingReplay = await createPacket({
      signatureRequired: false,
    });
    const unsignedSubmittedSibling = await createPacketSession({
      packet: unsignedSiblingReplay,
      status: "submitted",
      submittedAt: new Date(Date.now() + 88_000),
    });
    const unsignedSiblingLookup = await getSubmittedPacketSessionForApplication({
      organizationId,
      individualPacketCompletionLinkId: unsignedSiblingReplay.linkId,
      applicationId: unsignedSiblingReplay.applicationId,
      excludeSessionId: unsignedSiblingReplay.sessionId,
    });
    const unsignedSiblingSelection = resolvePublicPacketCompletionSession({
      sourceType: "individual_packet",
      setupSnapshot: unsignedSiblingReplay.setupSnapshot,
      currentSession: {
        id: unsignedSiblingReplay.sessionId,
        status: "in_progress",
      },
      submittedSession: unsignedSiblingLookup,
    });
    assert.equal(unsignedSiblingSelection.unavailable, false);
    assert.equal(
      unsignedSiblingSelection.effectiveSession?.id,
      unsignedSubmittedSibling.sessionId,
    );

    const concurrent = await createPacket({ signatureRequired: false, fieldContractVersion: 2 });
    // Keep independent competing legacy requests as denial/no-mutation proof.
    // Accepted winner/loser payload, time and one-notification invariants run on
    // canonical v3 in test-canonical-submission-integration's seven pinned-actor
    // lock races and the submitted-session action suite's same-session race.
    const concurrentBefore = await getSubmittedReplayState(concurrent);
    const firstDb = createIndependentDb(verifiedTarget.databaseUrl);
    const secondDb = createIndependentDb(verifiedTarget.databaseUrl);
    await Promise.all([
      assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        database: firstDb, session: concurrent.session,
        autosaveData: { ...autosaveData, fiservApplicationFieldContractVersion: 2 },
        now: new Date(Date.now() + 90_000),
      }), FullStandardPublicApplicationUnavailableError),
      assert.rejects(() => persistFullStandardPublicApplicationCompletion({
        database: secondDb, session: concurrent.session,
        autosaveData: { ...changedAutosaveData, fiservApplicationFieldContractVersion: 2 },
        now: new Date(Date.now() + 120_000),
      }), FullStandardPublicApplicationUnavailableError),
    ]);
    const concurrentAfter = await getSubmittedReplayState(concurrent);
    assert.deepEqual(concurrentAfter, concurrentBefore);
    assert.equal(concurrentAfter.session?.status, "in_progress");
    assert.equal(concurrentAfter.session?.submittedAt, null);
    assert.equal(concurrentAfter.notifications.length, 0);

    const preSubmitted = await createPacket({ signatureRequired: false });
    const preSubmittedAt = new Date(Date.now() + 180_000);
    await db
      .update(applications)
      .set({
        draftData: autosaveData,
        status: "submitted",
        statusChangedAt: preSubmittedAt,
        updatedAt: preSubmittedAt,
      })
      .where(eq(applications.id, preSubmitted.applicationId));
    const preSubmittedBefore = await getCoupledState(preSubmitted);
    await assert.rejects(
      () =>
        persistFullStandardPublicApplicationCompletion({
          session: preSubmitted.session,
          autosaveData: changedAutosaveData,
          now: new Date(Date.now() + 240_000),
        }),
      FullStandardPublicApplicationUnavailableError,
    );
    assertCoupledStateUnchanged(
      preSubmittedBefore,
      await getCoupledState(preSubmitted),
    );

    console.log("Full Standard canonical signed writes, historical readers, protected-data, and retired retry/concurrent-denial checks passed.");
  } finally {
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, userId));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
