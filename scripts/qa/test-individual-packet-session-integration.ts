import { documentUploadActionHarness } from "./document-upload-action-harness";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { config } from "dotenv";
import {
  and,
  eq,
  sql,
} from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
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
async function runWithRequestContext<T>({
  path,
  cookie,
  task,
}: {
  path: string;
  cookie: string;
  task: () => Promise<T>;
}) {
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
  const request = new NextRequest(`http://localhost${path}`, {
    headers: { cookie },
  });
  const requestStore = createRequestStoreForAPI(
    request,
    { pathname: path, search: "" },
    { tags: [], expirationsByCacheKind: new Map() },
    undefined,
    undefined,
  );
  const workStore = {
    route: "/forms/packet/[token]",
    page: "/forms/packet/[token]/page",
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

  return workAsyncStorage.run(workStore, () =>
    workUnitAsyncStorage.run(requestStore, task),
  );
}

async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  process.env.DATABASE_URL = target.databaseUrl;
  const db = getDb();
  const tokens = await import("@/modules/online-forms/session-tokens");
  const queries = await import("@/modules/online-forms/queries");
  const actions = await import("@/modules/online-forms/actions");
  const packet =
    await import("@/modules/online-forms/individual-packet-session");
  const { snapshotApplicationDocumentRequestsToSession } =
    await import("@/modules/online-forms/document-request-rows");
  const { isRedirectError } = localRequire(
    "next/dist/client/components/redirect-error.js",
  ) as typeof import("next/dist/client/components/redirect-error.js");
  const { cookies } = localRequire(
    "next/headers",
  ) as typeof import("next/headers");
  const organizationId = randomUUID(),
    userId = randomUUID();
  const pool = new Pool({ connectionString: target.databaseUrl, max: 2 });
  const ids: string[] = [];
  const contexts: Array<{
    id: string;
    applicationId: string;
    organizationId: string;
    tokenHash: string;
    token: string;
  }> = [];
  async function fixture(canonicalFiserv = true, version: 2 | 3 = 3, newApplication = false) {
    let applicationId: string = randomUUID();
    const id = randomUUID(),
      token = tokens.generatePublicCompletionLinkToken();
    if (newApplication) {
      const { createFullStandardDraftForContext } = await import("@/modules/applications/full-standard-draft-write");
      const created = await createFullStandardDraftForContext({ organizationId, userId, signatureRequired: false,
        environment: { FULL_STANDARD_DRAFT_PILOT_ENABLED: "1", FULL_STANDARD_DRAFT_PILOT_USER_IDS: userId } });
      assert.ok(created.applicationId);
      applicationId = created.applicationId;
    } else {
      await db.insert(schema.applications).values({
        id: applicationId,
        organizationId,
        createdByUserId: userId,
        ownerUserId: userId,
        assigneeUserId: userId,
        status: "draft",
        processorTarget: "fiserv",
        draftData: { fiservApplicationFieldContractVersion: version },
      });
      await db.insert(schema.applicationPacketSetups).values({
        organizationId,
        applicationId,
        packetPackage: "fiserv",
        signatureRequired: false,
      });
    }
    if (!newApplication) await db.insert(schema.applicationPricing).values({ organizationId, applicationId,
      pricingMode: "custom", pricingData: { pricingContract: version === 3 ? "fiserv_v3" : "fiserv_v2" } });
    ids.push(applicationId);
    const setupSnapshot = {
      sourceType: "individual_packet" as const,
      sourceLabel: "728 synthetic",
      processorTarget: "fiserv",
      productType: "payment_processing",
      packetPackage: "fiserv",
      signatureRequired: false,
      fiservApplicationFieldContractVersion: version,
      sourceMetadata: {
        createdFrom: canonicalFiserv ? "applications_detail" as const : "applications_new" as const,
        mode: "individual_packet" as const,
      },
    };
    const link = {
      id,
      applicationId,
      organizationId,
      tokenHash: tokens.hashPublicCompletionLinkToken(token),
      token,
    };
    await db.insert(schema.individualPacketCompletionLinks).values({
      ...link,
      createdByUserId: userId,
      assignedAgentUserId: userId,
      setupSnapshot,
    });
    contexts.push(link);
    return link;
  }
  // Derive the actual context syntax; never report bearer URLs/credentials.
  const { getPacketCompletionContextKey } =
    await import("@/modules/online-forms/public-paths");
  const read = (link: (typeof contexts)[number], cookie = "") =>
    runWithRequestContext({
      path: `/forms/packet/${link.token}`,
      cookie,
      task: () =>
        queries.getActivePublicSubmissionSessionForSlug(
          getPacketCompletionContextKey(link.token),
        ),
    });
  async function start(link: (typeof contexts)[number], cookie = "") {
    return runWithRequestContext({
      path: `/forms/packet/${link.token}`,
      cookie,
      task: async () => {
        const data = new FormData();
        data.set("slug", getPacketCompletionContextKey(link.token));
        data.set("email", "merchant@example.test");
        try {
          return {
            state: await actions.startPublicSubmissionSessionWithEmail(
              undefined,
              data,
            ),
            cookie: "",
          };
        } catch (error) {
          if (!isRedirectError(error)) throw error;
          const store = await cookies();
          return {
            state: null,
            cookie: store
              .getAll()
              .map((c) => `${c.name}=${c.value}`)
              .join("; "),
          };
        }
      },
    });
  }
  try {
    await db.insert(schema.organizations).values({
      id: organizationId,
      name: "728 synthetic",
      slug: `qa-728-${organizationId}`,
    });
    await db.insert(schema.users).values({
      id: userId,
      name: "728 synthetic",
      email: `${userId}@example.test`,
    });
    const [membership] = await db
      .insert(schema.organizationMemberships)
      .values({
        organizationId,
        userId,
        role: "admin",
        status: "active",
        canRevealSensitiveData: true,
      })
      .returning({ id: schema.organizationMemberships.id });
    // the related implementation: actual canonical Start preserves persisted package overrides.
    const canonical = await fixture(true, 3);
    const requestRows = await import("@/modules/online-forms/document-request-rows");
    const seeded = await requestRows.ensureApplicationDocumentRequestRows({
      organizationId, applicationId: canonical.applicationId, packetPackage: "fiserv",
    });
    await requestRows.softRemoveDocumentRequestRow({ organizationId, rowId: seeded[0].id });
    await requestRows.updateDocumentRequestRowDetails({
      organizationId, rowId: seeded[1].id, label: seeded[1].label, requirementLevel: "requested",
    });
    // Metadata-only fixture: Start must not move even an existing removed-row file.
    const [removedFile] = await db.insert(schema.publicSubmissionDocuments).values({
      organizationId, applicationId: canonical.applicationId, documentRequestRowId: seeded[0].id,
      requirementKey: seeded[0].requestKey, documentType: seeded[0].requestKey,
      safeDisplayFilename: "synthetic.pdf", mimeType: "application/pdf", sizeBytes: 1,
      storageKey: `qa/730/${organizationId}/removed`, uploadedAt: new Date(),
    }).returning();
    const [historicalLink] = await db.insert(schema.publicDocumentUploadLinks).values({
      organizationId, applicationId: canonical.applicationId, requestScopeType: "application", requestScopeId: canonical.applicationId,
      createdByUserId: userId, tokenHash: tokens.hashDocumentPublicUploadToken(randomUUID()), tokenExpiresAt: new Date(0),
    }).returning();
    const [historicalRound] = await db.insert(schema.documentRequestRounds).values({ organizationId, applicationId: canonical.applicationId,
      publicDocumentUploadLinkId: historicalLink.id, status: "expired", activatedAt: new Date(0), expiresAt: new Date(0) }).returning();
    const [historicalItem] = await db.insert(schema.documentRequestRoundItems).values({ organizationId,
      documentRequestRoundId: historicalRound.id, documentRequestRowId: seeded[1].id }).returning();
    const [historicalReceipt] = await db.insert(schema.publicSubmissionDocuments).values({
      organizationId, applicationId: canonical.applicationId, documentRequestRowId: seeded[1].id,
      documentRequestRoundId: historicalRound.id, documentRequestRoundItemId: historicalItem.id,
      requirementKey: seeded[1].requestKey, documentType: seeded[1].label, safeDisplayFilename: "synthetic.pdf",
      mimeType: "application/pdf", sizeBytes: 1, storageKey: `qa/740/${organizationId}/historical`, uploadedAt: new Date(),
    }).returning();
    assert.equal((await start(canonical)).state, null);
    const [canonicalSession] = await db.select().from(schema.publicSubmissionSessions)
      .where(eq(schema.publicSubmissionSessions.individualPacketCompletionLinkId, canonical.id));
    assert.ok(canonicalSession);
    const [historicalApplication] = await db.select().from(schema.applications).where(eq(schema.applications.id, canonical.applicationId));
    assert.equal(historicalApplication.draftData.documentRequestOwnershipVersion, undefined,
      "unmarked historical v3 Start must not establish a document ownership marker");
    const canonicalInventory = await requestRows.getEffectiveDocumentRequestRowsForPublicSubmission({
      id: canonicalSession.id, organizationId, formSnapshot: canonicalSession.formSnapshot,
    });
    assert.equal(canonicalInventory.length, 4, "default ensure must not resurrect removed row");
    assert.equal(canonicalInventory.find((r) => r.requestKey === seeded[1].requestKey)?.requirementLevel, "requested");
    const [tombstone] = await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.publicSubmissionSessionId, canonicalSession.id));
    assert.ok(tombstone);
    assert.deepEqual((await db.select().from(schema.publicSubmissionDocuments)
      .where(eq(schema.publicSubmissionDocuments.id, removedFile.id)))[0], removedFile);
    assert.equal((await start(canonical)).state, null, "repeat Start preserves existing workspace");
    assert.equal((await db.select().from(schema.publicSubmissionSessions)
      .where(eq(schema.publicSubmissionSessions.individualPacketCompletionLinkId, canonical.id))).length, 1);

    // The actual legacy writer reproduces 663. Readers must preserve, not heal, it.
    const [splitReceipt] = await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.id, historicalReceipt.id));
    assert.notEqual(splitReceipt.documentRequestRowId, historicalItem.documentRequestRowId);
    assert.equal(splitReceipt.documentRequestRoundItemId, historicalItem.id);
    assert.equal(splitReceipt.id, historicalReceipt.id);
    const historicalState = await requestRows.getApplicationDocumentStateWithFiles({ organizationId,
      applicationId: canonical.applicationId, packetPackage: "fiserv", publicSubmissionSession: canonicalSession });
    assert.ok(historicalState.requestedRows.some(row => row.id === splitReceipt.documentRequestRowId && row.files.some(file => file.id === splitReceipt.id)));
    assert.deepEqual((await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.id, splitReceipt.id)))[0], splitReceipt);
    assert.deepEqual((await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.id, historicalItem.id)))[0], historicalItem);
    assert.deepEqual((await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.id, historicalRound.id)))[0], historicalRound);
    assert.deepEqual((await db.select().from(schema.publicDocumentUploadLinks).where(eq(schema.publicDocumentUploadLinks.id, historicalLink.id)))[0], historicalLink);

    // The R1/R2 history remains readable, but its newest-round projection is
    // not mutation authority when two active rounds claim the same link.
    const publicLinks = await import("@/modules/online-forms/document-public-upload-links");
    const publicUploads = await import("@/modules/online-forms/document-public-upload");
    const ambiguousToken = tokens.generateDocumentPublicUploadToken();
    const [ambiguousLink] = await db.insert(schema.publicDocumentUploadLinks).values({
      organizationId, applicationId: canonical.applicationId, requestScopeType: "application", requestScopeId: canonical.applicationId,
      tokenHash: tokens.hashDocumentPublicUploadToken(ambiguousToken), createdByUserId: userId,
    }).returning();
    const ambiguousRounds = await db.insert(schema.documentRequestRounds).values([0, 1].map(offset => ({
      organizationId, applicationId: canonical.applicationId, publicDocumentUploadLinkId: ambiguousLink.id,
      activatedAt: new Date(Date.now() + offset),
    }))).returning();
    const ambiguousItems = await db.insert(schema.documentRequestRoundItems).values(ambiguousRounds.map(round => ({
      organizationId, documentRequestRoundId: round.id, documentRequestRowId: historicalItem.documentRequestRowId,
    }))).returning();
    const projection = await publicLinks.resolveDocumentPublicUploadLinkByToken({ token: ambiguousToken });
    assert.equal(projection.state, "active", "historical read projection remains available");
    assert.equal((await publicLinks.resolveDocumentPublicUploadLinkByToken({ token: ambiguousToken, forMutation: true })).state, "invalid");
    const denied = await publicUploads.handleDocumentPublicUploadRequest({ token: ambiguousToken,
      request: new Request("http://localhost/documents", { method: "POST", body: new FormData() }) });
    assert.equal(denied.status, 403, "ambiguous historical round cannot authorize upload");
    assert.deepEqual((await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.id, splitReceipt.id)))[0], splitReceipt);
    for (const round of ambiguousRounds) assert.deepEqual((await db.select().from(schema.documentRequestRounds)
      .where(eq(schema.documentRequestRounds.id, round.id)))[0], round);
    for (const item of ambiguousItems) assert.deepEqual((await db.select().from(schema.documentRequestRoundItems)
      .where(eq(schema.documentRequestRoundItems.id, item.id)))[0], item);

    // Only the new Product creation writer establishes canonical ownership.
    const owned = await fixture(true, 3, true);
    const ownedRows = await requestRows.ensureApplicationDocumentRequestRows({ organizationId, applicationId: owned.applicationId, packetPackage: "fiserv" });
    await requestRows.softRemoveDocumentRequestRow({ organizationId, rowId: ownedRows[0].id });
    const rowsBefore = await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.applicationId, owned.applicationId)).orderBy(schema.documentRequestRows.id);
    const [documentLink] = await db.insert(schema.publicDocumentUploadLinks).values({
      organizationId, applicationId: owned.applicationId, requestScopeType: "application", requestScopeId: owned.applicationId,
      createdByUserId: userId, tokenHash: tokens.hashDocumentPublicUploadToken(randomUUID()),
    }).returning();
    const [round] = await db.insert(schema.documentRequestRounds).values({ organizationId, applicationId: owned.applicationId,
      publicDocumentUploadLinkId: documentLink.id, activatedAt: new Date(), createdByUserId: userId }).returning();
    const [item] = await db.insert(schema.documentRequestRoundItems).values({ organizationId, documentRequestRoundId: round.id,
      documentRequestRowId: ownedRows[1].id }).returning();
    const [receipt] = await db.insert(schema.publicSubmissionDocuments).values({
      organizationId, applicationId: owned.applicationId, documentRequestRowId: ownedRows[1].id,
      documentRequestRoundId: round.id, documentRequestRoundItemId: item.id,
      requirementKey: ownedRows[1].requestKey, documentType: ownedRows[1].label,
      safeDisplayFilename: "synthetic.pdf", mimeType: "application/pdf", sizeBytes: 1,
      storageKey: `qa/740/${organizationId}/metadata-only`, uploadedAt: new Date(),
    }).returning();
    const uploadAttempts = await import("@/modules/online-forms/document-upload-attempts");
    const pending = await uploadAttempts.prepareDocumentUploadAttempt({
      organizationId, applicationId: owned.applicationId, actorKey: `internal_user:${userId}`,
      requestId: randomUUID(), publicSubmissionSessionId: null, documentRequestRowId: ownedRows[2].id,
      documentType: ownedRows[2].label, safeDisplayFilename: "synthetic.pdf", mimeType: "application/pdf", sizeBytes: 1,
    });
    const ownedStart = await start(owned);
    assert.equal(ownedStart.state, null);
    const ownedSession = await read(owned, ownedStart.cookie);
    assert.ok(ownedSession);
    assert.equal((await read(owned))?.id, ownedSession.id, "another browser resumes the same runtime");
    const packetDocuments = await import("@/modules/online-forms/fiserv-packet-documents");
    const target = { organizationId, applicationId: owned.applicationId, publicSubmissionSessionId: ownedSession.id };
    const visibleRows = await packetDocuments.getFiservPacketDocumentRows(target);
    assert.deepEqual(visibleRows.map(row => row.id).sort(), rowsBefore.filter(row => row.status === "active").map(row => row.id).sort());
    assert.deepEqual(await db.select().from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.applicationId, owned.applicationId)).orderBy(schema.documentRequestRows.id), rowsBefore);
    assert.equal((await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.publicSubmissionSessionId, ownedSession.id))).length, 0);
    assert.deepEqual((await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.id, receipt.id)))[0], receipt);
    assert.deepEqual((await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.id, item.id)))[0], item);
    assert.deepEqual((await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.id, round.id)))[0], round);
    assert.deepEqual((await db.select().from(schema.publicDocumentUploadLinks).where(eq(schema.publicDocumentUploadLinks.id, documentLink.id)))[0], documentLink);
    assert.equal((await packetDocuments.getFiservPacketDocumentReceipts(target))[0]?.id, receipt.id,
      "pre-Start receipt remains visible without acquiring session ownership");
    const roundReaders = await import("@/modules/online-forms/document-request-rounds");
    const finalize = documentUploadActionHarness({
      ...schema, ...uploadAttempts, ...requestRows, ...roundReaders, and, eq,
      getDb: () => db,
      PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER: "vercel_blob",
      deletePrivatePublicSubmissionDocument: async ({ attemptId }: { attemptId: string }) => {
        await uploadAttempts.abandonDocumentUploadAttempt(attemptId, {
          organizationId, applicationId: owned.applicationId, actorKey: `internal_user:${userId}`,
        });
      },
      getMutableApplicationDocumentScope: async (id: string) => id === owned.applicationId ? {
        scope: { organizationId, scopeType: "application", scopeId: owned.applicationId },
        application: { id: owned.applicationId, draftData: { documentRequestOwnershipVersion: 1 } },
        appContext: { user: { id: userId } }, publicSubmission: ownedSession,
      } : { error: "Denied" },
      // Metadata-only substitute; the actual action and SQL/attempt trigger run.
      validateDirectUploadedPrivateDocument: async () => ({ ok: true, file: {
        safeDisplayFilename: pending.safeDisplayFilename, mimeType: pending.mimeType, sizeBytes: pending.sizeBytes,
        storageKey: pending.storageKey, storageVersion: null, checksumSha256: null,
      } }),
    });
    const finalizeInput = { applicationId: owned.applicationId, rowId: ownedRows[2].id, blob: {
      attemptId: pending.id, pathname: pending.storageKey, originalFilename: pending.safeDisplayFilename, sizeBytes: 1,
    } };
    assert.equal((await finalize.finalizeAgentDocumentUploadToRequestRowAction(finalizeInput)).error, null);
    const committedPending = await uploadAttempts.getCommittedUploadDocument(pending.id);
    assert.equal(committedPending?.documentRequestRowId, pending.documentRequestRowId);
    assert.equal(committedPending?.publicSubmissionSessionId, null, "Start cannot replace preparation context with the current session");
    assert.equal(committedPending?.applicationId, pending.applicationId);
    assert.equal(committedPending?.documentType, pending.documentType);
    assert.equal((await finalize.finalizeAgentDocumentUploadToRequestRowAction(finalizeInput)).error, null);
    assert.deepEqual(await uploadAttempts.getCommittedUploadDocument(pending.id), committedPending);

    for (const row of visibleRows) await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: row.id,
      label: row.label, requirementLevel: "requested" });
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments(target), true, "zero required is valid");
    assert.notEqual((await requestRows.getEffectiveDocumentRequestPolicyPropsForPublicSubmission(ownedSession, "fiserv")).unavailable, true,
      "genuine zero-required policy stays available");
    await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: ownedRows[1].id,
      label: ownedRows[1].label, requirementLevel: "required" });
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments(target), true, "original receipt satisfies the exact row");
    await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: ownedRows[3].id,
      label: ownedRows[3].label, requirementLevel: "required" });
    assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments(target), false);
    const foreign = await fixture(true, 3);
    const foreignOrganizationId = randomUUID();
    await db.insert(schema.organizations).values({ id: foreignOrganizationId, name: "740 foreign synthetic", slug: `qa-${foreignOrganizationId}` });
    // Contradictory claims must not disappear into a valid zero-requirements set.
    // Restore every exact tuple before progressing to the next fault or cleanup.
    try {
      for (const fault of [
        { applicationId: foreign.applicationId }, { scopeId: foreign.applicationId },
        { scopeType: "public_submission_session" }, { publicSubmissionSessionId: ownedSession.id },
        { organizationId: foreignOrganizationId }, { applicationId: null },
      ]) {
        await db.update(schema.documentRequestRows).set(fault).where(eq(schema.documentRequestRows.id, ownedRows[3].id));
        assert.equal(await packetDocuments.hasRequiredFiservPacketDocuments(target), false);
        assert.equal((await requestRows.getEffectiveDocumentRequestPolicyPropsForPublicSubmission(ownedSession, "fiserv")).unavailable, true,
          "contradictory authority must render unavailable, never an empty ready packet");
        const ready: { rows: { n: number }[] } = await db.execute<{ n: number }>(sql`with eligible as (select ${ownedSession.id}::uuid as public_submission_session_id),
          ${packetDocuments.fiservPacketDocumentReadinessCtes(target, sql`eligible`)}
          select count(*)::int n from packet_documents_ready`);
        assert.equal(ready.rows[0].n, 0, "contradictory ownership cannot admit completion/signing");
        await db.update(schema.documentRequestRows).set({ applicationId: owned.applicationId, scopeId: owned.applicationId,
          scopeType: "application", publicSubmissionSessionId: null, organizationId })
          .where(eq(schema.documentRequestRows.id, ownedRows[3].id));
      }
    } finally {
      await db.update(schema.documentRequestRows).set({ applicationId: owned.applicationId, scopeId: owned.applicationId,
        scopeType: "application", publicSubmissionSessionId: null, organizationId })
        .where(eq(schema.documentRequestRows.id, ownedRows[3].id));
      await db.delete(schema.organizations).where(eq(schema.organizations.id, foreignOrganizationId));
    }
    // Real document Submit: exact snapshot authority is checked again by the
    // durable writer. These fixtures use optional rows, not synthetic receipts.
    const emailKeys = ["RESEND_API_KEY", "PAYLINE_EMAIL_FROM", "PAYLINE_EMAIL_REPLY_TO", "PAYLINE_INTERNAL_NOTIFICATION_TO"];
    const savedEmail = emailKeys.map(key => [key, process.env[key]] as const);
    for (const key of emailKeys) delete process.env[key];
    try {
      for (const marked of [false, true]) {
        for (const fault of ["none", "ambiguity", "revoked", "expired", "required", "membership"] as const) {
          // Create reuses a stable link, so each fault needs its own Application.
          const packetFixture = await fixture(true, marked ? 3 : 2, marked);
          const requests = await requestRows.ensureApplicationDocumentRequestRows({ organizationId, applicationId: packetFixture.applicationId, packetPackage: "fiserv" });
          await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: requests[0].id, label: requests[0].label, requirementLevel: "requested" });
          const grant = await publicLinks.createDocumentPublicUploadLink({ organizationId, applicationId: packetFixture.applicationId, createdByUserId: userId });
          assert.ok(grant);
          const activeRounds = await db.select().from(schema.documentRequestRounds).where(and(
            eq(schema.documentRequestRounds.organizationId, organizationId),
            eq(schema.documentRequestRounds.applicationId, packetFixture.applicationId),
            eq(schema.documentRequestRounds.publicDocumentUploadLinkId, grant.link.id),
            eq(schema.documentRequestRounds.status, "active"),
          ));
          assert.equal(activeRounds.length, 1, "link creation must provide exactly one active round");
          const [round] = activeRounds;
          const [item] = await db.insert(schema.documentRequestRoundItems).values({ organizationId, documentRequestRoundId: round.id, documentRequestRowId: requests[0].id }).returning();
          const resolved = await publicLinks.resolveDocumentPublicUploadLinkByToken({ token: grant.rawToken, forMutation: true });
          assert.equal(resolved.state, "active");
          assert.ok("serverAccess" in resolved);
          assert.equal(resolved.serverAccess.applicationId, packetFixture.applicationId);
          assert.equal(resolved.serverAccess.linkId, grant.link.id);
          assert.deepEqual(resolved.serverAccess.documentRows.map(row => ({
            roundId: row.documentRequestRoundId, itemId: row.documentRequestRoundItemId, requestId: row.documentRequestRowId,
          })), [{ roundId: round.id, itemId: item.id, requestId: requests[0].id }]);
          const applicationBefore = (await db.select().from(schema.applications).where(eq(schema.applications.id, packetFixture.applicationId)))[0];
          if (fault === "none") {
            const response = await publicUploads.handleDocumentPublicUploadSubmit({ token: grant.rawToken });
            assert.equal(response.status, 200);
            const [submittedRound] = await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.id, round.id));
            assert.equal(submittedRound.status, "submitted");
            assert.ok(submittedRound.submittedAt instanceof Date);
            assert.ok(Number.isFinite(submittedRound.submittedAt.getTime()));
          } else {
            if (fault === "ambiguity") await db.insert(schema.documentRequestRounds).values({ organizationId,
              applicationId: packetFixture.applicationId, publicDocumentUploadLinkId: grant.link.id, activatedAt: new Date() });
            if (fault === "revoked") await publicLinks.revokeDocumentPublicUploadLink({ organizationId, linkId: grant.link.id });
            if (fault === "expired") await db.update(schema.documentRequestRounds).set({ expiresAt: new Date(0) }).where(eq(schema.documentRequestRounds.id, round.id));
            if (fault === "required") await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: requests[0].id, label: requests[0].label, requirementLevel: "required" });
            if (fault === "membership") await db.update(schema.documentRequestRoundItems).set({ status: "removed" }).where(eq(schema.documentRequestRoundItems.id, item.id));
            const [roundBeforeRejection] = await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.id, round.id));
            assert.equal(await publicLinks.markDocumentPublicUploadLinkSubmitted({ access: resolved.serverAccess,
              tokenHash: tokens.hashDocumentPublicUploadToken(grant.rawToken) }), null);
            const [roundAfterRejection] = await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.id, round.id));
            assert.equal(roundAfterRejection.status, "active");
            assert.deepEqual(roundAfterRejection, roundBeforeRejection, "rejected Submit cannot change the round");
            if (fault === "required") await requestRows.updateDocumentRequestRowDetails({ organizationId, rowId: requests[0].id, label: requests[0].label, requirementLevel: "requested" });
          }
          assert.deepEqual((await db.select().from(schema.applications).where(eq(schema.applications.id, packetFixture.applicationId)))[0], applicationBefore,
            "document round submission cannot submit or change the Application");
        }
      }
    } finally {
      for (const [key, value] of savedEmail) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    const unknown = await fixture(true, 3);
    await db.update(schema.applications).set({ draftData: { fiservApplicationFieldContractVersion: 3, documentRequestOwnershipVersion: 2 } })
      .where(eq(schema.applications.id, unknown.applicationId));
    assert.notEqual((await start(unknown)).state, null, "unknown ownership cannot Start");
    assert.equal((await db.select().from(schema.publicSubmissionSessions)
      .where(eq(schema.publicSubmissionSessions.individualPacketCompletionLinkId, unknown.id))).length, 0);

    console.log("740 real packet Start/Resume retains Application request, receipt and round identities; exact receipt readiness passed (metadata fixture, no Blob claim).");

    const link = await fixture();
    const browserA = await start(link);
    assert.equal(browserA.state, null, "first Start redirects");
    assert.ok(browserA.cookie, "creator receives original continuity cookie");
    const a = await read(link, browserA.cookie);
    assert.ok(a);
    const initialCountry = await db.select().from(schema.applicationCountryObservations)
      .where(eq(schema.applicationCountryObservations.applicationId, link.applicationId));
    assert.equal(initialCountry.length, 1, "Successful initial contact records the first public action");
    assert.equal(initialCountry[0].action, "start");
    assert.equal(initialCountry[0].publicSubmissionSessionId, a.id);
    assert.equal(initialCountry[0].country, null, "Absent Vercel country remains unknown");
    assert.equal(
      (await read(link))?.id,
      a.id,
      "Browser B resolves without cookie",
    );
    assert.equal((await start(link)).state, null, "lost-cookie/retry resumes");
    assert.deepEqual(await db.select().from(schema.applicationCountryObservations)
      .where(eq(schema.applicationCountryObservations.applicationId, link.applicationId)), initialCountry,
      "Reads and resumed Start cannot replace the first action or add observations");
    assert.equal(
      (await read(link, browserA.cookie))?.id,
      a.id,
      "Browser A remains valid",
    );
    const ordinary = {
      ...a.autosaveData,
      business: {
        ...(a.autosaveData.business as Record<string, unknown>),
        legalName: "Synthetic saved progress",
      },
    };
    const { mutateWritableFullStandardPublicSession } = await import("@/modules/online-forms/full-standard-public-session-write");
    const { getFullStandardPublicApplicationEligibilityTarget } = await import("@/modules/online-forms/full-standard-public-application-eligibility");
    const writeTarget = getFullStandardPublicApplicationEligibilityTarget(a);
    assert.ok(writeTarget);
    assert.equal((await mutateWritableFullStandardPublicSession({ target: writeTarget,
      mutation: { kind: "progress_save", autosaveData: ordinary } })).ok, true);
    assert.equal((await mutateWritableFullStandardPublicSession({ target: writeTarget,
      mutation: { kind: "progress_save", autosaveData: { ...a.autosaveData, processing: { monthlyVolume: "10" } } } })).ok,
      false, "stale whole-object save rejected");
    for (const save of [
      actions.savePublicSubmissionSessionBusinessInfo,
      actions.savePublicSubmissionSessionOwnersInfo,
      actions.savePublicSubmissionSessionProcessingProfile,
    ]) {
      const data = new FormData();
      data.set("slug", getPacketCompletionContextKey(link.token));
      data.set("expectedAutosaveData", JSON.stringify(a.autosaveData));
      const stale = await runWithRequestContext<{
        saved?: boolean;
        formError: string | null;
      }>({
        path: `/forms/packet/${link.token}`,
        cookie: "",
        task: () => save(undefined, data),
      });
      assert.equal(stale.saved, undefined);
      assert.ok(
        stale.formError?.startsWith("Progress changed"),
        "old browser snapshot rejected before ordinary-field validation",
      );
    }
    const b = await read(link);
    assert.ok(b);
    assert.equal((b.autosaveData.business as { legalName: string }).legalName, "Synthetic saved progress");
    assert.equal((await mutateWritableFullStandardPublicSession({ target: writeTarget,
      mutation: { kind: "progress_save", autosaveData: ordinary } })).ok, false,
      "stale canonical authority cannot mutate the Application");
    const freshForm = new FormData();
    freshForm.set("slug", getPacketCompletionContextKey(link.token));
    freshForm.set("expectedAutosaveData", JSON.stringify(b.autosaveData));
    const fresh = await runWithRequestContext({
      path: `/forms/packet/${link.token}`,
      cookie: "",
      task: () =>
        actions.savePublicSubmissionSessionBusinessInfo(undefined, freshForm),
    });
    assert.equal(
      fresh.formError,
      null,
      "current browser snapshot reaches the canonical partial-save path",
    );
    assert.equal(fresh.saved, true, "canonical partial save does not demand completion fields");
    await runWithRequestContext({
      path: `/forms/packet/${link.token}`,
      cookie: "",
      task: async () => {
        const data = new FormData();
        data.set("slug", getPacketCompletionContextKey(link.token));
        data.set("email", "merchant@example.test");
        await assert.rejects(
          () => actions.capturePublicSubmissionSessionEmail(undefined, data),
          isRedirectError,
        );
      },
    });
    const afterEmail = await read(link, browserA.cookie);
    assert.equal(
      afterEmail?.status,
      "in_progress",
      "email capture preserves progress status",
    );
    assert.equal((afterEmail?.autosaveData.business as { legalName: string }).legalName, "Synthetic saved progress",
      "email capture preserves Application-owned progress");
    const bank = await import("@/modules/online-forms/bank-account-records");
    await bank.upsertPublicSubmissionBankAccount({
      organizationId,
      publicSubmissionSessionId: a.id,
      accountHolderName: "Synthetic",
      bankName: "Synthetic",
      accountType: "checking",
      routingNumber: "021000021",
      accountNumber: "1234567890",
    });
    const summary = await runWithRequestContext({
      path: `/forms/packet/${link.token}`,
      cookie: "",
      task: () =>
        queries.getCurrentPublicSubmissionBankSummaryForSlug(
          getPacketCompletionContextKey(link.token),
        ),
    });
    assert.ok(summary);
    assert.equal(JSON.stringify(summary).includes("1234567890"), false);
    assert.equal(JSON.stringify(summary).includes("021000021"), false);
    assert.equal(summary.accountLast4, "7890");
    const rows = await db
      .select()
      .from(schema.publicSubmissionSessions)
      .where(
        eq(
          schema.publicSubmissionSessions.individualPacketCompletionLinkId,
          link.id,
        ),
      );
    assert.equal(rows.length, 1);
    const documents = await db
      .select()
      .from(schema.documentRequestRows)
      .where(eq(schema.documentRequestRows.publicSubmissionSessionId, a.id));
    assert.ok(documents.length > 0);
    assert.equal(
      new Set(documents.map((r) => r.requestKey)).size,
      documents.length,
    );

    const internal = await import("@/modules/applications/queries");
    const appContext = {
      organization: { id: organizationId, name: "728 synthetic" },
      user: {
        id: userId,
        email: `${userId}@example.test`,
        name: "728 synthetic",
      },
      membership: {
        id: membership.id,
        role: "admin" as const,
        status: "active" as const,
      },
    };
    const internalRead = (applicationId = link.applicationId) =>
      internal.getApplicationForOrganization({ applicationId, appContext });
    const reveal = await import("@/modules/applications/sensitive-data-reveal");
    const { evaluateClerkRecentFirstFactor } =
      await import("@/lib/auth/recent-first-factor");
    const revealCurrent = async () => {
      const client = await pool.connect();
      try {
        return await reveal.runSensitiveDataRevealTransaction({
          database: client,
          applicationId: link.applicationId,
          actor: {
            organizationId,
            userId,
            membershipId: membership.id,
            expectedEmail: `${userId}@example.test`,
          },
          freshness: evaluateClerkRecentFirstFactor({
            isAuthenticated: true,
            factorVerificationAge: [0, -1],
          }),
        });
      } finally {
        client.release();
      }
    };
    assert.equal((await internalRead())?.publicSubmission?.id, a.id);
    assert.equal(
      (await revealCurrent()).ok,
      true,
      "unique indirect Reveal succeeds",
    );
    await db
      .update(schema.publicSubmissionSessions)
      .set({ convertedApplicationId: link.applicationId })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    assert.equal(
      (await internalRead())?.publicSubmission?.id,
      a.id,
      "consistent direct packet owner remains available",
    );
    assert.equal(
      (await revealCurrent()).ok,
      true,
      "unique direct Reveal succeeds",
    );
    const contradiction = await fixture();
    await db
      .update(schema.publicSubmissionSessions)
      .set({ convertedApplicationId: contradiction.applicationId })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    assert.equal(
      (await internalRead())?.publicSubmission,
      null,
      "link-to-X conversion-to-Y denied for X",
    );
    assert.equal(
      (await internalRead(contradiction.applicationId))?.publicSubmission,
      null,
      "link-to-X conversion-to-Y denied for Y",
    );
    assert.deepEqual(await revealCurrent(), {
      ok: false,
      code: "protected_data_unavailable",
    });
    await db
      .update(schema.publicSubmissionSessions)
      .set({ convertedApplicationId: null })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    assert.equal((await internalRead())?.publicSubmission?.id, a.id);

    // Independent product Starts block behind a held Application row, then race.
    const racing = await fixture();
    const blocker = await pool.connect();
    await blocker.query("begin");
    await blocker.query("select id from applications where id=$1 for update", [
      racing.applicationId,
    ]);
    const starts = [start(racing), start(racing)];
    let blocked = false;
    try {
      for (let i = 0; i < 100; i++) {
        const waiters = await pool.query(
          "select count(*)::int as count from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%applications%' and pid <> pg_backend_pid()",
        );
        if (waiters.rows[0].count >= 2) {
          blocked = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(
        blocked,
        true,
        "both independent starters reached database lock barrier",
      );
    } finally {
      await blocker.query("commit");
      blocker.release();
    }
    const outcomes = await Promise.all(starts);
    assert.ok(outcomes.every((r) => r.state === null));
    const racedRows = await db
      .select()
      .from(schema.publicSubmissionSessions)
      .where(
        eq(
          schema.publicSubmissionSessions.individualPacketCompletionLinkId,
          racing.id,
        ),
      );
    assert.equal(racedRows.length, 1);

    const rollback = await fixture();
    await assert.rejects(
      packet.startIndividualPacketSession({
        link: rollback,
        initialize: async (database) => {
          const [row] = await database
            .insert(schema.publicSubmissionSessions)
            .values({
              organizationId,
              individualPacketCompletionLinkId: rollback.id,
              sourceType: "individual_packet",
              status: "email_captured",
              sessionTokenHash: tokens.hashPublicSessionToken(
                tokens.generatePublicSessionToken(),
              ),
            })
            .returning({ id: schema.publicSubmissionSessions.id });
          await snapshotApplicationDocumentRequestsToSession({
            database,
            organizationId,
            applicationId: rollback.applicationId,
            publicSubmissionSessionId: row.id,
            packetPackage: "fiserv",
          });
          throw new Error("synthetic initialization failure");
        },
      }),
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.publicSubmissionSessions)
          .where(
            eq(
              schema.publicSubmissionSessions.individualPacketCompletionLinkId,
              rollback.id,
            ),
          )
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.documentRequestRows)
          .where(
            eq(
              schema.documentRequestRows.applicationId,
              rollback.applicationId,
            ),
          )
      ).length,
      0,
    );
    assert.equal(
      (await start(rollback)).state,
      null,
      "retry after rollback starts normally",
    );

    for (const update of [
      { revokedAt: new Date() },
      { tokenExpiresAt: new Date(0) },
    ]) {
      await db
        .update(schema.individualPacketCompletionLinks)
        .set(update)
        .where(eq(schema.individualPacketCompletionLinks.id, link.id));
      assert.equal(await read(link), null);
      await db
        .update(schema.individualPacketCompletionLinks)
        .set({ revokedAt: null, tokenExpiresAt: null })
        .where(eq(schema.individualPacketCompletionLinks.id, link.id));
    }
    await db
      .update(schema.applications)
      .set({ archivedAt: new Date() })
      .where(eq(schema.applications.id, link.applicationId));
    assert.equal(await read(link), null);
    await db
      .update(schema.applications)
      .set({ archivedAt: null, status: "submitted" })
      .where(eq(schema.applications.id, link.applicationId));
    assert.equal((await read(link))?.id, a.id,
      "A canonical status label is not an accepted-submission occurrence; canonical access still resolves");
    await db
      .update(schema.applications)
      .set({ status: "in_progress" })
      .where(eq(schema.applications.id, link.applicationId));
    await db
      .update(schema.publicSubmissionSessions)
      .set({ tokenExpiresAt: new Date(0) })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    assert.ok(
      (await start(link)).state?.error,
      "expired ownership is not absence",
    );
    await db
      .update(schema.publicSubmissionSessions)
      .set({ tokenExpiresAt: null })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    await db.insert(schema.publicSubmissionSessions).values({
      organizationId,
      individualPacketCompletionLinkId: link.id,
      sourceType: "individual_packet",
      status: "email_captured",
      sessionTokenHash: tokens.hashPublicSessionToken(
        tokens.generatePublicSessionToken(),
      ),
    });
    assert.equal(
      await read(link, browserA.cookie),
      null,
      "cookie cannot resolve ambiguity",
    );
    assert.equal(
      (await internalRead())?.publicSubmission,
      null,
      "internal read cannot choose a sibling",
    );
    await db
      .update(schema.publicSubmissionSessions)
      .set({ convertedApplicationId: link.applicationId })
      .where(eq(schema.publicSubmissionSessions.id, a.id));
    assert.equal(
      (await internalRead())?.publicSubmission,
      null,
      "direct conversion cannot outrank sibling",
    );
    const auditBefore = await db
      .select({ id: schema.applicationSensitiveDataAccessEvents.id })
      .from(schema.applicationSensitiveDataAccessEvents)
      .where(
        eq(
          schema.applicationSensitiveDataAccessEvents.organizationId,
          organizationId,
        ),
      );
    assert.deepEqual(await revealCurrent(), {
      ok: false,
      code: "protected_data_unavailable",
    });
    assert.equal(
      await reveal.getSensitiveDataRevealAvailability({
        applicationId: link.applicationId,
        organizationId,
        packetPackage: "fiserv",
      }),
      "integrity_unavailable",
    );
    const auditAfter = await db
      .select({ id: schema.applicationSensitiveDataAccessEvents.id })
      .from(schema.applicationSensitiveDataAccessEvents)
      .where(
        eq(
          schema.applicationSensitiveDataAccessEvents.organizationId,
          organizationId,
        ),
      );
    assert.deepEqual(
      auditAfter,
      auditBefore,
      "ambiguous Reveal creates no release audit",
    );
    assert.equal(
      await queries.getActiveIndividualPacketCompletionLinkByToken({
        token: link.token,
      }),
      null,
    );
    console.log(
      "10N-728 product Start/resume, independent Start race, rollback/retry, stale-save, masked-summary and lifecycle checks passed.",
    );
  } finally {
    // All fixtures are isolated to this generated organization; no real records.
    await db.delete(schema.documentUploadAttempts).where(eq(schema.documentUploadAttempts.organizationId, organizationId));
    await db
      .delete(schema.applicationSensitiveDataAccessEvents)
      .where(
        eq(
          schema.applicationSensitiveDataAccessEvents.organizationId,
          organizationId,
        ),
      );
    await db
      .delete(schema.organizations)
      .where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const residue = await db.execute(
      sql`select count(*)::int as count from public_submission_sessions where organization_id=${organizationId}
        union all select count(*)::int from document_request_rows where organization_id=${organizationId}
        union all select count(*)::int from document_request_rounds where organization_id=${organizationId}
        union all select count(*)::int from document_request_round_items where organization_id=${organizationId}
        union all select count(*)::int from public_submission_documents where organization_id=${organizationId}
        union all select count(*)::int from document_upload_attempts where organization_id=${organizationId}`,
    );
    assert.ok(residue.rows.every(row => row.count === 0));
    console.log("740 packet/document fixture cleanup: zero scoped residue.");
    await pool.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    "10N-728 integration failed (details suppressed to keep request credentials and fixture values private).",
  );
  if (error instanceof Error) {
    console.error(
      (error.stack ?? "")
        .split("\n")
        .filter((line) => line.trim().startsWith("at "))
        .join("\n"),
    );
  }
  process.exitCode = 1;
});
