import { readSigningWriteAuthority } from "./read-signing-write-authority";
import { addPinnedSessionBatch } from "./pinned-session-batch";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  Pool,
  type PoolClient,
} from "@neondatabase/serverless";
import { config } from "dotenv";
import {
  and,
  eq,
  or,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import {
  applicationPacketSetups,
  applicationPricing,
  applications,
  documentRequestRows,
  documentUploadAttempts,
  individualPacketCompletionLinks,
  onlineApplicationForms,
  organizationMemberships,
  organizations,
  publicSubmissionBankAccounts,
  publicSubmissionDocuments,
  publicSubmissionOwnerIdentityRecords,
  publicSubmissionSessions,
  users,
  type DocumentRequestRow,
  type IndividualPacketSetupSnapshot,
} from "@/db/schema";
import {
  upsertPublicSubmissionBankAccount,
  upsertWritableFullStandardPublicSubmissionBankAccount,
} from "@/modules/online-forms/bank-account-records";
import {
  getFullStandardPublicApplicationEligibilityTarget,
  isApplicationDetailFullStandard,
  type FullStandardPublicApplicationEligibilityTarget,
  type FullStandardPublicApplicationWriteDb,
} from "@/modules/online-forms/full-standard-public-application-eligibility";
import { mutateWritableFullStandardPublicSession } from "@/modules/online-forms/full-standard-public-session-write";
import {
  upsertPublicSubmissionOwnerIdentityField,
  upsertWritableFullStandardPublicSubmissionOwnerIdentityField,
} from "@/modules/online-forms/owner-identity-records";
import {
  handlePublicSubmissionDocumentUpload,
  persistWritableFullStandardPublicSubmissionDocument,
} from "@/modules/online-forms/public-document-upload";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local" });

type WriterKind =
  | "reconciliation"
  | "email_touch"
  | "business"
  | "processing"
  | "protected_identity"
  | "bank"
  | "document";

type Cohort = "exact" | "applications_new" | "reusable" | "non_fiserv";

type Fixture = {
  publicContextKey: string;
  applicationId: string;
  completionLinkId: string | null;
  losingSessionId: string;
  siblingSessionId: string | null;
  target: FullStandardPublicApplicationEligibilityTarget | null;
  setupSnapshot: Record<string, unknown> | null;
  requestRow: DocumentRequestRow;
  session: {
    id: string;
    organizationId: string;
    sourceType: string;
    status: "in_progress";
    email: string;
    firstName: string;
    lastName: string;
    formSnapshot: Record<string, unknown>;
    autosaveData: Record<string, unknown>;
    individualPacketCompletionLinkId: string | null;
    convertedApplicationId: string | null;
    sourceApplicationId: string | null;
    submittedAt: null;
    setupSnapshot: Record<string, unknown> | null;
    sourceAssignedAgentUserId: string;
    sourceCreatedByUserId: string;
    applicationDraftData: Record<string, unknown>;
    applicationArchivedAt: null;
    acceptedSubmission: null;
    applicationStatus: string;
    signatureAcquired: boolean;
    signatureAccepted: boolean;
    signingWriteAuthority: string;
  };
};

type TestSession = {
  pool: Pool;
  client: PoolClient;
  database: FullStandardPublicApplicationWriteDb;
  applicationName: string;
  transactionOpen: boolean;
};

const runId = randomUUID().slice(0, 8);
const organizationId = randomUUID();
const userId = randomUUID();
const writerKinds: WriterKind[] = [
  "reconciliation",
  "email_touch",
  "business",
  "processing",
  "protected_identity",
  "bank",
  "document",
];

function exactSetupSnapshot(
  createdFrom: "applications_new" | "applications_detail" =
    "applications_detail",
  packetPackage = "fiserv",
): IndividualPacketSetupSnapshot {
  const fieldContractVersion =
    packetPackage === "fiserv"
      ? createdFrom === "applications_detail"
        ? 3
        : 2
      : undefined;

  return {
    sourceType: "individual_packet",
    sourceLabel: "Full Standard QA packet",
    productType: "payment_processing",
    packetPackage,
    processorTarget: packetPackage === "fiserv" ? "fiserv" : null,
    signatureRequired: false,
    ...(fieldContractVersion
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
    sourceMetadata: {
      createdFrom,
      mode: "individual_packet",
    },
  };
}

async function createFixture(cohort: Cohort, includeSibling = false): Promise<Fixture> {
  const db = getDb();
  const applicationId = randomUUID();
  const losingSessionId = randomUUID();
  const siblingSessionId = cohort === "exact" && includeSibling ? randomUUID() : null;
  const completionLinkId = cohort === "reusable" ? null : randomUUID();
  const packetPackage = cohort === "non_fiserv" ? "pre_application" : "fiserv";
  const setupSnapshot =
    cohort === "reusable"
      ? null
      : exactSetupSnapshot(
          cohort === "applications_new"
            ? "applications_new"
            : "applications_detail",
          packetPackage,
        );
  const onlineFormId = cohort === "reusable" ? randomUUID() : null;
  const fieldContractVersion =
    packetPackage === "fiserv" ? (cohort === "exact" ? 3 : 2) : null;
  const pricingContract = fieldContractVersion === 3 ? "fiserv_v3" : "fiserv_v2";
  const autosaveData = {
    baseline: cohort,
    ...(fieldContractVersion
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
  };
  const formSnapshot = {
    sourceType:
      cohort === "reusable" ? "evergreen_online_form" : "individual_packet",
    packetPackage,
    ...(fieldContractVersion
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
  };

  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    processorTarget: packetPackage === "fiserv" ? "fiserv" : null,
    status: "in_progress",
    statusChangedAt: new Date(),
    draftData: autosaveData,
  });
  if (fieldContractVersion) {
    await db.insert(applicationPricing).values({
      organizationId,
      applicationId,
      pricingMode: "custom",
      pricingData: { pricingContract },
    });
  }
  await db.insert(applicationPacketSetups).values({
    organizationId,
    applicationId,
    packetPackage,
    assignedAgentUserId: userId,
    signatureRequired: false,
  });

  if (onlineFormId) {
    await db.insert(onlineApplicationForms).values({
      id: onlineFormId,
      organizationId,
      createdByUserId: userId,
      assignedAgentUserId: userId,
      name: `Reusable guard QA ${runId}`,
      slug: `write-guard-${runId}-${onlineFormId.slice(0, 8)}`,
      packetPackage,
      processorTarget: "fiserv",
      status: "published",
      publishedAt: new Date(),
      pricingData: { pricingContract: "fiserv_v2" },
    });
  }

  if (completionLinkId && setupSnapshot) {
    await db.insert(individualPacketCompletionLinks).values({
      id: completionLinkId,
      organizationId,
      createdByUserId: userId,
      assignedAgentUserId: userId,
      applicationId,
      tokenHash: `write-guard-link-${randomUUID()}`,
      status: "active",
      tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      setupSnapshot,
    });
  }

  await db.insert(publicSubmissionSessions).values({
    id: losingSessionId,
    organizationId,
    onlineApplicationFormId: onlineFormId,
    individualPacketCompletionLinkId: completionLinkId,
    sourceType:
      cohort === "reusable" ? "evergreen_online_form" : "individual_packet",
    status: "in_progress",
    sessionTokenHash: `write-guard-session-${randomUUID()}`,
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    email: `losing-${runId}@example.test`,
    firstName: "Synthetic",
    lastName: "Merchant",
    formSnapshot,
    autosaveData,
    convertedApplicationId: cohort === "reusable" ? applicationId : null,
  });

  if (siblingSessionId && completionLinkId) {
    await db.insert(publicSubmissionSessions).values({
      id: siblingSessionId,
      organizationId,
      individualPacketCompletionLinkId: completionLinkId,
      sourceType: "individual_packet",
      status: "in_progress",
      sessionTokenHash: `write-guard-sibling-${randomUUID()}`,
      tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      email: `sibling-${runId}@example.test`,
      formSnapshot,
      autosaveData: {
        sibling: true,
        fiservApplicationFieldContractVersion: fieldContractVersion,
      },
    });
  }

  const [requestRow] = await db
    .insert(documentRequestRows)
    .values({
      organizationId,
      scopeType: "public_submission_session",
      scopeId: losingSessionId,
      publicSubmissionSessionId: losingSessionId,
      requestKey: "bank_statement",
      label: "Bank statement",
      requirementLevel: "required",
      source: "package_default",
      sourcePackageDocumentKey: "bank_statement",
      status: "active",
    })
    .returning();
  assert.ok(requestRow);

  const session = {
    id: losingSessionId,
    organizationId,
    sourceType:
      cohort === "reusable" ? "evergreen_online_form" : "individual_packet",
    status: "in_progress" as const,
    email: `losing-${runId}@example.test`,
    firstName: "Synthetic",
    lastName: "Merchant",
    formSnapshot,
    autosaveData,
    individualPacketCompletionLinkId: completionLinkId,
    convertedApplicationId: cohort === "reusable" ? applicationId : null,
    sourceApplicationId: cohort === "reusable" ? null : applicationId,
    submittedAt: null,
    setupSnapshot,
    sourceAssignedAgentUserId: userId,
    sourceCreatedByUserId: userId,
    applicationDraftData: autosaveData,
    signingWriteAuthority: await readSigningWriteAuthority(applicationId),
    applicationArchivedAt: null,
    acceptedSubmission: null, applicationStatus: "in_progress", signatureAcquired: false, signatureAccepted: false,
  };

  return {
    applicationId,
    publicContextKey: onlineFormId
      ? `write-guard-${runId}-${onlineFormId.slice(0, 8)}`
      : `packet/qa-${completionLinkId}`,
    completionLinkId,
    losingSessionId,
    siblingSessionId,
    target: getFullStandardPublicApplicationEligibilityTarget(session),
    setupSnapshot,
    requestRow,
    session,
  };
}

async function createTestSession(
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
    database: drizzle(client, { schema }) as unknown as FullStandardPublicApplicationWriteDb,
    applicationName,
    transactionOpen: false,
  };
  addPinnedSessionBatch(session.database, client, () => session.transactionOpen);
  return session;
}

async function closeTestSession(session: TestSession) {
  if (session.transactionOpen) {
    await session.client.query("rollback");
  }
  session.client.release();
  await session.pool.end();
}

async function waitForLockBarrier(
  monitorClient: PoolClient,
  applicationName: string,
) {
  const timeoutAt = Date.now() + 10_000;

  while (Date.now() < timeoutAt) {
    const result = await monitorClient.query<{
      waitEventType: string | null;
    }>(
      `select wait_event_type as "waitEventType"
         from pg_stat_activity
        where application_name = $1`,
      [applicationName],
    );

    if (result.rows.some((row) => row.waitEventType === "Lock")) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(`Writer ${applicationName} did not reach the database lock barrier.`);
}

function createDocumentRequest() {
  const formData = new FormData();
  formData.set("requirementKey", "bank_statement");
  formData.set("documentType", "bank_statement");
  formData.set(
    "file",
    new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "statement.pdf", {
      type: "application/pdf",
    }),
  );

  return new Request("http://localhost/api/public-document-upload", {
    method: "POST",
    body: formData,
  });
}

async function runWriter({
  kind,
  fixture,
  database,
}: {
  kind: WriterKind;
  fixture: Fixture;
  database: FullStandardPublicApplicationWriteDb;
}) {
  assert.ok(fixture.target);

  if (kind === "reconciliation") {
    return {
      result: await mutateWritableFullStandardPublicSession({
        database,
        target: fixture.target,
        mutation: {
          // @ts-expect-error Exercise a retired/forged mutation kind; must deny without I/O.
          kind: "reconcile",
          autosaveData: {
            fiservApplicationFieldContractVersion: 3,
            reconciled: true,
          },
        },
      }),
      uploadedKeys: [] as string[],
      deletedKeys: [] as string[],
    };
  }

  if (kind === "email_touch") {
    return {
      result: await mutateWritableFullStandardPublicSession({
        database,
        target: fixture.target,
        mutation: {
          kind: "email_touch",
          email: `delayed-${runId}@example.test`,
        },
      }),
      uploadedKeys: [] as string[],
      deletedKeys: [] as string[],
    };
  }

  if (kind === "business" || kind === "processing") {
    return {
      result: await mutateWritableFullStandardPublicSession({
        database,
        target: fixture.target,
        mutation: {
          kind: "progress_save",
          autosaveData: {
            fiservApplicationFieldContractVersion: 3,
            [kind]: kind === "business" ? { legalName: `saved-${runId}` } : { averageTicket: "10" },
          },
        },
      }),
      uploadedKeys: [] as string[],
      deletedKeys: [] as string[],
    };
  }

  if (kind === "protected_identity") {
    return {
      result:
        await upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
          database,
          target: fixture.target,
          organizationId,
          publicSubmissionSessionId: fixture.losingSessionId,
          ownerIndex: 0,
          fieldKey: "ssn",
          value: "987654321",
        }),
      uploadedKeys: [] as string[],
      deletedKeys: [] as string[],
    };
  }

  if (kind === "bank") {
    return {
      result: await upsertWritableFullStandardPublicSubmissionBankAccount({
        database,
        target: fixture.target,
        organizationId,
        publicSubmissionSessionId: fixture.losingSessionId,
        accountHolderName: "Synthetic Merchant",
        bankName: "Replacement QA Bank",
        accountType: "checking",
        routingNumber: "021000021",
        accountNumber: "9876543210",
      }),
      uploadedKeys: [] as string[],
      deletedKeys: [] as string[],
    };
  }

  const uploadedKeys: string[] = [];
  const deletedKeys: string[] = [];
  const attemptId = randomUUID();
  const storageKey = `public-submissions/${fixture.losingSessionId}/documents/bank_statement/${randomUUID()}`;
  const response = await handlePublicSubmissionDocumentUpload({
    request: createDocumentRequest(),
    contextKey: fixture.publicContextKey,
    dependencies: {
      getSession: async () => fixture.session as unknown as NonNullable<Awaited<ReturnType<typeof import("@/modules/online-forms/queries").getActivePublicSubmissionSessionForSlug>>>,
      getRequestedDocument: async () => fixture.requestRow,
      uploadDocument: async () => {
        uploadedKeys.push(storageKey);
        return { storageKey, storageVersion: `qa-${runId}`, attemptId, supportingRowId: null };
      },
      deleteDocument: async (input) => {
        assert.equal(input.attemptId, attemptId);
        assert.deepEqual(input.owner, {
          organizationId,
          applicationId: fixture.session.convertedApplicationId ?? fixture.session.sourceApplicationId,
          actorKey: `public_session:${fixture.session.id}`,
        });
        deletedKeys.push(storageKey);
      },
      persistGuardedDocument: (input) =>
        persistWritableFullStandardPublicSubmissionDocument({
          ...input,
          database,
        }),
    },
  });

  return {
    result:
      response.status === 201
        ? ({ ok: true } as const)
        : ({ ok: false, reason: "unavailable" } as const),
    responseStatus: response.status,
    uploadedKeys,
    deletedKeys,
  };
}

async function readProtectedState(fixture: Fixture) {
  const db = getDb();
  const [identityRows, bankRows, documentRows] = await Promise.all([
    db
      .select()
      .from(publicSubmissionOwnerIdentityRecords)
      .where(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          fixture.losingSessionId,
        ),
      ),
    db
      .select()
      .from(publicSubmissionBankAccounts)
      .where(
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          fixture.losingSessionId,
        ),
      ),
    db
      .select()
      .from(publicSubmissionDocuments)
      .where(
        eq(
          publicSubmissionDocuments.publicSubmissionSessionId,
          fixture.losingSessionId,
        ),
      ),
  ]);

  return { identityRows, bankRows, documentRows };
}

async function readApplicationAndSessions(fixture: Fixture) {
  const db = getDb();
  const [application] = await db
    .select({
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      draftData: applications.draftData,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .where(eq(applications.id, fixture.applicationId));
  const sessions = await db
    .select({
      id: publicSubmissionSessions.id,
      status: publicSubmissionSessions.status,
      email: publicSubmissionSessions.email,
      autosaveData: publicSubmissionSessions.autosaveData,
      submittedAt: publicSubmissionSessions.submittedAt,
      lastSeenAt: publicSubmissionSessions.lastSeenAt,
      updatedAt: publicSubmissionSessions.updatedAt,
    })
    .from(publicSubmissionSessions)
    .where(
      and(
        eq(publicSubmissionSessions.organizationId, organizationId),
        eq(
          publicSubmissionSessions.individualPacketCompletionLinkId,
          fixture.completionLinkId!,
        ),
      ),
    );
  assert.ok(application);

  return { application, sessions };
}

// Read exact fixture rows, including reusable sessions with no completion-link ID.
// Denial must preserve the entire row, not merely its status or answer projection.
async function readRetiredFixtureState(fixture: Fixture) {
  const db = getDb();
  const [application, session, links, pricing, requests, uploadAttempts, protectedState] =
    await Promise.all([
      db.select().from(applications).where(eq(applications.id, fixture.applicationId)),
      db.select().from(publicSubmissionSessions).where(eq(publicSubmissionSessions.id, fixture.losingSessionId)),
      db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, fixture.applicationId)).orderBy(individualPacketCompletionLinks.id),
      db.select().from(applicationPricing).where(eq(applicationPricing.applicationId, fixture.applicationId)).orderBy(applicationPricing.id),
      db.select().from(documentRequestRows).where(or(eq(documentRequestRows.applicationId, fixture.applicationId), eq(documentRequestRows.publicSubmissionSessionId, fixture.losingSessionId))).orderBy(documentRequestRows.id),
      db.select().from(documentUploadAttempts).where(or(eq(documentUploadAttempts.applicationId, fixture.applicationId), eq(documentUploadAttempts.publicSubmissionSessionId, fixture.losingSessionId))).orderBy(documentUploadAttempts.id),
      readProtectedState(fixture),
    ]);
  return { application, session, links, pricing, requests, uploadAttempts, protectedState };
}

async function seedProtectedBaseline(kind: WriterKind, fixture: Fixture) {
  if (kind === "protected_identity") {
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: fixture.losingSessionId,
      ownerIndex: 0,
      fieldKey: "ssn",
      value: "123456789",
    });
  }

  if (kind === "bank") {
    await upsertPublicSubmissionBankAccount({
      organizationId,
      publicSubmissionSessionId: fixture.losingSessionId,
      accountHolderName: "Synthetic Merchant",
      bankName: "Original QA Bank",
      accountType: "checking",
      routingNumber: "011000015",
      accountNumber: "1234567890",
    });
  }
}

async function runLosingRace({
  databaseUrl,
  kind,
  winner,
}: {
  databaseUrl: string;
  kind: WriterKind;
  winner: "same_session" | "sibling_session";
}) {
  const fixture = await createFixture("exact", winner === "sibling_session");
  assert.ok(fixture.target);
  if (winner === "sibling_session") assert.ok(fixture.siblingSessionId);
  await seedProtectedBaseline(kind, fixture);
  const baselineProtected = await readProtectedState(fixture);
  const baselineState = await readApplicationAndSessions(fixture);
  const losingBaseline = baselineState.sessions.find(
    (session) => session.id === fixture.losingSessionId,
  );
  assert.ok(losingBaseline);

  const winnerSession = await createTestSession(
    databaseUrl,
    `write-guard-winner-${runId}-${kind}-${winner}`,
  );
  const losingSession = await createTestSession(
    databaseUrl,
    `write-guard-loser-${runId}-${kind}-${winner}`,
  );
  const monitorPool = new Pool({ connectionString: databaseUrl, max: 1 });
  const monitorClient = await monitorPool.connect();
  const winnerAt = new Date();
  const winnerSessionId =
    winner === "same_session"
      ? fixture.losingSessionId
      : fixture.siblingSessionId;

  try {
    await winnerSession.client.query("begin");
    winnerSession.transactionOpen = true;
    await winnerSession.client.query(
      `update applications
          set status = 'submitted', status_changed_at = $2, updated_at = $2
        where id = $1`,
      [fixture.applicationId, winnerAt],
    );
    await winnerSession.client.query(
      `update public_submission_sessions
          set status = 'submitted', submitted_at = $2,
              last_seen_at = $2, updated_at = $2
        where id = $1`,
      [winnerSessionId, winnerAt],
    );

    const losingWrite = runWriter({
      kind,
      fixture,
      database: losingSession.database,
    });
    if (kind !== "reconciliation") await waitForLockBarrier(monitorClient, losingSession.applicationName);
    await winnerSession.client.query("commit");
    winnerSession.transactionOpen = false;
    const writeResult = await losingWrite;

    assert.equal(writeResult.result.ok, false);
    const finalState = await readApplicationAndSessions(fixture);
    const finalProtected = await readProtectedState(fixture);
    const finalLosing = finalState.sessions.find(
      (session) => session.id === fixture.losingSessionId,
    );
    const finalWinner = finalState.sessions.find(
      (session) => session.id === winnerSessionId,
    );
    assert.ok(finalLosing);
    assert.ok(finalWinner);
    assert.equal(finalState.application.status, "submitted");
    assert.equal(finalState.application.updatedAt.getTime(), winnerAt.getTime());
    assert.deepEqual(finalState.application.draftData, baselineState.application.draftData);
    assert.equal(finalWinner.status, "submitted");
    assert.equal(finalWinner.submittedAt?.getTime(), winnerAt.getTime());
    assert.deepEqual(finalProtected, baselineProtected);

    if (winner === "same_session") {
      assert.equal(finalLosing.updatedAt.getTime(), winnerAt.getTime());
      assert.equal(finalLosing.email, losingBaseline.email);
      assert.deepEqual(finalLosing.autosaveData, losingBaseline.autosaveData);
    } else {
      assert.deepEqual(finalLosing, losingBaseline);
    }

    if (kind === "document") {
      assert.equal(writeResult.responseStatus, 409);
      assert.equal(writeResult.uploadedKeys.length, 1);
      assert.deepEqual(writeResult.deletedKeys, writeResult.uploadedKeys);
    }
  } finally {
    monitorClient.release();
    await monitorPool.end();
    await closeTestSession(winnerSession);
    await closeTestSession(losingSession);
  }
}

async function runPositiveControl(kind: WriterKind) {
  const fixture = await createFixture("exact");
  assert.ok(fixture.target);
  const before = await readApplicationAndSessions(fixture);
  const result = await runWriter({ kind, fixture, database: getDb() });
  assert.equal(result.result.ok, kind !== "reconciliation");
  const after = await readApplicationAndSessions(fixture);
  const protectedState = await readProtectedState(fixture);
  const afterSession = after.sessions.find(
    (session) => session.id === fixture.losingSessionId,
  );
  assert.ok(afterSession);

  if (kind === "reconciliation") {
    assert.deepEqual(after, before, "v3 reconciliation is rejected without mutation");
  } else if (kind === "email_touch") {
    assert.equal(afterSession.email, `delayed-${runId}@example.test`);
  } else if (kind === "business" || kind === "processing") {
    assert.deepEqual(afterSession.autosaveData, before.sessions[0].autosaveData);
    assert.notDeepEqual(after.application.draftData, before.application.draftData);
  } else if (kind === "protected_identity") {
    assert.equal(protectedState.identityRows.length, 1);
  } else if (kind === "bank") {
    assert.equal(protectedState.bankRows.length, 1);
  } else {
    assert.equal(protectedState.documentRows.length, 1);
    assert.equal(result.responseStatus, 201);
    assert.equal(result.uploadedKeys.length, 1);
    assert.equal(result.deletedKeys.length, 0);
    assert.ok(after.application.updatedAt > before.application.updatedAt);
  }
}

async function runNegativeCohortControl(cohort: Exclude<Cohort, "exact">) {
  const fixture = await createFixture(cohort);
  assert.equal(
    isApplicationDetailFullStandard({
      sourceType: fixture.session.sourceType,
      setupSnapshot: fixture.setupSnapshot,
    }),
    false,
  );
  assert.equal(fixture.target, null);

  const before = await readRetiredFixtureState(fixture);

  const uploadedKeys: string[] = [];
  const deletedKeys: string[] = [];
  const attemptId = randomUUID();
  const storageKey = `legacy/${cohort}/${randomUUID()}`;
  const response = await handlePublicSubmissionDocumentUpload({
    request: createDocumentRequest(),
    contextKey: fixture.publicContextKey,
    dependencies: {
      getSession: async () => fixture.session as unknown as NonNullable<Awaited<ReturnType<typeof import("@/modules/online-forms/queries").getActivePublicSubmissionSessionForSlug>>>,
      getRequestedDocument: async () => fixture.requestRow,
      uploadDocument: async () => {
        uploadedKeys.push(storageKey);
        return { storageKey, storageVersion: `qa-${runId}`, attemptId, supportingRowId: null };
      },
      deleteDocument: async (input) => {
        assert.equal(input.attemptId, attemptId);
        assert.deepEqual(input.owner, {
          organizationId,
          applicationId: fixture.session.convertedApplicationId ?? fixture.session.sourceApplicationId,
          actorKey: `public_session:${fixture.session.id}`,
        });
        deletedKeys.push(storageKey);
      },
      persistGuardedDocument: async () => {
        throw new Error("Negative cohort entered the guarded document path.");
      },
    },
  });
  assert.equal(response.status, 401, "retired cohorts cannot upload through packet completion");
  assert.deepEqual(uploadedKeys, [], "denial must precede Blob/attempt creation");
  assert.deepEqual(deletedKeys, [], "denial must not need Blob compensation");
  assert.deepEqual(await readRetiredFixtureState(fixture), before,
    "retired upload preserves Application/session/link timestamps, answers, document scopes, protected values and upload attempts");
}

async function runFieldContractLineageControls() {
  const db = getDb();
  const matching = await createFixture("exact");
  assert.ok(matching.target);
  assert.ok(matching.completionLinkId);
  const v2SetupSnapshot: IndividualPacketSetupSnapshot = {
    ...exactSetupSnapshot(),
    fiservApplicationFieldContractVersion: 2,
  };
  const v2FormSnapshot = {
    ...matching.session.formSnapshot,
    fiservApplicationFieldContractVersion: 2,
  };

  const v2DraftData = {
    baseline: "v2-matching",
    fiservApplicationFieldContractVersion: 2,
  };
  await db
    .update(applications)
    .set({ draftData: v2DraftData })
    .where(eq(applications.id, matching.applicationId));
  await db
    .update(applicationPricing)
    .set({ pricingData: { pricingContract: "fiserv_v2" } })
    .where(eq(applicationPricing.applicationId, matching.applicationId));
  await db
    .update(individualPacketCompletionLinks)
    .set({ setupSnapshot: v2SetupSnapshot })
    .where(eq(individualPacketCompletionLinks.id, matching.completionLinkId));
  await db
    .update(publicSubmissionSessions)
    .set({
      formSnapshot: v2FormSnapshot,
      autosaveData: {
        baseline: "v2-matching",
        fiservApplicationFieldContractVersion: 2,
      },
    })
    .where(eq(publicSubmissionSessions.id, matching.losingSessionId));

  assert.equal(getFullStandardPublicApplicationEligibilityTarget({
    ...matching.session, applicationDraftData: v2DraftData, setupSnapshot: v2SetupSnapshot,
  }), null, "matching v2 lineage is historical, not completion authority");
  const matchingBefore = await readRetiredFixtureState(matching);
  // Check both the old missing-authority call and a forged fresh v2 target.
  // The latter reaches the SQL guard without relying on stale signing authority.
  for (const expectedApplicationDraftData of [undefined, v2DraftData]) {
    const matchingResult = await mutateWritableFullStandardPublicSession({
      database: db,
      target: { ...matching.target, expectedApplicationDraftData,
        expectedSigningAuthority: await readSigningWriteAuthority(matching.applicationId) },
      mutation: {
        kind: "progress_save",
        autosaveData: {
          fiservApplicationFieldContractVersion: 2,
          processing: "must-not-save-v2",
        },
      },
    });
    assert.equal(matchingResult.ok, false, "matching retired v2 cannot write progress");
    assert.deepEqual(await readRetiredFixtureState(matching), matchingBefore,
      "retired progress cannot change any fixture row");
  }

  const mismatched = await createFixture("exact");
  assert.ok(mismatched.target);
  await db
    .update(applications)
    .set({
      draftData: {
        baseline: "v2-mismatched",
        fiservApplicationFieldContractVersion: 2,
      },
    })
    .where(eq(applications.id, mismatched.applicationId));
  const before = await readApplicationAndSessions(mismatched);
  const mismatchedResult = await mutateWritableFullStandardPublicSession({
    database: db,
    target: mismatched.target,
    mutation: {
      kind: "progress_save",
      autosaveData: {
        fiservApplicationFieldContractVersion: 2,
        processing: "must-not-save",
      },
    },
  });
  assert.equal(mismatchedResult.ok, false);
  assert.deepEqual(await readApplicationAndSessions(mismatched), before);
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Full Standard public write-guard integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`,
  );
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    await db.insert(organizations).values({
      id: organizationId,
      name: "Full Standard public write guard QA",
      slug: `full-standard-write-guard-${runId}`,
    });
    await db.insert(users).values({
      id: userId,
      email: `full-standard-write-guard-${runId}@example.test`,
      name: "Full Standard Write Guard QA",
    });
    await db.insert(organizationMemberships).values({
      organizationId,
      userId,
      role: "admin",
      status: "active",
    });

    for (const kind of writerKinds) {
      await runLosingRace({
        databaseUrl: verifiedTarget.databaseUrl,
        kind,
        winner: "same_session",
      });
      await runLosingRace({
        databaseUrl: verifiedTarget.databaseUrl,
        kind,
        winner: "sibling_session",
      });
      await runPositiveControl(kind);
    }

    await runNegativeCohortControl("applications_new");
    await runNegativeCohortControl("reusable");
    await runNegativeCohortControl("non_fiserv");
    await runFieldContractLineageControls();

    console.log(
      "Full Standard public write guards passed seven-writer same-session, sibling-session, positive, sensitive-data, blob-cleanup, retired-cohort no-side-effect, and v2 lineage denial checks.",
    );
  } finally {
    await db
      .delete(onlineApplicationForms)
      .where(eq(onlineApplicationForms.organizationId, organizationId));
    await db
      .delete(applications)
      .where(eq(applications.organizationId, organizationId));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, userId));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
