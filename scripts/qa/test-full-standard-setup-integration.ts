import { addPinnedSessionBatch } from "./pinned-session-batch";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { Pool, type PoolClient } from "@neondatabase/serverless";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import {
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applications,
  applicationSigningCeremonies,
  applicationSigningInputSnapshotProtectedValues,
  applicationSigningInputSnapshots,
  documentRequestRows,
  individualPacketCompletionLinks,
  onlineApplicationForms,
  operationalEmailNotifications,
  organizationMemberships,
  organizations,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { saveFullStandardPacketSetupActionCore } from "@/modules/applications/full-standard-setup-action-core";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";
import { getFullStandardSetupReadModel } from "@/modules/applications/full-standard-setup-read-model";
import {
  persistFullStandardPacketSetup,
  type FullStandardSetupDb,
} from "@/modules/applications/full-standard-setup-write";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const userAId = randomUUID();
const userBId = randomUUID();
const signedApplicationId = randomUUID();
const unsignedApplicationId = randomUUID();
const archivedApplicationId = randomUUID();
const concurrentApplicationId = randomUUID();
const actionAdminApplicationId = randomUUID();
const actionOwnerApplicationId = randomUUID();
const actionAssigneeApplicationId = randomUUID();
const completionLinkApplicationId = randomUUID();
const publicSessionApplicationId = randomUUID();
const legacyRecipientId = randomUUID();
const ownerUserId = randomUUID();
const assigneeUserId = randomUUID();
const unauthorizedUserId = randomUUID();

const appContext = {
  user: { id: userAId, email: `qa-${runId}@example.test`, name: "QA User" },
  organization: { id: organizationAId, name: "Full Standard setup QA" },
  membership: { id: randomUUID(), role: "admin" as const, status: "active" as const },
};

function setupInput(
  applicationId: string,
  values: {
    legalBusinessName: string;
    firstName: string;
    lastName: string;
    email: string;
  },
) {
  return {
    applicationId,
    organizationId: organizationAId,
    recipientId: randomUUID(),
    legalBusinessName: values.legalBusinessName,
    primaryOwnerFirstName: values.firstName,
    primaryOwnerLastName: values.lastName,
    primaryOwnerEmail: values.email,
  };
}

async function createApplication({
  db,
  id,
  organizationId,
  userId,
  signatureRequired,
  ownerUserId = userId,
  assigneeUserId = userId,
}: {
  db: ReturnType<typeof getDb>;
  id: string;
  organizationId: string;
  userId: string;
  signatureRequired: boolean;
  ownerUserId?: string;
  assigneeUserId?: string;
}) {
  await db.insert(applications).values({
    id,
    organizationId,
    createdByUserId: userId,
    ownerUserId,
    assigneeUserId,
    productType: "payment_processing",
    processorTarget: "fiserv",
    status: "draft",
    statusChangedAt: new Date(),
    draftData: { fiservApplicationFieldContractVersion: 3, documentRequestOwnershipVersion: 1 },
  });
  await db.insert(applicationPacketSetups).values({
    organizationId,
    applicationId: id,
    packetPackage: "fiserv",
    assignedAgentUserId: userId,
    signatureRequired,
  });
  await db.insert(applicationPricing).values({
    organizationId,
    applicationId: id,
    ...getFullStandardDraftDefaultPricing("fiserv_v3"),
  });
}

async function getApplicationState(
  db: ReturnType<typeof getDb>,
  applicationId: string,
) {
  const [[application], [setup], recipients] = await Promise.all([
    db
      .select({ draftData: applications.draftData })
      .from(applications)
      .where(eq(applications.id, applicationId)),
    db
      .select()
      .from(applicationPacketSetups)
      .where(eq(applicationPacketSetups.applicationId, applicationId)),
    db
      .select()
      .from(applicationRecipients)
      .where(eq(applicationRecipients.applicationId, applicationId)),
  ]);

  assert.ok(application);
  assert.ok(setup);
  return { application, setup, recipients };
}

async function outOfScopeCounts(db: ReturnType<typeof getDb>) {
  return Promise.all([
    db.select({ id: individualPacketCompletionLinks.id }).from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: publicSubmissionSessions.id }).from(publicSubmissionSessions).where(eq(publicSubmissionSessions.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: onlineApplicationForms.id }).from(onlineApplicationForms).where(eq(onlineApplicationForms.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: documentRequestRows.id }).from(documentRequestRows).where(eq(documentRequestRows.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: publicSubmissionDocuments.id }).from(publicSubmissionDocuments).where(eq(publicSubmissionDocuments.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: applicationSigningInputSnapshots.id }).from(applicationSigningInputSnapshots).where(eq(applicationSigningInputSnapshots.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: applicationSigningInputSnapshotProtectedValues.id }).from(applicationSigningInputSnapshotProtectedValues).where(eq(applicationSigningInputSnapshotProtectedValues.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: applicationSigningCeremonies.id }).from(applicationSigningCeremonies).where(eq(applicationSigningCeremonies.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: applicationFinalArtifactVersions.id }).from(applicationFinalArtifactVersions).where(eq(applicationFinalArtifactVersions.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: applicationFinalArtifactObjects.id }).from(applicationFinalArtifactObjects).where(eq(applicationFinalArtifactObjects.organizationId, organizationAId)).then((rows) => rows.length),
    db.select({ id: operationalEmailNotifications.id }).from(operationalEmailNotifications).where(eq(operationalEmailNotifications.organizationId, organizationAId)).then((rows) => rows.length),
  ]);
}

type ConcurrentSession = {
  pool: Pool;
  client: PoolClient;
  db: FullStandardSetupDb;
  applicationName: string;
  transactionOpen: boolean;
};

async function createConcurrentSession(databaseUrl: string, applicationName: string): Promise<ConcurrentSession> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  await client.query("select set_config('application_name', $1, false)", [applicationName]);
  const session: ConcurrentSession = {
    pool, client,
    db: drizzle(client, { schema }) as unknown as FullStandardSetupDb,
    applicationName, transactionOpen: false,
  };
  addPinnedSessionBatch(session.db, client, () => session.transactionOpen);
  return session;
}

async function begin(session: ConcurrentSession) {
  await session.client.query("begin");
  session.transactionOpen = true;
}

async function close(session: ConcurrentSession) {
  if (session.transactionOpen) {
    await session.client.query("rollback");
  }
  session.client.release();
  await session.pool.end();
}

async function waitForLockBarrier(client: PoolClient, applicationNames: string[]) {
  const timeoutAt = Date.now() + 10_000;
  while (Date.now() < timeoutAt) {
    const result = await client.query<{ applicationName: string; waitEventType: string | null }>(
      `select application_name as "applicationName", wait_event_type as "waitEventType"
         from pg_stat_activity where application_name = any($1::text[])`,
      [applicationNames],
    );
    if (result.rows.length === applicationNames.length && result.rows.every((row) => row.waitEventType === "Lock")) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Competing setup writes did not both reach the lock barrier.");
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(`Full Standard setup integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`);
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    await db.insert(organizations).values([
      { id: organizationAId, name: "Full Standard setup QA A", slug: `full-standard-setup-qa-a-${runId}` },
      { id: organizationBId, name: "Full Standard setup QA B", slug: `full-standard-setup-qa-b-${runId}` },
    ]);
    await db.insert(users).values([
      { id: userAId, email: appContext.user.email, name: appContext.user.name },
      { id: userBId, email: `qa-${runId}-b@example.test`, name: "QA User B" },
      { id: ownerUserId, email: `owner-${runId}@example.test`, name: "QA Owner" },
      { id: assigneeUserId, email: `assignee-${runId}@example.test`, name: "QA Assignee" },
      { id: unauthorizedUserId, email: `unauthorized-${runId}@example.test`, name: "QA Unauthorized" },
    ]);
    await db.insert(organizationMemberships).values([
      {
        id: appContext.membership.id,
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
      {
        organizationId: organizationAId,
        userId: ownerUserId,
        role: "standard",
        status: "active",
      },
      {
        organizationId: organizationAId,
        userId: assigneeUserId,
        role: "standard",
        status: "active",
      },
      {
        organizationId: organizationAId,
        userId: unauthorizedUserId,
        role: "standard",
        status: "active",
      },
    ]);
    await createApplication({ db, id: signedApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: unsignedApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: false });
    await createApplication({ db, id: archivedApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: concurrentApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: actionAdminApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: actionOwnerApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true, ownerUserId, assigneeUserId: userAId });
    await createApplication({ db, id: actionAssigneeApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: false, ownerUserId: userAId, assigneeUserId });
    await createApplication({ db, id: completionLinkApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: publicSessionApplicationId, organizationId: organizationAId, userId: userAId, signatureRequired: true });
    await createApplication({ db, id: randomUUID(), organizationId: organizationBId, userId: userBId, signatureRequired: true });
    await db
      .update(applications)
      .set({ archivedAt: new Date(), archivedByUserId: userAId })
      .where(eq(applications.id, archivedApplicationId));
    await db.insert(individualPacketCompletionLinks).values({
      organizationId: organizationAId,
      applicationId: completionLinkApplicationId,
      createdByUserId: userAId,
      assignedAgentUserId: userAId,
      tokenHash: `completion-link-${runId}`,
      publicPath: `/complete/${runId}`,
    });
    await db.insert(applicationRecipients).values({
      id: legacyRecipientId,
      organizationId: organizationAId,
      applicationId: completionLinkApplicationId,
      firstName: "Legacy",
      lastName: "Recipient",
      email: `legacy-${runId}@example.test`,
      sortOrder: 0,
    });
    await db
      .update(applicationPacketSetups)
      .set({
        primarySignerRecipientId: legacyRecipientId,
        signerIsOwner: true,
        configuredOwnerCount: 1,
        ownerOneInitializedAt: new Date(),
      })
      .where(eq(applicationPacketSetups.applicationId, completionLinkApplicationId));
    await db
      .update(applications)
      .set({
        draftData: {
          business: { legalName: "Legacy applications/new packet" },
          owners: [{ firstName: "Legacy", lastName: "Recipient", email: `legacy-${runId}@example.test` }],
        },
      })
      .where(eq(applications.id, completionLinkApplicationId));
    await db.insert(publicSubmissionSessions).values({
      organizationId: organizationAId,
      convertedApplicationId: publicSessionApplicationId,
      sessionTokenHash: `public-session-${runId}`,
    });

    const standardMembership = {
      id: randomUUID(),
      role: "standard" as const,
      status: "active" as const,
    };
    const ownerContext = {
      ...appContext,
      user: { id: ownerUserId, email: `owner-${runId}@example.test`, name: "QA Owner" },
      membership: { ...standardMembership },
    };
    const assigneeContext = {
      ...appContext,
      user: { id: assigneeUserId, email: `assignee-${runId}@example.test`, name: "QA Assignee" },
      membership: { ...standardMembership, id: randomUUID() },
    };
    const unauthorizedContext = {
      ...appContext,
      user: { id: unauthorizedUserId, email: `unauthorized-${runId}@example.test`, name: "QA Unauthorized" },
      membership: { ...standardMembership, id: randomUUID() },
    };
    const crossOrganizationContext = {
      ...appContext,
      user: { id: userBId, email: `qa-${runId}-b@example.test`, name: "QA User B" },
      organization: { id: organizationBId, name: "Full Standard setup QA B" },
      membership: { id: randomUUID(), role: "admin" as const, status: "active" as const },
    };
    const saveThroughAction = (applicationId: string, context: AppContext) =>
      saveFullStandardPacketSetupActionCore(
        {
          applicationId,
          legalBusinessName: "Action Boundary LLC",
          primaryOwnerFirstName: "Action",
          primaryOwnerLastName: "Boundary",
          primaryOwnerEmail: `action-${runId}@example.test`,
        },
        { getCurrentAppContext: async () => context, revalidatePath: () => undefined },
      );
    const assertActionRejectedWithNoWrites = async (
      applicationId: string,
      context: AppContext,
    ) => {
      const before = await getApplicationState(db, applicationId);
      const result = await saveThroughAction(applicationId, context);
      assert.equal(result.error, "Full Standard packet setup is not available for this application.");
      assert.deepEqual(await getApplicationState(db, applicationId), before);
    };

    const validationResult = await saveFullStandardPacketSetupActionCore(
      {
        applicationId: actionAdminApplicationId,
        legalBusinessName: "",
        primaryOwnerFirstName: "",
        primaryOwnerLastName: "",
        primaryOwnerEmail: "not-an-email",
      },
      { getCurrentAppContext: async () => appContext, revalidatePath: () => undefined },
    );
    assert.deepEqual(validationResult.fieldErrors, {
      legalBusinessName: "Legal business name is required.",
      primaryOwnerFirstName: "First name is required.",
      primaryOwnerLastName: "Last name is required.",
      primaryOwnerEmail: "Enter a valid email address.",
    });

    const actionOutOfScopeCountsBefore = await outOfScopeCounts(db);
    assert.equal((await saveThroughAction(actionAdminApplicationId, appContext)).error, null);
    assert.equal((await saveThroughAction(actionOwnerApplicationId, ownerContext)).error, null);
    assert.equal((await saveThroughAction(actionAssigneeApplicationId, assigneeContext)).error, null);
    await assertActionRejectedWithNoWrites(actionAdminApplicationId, unauthorizedContext);
    await assertActionRejectedWithNoWrites(actionAdminApplicationId, crossOrganizationContext);
    await assertActionRejectedWithNoWrites(archivedApplicationId, appContext);
    await assertActionRejectedWithNoWrites(completionLinkApplicationId, appContext);
    await assertActionRejectedWithNoWrites(publicSessionApplicationId, appContext);
    assert.equal(await getFullStandardSetupReadModel({ applicationId: completionLinkApplicationId, appContext }), null);
    assert.equal(await getFullStandardSetupReadModel({ applicationId: publicSessionApplicationId, appContext }), null);
    assert.deepEqual(await outOfScopeCounts(db), actionOutOfScopeCountsBefore);

    const [pricingBefore] = await db.select({ pricingData: applicationPricing.pricingData }).from(applicationPricing).where(eq(applicationPricing.applicationId, signedApplicationId));
    const countsBefore = await outOfScopeCounts(db);
    const firstSave = await persistFullStandardPacketSetup(db, setupInput(signedApplicationId, {
      legalBusinessName: " Desert Bloom Café LLC ", firstName: " Mara ", lastName: " Ellis ", email: ` mara-${runId}@example.test `,
    }));
    assert.equal(firstSave.ok, true);
    assert.equal(firstSave.ownerOneInitializationClaimed, true);
    const signedState = await getApplicationState(db, signedApplicationId);
    assert.equal(signedState.recipients.length, 1);
    assert.equal(signedState.recipients[0]?.sortOrder, 0);
    assert.equal(signedState.recipients[0]?.signerTitle, null);
    assert.equal(signedState.setup.primarySignerRecipientId, signedState.recipients[0]?.id);
    assert.equal(signedState.setup.signerIsOwner, true);
    assert.equal(signedState.setup.configuredOwnerCount, 1);
    assert.ok(signedState.setup.ownerOneInitializedAt);
    const signedDraft = getFiservDraftData(signedState.application.draftData);
    assert.equal(signedDraft.business.legalName, "Desert Bloom Café LLC");
    assert.equal(signedDraft.owners[0]?.firstName, "Mara");
    assert.equal(signedDraft.owners[0]?.lastName, "Ellis");
    assert.equal(signedDraft.owners[0]?.email, `mara-${runId}@example.test`);
    assert.equal(signedDraft.owners[0]?.title, "");

    const signedReadModel = await getFullStandardSetupReadModel({ applicationId: signedApplicationId, appContext });
    assert.equal(signedReadModel?.readiness.ready, true);
    assert.deepEqual(signedReadModel?.form, {
      legalBusinessName: "Desert Bloom Café LLC",
      primaryOwnerFirstName: "Mara",
      primaryOwnerLastName: "Ellis",
      primaryOwnerEmail: `mara-${runId}@example.test`,
    });
    const unsignedSave = await persistFullStandardPacketSetup(db, setupInput(unsignedApplicationId, {
      legalBusinessName: "Unsigned LLC", firstName: "Una", lastName: "Signed", email: `unsigned-${runId}@example.test`,
    }));
    assert.equal(unsignedSave.ok, true);
    const unsignedReadModel = await getFullStandardSetupReadModel({ applicationId: unsignedApplicationId, appContext });
    assert.equal(unsignedReadModel?.readiness.ready, true);

    const archivedStateBefore = await getApplicationState(db, archivedApplicationId);
    const archivedSave = await persistFullStandardPacketSetup(db, setupInput(archivedApplicationId, {
      legalBusinessName: "Archived LLC", firstName: "Archived", lastName: "Owner", email: `archived-${runId}@example.test`,
    }));
    assert.deepEqual(archivedSave, { ok: false });
    assert.equal(await getFullStandardSetupReadModel({ applicationId: archivedApplicationId, appContext }), null);
    assert.deepEqual(await getApplicationState(db, archivedApplicationId), archivedStateBefore);

    const repeatedSave = await persistFullStandardPacketSetup(db, setupInput(signedApplicationId, {
      legalBusinessName: "Desert Bloom Coffee LLC", firstName: "Mara", lastName: "Revised", email: `revised-${runId}@example.test`,
    }));
    assert.equal(repeatedSave.ok, true);
    assert.equal(repeatedSave.ownerOneInitializationClaimed, false);
    const repeatedState = await getApplicationState(db, signedApplicationId);
    assert.equal(repeatedState.recipients.length, 1);
    assert.equal(repeatedState.recipients[0]?.id, signedState.recipients[0]?.id);
    assert.equal(repeatedState.recipients[0]?.lastName, "Revised");
    const repeatedDraft = getFiservDraftData(repeatedState.application.draftData);
    assert.equal(repeatedDraft.business.legalName, "Desert Bloom Coffee LLC");
    assert.equal(repeatedDraft.owners[0]?.lastName, "Revised");
    assert.equal(repeatedDraft.owners[0]?.title, "");
    assert.equal(repeatedState.setup.ownerOneInitializedAt?.getTime(), signedState.setup.ownerOneInitializedAt?.getTime());
    const [pricingAfter] = await db.select({ pricingData: applicationPricing.pricingData }).from(applicationPricing).where(eq(applicationPricing.applicationId, signedApplicationId));
    assert.deepEqual(pricingAfter, pricingBefore);
    assert.deepEqual(await outOfScopeCounts(db), countsBefore);

    const crossOrganization = await persistFullStandardPacketSetup(db, {
      ...setupInput(signedApplicationId, { legalBusinessName: "Denied", firstName: "Denied", lastName: "User", email: `denied-${runId}@example.test` }),
      organizationId: organizationBId,
    });
    assert.deepEqual(crossOrganization, { ok: false });
    assert.equal(await getFullStandardSetupReadModel({
      applicationId: signedApplicationId,
      appContext: { ...appContext, organization: { id: organizationBId, name: "Other" } },
    }), null);

    const one = await createConcurrentSession(verifiedTarget.databaseUrl, `full-standard-setup-${runId}-one`);
    const two = await createConcurrentSession(verifiedTarget.databaseUrl, `full-standard-setup-${runId}-two`);
    const lockPool = new Pool({ connectionString: verifiedTarget.databaseUrl, max: 1 });
    const lockClient = await lockPool.connect();
    const monitorPool = new Pool({ connectionString: verifiedTarget.databaseUrl, max: 1 });
    const monitorClient = await monitorPool.connect();
    try {
      await begin(one);
      await begin(two);
      await lockClient.query("begin");
      await lockClient.query("select id from application_packet_setups where application_id = $1 for update", [concurrentApplicationId]);
      const first = persistFullStandardPacketSetup(one.db, setupInput(concurrentApplicationId, {
        legalBusinessName: "Concurrent One LLC", firstName: "Concurrent", lastName: "One", email: `one-${runId}@example.test`,
      }));
      const second = persistFullStandardPacketSetup(two.db, setupInput(concurrentApplicationId, {
        legalBusinessName: "Concurrent Two LLC", firstName: "Concurrent", lastName: "Two", email: `two-${runId}@example.test`,
      }));
      await waitForLockBarrier(monitorClient, [one.applicationName, two.applicationName]);
      await lockClient.query("commit");
      const winner = await Promise.race([
        first.then((result) => ({ session: one, result })),
        second.then((result) => ({ session: two, result })),
      ]);
      assert.equal(winner.result.ok, true);
      await winner.session.client.query("commit");
      winner.session.transactionOpen = false;
      const [firstResult, secondResult] = await Promise.all([first, second]);
      if (one.transactionOpen) { await one.client.query("commit"); one.transactionOpen = false; }
      if (two.transactionOpen) { await two.client.query("commit"); two.transactionOpen = false; }
      const successful = [firstResult, secondResult].filter(result => result.ok);
      assert.equal(successful.length, 1, "stale concurrent setup source loses after the first material write");
      assert.equal(successful.filter(result => result.ownerOneInitializationClaimed).length, 1);
    } finally {
      await lockClient.query("rollback").catch(() => undefined);
      lockClient.release();
      await lockPool.end();
      monitorClient.release();
      await monitorPool.end();
      await close(one);
      await close(two);
    }
    const concurrentState = await getApplicationState(db, concurrentApplicationId);
    assert.equal(concurrentState.recipients.length, 1);
    assert.equal(concurrentState.setup.primarySignerRecipientId, concurrentState.recipients[0]?.id);
    const concurrentDraft = getFiservDraftData(concurrentState.application.draftData);
    assert.equal(concurrentDraft.owners[0]?.firstName, concurrentState.recipients[0]?.firstName);
    assert.equal(concurrentDraft.owners[0]?.lastName, concurrentState.recipients[0]?.lastName);
    assert.equal(concurrentDraft.owners[0]?.email, concurrentState.recipients[0]?.email);
    assert.equal(concurrentDraft.owners[0]?.title, "");
    assert.ok(concurrentState.setup.ownerOneInitializedAt);

    console.log("Full Standard setup integration checks, side-effect checks, and independent-session concurrency checks passed.");
  } finally {
    await db.delete(applications).where(inArray(applications.id, [
      signedApplicationId,
      unsignedApplicationId,
      archivedApplicationId,
      concurrentApplicationId,
      actionAdminApplicationId,
      actionOwnerApplicationId,
      actionAssigneeApplicationId,
      completionLinkApplicationId,
      publicSessionApplicationId,
    ]));
    await db.delete(organizations).where(inArray(organizations.id, [organizationAId, organizationBId]));
    await db.delete(users).where(inArray(users.id, [
      userAId,
      userBId,
      ownerUserId,
      assigneeUserId,
      unauthorizedUserId,
    ]));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
