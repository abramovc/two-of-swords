import { readSigningWriteAuthority } from "./read-signing-write-authority";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { drizzle } from "drizzle-orm/neon-serverless";
import { addPinnedSessionBatch } from "./pinned-session-batch";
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

let requestCountry = "TR";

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
    new NextRequest(`http://localhost${path}`, { headers: { cookie, "x-vercel-ip-country": requestCountry } }),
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
  const verified = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.log("741 Development target", verified.target);
  // Process-local test configuration; no provider sends or persisted env edits.
  process.env.RESEND_API_KEY = "";
  process.env.VERCEL = "1";
  process.env.FORM_SENSITIVE_DATA_KEY =
    randomBytes(32).toString("base64");
  const db = getDb();
  const pool = new Pool({ connectionString: verified.databaseUrl, max: 4 });
  const organizationId = randomUUID(),
    userId = randomUUID();
  const actions = await import("@/modules/online-forms/actions");
  const queries = await import("@/modules/online-forms/queries");
  const tokens = await import("@/modules/online-forms/session-tokens");
  const { getApplicationCurrentAnswers } =
    await import("@/modules/applications/fiserv-current-answers");
  const { acceptCanonicalSubmissionInTransaction } =
    await import("@/modules/online-forms/canonical-submission");
  const { getCanonicalSubmissionCompletionError } =
    await import("@/modules/online-forms/canonical-submission-readiness");
  const { updateFiservApplicationDraftInputsForContext } =
    await import("@/modules/applications/application-signed-input-write");
  const { mutateWritableFullStandardPublicSession } =
    await import("@/modules/online-forms/full-standard-public-session-write");
  const {
    upsertPublicSubmissionOwnerIdentityField,
    upsertWritableFullStandardPublicSubmissionOwnerIdentityField,
  } = await import("@/modules/online-forms/owner-identity-records");
  const { upsertPublicSubmissionBankAccount } =
    await import("@/modules/online-forms/bank-account-records");
  const { updateCanonicalFiservPacketDocumentRow } =
    await import("@/modules/online-forms/fiserv-packet-documents");
  const { sendApplicationSubmittedNotification } =
    await import("@/lib/email/application-submitted");
  const { getApplicationActivity } =
    await import("@/modules/applications/activity");
  const { getApplicationForOrganization } =
    await import("@/modules/applications/queries");
  const { isRedirectError } = localRequire(
    "next/dist/client/components/redirect-error.js",
  ) as typeof import("next/dist/client/components/redirect-error.js");
  const complete = getApplicationCurrentAnswers({
    fiservApplicationFieldContractVersion: 3,
    business: {
      legalName: "741 Synthetic LLC",
      taxId: "12-3456789",
      companyStructure: "LLC",
      dba: "741 Synthetic",
      website: "https://example.test",
      legalAddressSameAsBusiness: true,
      businessAddress: {
        street: "1 Test Way",
        city: "Mesa",
        state: "AZ",
        zip: "85201",
      },
      phone: "6025550100",
      email: "business@example.test",
      businessStartDate: "2020-01-02",
      industry: "0742",
      productsServicesSold: "Synthetic goods",
      stateFiled: "AZ",
    },
    owners: [
      {
        firstName: "Avery",
        lastName: "Merchant",
        email: "owner@example.test",
        phone: "6025550101",
        homeAddress: {
          street: "2 Test Way",
          city: "Mesa",
          state: "AZ",
          zip: "85201",
        },
        title: "President",
        ownershipPct: "100",
      },
    ],
    ownersMeta: { hasAdditionalOwners25Pct: "No" },
    processing: {
      grossMonthlySalesVolume: "10000",
      averageTicket: "10",
      highestTicketAmount: "100",
      currentlyProcessesCreditCards: false,
      cardAcceptanceMethod: "in_person_only",
      averageTransactionToDeliveryTimeframe: "0-7 days",
      refundPolicyType: "Refund within 30 days",
    },
  });
  const { validateFiservPublicDraftSection } =
    await import("@/modules/applications/fiserv-v2-field-validation");
  assert.equal(
    getCanonicalSubmissionCompletionError({
      draft: complete,
      hasBank: true,
      ownerFields: ["date_of_birth", "ssn"],
    }),
    null,
    JSON.stringify(
      validateFiservPublicDraftSection({
        section: "business",
        source: complete,
      }).fieldErrors,
    ),
  );
  let phase = "fixtures";
  async function fixture(
    origin: "applications_detail" | "online_form" = "applications_detail",
  ) {
    const applicationId = randomUUID(),
      linkId = randomUUID(),
      sessionId = randomUUID(),
      recipientId = randomUUID();
    const token = tokens.generatePublicCompletionLinkToken(),
      slug = `packet/${token}`;
    const draft = {
      ...complete,
      documentRequestOwnershipVersion: 1,
      applicationEntry: {
        kind: origin === "online_form" ? "online_form" : "internal",
      },
    };
    const snapshot = {
      sourceType: "individual_packet" as const,
      packetPackage: "fiserv",
      processorTarget: "fiserv",
      sourceLabel: "741 synthetic",
      productType: "payment_processing",
      signatureRequired: false,
      fiservApplicationFieldContractVersion: 3 as const,
      ...(origin === "online_form"
        ? { applicationAccessContractVersion: 1 as const }
        : {}),
      sourceMetadata: {
        createdFrom: origin,
        mode: "individual_packet" as const,
      },
    };
    await db.insert(schema.applications).values({
      id: applicationId,
      organizationId,
      createdByUserId: userId,
      ownerUserId: userId,
      assigneeUserId: userId,
      processorTarget: "fiserv",
      status: "in_progress",
      draftData: draft,
    });
    await db.insert(schema.applicationRecipients).values({
      id: recipientId,
      organizationId,
      applicationId,
      firstName: "Before",
      lastName: "Contact",
      email: "before@example.test",
      sortOrder: 0,
    });
    await db.insert(schema.applicationPacketSetups).values({
      organizationId,
      applicationId,
      packetPackage: "fiserv",
      signatureRequired: false,
      primarySignerRecipientId: recipientId,
      signerIsOwner: true,
      configuredOwnerCount: 1,
    });
    await db.insert(schema.applicationPricing).values({
      organizationId,
      applicationId,
      pricingMode: "custom",
      pricingData: { pricingContract: "fiserv_v3" },
    });
    await db.insert(schema.individualPacketCompletionLinks).values({
      id: linkId,
      organizationId,
      applicationId,
      createdByUserId: userId,
      assignedAgentUserId: userId,
      tokenHash: tokens.hashPublicCompletionLinkToken(token),
      setupSnapshot: snapshot,
    });
    await db.insert(schema.publicSubmissionSessions).values({
      id: sessionId,
      organizationId,
      individualPacketCompletionLinkId: linkId,
      sourceType: "individual_packet",
      status: "in_progress",
      email: "before@example.test",
      formSnapshot: snapshot,
      autosaveData: { fiservApplicationFieldContractVersion: 3 },
      sessionTokenHash: tokens.hashPublicSessionToken(
        tokens.generatePublicSessionToken(),
      ),
    });
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: sessionId,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
      value: "1990-01-01",
    });
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: sessionId,
      ownerIndex: 0,
      fieldKey: "ssn",
      value: "123456789",
    });
    await upsertPublicSubmissionBankAccount({
      organizationId,
      publicSubmissionSessionId: sessionId,
      bankName: "Synthetic bank",
      accountHolderName: "741 Synthetic",
      accountType: "checking",
      routingNumber: "122105155",
      accountNumber: "000123456789",
    });
    const target = {
      organizationId,
      applicationId,
      completionLinkId: linkId,
      publicSubmissionSessionId: sessionId,
      expectedApplicationDraftData: draft,
      expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
    };
    const input = {
      target,
      completionTokenHash: tokens.hashPublicCompletionLinkToken(token),
      reviewedAnswers: complete,
      acknowledged: true,
    };
    return { applicationId, sessionId, linkId, slug, draft, target, input };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const read = (f: Fixture) =>
    request(`/forms/${f.slug}`, () =>
      queries.getActivePublicSubmissionSessionForSlug(f.slug),
    );
  async function state(f: Fixture) {
    return {
      application: (
        await db
          .select()
          .from(schema.applications)
          .where(eq(schema.applications.id, f.applicationId))
      )[0],
      session: (
        await db
          .select()
          .from(schema.publicSubmissionSessions)
          .where(eq(schema.publicSubmissionSessions.id, f.sessionId))
      )[0],
      markers: await db
        .select()
        .from(schema.operationalEmailNotifications)
        .where(
          eq(
            schema.operationalEmailNotifications.applicationId,
            f.applicationId,
          ),
        ),
    };
  }
  async function submit(f: Fixture, fresh = true) {
    const data = new FormData();
    data.set("slug", f.slug);
    data.set("reviewAcknowledged", "true");
    if (fresh)
      data.set(
        "expectedAutosaveData",
        JSON.stringify((await read(f))?.autosaveData),
      );
    return request(`/forms/${f.slug}`, async () => {
      try {
        return await actions.submitPublicSubmissionSession(undefined, data);
      } catch (error) {
        if (isRedirectError(error)) return { success: true };
        throw error;
      }
    });
  }
  async function requiredRow(f: Fixture) {
    return (
      await db
        .insert(schema.documentRequestRows)
        .values({
          organizationId,
          applicationId: f.applicationId,
          scopeType: "application",
          scopeId: f.applicationId,
          requestKey: "741_required",
          label: "Synthetic required",
          source: "package_default",
          requirementLevel: "required",
        })
        .returning()
    )[0];
  }
  async function barrier(winnerPid: number, loserPid: number) {
    for (let i = 0; i < 150; i++) {
      const result = await pool.query(
        "select pid from pg_stat_activity where pid = $2 and $1 = any(pg_blocking_pids(pid))",
        [winnerPid, loserPid],
      );
      if (result.rows.length) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(
      "Independent losing writer did not reach the Application lock barrier",
    );
  }
  try {
    await db.insert(schema.organizations).values({
      id: organizationId,
      name: "741 synthetic",
      slug: `qa-741-${organizationId}`,
    });
    await db.insert(schema.users).values({
      id: userId,
      name: "741 synthetic",
      email: `${userId}@example.test`,
    });
    const [membership] = await db
      .insert(schema.organizationMemberships)
      .values({ organizationId, userId, role: "admin", status: "active" })
      .returning();
    for (const origin of ["applications_detail", "online_form"] as const) {
      phase = `${origin}: actual submit action and immutable replay`;
      const f = await fixture(origin);
      requestCountry = "TR";
      assert.deepEqual(await submit(f), { success: true });
      const accepted = await state(f);
      assert.equal(accepted.session.convertedApplicationId, f.applicationId);
      assert.ok(accepted.session.submittedAt);
      assert.equal(accepted.session.firstName, "Avery");
      assert.equal(accepted.markers.length, 1);
      const observed = await db.select().from(schema.applicationCountryObservations).where(eq(schema.applicationCountryObservations.applicationId, f.applicationId));
      assert.equal(observed.length, 1);
      assert.equal(observed[0].country, "TR");
      assert.equal(+observed[0].occurredAt, +accepted.session.submittedAt!);
      requestCountry = "US";
      assert.deepEqual(await submit(f, false), { success: true });
      assert.deepEqual(await db.select().from(schema.applicationCountryObservations).where(eq(schema.applicationCountryObservations.applicationId, f.applicationId)), observed, "Replay from another country cannot replace acceptance evidence");
      assert.deepEqual(await state(f), accepted);
      await db
        .update(schema.applications)
        .set({ status: "needs_information" })
        .where(eq(schema.applications.id, f.applicationId));
      // A fresh authorized internal edit remains possible; it cannot rewrite history.
      assert.equal(
        (
          await updateFiservApplicationDraftInputsForContext(db, {
            applicationId: f.applicationId,
            organizationId,
            actorUserId: userId,
            actorIsAdmin: true,
            expectedDraftData: f.draft,
            expectedSigningAuthority: f.target.expectedSigningAuthority,
            expectedSubmissionId: f.sessionId,
            draftData: {
              ...f.draft,
              owners: [
                {
                  ...complete.owners[0],
                  firstName: "Later",
                  lastName: "Editor",
                },
              ],
            },
            syncOwner: true,
          })
        ).ok,
        true,
      );
      const later = await requiredRow(f);
      assert.ok(later.id);
      assert.deepEqual(
        await submit(f, false),
        { success: true },
        "later requirements do not undo acceptance",
      );
      assert.deepEqual((await state(f)).session, accepted.session);
      assert.equal((await state(f)).application.status, "needs_information");
      const detail = await getApplicationForOrganization({
        applicationId: f.applicationId,
        appContext: {
          organization: { id: organizationId },
          user: { id: userId },
          membership,
        } as unknown as Parameters<
          typeof getApplicationForOrganization
        >[0]["appContext"],
      });
      assert.ok(detail?.acceptedSubmission);
      assert.equal(detail.acceptedSubmission.id, f.sessionId);
      assert.equal(
        getApplicationActivity(detail).filter(
          (row) => row.id === `submission:${f.sessionId}`,
        ).length,
        1,
      );
      const merchant = await request(`/forms/${f.slug}`, () =>
        queries.getCurrentPublicSubmissionSessionForSlug(f.slug),
      );
      assert.ok(
        merchant &&
          "acceptedSubmission" in merchant &&
          merchant.acceptedSubmission,
      );
      assert.equal(
        merchant.acceptedSubmission.id,
        detail.acceptedSubmission.id,
      );
      assert.equal(merchant.acceptedSubmission.firstName, "Avery");
      assert.equal(detail.acceptedSubmission.firstName, "Avery");
      assert.equal(
        merchant.acceptedSubmission.submittedAt.toISOString(),
        detail.acceptedSubmission.submittedAt.toISOString(),
      );
      // Missing marker recovers; terminal and ambiguous markers never change.
      await db
        .delete(schema.operationalEmailNotifications)
        .where(
          eq(
            schema.operationalEmailNotifications.applicationId,
            f.applicationId,
          ),
        );
      assert.deepEqual(await submit(f, false), { success: true });
      for (const status of ["sent", "pending", "failed", "skipped"] as const) {
        await db
          .update(schema.operationalEmailNotifications)
          .set({ status })
          .where(
            eq(
              schema.operationalEmailNotifications.applicationId,
              f.applicationId,
            ),
          );
        const before = await state(f);
        assert.deepEqual(await submit(f, false), { success: true });
        assert.deepEqual(await state(f), before);
      }
    }
    for (const missing of [
      "ordinary",
      "owner",
      "bank",
      "document",
      "invalid_document_authority",
    ] as const) {
      phase = `readiness: ${missing}`;
      const f = await fixture();
      if (missing === "ordinary")
        await db
          .update(schema.applications)
          .set({
            draftData: {
              ...f.draft,
              business: { ...complete.business, legalName: "" },
            },
          })
          .where(eq(schema.applications.id, f.applicationId));
      if (missing === "owner")
        await db
          .delete(schema.publicSubmissionOwnerIdentityRecords)
          .where(
            eq(
              schema.publicSubmissionOwnerIdentityRecords
                .publicSubmissionSessionId,
              f.sessionId,
            ),
          );
      if (missing === "bank")
        await db
          .delete(schema.publicSubmissionBankAccounts)
          .where(
            eq(
              schema.publicSubmissionBankAccounts.publicSubmissionSessionId,
              f.sessionId,
            ),
          );
      if (missing === "document" || missing === "invalid_document_authority") {
        const row = await requiredRow(f);
        if (missing === "invalid_document_authority")
          await db
            .update(schema.documentRequestRows)
            .set({ scopeId: randomUUID() })
            .where(eq(schema.documentRequestRows.id, row.id));
      }
      const before = await state(f);
      assert.ok("formError" in (await submit(f)));
      assert.deepEqual(await state(f), before);
    }
    for (const disposition of ["requested", "removed"] as const) {
      phase = `document ${disposition}`;
      const f = await fixture(),
        row = await requiredRow(f);
      await updateCanonicalFiservPacketDocumentRow({
        organizationId,
        rowId: row.id,
        values:
          disposition === "removed"
            ? { status: "removed", updatedAt: new Date() }
            : {
                label: row.label,
                requirementLevel: "requested",
                updatedAt: new Date(),
              },
      });
      assert.deepEqual(await submit(f), { success: true });
    }
    phase = "manual Submitted has no merchant fact or notification";
    const manual = await fixture();
    await db
      .update(schema.applications)
      .set({ status: "submitted" })
      .where(eq(schema.applications.id, manual.applicationId));
    assert.deepEqual(
      await sendApplicationSubmittedNotification({
        organizationId,
        applicationId: manual.applicationId,
        source: "manual_status",
        submittedAt: new Date(),
      }),
      { status: "skipped", reason: "not_accepted" },
    );
    assert.equal((await state(manual)).markers.length, 0);
    assert.equal((await state(manual)).session.submittedAt, null);
    assert.deepEqual(await submit(manual), { success: true });

    for (const kind of [
      "internal",
      "public",
      "protected",
      "requirement",
      "submit",
    ] as const) {
      phase = `submission wins against ${kind}`;
      const f = await fixture();
      const row = await requiredRow(f);
      await db
        .update(schema.documentRequestRows)
        .set({ requirementLevel: "requested" })
        .where(eq(schema.documentRequestRows.id, row.id));
      const winner = await pool.connect(),
        loser = await pool.connect();
      let release!: () => void, ready!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const accepted = new Promise<void>((resolve) => {
        ready = resolve;
      });
      await winner.query("begin");
      await loser.query("begin");
      const winnerPid = (await winner.query("select pg_backend_pid() pid"))
        .rows[0].pid as number;
      const loserPid = (await loser.query("select pg_backend_pid() pid"))
        .rows[0].pid as number;
      const winnerWork = (async () => {
        const tx = drizzle(winner, { schema }) as unknown as Parameters<
          typeof acceptCanonicalSubmissionInTransaction
        >[0];
        const result = await acceptCanonicalSubmissionInTransaction(
          tx,
          { ...f.input, countryObservation: { country: "TR" } },
        );
        assert.ok(result.occurrence);
        if (kind === "requirement") {
          // Prove the occurrence guard, independently of the operational label.
          await tx
            .update(schema.applications)
            .set({ status: "in_progress" })
            .where(eq(schema.applications.id, f.applicationId));
        }
        ready();
        await held;
        await winner.query("commit");
        return result;
      })();
      let losingWork: Promise<unknown> | undefined;
      try {
        await Promise.race([accepted, winnerWork]);
        const losingDb = addPinnedSessionBatch(
          drizzle(loser, { schema }),
          loser,
          () => true,
        ) as unknown as Parameters<
          typeof updateFiservApplicationDraftInputsForContext
        >[0] &
          NonNullable<
            Parameters<
              typeof updateCanonicalFiservPacketDocumentRow
            >[0]["database"]
          >;
        const changed = {
          ...f.draft,
          business: { ...complete.business, legalName: "Delayed change" },
        };
        losingWork =
          kind === "internal"
            ? updateFiservApplicationDraftInputsForContext(losingDb, {
                applicationId: f.applicationId,
                organizationId,
                actorUserId: userId,
                actorIsAdmin: true,
                expectedDraftData: f.draft,
            expectedSigningAuthority: f.target.expectedSigningAuthority,
                draftData: changed,
              })
            : kind === "public"
              ? mutateWritableFullStandardPublicSession({
                  database: losingDb,
                  target: f.target,
                  mutation: { kind: "progress_save", autosaveData: changed },
                })
              : kind === "protected"
                ? upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
                    database: losingDb,
                    target: f.target,
                    organizationId,
                    publicSubmissionSessionId: f.sessionId,
                    ownerIndex: 0,
                    fieldKey: "ssn",
                    value: "987654321",
                  })
                : kind === "requirement"
                  ? updateCanonicalFiservPacketDocumentRow({
                      database: losingDb,
                      organizationId,
                      rowId: row.id,
                      values: {
                        label: row.label,
                        requirementLevel: "required",
                        updatedAt: new Date(),
                      },
                    })
                  : acceptCanonicalSubmissionInTransaction(
                      drizzle(loser, { schema }) as unknown as Parameters<
                        typeof acceptCanonicalSubmissionInTransaction
                      >[0],
                      { ...f.input, countryObservation: { country: "BR" } },
                    );
        await barrier(winnerPid, loserPid);
        release();
        const result = (await losingWork) as {
          ok?: boolean;
          row?: unknown;
          accepted?: boolean;
          occurrence?: { id: string };
        };
        const won = await winnerWork;
        const observations = await db.select().from(schema.applicationCountryObservations).where(eq(schema.applicationCountryObservations.applicationId, f.applicationId));
        assert.equal(observations.length, 1);
        assert.equal(observations[0].country, "TR", "Pinned acceptance winner owns country");
        await loser.query("commit");
        if (kind === "requirement") assert.equal(result.row, null);
        else if (kind === "submit") {
          assert.equal(result.accepted, false);
          assert.equal(result.occurrence?.id, won.occurrence?.id);
        } else assert.equal(result.ok, false);
        const beforeReplay = await state(f);
        assert.equal(
          getApplicationCurrentAnswers(beforeReplay.application.draftData)
            .business.legalName,
          complete.business.legalName,
        );
        assert.equal(beforeReplay.markers.length, 0);
        // Ignore the committed return, then recover through the real action.
        assert.deepEqual(await submit(f, false), { success: true });
        assert.deepEqual((await state(f)).session, beforeReplay.session);
        assert.equal((await state(f)).markers.length, 1);
        if (kind === "requirement")
          assert.ok(
            (
              await updateCanonicalFiservPacketDocumentRow({
                organizationId,
                rowId: row.id,
                values: {
                  label: row.label,
                  requirementLevel: "required",
                  updatedAt: new Date(),
                },
              })
            ).row,
            "a later authorized requirement edit is not permanently frozen",
          );
      } finally {
        release();
        await Promise.allSettled([
          winnerWork,
          ...(losingWork ? [losingWork] : []),
        ]);
        await winner.query("rollback");
        await loser.query("rollback");
        winner.release();
        loser.release();
      }
    }
    for (const kind of ["ordinary", "requirement"] as const) {
      phase = `${kind} wins before acceptance`;
      const f = await fixture(),
        row = await requiredRow(f);
      await db
        .update(schema.documentRequestRows)
        .set({ requirementLevel: "requested" })
        .where(eq(schema.documentRequestRows.id, row.id));
      const winner = await pool.connect(),
        loser = await pool.connect();
      await winner.query("begin");
      await loser.query("begin");
      const winnerPid = (await winner.query("select pg_backend_pid() pid"))
        .rows[0].pid as number;
      const loserPid = (await loser.query("select pg_backend_pid() pid"))
        .rows[0].pid as number;
      let losingWork:
        ReturnType<typeof acceptCanonicalSubmissionInTransaction> | undefined;
      try {
        const winningDb = addPinnedSessionBatch(
          drizzle(winner, { schema }),
          winner,
          () => true,
        ) as unknown as Parameters<
          typeof updateFiservApplicationDraftInputsForContext
        >[0] &
          NonNullable<
            Parameters<
              typeof updateCanonicalFiservPacketDocumentRow
            >[0]["database"]
          >;
        if (kind === "ordinary")
          assert.equal(
            (
              await updateFiservApplicationDraftInputsForContext(winningDb, {
                applicationId: f.applicationId,
                organizationId,
                actorUserId: userId,
                actorIsAdmin: true,
                expectedDraftData: f.draft,
            expectedSigningAuthority: f.target.expectedSigningAuthority,
                draftData: {
                  ...f.draft,
                  business: { ...complete.business, legalName: "" },
                },
              })
            ).ok,
            true,
          );
        else
          assert.ok(
            (
              await updateCanonicalFiservPacketDocumentRow({
                database: winningDb,
                organizationId,
                rowId: row.id,
                values: {
                  label: row.label,
                  requirementLevel: "required",
                  updatedAt: new Date(),
                },
              })
            ).row,
          );
        losingWork = acceptCanonicalSubmissionInTransaction(
          drizzle(loser, { schema }) as unknown as Parameters<
            typeof acceptCanonicalSubmissionInTransaction
          >[0],
          f.input,
        );
        await barrier(winnerPid, loserPid);
        await winner.query("commit");
        assert.ok("error" in (await losingWork));
        await loser.query("commit");
        assert.equal((await state(f)).session.submittedAt, null);
      } finally {
        await winner.query("rollback");
        if (losingWork) await Promise.allSettled([losingWork]);
        await loser.query("rollback");
        winner.release();
        loser.release();
      }
    }
    phase = "sibling ambiguity";
    const sibling = await fixture();
    await db.insert(schema.publicSubmissionSessions).values({
      organizationId,
      individualPacketCompletionLinkId: sibling.linkId,
      sourceType: "individual_packet",
      status: "in_progress",
      sessionTokenHash: tokens.hashPublicSessionToken(
        tokens.generatePublicSessionToken(),
      ),
    });
    assert.equal(await read(sibling), null);
    assert.ok("formError" in (await submit(sibling)));
    assert.equal((await state(sibling)).session.submittedAt, null);
    console.log(
      "741 real submit/replay, readiness, notification markers, history, and seven pinned-actor lock-barrier races passed.",
    );
  } catch (error) {
    console.error("741 failed phase:", phase);
    throw error;
  } finally {
    await pool.end();
    await db
      .delete(schema.organizations)
      .where(eq(schema.organizations.id, organizationId));
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    for (const table of [
      schema.applications,
      schema.publicSubmissionSessions,
      schema.publicSubmissionOwnerIdentityRecords,
      schema.publicSubmissionBankAccounts,
      schema.documentRequestRows,
      schema.operationalEmailNotifications,
    ]) {
      assert.equal(
        (
          await db
            .select()
            .from(table)
            .where(eq(table.organizationId, organizationId))
        ).length,
        0,
      );
    }
    console.log("741 synthetic database cleanup: zero scoped residue.");
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
