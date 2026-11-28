import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });
const localRequire = createRequire(import.meta.url);
const serverOnlyPath = localRequire.resolve("server-only");
localRequire.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
  children: [],
  paths: [],
} as unknown as NodeJS.Module;
Object.assign(globalThis, { AsyncLocalStorage });

// Match the real Next action request boundary, following the existing 728 test.
async function request<T>(path: string, task: () => Promise<T>, cookie = "") {
  const { NextRequest } = localRequire(
    "next/server",
  ) as typeof import("next/server");
  const { createRequestStoreForAPI } = localRequire(
    "next/dist/server/async-storage/request-store.js",
  ) as typeof import("next/dist/server/async-storage/request-store.js");
  const { workAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-unit-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-unit-async-storage.external.js");
  const store = createRequestStoreForAPI(
    new NextRequest(`http://localhost${path}`, { headers: { cookie } }),
    { pathname: path, search: "" },
    { tags: [], expirationsByCacheKind: new Map() },
    undefined,
    undefined,
  );
  const work = {
    route: "/forms/[slug]",
    page: "/forms/[slug]/page",
    isStaticGeneration: false,
    cacheComponentsEnabled: false,
    dev: false,
    incrementalCache: {},
    previouslyRevalidatedTags: [],
    refreshTagsByCacheKind: new Map(),
    shouldTrackFetchMetrics: false,
    buildId: "qa",
    runInCleanSnapshot: <TResult, TArgs extends unknown[]>(
      callback: (...args: TArgs) => TResult,
      ...args: TArgs
    ) => callback(...args),
    afterContext: {},
  } as unknown as Parameters<typeof workAsyncStorage.run>[0];
  return workAsyncStorage.run(work, () =>
    workUnitAsyncStorage.run(store, task),
  );
}

async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.log(
    `739 verified Development: ${target.target.projectId}/${target.target.branchId}/${target.target.databaseName}`,
  );
  process.env.DATABASE_URL = target.databaseUrl;
  const db = getDb(),
    pool = new Pool({ connectionString: target.databaseUrl, max: 3 });
  const organizationId = randomUUID(),
    userId = randomUUID();
  const { getFullStandardDraftDefaultPricing } =
    await import("@/modules/applications/full-standard-draft-pilot");
  const { createFullStandardDraftForContext } =
    await import("@/modules/applications/full-standard-draft-write");
  const { revokeApplicationCompletionAccessForContext } =
    await import("@/modules/applications/application-access-revoke");
  const { startPublicSubmissionSessionWithEmail, savePublicSubmissionSessionBusinessInfo } =
    await import("@/modules/online-forms/actions");
  const { listApplicationsForOrganization } =
    await import("@/modules/applications/queries");
  const { getActivePublicSubmissionSessionForSlug } =
    await import("@/modules/online-forms/queries");
  const { getFullStandardPublicApplicationEligibilityTarget } =
    await import("@/modules/online-forms/full-standard-public-application-eligibility");
  const { mutateWritableFullStandardPublicSession } =
    await import("@/modules/online-forms/full-standard-public-session-write");
  const { getApplicationCurrentAnswers } =
    await import("@/modules/applications/fiserv-current-answers");
  const { getApplicationActivity } =
    await import("@/modules/applications/activity");
  const { isRedirectError } = localRequire(
    "next/dist/client/components/redirect-error.js",
  ) as typeof import("next/dist/client/components/redirect-error.js");
  const { getURLFromRedirectError } = localRequire(
    "next/dist/client/components/redirect.js",
  ) as typeof import("next/dist/client/components/redirect.js");
  const scope = eq(schema.applications.organizationId, organizationId);
  let phase = "fixtures";
  async function form() {
    const [row] = await db
      .insert(schema.onlineApplicationForms)
      .values({
        organizationId,
        createdByUserId: userId,
        assignedAgentUserId: userId,
        name: "739 synthetic",
        publicTitle: "739 synthetic",
        slug: `qa-739-${randomUUID()}`,
        packetPackage: "fiserv",
        processorTarget: "fiserv",
        signatureRequired: false,
        ...getFullStandardDraftDefaultPricing("fiserv_v3"),
        status: "published",
      })
      .returning();
    assert.ok(row.slug);
    return { ...row, slug: row.slug };
  }
  async function start(slug: string, operationId: string, email = "merchant@example.test") {
    return request(`/forms/${slug}`, async () => {
      const data = new FormData();
      data.set("slug", slug);
      data.set("email", email);
      data.set("startOperationId", operationId);
      try {
        return {
          result: await startPublicSubmissionSessionWithEmail(undefined, data),
          path: null,
        };
      } catch (error) {
        if (!isRedirectError(error)) throw error;
        return { result: null, path: getURLFromRedirectError(error) };
      }
    });
  }
  async function read(path: string, cookie = "") {
    return request(
      path,
      () =>
        getActivePublicSubmissionSessionForSlug(path.slice("/forms/".length)),
      cookie,
    );
  }
  async function waitForLocks(fragment: string, count: number) {
    for (let i = 0; i < 150; i++) {
      const result = await pool.query(
        "select count(*)::int n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like $1 and pid <> pg_backend_pid()",
        [`%${fragment}%`],
      );
      if (result.rows[0].n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail(
      `Expected ${count} independent actors at ${fragment} lock barrier`,
    );
  }
  try {
    await db.insert(schema.organizations).values({
      id: organizationId,
      name: "739 synthetic",
      slug: `qa-739-${organizationId}`,
    });
    await db.insert(schema.users).values({
      id: userId,
      name: "739 synthetic",
      email: `${userId}@example.test`,
    });
    const [membership] = await db
      .insert(schema.organizationMemberships)
      .values({ organizationId, userId, role: "admin", status: "active" })
      .returning();
    const context = {
      organization: { id: organizationId },
      user: { id: userId },
      membership,
    } as unknown as AppContext;

    phase = "internal atomic receipt";
    const operationId = randomUUID();
    const internalStart = () =>
      createFullStandardDraftForContext({
        organizationId,
        userId,
        signatureRequired: false,
        startOperationId: operationId,
        legalBusinessName: "814 Original name",
        environment: { NODE_ENV: "development" },
      });
    const blocker = await pool.connect();
    await blocker.query("begin");
    await blocker.query("select id from organizations where id=$1 for update", [
      organizationId,
    ]);
    const internalAttempts = [internalStart(), internalStart()];
    try {
      await waitForLocks('insert into "applications"', 2);
    } finally {
      await blocker.query("commit");
      blocker.release();
      await Promise.allSettled(internalAttempts);
    }
    const internal = await Promise.all(internalAttempts);
    assert.ok(internal[0].applicationId);
    assert.equal(internal[0].applicationId, internal[1].applicationId);
    assert.equal(
      (await internalStart()).applicationId,
      internal[0].applicationId,
      "response-loss replay keeps identity",
    );
    assert.equal(
      (await db.select().from(schema.applications).where(scope)).length,
      1,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.applicationPacketSetups)
          .where(
            eq(schema.applicationPacketSetups.organizationId, organizationId),
          )
      ).length,
      1,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.applicationPricing)
          .where(eq(schema.applicationPricing.organizationId, organizationId))
      ).length,
      1,
    );

    phase = "814 signature acquisition and Start recovery";
    const [beforeAcquisition] = await db.select().from(schema.applications).where(eq(schema.applications.id, internal[0].applicationId!));
    assert.equal((beforeAcquisition.draftData as { business: { legalName: string } }).business.legalName, "814 Original name");
    const { acquireApplicationSignature } = await import("@/modules/applications/signature-acquisition");
    const acquisition = await acquireApplicationSignature(db, {
      applicationId: internal[0].applicationId!, organizationId, actorUserId: userId, actorIsAdmin: true,
    });
    assert.ok(acquisition, "real Add Signature acquires on the same internal Application");
    await db.update(schema.applications).set({
      draftData: { fiservApplicationFieldContractVersion: 3, documentRequestOwnershipVersion: 1,
        business: { legalName: "814 Later answer" } },
    }).where(eq(schema.applications.id, internal[0].applicationId!));
    const recovered = await internalStart();
    assert.equal(recovered.applicationId, internal[0].applicationId);
    assert.ok(recovered.applicationId && recovered.signatureAcquired);
    const [preserved] = await db.select().from(schema.applications).where(eq(schema.applications.id, internal[0].applicationId!));
    assert.equal((preserved.draftData as { business: { legalName: string } }).business.legalName, "814 Later answer");
    for (const key of ["createdByUserId", "ownerUserId", "assigneeUserId", "externalReference", "merchantId"] as const) {
      assert.equal(preserved[key], beforeAcquisition[key], `replay preserves ${key}`);
    }
    assert.equal((await db.select().from(schema.applicationPacketSetups).where(eq(schema.applicationPacketSetups.organizationId, organizationId))).length, 1);
    assert.equal((await db.select().from(schema.applicationPricing).where(eq(schema.applicationPricing.organizationId, organizationId))).length, 1);
    assert.equal((await db.select().from(schema.applications).where(scope)).length, 1);
    const [setup] = await db.select().from(schema.applicationPacketSetups)
      .where(eq(schema.applicationPacketSetups.applicationId, internal[0].applicationId!));
    assert.equal(setup.signatureRequired, true);
    assert.equal(setup.signatureAddedAt!.getTime(), new Date(acquisition.addedAt).getTime());
    assert.equal(setup.signatureAddedByUserId, userId);

    phase = "concurrent Online Start and committed replay";
    const source = await form(),
      onlineOperation = randomUUID();
    const documentRows = await import("@/modules/online-forms/document-request-rows");
    const packetDocuments = await import("@/modules/online-forms/fiserv-packet-documents");
    const sourceRequirements = await documentRows.ensureOnlineFormTemplateDocumentRequestRows({
      organizationId, onlineApplicationFormId: source.id, packetPackage: "fiserv",
    });
    await documentRows.softRemoveDocumentRequestRow({ organizationId, rowId: sourceRequirements[0].id });
    await documentRows.updateDocumentRequestRowDetails({ organizationId, rowId: sourceRequirements[1].id,
      label: sourceRequirements[1].label, requirementLevel: "requested" });
    const hold = await pool.connect();
    await hold.query("begin");
    await hold.query(
      "select id from online_application_forms where id=$1 for update",
      [source.id],
    );
    const attempts = [
      start(source.slug, onlineOperation),
      start(source.slug, onlineOperation),
    ];
    try {
      await waitForLocks("online_application_forms", 2);
    } finally {
      await hold.query("commit");
      hold.release();
      await Promise.allSettled(attempts);
    }
    const outcomes = await Promise.all(attempts);
    assert.ok(outcomes[0].path, "real Start action redirects");
    assert.equal(
      outcomes[0].path,
      outcomes[1].path,
      "both Starts return the same bound access",
    );
    assert.equal(
      (await start(source.slug, onlineOperation.toUpperCase())).path,
      outcomes[0].path,
    );
    const path = outcomes[0].path!;
    const session = await read(path);
    assert.ok(session);
    assert.equal(
      (await read(path, "tn_public_session_unrelated=stale"))?.id,
      session.id,
    );
    assert.equal(
      (await db.select().from(schema.applications).where(scope)).length,
      2,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.publicSubmissionSessions)
          .where(
            eq(schema.publicSubmissionSessions.organizationId, organizationId),
          )
      ).length,
      1,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.individualPacketCompletionLinks)
          .where(
            eq(
              schema.individualPacketCompletionLinks.organizationId,
              organizationId,
            ),
          )
      ).length,
      1,
    );
    const appId = session.sourceApplicationId!;
    const readEmailState = async () => ({
      applications: await db.select().from(schema.applications).where(scope).orderBy(schema.applications.id),
      recipients: await db.select().from(schema.applicationRecipients)
        .where(eq(schema.applicationRecipients.applicationId, appId)).orderBy(schema.applicationRecipients.id),
      sessions: await db.select().from(schema.publicSubmissionSessions)
        .where(eq(schema.publicSubmissionSessions.organizationId, organizationId)).orderBy(schema.publicSubmissionSessions.id),
      links: await db.select().from(schema.individualPacketCompletionLinks)
        .where(eq(schema.individualPacketCompletionLinks.applicationId, appId)).orderBy(schema.individualPacketCompletionLinks.id),
    });
    const initialEmailState = await readEmailState();
    const initialDraft = initialEmailState.applications.find(row => row.id === appId)!.draftData;
    assert.deepEqual(initialDraft.business, { email: "merchant@example.test" });
    assert.equal(initialDraft.owners, undefined, "Start must not initialize Owner answers");
    assert.equal(initialEmailState.recipients.length, 1);
    assert.equal(initialEmailState.recipients[0].email, "merchant@example.test");
    assert.equal(initialEmailState.sessions[0].email, "merchant@example.test");
    assert.deepEqual(initialEmailState.sessions[0].autosaveData, { fiservApplicationFieldContractVersion: 3 });
    assert.equal(getApplicationCurrentAnswers(session.autosaveData).business.email, "merchant@example.test");
    const initialQueueRow = (await listApplicationsForOrganization(context)).find(row => row.id === appId)!;
    assert.equal(initialQueueRow.publicSubmissionAutosaveData, null, "unconverted Start needs no session join for email");
    assert.equal(initialQueueRow.email, "merchant@example.test");
    assert.equal(initialQueueRow.displayEmail, "merchant@example.test");
    const applicationRequirements = await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.applicationId, appId)).orderBy(schema.documentRequestRows.id);
    assert.equal(applicationRequirements.length, sourceRequirements.length);
    assert.ok(applicationRequirements.every(row => row.scopeType === "application" && row.scopeId === appId && row.publicSubmissionSessionId === null));
    assert.equal(applicationRequirements.find(row => row.requestKey === sourceRequirements[0].requestKey)?.status, "removed");
    assert.equal(applicationRequirements.find(row => row.requestKey === sourceRequirements[1].requestKey)?.requirementLevel, "requested");
    assert.equal((await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.publicSubmissionSessionId, session.id))).length, 0);
    const documentTarget = { organizationId, applicationId: appId, publicSubmissionSessionId: session.id };
    assert.equal((await packetDocuments.getFiservPacketDocumentRows(documentTarget)).length, sourceRequirements.length - 1);
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments(documentTarget), false);
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments({ ...documentTarget, applicationId: internal[0].applicationId! }), false,
      "wrong Application must not become zero requirements and ready");
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments({ ...documentTarget, organizationId: randomUUID() }), false);
    await documentRows.updateDocumentRequestRowDetails({ organizationId, rowId: sourceRequirements[1].id,
      label: "Source changed after Start", requirementLevel: "required" });
    await documentRows.getEffectiveDocumentRequestRowsForPublicSubmission(session);
    assert.deepEqual(await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.applicationId, appId)).orderBy(schema.documentRequestRows.id), applicationRequirements);

    phase = "740 canonical public receipt writer";
    const { prepareDocumentUploadAttempt } = await import("@/modules/online-forms/document-upload-attempts");
    const { persistWritableFullStandardPublicSubmissionDocument } = await import("@/modules/online-forms/public-document-upload");
    const requestedDocument = applicationRequirements.find(row => row.status === "active" && row.requirementLevel === "required")!;
    const body = Buffer.from("740 metadata-only SQL proof");
    const file = { safeDisplayFilename: "synthetic.pdf", mimeType: "application/pdf" as const, sizeBytes: body.length,
      checksumSha256: createHash("sha256").update(body).digest("hex"), body };
    const attempt = await prepareDocumentUploadAttempt({ organizationId, applicationId: appId,
      actorKey: `public_session:${session.id}`, requestId: randomUUID(), publicSubmissionSessionId: session.id,
      documentRequestRowId: requestedDocument.id, documentType: requestedDocument.label, ...file });
    const uploadTarget = getFullStandardPublicApplicationEligibilityTarget(session);
    assert.ok(uploadTarget);
    const uploadInput = { target: uploadTarget, requestedDocument, documentType: requestedDocument.label, file,
      uploadedDocument: { attemptId: attempt.id, storageKey: attempt.storageKey, storageVersion: "metadata-only", supportingRowId: null } };
    const persisted = await persistWritableFullStandardPublicSubmissionDocument(uploadInput);
    assert.ok(persisted.ok, "real public SQL writer accepts Application-owned request");
    assert.equal(persisted.document.id, attempt.id);
    const repeated = await persistWritableFullStandardPublicSubmissionDocument(uploadInput);
    assert.ok(repeated.ok);
    assert.equal(repeated.document.id, attempt.id);
    const [uploadReceipt] = await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.id, attempt.id));
    assert.equal(uploadReceipt.documentRequestRowId, requestedDocument.id);
    assert.equal(uploadReceipt.publicSubmissionSessionId, attempt.publicSubmissionSessionId);
    assert.equal((await persistWritableFullStandardPublicSubmissionDocument({ ...uploadInput,
      target: { ...uploadTarget, applicationId: internal[0].applicationId! } })).ok, false);

    const setupSnapshot =
      session.setupSnapshot as schema.IndividualPacketSetupSnapshot;
    assert.equal(setupSnapshot.sourceMetadata?.createdFrom, "online_form");
    const before = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.id, appId));
    const pricingBefore = await db
      .select()
      .from(schema.applicationPricing)
      .where(eq(schema.applicationPricing.applicationId, appId));
    const actor = getApplicationActivity({
      ...before[0],
      createdByUserName: "Source owner",
      publicSubmission: null,
      notes: [],
      responsibilityHistory: [],
    });
    assert.equal(actor[0].actor, "Two of Swords");

    phase = "source edit/unpublish after Start";
    await db
      .update(schema.onlineApplicationForms)
      .set({
        status: "draft",
        name: "Changed source",
        publicTitle: "Changed source",
        version: 9,
      })
      .where(eq(schema.onlineApplicationForms.id, source.id));
    assert.equal((await read(path))?.sourceApplicationId, appId);
    assert.equal(
      (await start(source.slug, onlineOperation)).path,
      path,
      "receipt recovery survives source unpublish",
    );
    assert.equal(
      (await start(source.slug, randomUUID())).path,
      null,
      "new Start is denied",
    );
    assert.deepEqual(
      await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.id, appId)),
      before,
    );
    assert.deepEqual(await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.applicationId, appId)).orderBy(schema.documentRequestRows.id), applicationRequirements,
      "unpublication and receipt replay preserve initialized document identities");
    assert.deepEqual(
      await db
        .select()
        .from(schema.applicationPricing)
        .where(eq(schema.applicationPricing.applicationId, appId)),
      pricingBefore,
    );
    assert.equal(setupSnapshot.sourceMetadata?.formVersion, 1);

    phase = "ordinary save and explicit revocation";
    const eligible = getFullStandardPublicApplicationEligibilityTarget(session);
    assert.ok(eligible);
    assert.equal(
      (
        await mutateWritableFullStandardPublicSession({
          target: eligible,
          mutation: {
            kind: "progress_save",
            autosaveData: {
              ...getApplicationCurrentAnswers(session.applicationDraftData),
              business: {
                ...getApplicationCurrentAnswers(session.applicationDraftData).business,
                legalName: "739 retained",
              },
            },
          },
        })
      ).ok,
      true,
    );
    const fresh = await read(path);
    assert.ok(fresh);
    assert.deepEqual(
      fresh.applicationDraftData?.applicationEntry,
      before[0].draftData.applicationEntry,
    );
    assert.equal(getApplicationCurrentAnswers(fresh.autosaveData).business.email, "merchant@example.test");

    phase = "758 Business email edit survives receipt replay and Resume";
    const edit = new FormData();
    edit.set("slug", path.slice("/forms/".length));
    edit.set("expectedAutosaveData", JSON.stringify(fresh.autosaveData));
    edit.set("businessEmail", "edited-business@example.test");
    const saved = await request(path, () => savePublicSubmissionSessionBusinessInfo(undefined, edit));
    assert.equal(saved.saved, true, "real Business save action accepts the independent edit");
    const editedEmailState = await readEmailState();
    const editedDraft = getApplicationCurrentAnswers(editedEmailState.applications.find(row => row.id === appId)!.draftData);
    assert.equal(editedDraft.business.email, "edited-business@example.test");
    assert.equal(editedDraft.business.legalName, "739 retained", "partial edit preserves unrelated Business answers");
    assert.equal(editedDraft.owners[0].email, "");
    assert.deepEqual(editedEmailState.recipients, initialEmailState.recipients);
    assert.equal(editedEmailState.sessions[0].email, initialEmailState.sessions[0].email);
    assert.deepEqual(editedEmailState.sessions[0].autosaveData, initialEmailState.sessions[0].autosaveData);
    assert.deepEqual(editedEmailState.links, initialEmailState.links);
    assert.equal((await start(source.slug, onlineOperation, "different-start@example.test")).path, path);
    const resumed = await read(path, "tn_public_session_unrelated=stale");
    assert.ok(resumed);
    assert.equal(resumed.sourceApplicationId, appId);
    assert.equal(resumed.id, session.id);
    assert.equal(getApplicationCurrentAnswers(resumed.autosaveData).business.email, "edited-business@example.test");
    assert.deepEqual(await readEmailState(), editedEmailState,
      "receipt replay and Resume preserve all Applications, recipient/session state and grants without duplicates");
    const editedQueueRow = (await listApplicationsForOrganization(context)).find(row => row.id === appId)!;
    assert.equal(editedQueueRow.displayEmail, "edited-business@example.test");
    console.log("758 real Start/Business save/queue/Resume: creation prefill, unchanged contacts, edited answer and replay identity passed.");
    const delayedTarget =
      getFullStandardPublicApplicationEligibilityTarget(resumed);
    assert.ok(delayedTarget);
    assert.equal(
      await revokeApplicationCompletionAccessForContext(
        {
          ...context,
          organization: { ...context.organization, id: randomUUID() },
        },
        appId,
      ),
      false,
    );
    assert.equal(
      await revokeApplicationCompletionAccessForContext(context, appId),
      true,
    );
    assert.equal((await persistWritableFullStandardPublicSubmissionDocument(uploadInput)).ok, false,
      "revocation denies delayed public finalization/retry");
    assert.deepEqual((await db.select().from(schema.publicSubmissionDocuments)
      .where(eq(schema.publicSubmissionDocuments.id, attempt.id)))[0], uploadReceipt,
      "revocation does not alter an existing receipt");
    const revokedBefore = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.id, appId));
    assert.equal(await read(path), null);
    assert.equal(
      (await start(source.slug, onlineOperation)).path,
      null,
      "receipt cannot reissue revoked access",
    );
    assert.equal(
      (
        await mutateWritableFullStandardPublicSession({
          target: delayedTarget,
          mutation: {
            kind: "progress_save",
            autosaveData: { business: { legalName: "Must not save" } },
          },
        })
      ).ok,
      false,
    );
    assert.deepEqual(
      await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.id, appId)),
      revokedBefore,
    );

    phase = "unpublish wins before Start";
    const deniedSource = await form(),
      denyLock = await pool.connect();
    await denyLock.query("begin");
    await denyLock.query(
      "update online_application_forms set status='draft' where id=$1",
      [deniedSource.id],
    );
    const deniedStart = start(deniedSource.slug, randomUUID());
    try {
      await waitForLocks("online_application_forms", 1);
    } finally {
      await denyLock.query("commit");
      denyLock.release();
      await Promise.allSettled([deniedStart]);
    }
    assert.equal((await deniedStart).path, null);
    assert.equal(
      (await db.select().from(schema.applications).where(scope)).length,
      2,
    );

    phase = "Start wins before unpublish";
    const winningSource = await form(),
      creatorLock = await pool.connect();
    await creatorLock.query("begin");
    await creatorLock.query(
      "select id from organization_memberships where id=$1 for update",
      [membership.id],
    );
    const winningStart = start(winningSource.slug, randomUUID());
    let unpublish = Promise.resolve();
    try {
      await waitForLocks("organization_memberships", 1);
      unpublish = db
        .update(schema.onlineApplicationForms)
        .set({ status: "draft" })
        .where(eq(schema.onlineApplicationForms.id, winningSource.id))
        .then(() => undefined);
      await waitForLocks("online_application_forms", 1);
    } finally {
      await creatorLock.query("commit");
      creatorLock.release();
      await Promise.allSettled([winningStart, unpublish]);
    }
    const winner = await winningStart;
    await unpublish;
    assert.ok(winner.path);
    assert.ok(await read(winner.path));
    const expiring = await read(winner.path);
    assert.ok(expiring);
    await db
      .update(schema.individualPacketCompletionLinks)
      .set({ tokenExpiresAt: new Date(0) })
      .where(
        eq(
          schema.individualPacketCompletionLinks.id,
          expiring.individualPacketCompletionLinkId!,
        ),
      );
    assert.equal(await read(winner.path), null);
    console.log(
      "739 real Start action: internal/Online concurrency, committed replay, publication orderings, provenance, ordinary save, revocation, expiry and tenant denial passed.",
    );
  } catch (error) {
    console.error(`739 failed phase: ${phase}`);
    console.error(
      error instanceof Error ? error.message.split("\n")[0] : "Unknown failure",
    );
    const cause = (error as { cause?: { code?: string; constraint?: string } })
      .cause;
    if (cause)
      console.error({ code: cause.code, constraint: cause.constraint });
    throw error;
  } finally {
    await db.delete(schema.documentUploadAttempts).where(eq(schema.documentUploadAttempts.organizationId, organizationId));
    await db
      .delete(schema.applicationPacketSetups)
      .where(eq(schema.applicationPacketSetups.organizationId, organizationId));
    await db.delete(schema.applications).where(scope);
    await db
      .delete(schema.onlineApplicationForms)
      .where(eq(schema.onlineApplicationForms.organizationId, organizationId));
    await db
      .delete(schema.organizations)
      .where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const residue = await db.execute<{
      count: number;
    }>(sql`select count(*)::int as count from applications where organization_id=${organizationId}
      union all select count(*)::int from public_submission_sessions where organization_id=${organizationId}
      union all select count(*)::int from individual_packet_completion_links where organization_id=${organizationId}
      union all select count(*)::int from document_request_rows where organization_id=${organizationId}
      union all select count(*)::int from document_upload_attempts where organization_id=${organizationId}
      union all select count(*)::int from public_submission_documents where organization_id=${organizationId}`);
    assert.ok(residue.rows.every((row) => row.count === 0));
    await pool.end();
    console.log("739 scoped fixture cleanup: zero residue.");
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error
      ? `${error.name}: ${error.message.split("\n")[0]}`
      : "739 integration failed",
  );
  process.exitCode = 1;
});
