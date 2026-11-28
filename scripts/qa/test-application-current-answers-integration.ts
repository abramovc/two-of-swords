import { readSigningWriteAuthority } from "./read-signing-write-authority";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { addPinnedSessionBatch } from "./pinned-session-batch";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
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
  console.log("737 target verified", target.target);
  const db = getDb();
  const queries = await import("@/modules/online-forms/queries");
  const actions = await import("@/modules/online-forms/actions");
  const internal =
    await import("@/modules/applications/application-signed-input-write");
  const answers = await import("@/modules/applications/fiserv-current-answers");
  const { getEffectiveFiservDraftData } =
    await import("@/modules/applications/fiserv-draft");
  const {
    getFiservPricingPayload,
    getInitialFiservPricingValues,
    validateFiservPricingPayload,
  } = await import("@/modules/pricing/fiserv-v2-pricing-contract");
  const { mutateWritableFullStandardPublicSession } =
    await import("@/modules/online-forms/full-standard-public-session-write");
  const { getFullStandardPublicApplicationEligibilityTarget } =
    await import("@/modules/online-forms/full-standard-public-application-eligibility");
  const tokens = await import("@/modules/online-forms/session-tokens");
  const { getPacketCompletionContextKey } =
    await import("@/modules/online-forms/public-paths");
  const organizationId = randomUUID(),
    userId = randomUUID(),
    applicationId = randomUUID();
  const linkId = randomUUID(),
    sessionId = randomUUID(),
    recipientId = randomUUID();
  const token = tokens.generatePublicCompletionLinkToken();
  const slug = getPacketCompletionContextKey(token);
  const context = {
    applicationId,
    organizationId,
    actorUserId: userId,
    actorIsAdmin: true,
  };
  const initial = {
    ...answers.getApplicationCurrentAnswers({
      fiservApplicationFieldContractVersion: 3,
      business: {
        legalName: "Synthetic current",
        dba: "Keep me",
        legalAddressSameAsBusiness: false,
      },
      processing: {
        averageTicket: "10",
        currentlyProcessesCreditCards: true,
        currentProcessor: "Synthetic processor",
      },
    }),
    fiservSetup: { untouched: true },
  };
  const obsolete = {
    fiservApplicationFieldContractVersion: 3,
    business: { legalName: "Obsolete poison", dba: "Obsolete DBA" },
  };
  const setupSnapshot = {
    sourceType: "individual_packet" as const,
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    sourceLabel: "737 synthetic",
    productType: "payment_processing",
    signatureRequired: false,
    fiservApplicationFieldContractVersion: 3 as const,
    sourceMetadata: {
      createdFrom: "applications_detail" as const,
      mode: "individual_packet" as const,
    },
  };
  const read = () =>
    runWithRequestContext({
      path: "/forms/packet/qa",
      cookie: "",
      task: () => queries.getActivePublicSubmissionSessionForSlug(slug),
    });
  const durable = async () => ({
    application: (
      await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.id, applicationId))
    )[0],
    session: (
      await db
        .select()
        .from(schema.publicSubmissionSessions)
        .where(eq(schema.publicSubmissionSessions.id, sessionId))
    )[0],
  });
  const merchant = (snapshot: Record<string, unknown>, value: string) => {
    const form = new FormData();
    form.set("slug", slug);
    form.set("expectedAutosaveData", JSON.stringify(snapshot));
    form.set("legalName", value);
    return runWithRequestContext({
      path: "/forms/packet/qa",
      cookie: "",
      task: () =>
        actions.savePublicSubmissionSessionBusinessInfo(undefined, form),
    });
  };
  try {
    await db
      .insert(schema.organizations)
      .values({
        id: organizationId,
        name: "737 synthetic",
        slug: `qa-737-${organizationId}`,
      });
    await db
      .insert(schema.users)
      .values({
        id: userId,
        name: "737 synthetic",
        email: `${userId}@example.test`,
      });
    await db
      .insert(schema.organizationMemberships)
      .values({ organizationId, userId, role: "admin", status: "active" });
    await db
      .insert(schema.applications)
      .values({
        id: applicationId,
        organizationId,
        createdByUserId: userId,
        ownerUserId: userId,
        assigneeUserId: userId,
        processorTarget: "fiserv",
        status: "in_progress",
        draftData: initial,
      });
    await db
      .insert(schema.applicationRecipients)
      .values({
        id: recipientId,
        organizationId,
        applicationId,
        firstName: "Synthetic",
        lastName: "Owner",
        email: "qa@example.test",
        sortOrder: 0,
      });
    await db
      .insert(schema.applicationPacketSetups)
      .values({
        organizationId,
        applicationId,
        packetPackage: "fiserv",
        signatureRequired: false,
        primarySignerRecipientId: recipientId,
        signerIsOwner: true,
        configuredOwnerCount: 1,
      });
    await db
      .insert(schema.applicationPricing)
      .values({
        organizationId,
        applicationId,
        pricingMode: "custom",
        pricingData: { pricingContract: "fiserv_v3" },
      });
    await db
      .insert(schema.individualPacketCompletionLinks)
      .values({
        id: linkId,
        organizationId,
        applicationId,
        createdByUserId: userId,
        assignedAgentUserId: userId,
        tokenHash: tokens.hashPublicCompletionLinkToken(token),
        setupSnapshot,
      });
    await db
      .insert(schema.publicSubmissionSessions)
      .values({
        id: sessionId,
        organizationId,
        individualPacketCompletionLinkId: linkId,
        sourceType: "individual_packet",
        status: "in_progress",
        email: "qa@example.test",
        sessionTokenHash: tokens.hashPublicSessionToken(
          tokens.generatePublicSessionToken(),
        ),
        formSnapshot: setupSnapshot,
        autosaveData: obsolete,
      });
    const beforeRead = await durable();
    const old = await read();
    assert.ok(old);
    assert.deepEqual(
      await durable(),
      beforeRead,
      "canonical reads perform no reconciliation or touch",
    );
    assert.equal(
      answers.getApplicationCurrentAnswers(old.autosaveData).business.legalName,
      "Synthetic current",
    );
    const internalDraft = answers.updateApplicationCurrentAnswerRows(
      initial,
      "business",
      [{ fieldKey: "business_legal_name", value: "Internal wins" }],
    );
    assert.equal(
      (
        await internal.updateFiservApplicationDraftInputsForContext(db, {
          ...context,
          expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
          expectedDraftData: initial,
          draftData: internalDraft,
        })
      ).ok,
      true,
    );
    assert.equal(
      answers.getApplicationCurrentAnswers((await read())!.autosaveData)
        .business.legalName,
      "Internal wins",
      "internal save -> merchant reload",
    );
    const preserved = await durable();
    assert.equal(
      (await merchant(old.autosaveData, "stale merchant")).saved,
      undefined,
    );
    assert.deepEqual(
      await durable(),
      preserved,
      "stale merchant action has zero mutation",
    );
    const fresh = await read();
    assert.ok(fresh);
    assert.equal(
      (await merchant(fresh.autosaveData, "Merchant wins")).saved,
      true,
    );
    const merchantState = await durable();
    assert.equal(
      getEffectiveFiservDraftData({
        draftData: merchantState.application.draftData,
        autosaveData: obsolete,
      }).business.legalName,
      "Merchant wins",
      "merchant save -> internal read",
    );
    assert.equal(
      (
        await internal.updateFiservApplicationDraftInputsForContext(db, {
          ...context,
          expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
          expectedDraftData: internalDraft,
          draftData: {
            ...internalDraft,
            business: { legalName: "stale internal" },
          },
        })
      ).ok,
      false,
    );
    assert.deepEqual(
      await durable(),
      merchantState,
      "stale internal writer has zero mutation",
    );
    // Exercise the database-side stale guard after the action-level read, too.
    const staleTarget =
      getFullStandardPublicApplicationEligibilityTarget(fresh);
    assert.ok(staleTarget);
    assert.equal(
      (
        await mutateWritableFullStandardPublicSession({
          database: db,
          target: staleTarget,
          expectedAutosaveData: fresh.autosaveData,
          mutation: { kind: "progress_save", autosaveData: internalDraft },
        })
      ).ok,
      false,
    );
    assert.deepEqual(await durable(), merchantState);
    const current = await read();
    assert.ok(current);
    const cleared = await merchant(current.autosaveData, "");
    assert.equal(cleared.saved, true);
    const clearState = await durable();
    const safe = answers.getApplicationCurrentAnswers(
      clearState.application.draftData,
    );
    assert.equal(
      safe.business.legalName,
      "",
      "intentional clear cannot refill from poison",
    );
    assert.equal(
      safe.business.dba,
      "Keep me",
      "partial save keeps omitted field",
    );
    assert.equal(
      safe.processing.averageTicket,
      "10",
      "untouched section preserved",
    );
    assert.deepEqual(clearState.application.draftData.fiservSetup, {
      untouched: true,
    });
    assert.deepEqual(
      clearState.session.autosaveData,
      obsolete,
      "session answers never updated",
    );
    const next = answers.updateApplicationCurrentAnswerRows(
      clearState.application.draftData,
      "processing",
      [
        { fieldKey: "currently_processing_credit_cards", value: "false" },
        { fieldKey: "processing_average_ticket", value: "0" },
      ],
    );
    assert.equal(
      (
        await internal.updateFiservApplicationDraftInputsForContext(db, {
          ...context,
          expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
          expectedDraftData: clearState.application.draftData,
          draftData: next,
        })
      ).ok,
      true,
    );
    const processing = answers.getApplicationCurrentAnswers(
      (await durable()).application.draftData,
    ).processing;
    assert.equal(processing.currentlyProcessesCreditCards, false);
    assert.equal(processing.currentProcessor, "");
    assert.equal(processing.averageTicket, "0");
    const protectedAttempt = answers.updateApplicationCurrentAnswerRows(
      next,
      "owners",
      [
        { fieldKey: "owner_ssn", value: "999999999" },
        { fieldKey: "owner_date_of_birth", value: "1980-01-02" },
      ],
    );
    assert.equal(JSON.stringify(protectedAttempt).includes("999999999"), false);
    assert.equal(
      JSON.stringify(protectedAttempt).includes("1980-01-02"),
      false,
    );
    const pricing = validateFiservPricingPayload(
      getFiservPricingPayload(
        "ic_plus",
        getInitialFiservPricingValues("ic_plus", "fiserv_v3"),
        "fiserv_v3",
      ),
    ).pricing;
    assert.ok(pricing);
    const oldPricing = { pricingContract: "fiserv_v3" };
    assert.equal(
      (
        await internal.updateFiservApplicationPricingForContext(db, {
          ...context,
          pricing,
          expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
          expectedPricingData: oldPricing,
        })
      ).ok,
      true,
    );
    const priceBefore = await db
      .select()
      .from(schema.applicationPricing)
      .where(eq(schema.applicationPricing.applicationId, applicationId));
    assert.equal(
      (
        await internal.updateFiservApplicationPricingForContext(db, {
          ...context,
          pricing,
          expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
          expectedPricingData: oldPricing,
        })
      ).ok,
      false,
    );
    assert.deepEqual(
      await db
        .select()
        .from(schema.applicationPricing)
        .where(eq(schema.applicationPricing.applicationId, applicationId)),
      priceBefore,
    );
    // Both writers actually wait at the Application row lock. Commit each actor
    // first in a controlled ordering; the losing writer must re-read after waiting.
    const pool = new Pool({ connectionString: target.databaseUrl, max: 3 });
    const winner = await pool.connect(),
      loser = await pool.connect(),
      monitor = await pool.connect();
    const loserName = `qa-737-loser-${applicationId}`;
    await loser.query("select set_config('application_name', $1, false)", [
      loserName,
    ]);
    let winnerOpen = false;
    const winnerDb = addPinnedSessionBatch(
      drizzle(winner, { schema }),
      winner,
      () => winnerOpen,
    ) as unknown as ReturnType<typeof getDb>;
    const loserDb = addPinnedSessionBatch(
      drizzle(loser, { schema }),
      loser,
      () => false,
    ) as unknown as ReturnType<typeof getDb>;
    try {
      for (const first of ["internal", "merchant"] as const) {
        const snapshot = await read();
        assert.ok(snapshot);
        const readDraft = snapshot.applicationDraftData!;
        const publicTarget =
          getFullStandardPublicApplicationEligibilityTarget(snapshot);
        assert.ok(publicTarget);
        const winningDraft = answers.updateApplicationCurrentAnswerRows(
          readDraft,
          "business",
          [{ fieldKey: "business_legal_name", value: `${first} lock winner` }],
        );
        const losingDraft = answers.updateApplicationCurrentAnswerRows(
          readDraft,
          "business",
          [{ fieldKey: "business_legal_name", value: "must never commit" }],
        );
        await winner.query("begin");
        winnerOpen = true;
        const win =
          first === "internal"
            ? await internal.updateFiservApplicationDraftInputsForContext(
                winnerDb,
                {
                  ...context,
                  expectedSigningAuthority: publicTarget.expectedSigningAuthority,
                  expectedDraftData: readDraft,
                  draftData: winningDraft,
                },
              )
            : await mutateWritableFullStandardPublicSession({
                database: winnerDb,
                target: publicTarget,
                mutation: { kind: "progress_save", autosaveData: winningDraft },
              });
        assert.equal(win.ok, true);
        const pending =
          first === "internal"
            ? mutateWritableFullStandardPublicSession({
                database: loserDb,
                target: publicTarget,
                mutation: { kind: "progress_save", autosaveData: losingDraft },
              })
            : internal.updateFiservApplicationDraftInputsForContext(loserDb, {
                ...context,
                expectedSigningAuthority: publicTarget.expectedSigningAuthority,
                expectedDraftData: readDraft,
                draftData: losingDraft,
              });
        let blocked = false;
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
          const state = await monitor.query(
            "select wait_event_type from pg_stat_activity where application_name=$1",
            [loserName],
          );
          if (state.rows[0]?.wait_event_type === "Lock") {
            blocked = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        await winner.query("commit");
        winnerOpen = false;
        assert.equal((await pending).ok, false);
        assert.ok(
          blocked,
          `${first} ordering must reach a real independent-connection lock barrier`,
        );
        assert.equal(
          answers.getApplicationCurrentAnswers(
            (await durable()).application.draftData,
          ).business.legalName,
          `${first} lock winner`,
        );
        assert.deepEqual((await durable()).session.autosaveData, obsolete);
      }
    } finally {
      if (winnerOpen) await winner.query("rollback");
      winner.release();
      loser.release();
      monitor.release();
      await pool.end();
    }
    console.log(
      "737 real merchant action/read and internal writer: both save orderings, stale rejections with zero mutation, pure reads, poisoned autosave, partial/clear/false/zero/cleanup, protected exclusion, pricing CAS passed.",
    );
  } finally {
    await db
      .delete(schema.organizations)
      .where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    assert.equal(
      (
        await db
          .select()
          .from(schema.applications)
          .where(eq(schema.applications.organizationId, organizationId))
      ).length,
      0,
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
      0,
    );
    console.log("737 synthetic fixture cleanup verified.");
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
