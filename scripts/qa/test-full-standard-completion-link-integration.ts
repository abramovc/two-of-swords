import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { Pool, type PoolClient } from "@neondatabase/serverless";
import { config } from "dotenv";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applications,
  individualPacketCompletionLinks,
  organizationMemberships,
  organizations,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { ensureFullStandardCompletionLinkActionCore } from "@/modules/applications/full-standard-completion-link-action-core";
import {
  ensureFullStandardCompletionLink,
  type FullStandardCompletionLinkWriteDb,
} from "@/modules/applications/full-standard-completion-link-write";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";
import { hashPublicCompletionLinkToken } from "@/modules/online-forms/session-tokens";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const adminId = randomUUID();
const ownerId = randomUUID();
const assigneeId = randomUUID();
const unauthorizedId = randomUUID();
const crossOrgId = randomUUID();
const defaultPricing = getFullStandardDraftDefaultPricing();

function context(userId: string, organizationId = organizationAId, role: "admin" | "standard" = "standard"): AppContext {
  return {
    user: { id: userId, name: "QA User", email: `${userId}@example.test` },
    organization: { id: organizationId, name: "Completion link QA" },
    membership: { id: randomUUID(), role, status: "active" },
  };
}

async function createReadyApplication(
  db: ReturnType<typeof getDb>,
  {
    id = randomUUID(),
    signatureRequired = true,
    ownerUserId = ownerId,
    assigneeUserId = assigneeId,
  }: { id?: string; signatureRequired?: boolean; ownerUserId?: string; assigneeUserId?: string } = {},
) {
  const recipientId = randomUUID();
  await db.insert(applications).values({
    id,
    organizationId: organizationAId,
    createdByUserId: adminId,
    ownerUserId,
    assigneeUserId,
    productType: "payment_processing",
    processorTarget: "fiserv",
    status: "draft",
    statusChangedAt: new Date(),
    draftData: { business: { legalName: `Completion QA ${runId}` } },
  });
  await db.insert(applicationRecipients).values({
    id: recipientId,
    organizationId: organizationAId,
    applicationId: id,
    firstName: "Avery",
    lastName: "Signer",
    email: `merchant-${runId}@example.test`,
    signerTitle: null,
    sortOrder: 0,
  });
  await db.insert(applicationPacketSetups).values({
    organizationId: organizationAId,
    applicationId: id,
    packetPackage: "fiserv",
    assignedAgentUserId: assigneeUserId,
    signatureRequired,
    primarySignerRecipientId: recipientId,
    signerIsOwner: true,
    configuredOwnerCount: 1,
    ownerOneInitializedAt: new Date(),
  });
  await db.insert(applicationPricing).values({
    organizationId: organizationAId,
    applicationId: id,
    ...defaultPricing,
  });
  return id;
}

async function ensure(applicationId: string, appContext: AppContext) {
  return ensureFullStandardCompletionLinkActionCore(
    { applicationId },
    { getCurrentAppContext: async () => appContext },
  );
}

async function persistedApplicationSetupState(
  db: ReturnType<typeof getDb>,
  applicationId: string,
) {
  const [application] = await db
    .select({
      draftData: applications.draftData,
      status: applications.status,
      ownerUserId: applications.ownerUserId,
      assigneeUserId: applications.assigneeUserId,
      archivedAt: applications.archivedAt,
    })
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [setup] = await db
    .select({
      packetPackage: applicationPacketSetups.packetPackage,
      signatureRequired: applicationPacketSetups.signatureRequired,
      primarySignerRecipientId: applicationPacketSetups.primarySignerRecipientId,
      signerIsOwner: applicationPacketSetups.signerIsOwner,
      configuredOwnerCount: applicationPacketSetups.configuredOwnerCount,
      ownerOneInitializedAt: applicationPacketSetups.ownerOneInitializedAt,
    })
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, applicationId));
  const [pricing] = await db
    .select({
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey: applicationPricing.selectedPricingTemplateKey,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
      pricingData: applicationPricing.pricingData,
    })
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, applicationId));
  const recipients = await db
    .select({
      id: applicationRecipients.id,
      firstName: applicationRecipients.firstName,
      lastName: applicationRecipients.lastName,
      email: applicationRecipients.email,
    })
    .from(applicationRecipients)
    .where(eq(applicationRecipients.applicationId, applicationId));

  return { application, setup, pricing, recipients };
}

type Session = { pool: Pool; client: PoolClient; db: FullStandardCompletionLinkWriteDb; open: boolean };

async function session(databaseUrl: string, applicationName: string): Promise<Session> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  await client.query("select set_config('application_name', $1, false)", [applicationName]);
  const sessionDb = drizzle(client, { schema });
  const db = {
    execute: sessionDb.execute.bind(sessionDb),
    batch: async (queries: [PromiseLike<unknown>, PromiseLike<unknown>]) => [
      await queries[0],
      await queries[1],
    ],
  } as unknown as FullStandardCompletionLinkWriteDb;
  return { pool, client, db, open: false };
}

async function closeSession(value: Session) {
  if (value.open) await value.client.query("rollback");
  value.client.release();
  await value.pool.end();
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(`Full Standard completion-link integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`);
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    await db.insert(organizations).values([
      { id: organizationAId, name: "Completion link QA A", slug: `completion-link-qa-a-${runId}` },
      { id: organizationBId, name: "Completion link QA B", slug: `completion-link-qa-b-${runId}` },
    ]);
    await db.insert(users).values([
      { id: adminId, name: "QA Admin", email: `admin-${runId}@example.test` },
      { id: ownerId, name: "QA Owner", email: `owner-${runId}@example.test` },
      { id: assigneeId, name: "QA Assignee", email: `assignee-${runId}@example.test` },
      { id: unauthorizedId, name: "QA Other", email: `other-${runId}@example.test` },
      { id: crossOrgId, name: "QA Cross Org", email: `cross-${runId}@example.test` },
    ]);
    await db.insert(organizationMemberships).values([
      { organizationId: organizationAId, userId: adminId, role: "admin" as const, status: "active" as const },
      { organizationId: organizationAId, userId: ownerId, role: "standard" as const, status: "active" as const },
      { organizationId: organizationAId, userId: assigneeId, role: "standard" as const, status: "active" as const },
      { organizationId: organizationAId, userId: unauthorizedId, role: "standard" as const, status: "active" as const },
      { organizationId: organizationBId, userId: crossOrgId, role: "admin" as const, status: "active" as const },
    ]);

    const signedId = await createReadyApplication(db, { signatureRequired: true });
    const signedSetupBeforeEnsure = await persistedApplicationSetupState(db, signedId);
    const signedResult = await ensure(signedId, context(adminId, organizationAId, "admin"));
    assert.equal(signedResult.error, null);
    assert.ok(signedResult.publicPath);
    const [signedLink] = await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, signedId));
    assert.ok(signedLink);
    assert.equal(signedLink.createdByUserId, adminId);
    assert.equal(signedLink.assignedAgentUserId, ownerId);
    assert.equal(signedLink.publicPath, signedResult.publicPath);
    assert.match(signedLink.tokenHash, /^[a-f0-9]{64}$/);
    assert.equal("token" in signedLink, false);
    assert.equal(signedLink.setupSnapshot.signatureRequired, true);
    assert.equal(signedLink.setupSnapshot.assignedAgent?.email, `owner-${runId}@example.test`);
    assert.equal(signedLink.setupSnapshot.recipientSigner?.firstName, "Avery");
    assert.equal(signedLink.setupSnapshot.business?.businessLegalName, `Completion QA ${runId}`);
    assert.equal(signedLink.setupSnapshot.pricing?.pricingData?.fiservPricingMode, "ic_plus");
    assert.equal(signedLink.setupSnapshot.sourceMetadata?.createdFrom, "applications_detail");
    assert.equal((await db.select().from(publicSubmissionSessions).where(eq(publicSubmissionSessions.organizationId, organizationAId))).length, 0);
    assert.deepEqual(
      await persistedApplicationSetupState(db, signedId),
      signedSetupBeforeEnsure,
    );

    await db.insert(publicSubmissionSessions).values({
      organizationId: organizationAId,
      individualPacketCompletionLinkId: signedLink.id,
      sourceType: "individual_packet",
      status: "opened",
      sessionTokenHash: hashPublicCompletionLinkToken(`opened-${runId}`),
    });
    await db
      .update(applications)
      .set({ status: "in_progress", statusChangedAt: new Date() })
      .where(eq(applications.id, signedId));
    const signedStateAfterMerchantOpen = await persistedApplicationSetupState(
      db,
      signedId,
    );
    const repeated = await ensure(signedId, context(assigneeId));
    assert.equal(repeated.publicPath, signedResult.publicPath);
    assert.equal((await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, signedId))).length, 1);
    assert.deepEqual(
      await persistedApplicationSetupState(db, signedId),
      signedStateAfterMerchantOpen,
    );

    const unsignedId = await createReadyApplication(db, { signatureRequired: false });
    assert.equal((await ensure(unsignedId, context(ownerId))).error, null);
    const [unsignedLink] = await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, unsignedId));
    assert.equal(unsignedLink?.setupSnapshot.signatureRequired, false);

    const assigneeApplicationId = await createReadyApplication(db);
    assert.equal((await ensure(assigneeApplicationId, context(assigneeId))).error, null);
    const deniedId = await createReadyApplication(db);
    assert.ok((await ensure(deniedId, context(unauthorizedId))).error);
    assert.ok((await ensure(deniedId, context(crossOrgId, organizationBId, "admin"))).error);
    assert.equal((await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, deniedId))).length, 0);

    const publicSessionWithoutLinkId = await createReadyApplication(db);
    await db.insert(publicSubmissionSessions).values({
      organizationId: organizationAId,
      convertedApplicationId: publicSessionWithoutLinkId,
      sourceType: "individual_packet",
      status: "opened",
      sessionTokenHash: hashPublicCompletionLinkToken(`no-link-session-${runId}`),
    });
    assert.ok(
      (
        await ensure(
          publicSessionWithoutLinkId,
          context(adminId, organizationAId, "admin"),
        )
      ).error,
    );
    assert.equal(
      (
        await db
          .select()
          .from(individualPacketCompletionLinks)
          .where(eq(individualPacketCompletionLinks.applicationId, publicSessionWithoutLinkId))
      ).length,
      0,
    );

    for (const unusable of ["expired", "revoked", "blank", "null", "malformed"] as const) {
      const applicationId = await createReadyApplication(db);
      await db.insert(individualPacketCompletionLinks).values({
        organizationId: organizationAId,
        applicationId,
        createdByUserId: adminId,
        assignedAgentUserId: ownerId,
        tokenHash: hashPublicCompletionLinkToken(`${unusable}-${runId}`),
        publicPath:
          unusable === "blank"
            ? ""
            : unusable === "null"
              ? null
              : unusable === "malformed"
                ? "/not-a-packet-path"
                : `/forms/packet/${unusable}-${runId}`,
        status: "active",
        tokenExpiresAt: unusable === "expired" ? new Date(Date.now() - 1_000) : new Date(Date.now() + 86_400_000),
        revokedAt: unusable === "revoked" ? new Date() : null,
        setupSnapshot: signedLink.setupSnapshot,
      });
      if (unusable === "expired") {
        const [unusableLink] = await db
          .select({ id: individualPacketCompletionLinks.id })
          .from(individualPacketCompletionLinks)
          .where(eq(individualPacketCompletionLinks.applicationId, applicationId));
        await db.insert(publicSubmissionSessions).values({
          organizationId: organizationAId,
          individualPacketCompletionLinkId: unusableLink.id,
          sourceType: "individual_packet",
          status: "opened",
          sessionTokenHash: hashPublicCompletionLinkToken(`unusable-session-${runId}`),
        });
        await db
          .update(applications)
          .set({ status: "in_progress", statusChangedAt: new Date() })
          .where(eq(applications.id, applicationId));
      }
      assert.ok((await ensure(applicationId, context(adminId, organizationAId, "admin"))).error);
      assert.equal((await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, applicationId))).length, 1);
    }

    const concurrentId = await createReadyApplication(db);
    const first = await session(verifiedTarget.databaseUrl, `completion-link-first-${runId}`);
    const second = await session(verifiedTarget.databaseUrl, `completion-link-second-${runId}`);
    try {
      await first.client.query("begin");
      first.open = true;
      const now = new Date();
      const firstResult = await ensureFullStandardCompletionLink(first.db, {
        applicationId: concurrentId, organizationId: organizationAId, actorUserId: adminId, actorIsAdmin: true,
        tokenHash: hashPublicCompletionLinkToken(`first-${runId}`), publicPath: `/forms/packet/first-${runId}`,
        tokenExpiresAt: new Date(now.getTime() + 86_400_000), pricingData: defaultPricing.pricingData, now,
      });
      assert.deepEqual(firstResult, { ok: true, publicPath: `/forms/packet/first-${runId}` });
      await second.client.query("begin");
      second.open = true;
      const secondPromise = ensureFullStandardCompletionLink(second.db, {
        applicationId: concurrentId, organizationId: organizationAId, actorUserId: assigneeId, actorIsAdmin: false,
        tokenHash: hashPublicCompletionLinkToken(`second-${runId}`), publicPath: `/forms/packet/second-${runId}`,
        tokenExpiresAt: new Date(now.getTime() + 86_400_000), pricingData: defaultPricing.pricingData, now,
      });
      await new Promise((resolve) => setTimeout(resolve, 75));
      await first.client.query("commit");
      first.open = false;
      const secondResult = await secondPromise;
      assert.deepEqual(secondResult, { ok: true, publicPath: `/forms/packet/first-${runId}` });
      await second.client.query("commit");
      second.open = false;
    } finally {
      await closeSession(first);
      await closeSession(second);
    }
    assert.equal((await db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.applicationId, concurrentId))).length, 1);
    console.log("Full Standard completion-link integration, authorization, persistence, and independent-session concurrency checks passed.");
  } finally {
    await db.delete(organizations).where(and(eq(organizations.id, organizationAId)));
    await db.delete(organizations).where(eq(organizations.id, organizationBId));
    await db.delete(users).where(eq(users.id, adminId));
    await db.delete(users).where(eq(users.id, ownerId));
    await db.delete(users).where(eq(users.id, assigneeId));
    await db.delete(users).where(eq(users.id, unauthorizedId));
    await db.delete(users).where(eq(users.id, crossOrgId));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Completion-link integration checks failed.");
  process.exitCode = 1;
});
