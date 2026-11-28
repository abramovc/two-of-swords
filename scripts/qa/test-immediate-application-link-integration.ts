import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { journeyRequest } from "./canonical-unsigned-journey-request";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { readSigningWriteAuthority } from "./read-signing-write-authority";

config({ path: ".env.local", quiet: true });
async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const db = getDb();
  const identity = (await db.execute(sql`select current_database() as database,
    current_setting('neon.project_id', true) as project, current_setting('neon.branch_id', true) as branch`)).rows[0];
  assert.deepEqual(identity, { database: target.target.databaseName, project: target.target.projectId, branch: target.target.branchId });
  console.log("829 verified canonical Development target");
  const { createApplicationEntryCore } = await import("@/modules/applications/new-application-entry-core");
  const { createFullStandardDraftForContext } = await import("@/modules/applications/full-standard-draft-write");
  const { acquireApplicationSignature } = await import("@/modules/applications/signature-acquisition");
  const { ensureFullStandardCompletionLinkActionCore } = await import("@/modules/applications/full-standard-completion-link-action-core");
  const { getApplicationEntryRecoveryForContext } = await import("@/modules/applications/application-entry-recovery");
  const { updateFiservApplicationDraftInputsForContext } = await import("@/modules/applications/application-signed-input-write");
  const { persistFullStandardPublicApplicationOwnerOne } = await import("@/modules/online-forms/full-standard-public-application-write");
  const { getActivePublicSubmissionSessionForSlug, getActiveIndividualPacketCompletionLinkByToken } = await import("@/modules/online-forms/queries");
  const { getFullStandardSignedReviewFreezeEligibilityCtes } = await import("@/modules/online-forms/full-standard-public-application-eligibility");
  const { acceptCanonicalSubmission } = await import("@/modules/online-forms/canonical-submission");
  const { startPublicSubmissionSessionWithEmail } = await import("@/modules/online-forms/actions");
  const organizationId = randomUUID(), userId = randomUUID();
  const scope = { organizationId, userId };
  const actor = { organizationId, actorUserId: userId, actorIsAdmin: true };
  const appContext = { user: { id: userId, name: "829 Agent", email: `${userId}@example.test` },
    organization: { id: organizationId, name: "829 QA" }, membership: { id: randomUUID(), status: "active" as const, role: "admin" as const } };
  const ensureLink = (applicationId: string) => ensureFullStandardCompletionLinkActionCore({ applicationId }, { getCurrentAppContext: async () => appContext });
  const actions = {
    create: (input: { signatureRequired: boolean; startOperationId: string; legalBusinessName: string }) => createFullStandardDraftForContext({ ...scope, ...input }),
    addSignature: async (applicationId: string) => ({ error: await acquireApplicationSignature(db, { ...actor, applicationId }) ? null : "unavailable" }),
    ensureLink,
  };
  const apps = () => db.select().from(schema.applications).where(eq(schema.applications.organizationId, organizationId));
  const links = () => db.select().from(schema.individualPacketCompletionLinks).where(eq(schema.individualPacketCompletionLinks.organizationId, organizationId));
  const recipients = () => db.select().from(schema.applicationRecipients).where(eq(schema.applicationRecipients.organizationId, organizationId));
  let phase = "fixtures";
  try {
    assert.equal((await apps()).length, 0);
    await db.insert(schema.organizations).values({ id: organizationId, name: "829 synthetic", slug: `qa-829-${organizationId}` });
    await db.insert(schema.users).values({ id: userId, name: appContext.user.name, email: appContext.user.email });
    await db.insert(schema.organizationMemberships).values({ id: appContext.membership.id, organizationId, userId, role: "admin", status: "active" });
    for (const signature of [false, true]) {
      phase = `name-only creation signature=${signature}`;
      const intent = { operationId: randomUUID(), name: "829 synthetic LLC", signature };
      const created = await createApplicationEntryCore(intent, actions);
      assert.equal(created.error, null);
      assert.ok(created.applicationId);
      const applicationId = created.applicationId;
      const link = (await links()).find((row) => row.applicationId === applicationId)!;
      assert.ok(link.publicPath);
      assert.equal(link.setupSnapshot.recipientSigner, undefined);
      assert.deepEqual(await getApplicationEntryRecoveryForContext(intent, scope), { applicationId, complete: true });
      assert.equal(await getApplicationEntryRecoveryForContext(intent, { ...scope, userId: randomUUID() }), null);
      assert.deepEqual(await createApplicationEntryCore(intent, actions), created);
      assert.equal((await links()).filter((row) => row.applicationId === applicationId).length, 1);
      assert.equal((await recipients()).filter((row) => row.applicationId === applicationId).length, 0);
      const token = link.publicPath!.slice('/forms/packet/'.length), slug = `packet/${token}`;
      assert.ok(await getActiveIndividualPacketCompletionLinkByToken({ token }));
      phase = "public Start and cookie-free Resume";
      const start = async (email: string) => {
        const data = new FormData(); data.set("slug", slug); data.set("email", email);
        await journeyRequest(link.publicPath!, async () => {
          try { const result = await startPublicSubmissionSessionWithEmail(undefined, data); assert.equal(result.error, null); }
          catch (error) { assert.ok(typeof error === "object" && error && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT")); }
        });
      };
      await start("captured@example.test");
      const readSession = () => journeyRequest(link.publicPath!, () => getActivePublicSubmissionSessionForSlug(slug));
      const originalSession = await readSession(); assert.ok(originalSession);
      assert.equal(originalSession.sourceApplicationId, applicationId);
      assert.equal(originalSession.email, "captured@example.test");
      await start("different@example.test");
      const resumed = await readSession(); assert.ok(resumed);
      assert.equal(resumed.id, originalSession.id);
      assert.equal(resumed.email, originalSession.email);
      phase = "partial Owner 1 and explicit recipient establishment";
      const partial = { ...resumed.autosaveData, owners: [{ firstName: "Explicit", lastName: "", email: "", title: "" }] };
      await persistFullStandardPublicApplicationOwnerOne({ session: resumed, autosaveData: partial, now: new Date() });
      assert.equal((await recipients()).filter((row) => row.applicationId === applicationId).length, 0);
      const afterPartial = await readSession(); assert.ok(afterPartial);
      assert.equal(afterPartial.email, "captured@example.test");
      const eligibilityTarget = { organizationId, applicationId, completionLinkId: link.id, publicSubmissionSessionId: afterPartial.id };
      if (signature) {
        assert.equal((await db.execute(sql`with ${getFullStandardSignedReviewFreezeEligibilityCtes(eligibilityTarget)} select * from signed_review_eligible`)).rows.length, 0);
      } else {
        await assert.rejects(acceptCanonicalSubmission({ target: eligibilityTarget, completionTokenHash: link.tokenHash,
          reviewedAnswers: afterPartial.autosaveData, acknowledged: true }));
      }
      assert.equal((await apps()).find((row) => row.id === applicationId)!.status, "in_progress");
      const complete = { ...afterPartial.autosaveData, owners: [{ firstName: "Explicit", lastName: "Owner", email: "owner@example.test", title: "President" }] };
      await persistFullStandardPublicApplicationOwnerOne({ session: afterPartial, autosaveData: complete, now: new Date() });
      const recipient = (await recipients()).find((row) => row.applicationId === applicationId)!;
      assert.equal(recipient.email, "owner@example.test");
      const [setup] = await db.select().from(schema.applicationPacketSetups).where(eq(schema.applicationPacketSetups.applicationId, applicationId));
      assert.equal(setup.primarySignerRecipientId, recipient.id);
      assert.equal(setup.signerIsOwner, true); assert.equal(setup.configuredOwnerCount, 1); assert.ok(setup.ownerOneInitializedAt);
      await assert.rejects(persistFullStandardPublicApplicationOwnerOne({ session: afterPartial, autosaveData: complete, now: new Date() }));
      const app = (await apps()).find((row) => row.id === applicationId)!;
      const revision = app.signingInputRevision;
      const draft = { ...app.draftData, owners: [{ ...complete.owners[0], firstName: "Updated" }] };
      assert.equal((await updateFiservApplicationDraftInputsForContext(db, { ...actor, applicationId,
        expectedDraftData: app.draftData, draftData: draft, expectedSigningAuthority: await readSigningWriteAuthority(applicationId), syncOwner: true })).ok, true);
      const updated = (await recipients()).find((row) => row.applicationId === applicationId)!;
      assert.equal(updated.id, recipient.id); assert.equal(updated.firstName, "Updated");
      if (signature) assert.equal((await apps()).find((row) => row.id === applicationId)!.signingInputRevision, revision + 1);
      phase = "revocation cannot be renewed by replay";
      await db.update(schema.individualPacketCompletionLinks).set({ revokedAt: new Date() }).where(eq(schema.individualPacketCompletionLinks.id, link.id));
      assert.equal((await ensureLink(applicationId)).publicPath, null);
      assert.equal((await links()).filter((row) => row.applicationId === applicationId).length, 1);
      assert.deepEqual(await getApplicationEntryRecoveryForContext(intent, scope), { applicationId, complete: true });
    }
    phase = "existing draft and internal partial identity";
    const oldIntent = { signature: false, operationId: randomUUID() };
    const draft = await actions.create({ signatureRequired: false, startOperationId: oldIntent.operationId, legalBusinessName: "829 existing draft LLC" });
    assert.ok(draft.applicationId);
    const applicationId = draft.applicationId;
    assert.deepEqual(await getApplicationEntryRecoveryForContext(oldIntent, scope), { applicationId, complete: false });
    const original = (await apps()).find((row) => row.id === applicationId)!;
    assert.equal((await updateFiservApplicationDraftInputsForContext(db, { ...actor, actorIsAdmin: false, actorUserId: randomUUID(), applicationId,
      expectedDraftData: original.draftData, draftData: { ...original.draftData, owners: [{ firstName: "Denied", lastName: "Owner", email: "denied@example.test" }] },
      syncOwner: true, expectedSigningAuthority: await readSigningWriteAuthority(applicationId) })).ok, false);
    assert.deepEqual((await apps()).find((row) => row.id === applicationId)!.draftData, original.draftData);
    for (const owner of [{ firstName: "Internal", lastName: "", email: "", title: "" },
      { firstName: "Internal", lastName: "Owner", email: "internal@example.test", title: "Owner" }]) {
      const app = (await apps()).find((row) => row.id === applicationId)!;
      const result = await updateFiservApplicationDraftInputsForContext(db, { ...actor, applicationId, syncOwner: true,
        expectedDraftData: app.draftData, draftData: { ...app.draftData, owners: [owner] }, expectedSigningAuthority: await readSigningWriteAuthority(applicationId) });
      assert.equal(result.ok, true);
      assert.equal((await recipients()).filter((row) => row.applicationId === applicationId).length, owner.email ? 1 : 0);
    }
    assert.ok((await ensureLink(applicationId)).publicPath);
    assert.equal((await links()).find((row) => row.applicationId === applicationId)!.setupSnapshot.recipientSigner?.email, "internal@example.test");
    const conflict = await actions.create({ signatureRequired: false, startOperationId: randomUUID(), legalBusinessName: "829 conflict LLC" });
    assert.ok(conflict.applicationId);
    await db.insert(schema.applicationRecipients).values({ organizationId, applicationId: conflict.applicationId, firstName: "Historical", lastName: "Recipient", email: "historical@example.test" });
    const conflictApp = (await apps()).find((row) => row.id === conflict.applicationId)!;
    const historical = (await recipients()).find((row) => row.applicationId === conflict.applicationId)!;
    assert.equal((await updateFiservApplicationDraftInputsForContext(db, { ...actor, applicationId: conflict.applicationId,
      expectedDraftData: conflictApp.draftData, draftData: { ...conflictApp.draftData, owners: [{ firstName: "Other", lastName: "Person", email: "other@example.test" }] },
      syncOwner: true, expectedSigningAuthority: await readSigningWriteAuthority(conflict.applicationId) })).ok, false);
    assert.equal((await ensureLink(conflict.applicationId)).publicPath, null);
    assert.deepEqual((await recipients()).find((row) => row.id === historical.id), historical);
    assert.deepEqual((await apps()).find((row) => row.id === conflict.applicationId)!.draftData, conflictApp.draftData);
    console.log("829 real creation/link/Start/Resume and Owner writers passed; no browser or controlled-concurrency claim");
  } catch (error) {
    console.error(`829 failed phase: ${phase}`);
    throw error;
  } finally {
    await db.update(schema.applicationPacketSetups).set({ primarySignerRecipientId: null }).where(eq(schema.applicationPacketSetups.organizationId, organizationId));
    await db.delete(schema.applications).where(eq(schema.applications.organizationId, organizationId));
    await db.delete(schema.organizationMemberships).where(eq(schema.organizationMemberships.organizationId, organizationId));
    await db.delete(schema.organizations).where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    assert.equal((await apps()).length, 0); assert.equal((await links()).length, 0); assert.equal((await recipients()).length, 0);
    assert.equal((await db.select().from(schema.publicSubmissionSessions).where(eq(schema.publicSubmissionSessions.organizationId, organizationId))).length, 0);
    console.log("829 synthetic row cleanup verified");
  }
}
void main().catch((error) => { console.error(error instanceof Error ? error.message : "829 failed"); process.exitCode = 1; });
