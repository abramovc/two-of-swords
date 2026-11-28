import assert from "node:assert/strict";
import { documentImageFixtures } from "./document-image-fixtures";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { config } from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import type { ReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import type { AppContext } from "@/lib/visibility";
import { journeyRequest as request } from "./canonical-unsigned-journey-request";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { cleanupJourney, createJourneyOrganization, newJourneyState } from "./canonical-unsigned-journey-fixture";

config({ path: ".env.local", quiet: true });
const localRequire = createRequire(import.meta.url);
Object.assign(globalThis, { React });
const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
let bytes = Buffer.from("%PDF-1.4\n% synthetic canonical unsigned journey\n%%EOF\n");
let checksum = createHash("sha256").update(bytes).digest("hex");
const protectedValues = ["1990-01-02", "321456789", "122105155", "000123456789"];
function noProtected(value: unknown) {
  const text = JSON.stringify(value);
  for (const raw of protectedValues) assert.ok(!text.includes(raw), "raw protected value escaped specialized storage");
}
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
// Existing whole-module harness pattern: supply ambient staff context/cache only.
// All source authorization queries, actions, SQL and public dependencies remain real.
function onlineStaffActions(context: AppContext) {
  const require = createRequire(`${process.cwd()}/modules/online-forms/actions.ts`);
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync("modules/online-forms/actions.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, File, Date, Buffer, console, process, FormData,
    require: (name: string) => {
      if (name === "@/lib/app-context") return { getCurrentAppContext: async () => context };
      if (name === "next/cache") return { revalidatePath: () => {} };
      if (name === "@/modules/applications/full-standard-draft-pilot") return {
        ...require(name), getFullStandardDraftPilotPreflight: async () => context,
      };
      return require(name);
    },
  });
  return exports as typeof import("@/modules/online-forms/actions");
}

// 744 continues this exact intake before its owning finally cleans up. This is
// deliberately one concrete continuation, not a scenario/fixture framework.
export type SignedJourneyInput = {
  context: AppContext;
  applicationId: string;
  sessionId: string;
  linkId: string;
  slug: string;
  originalCookie: string;
  initiallyRequired: boolean;
  statePath: string;
};
export async function runCanonicalJourney(signedContinuation?: (input: SignedJourneyInput) => Promise<void>) {
  const imageFormat = process.env.DOCUMENT_IMAGE_QA_FORMAT;
  const imageFixtures = imageFormat ? await documentImageFixtures() : [];
  if (imageFormat) {
    assert.ok(imageFormat === "png" || imageFormat === "jpeg");
    bytes = imageFixtures.find(fixture => fixture.valid && fixture.mime === `image/${imageFormat}`)!.bytes;
    checksum = createHash("sha256").update(bytes).digest("hex");
  }
  const flags = new Set(["--preflight-only", "--recover", "--state", "--case", "--break-invariant", "--interrupt-after-upload", "--interrupt-after-create"]);
  if (signedContinuation) flags.add("--interrupt-after-artifact-write");
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i]; assert.ok(flags.has(arg), "unknown journey argument");
    if (["--recover", "--state", "--case"].includes(arg)) assert.ok(process.argv[++i] && !process.argv[i].startsWith("--"), "missing argument value");
  }
  const kinds = signedContinuation ? ["internal", "online", "initially-required"] as const : ["internal", "online", "revocation"] as const;
  if (option("--case")) assert.ok((kinds as readonly string[]).includes(option("--case")!));
  if (option("--state")) assert.ok(option("--case"), "an explicit state path requires one case");
  if (process.argv.includes("--interrupt-after-upload")) assert.equal(option("--case"), "internal");
  if (process.argv.includes("--interrupt-after-artifact-write")) assert.equal(option("--case"), "internal");
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const { verifyDocumentUploadIntegrationTarget } = await import("./document-upload-integration-target");
  const storageTarget = await verifyDocumentUploadIntegrationTarget();
  console.log(JSON.stringify({ development: target.target, ...storageTarget }));
  if (signedContinuation) {
    const hash = createHash("sha256").update(readFileSync("db/migrations/0045_signature_acquisition.sql")).digest("hex");
    const history = await getDb().execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations where hash = ${hash}`);
    assert.equal(history.rows[0]?.n, 1, "744 requires the existing exact 0045 Development prerequisite; never migrate from QA");
  }
  if (option("--recover")) return cleanupJourney(option("--recover")!);
  if (process.argv.includes("--preflight-only")) return;
  // Synthetic process-local secrets; no provider sends or persisted env changes.
  process.env.RESEND_API_KEY = "";
  process.env.FORM_SENSITIVE_DATA_KEY = randomBytes(32).toString("base64");
  process.env.FULL_STANDARD_DRAFT_PILOT_ENABLED = "1";
  const db = getDb();
  const actions = await import("@/modules/online-forms/actions");
  const queries = await import("@/modules/online-forms/queries");
  const storage = await import("@/modules/online-forms/document-storage");
  const uploads = await import("@/modules/online-forms/public-document-upload");
  const rows = await import("@/modules/online-forms/document-request-rows");
  const { getApplicationForOrganization } = await import("@/modules/applications/queries");
  const { getApplicationActivity } = await import("@/modules/applications/activity");
  const { getApplicationCurrentAnswers } = await import("@/modules/applications/fiserv-current-answers");
  const { createFullStandardDraftActionCore } = await import("@/modules/applications/full-standard-draft-action-core");
  const { saveFullStandardPacketSetupActionCore } = await import("@/modules/applications/full-standard-setup-action-core");
  const { ensureFullStandardCompletionLinkActionCore } = await import("@/modules/applications/full-standard-completion-link-action-core");
  const { revokeApplicationCompletionAccessForContext } = await import("@/modules/applications/application-access-revoke");
  const { PublicFormPacketShell } = await import("@/components/online-forms/public-form-packet-shell");
  const { isRedirectError } = localRequire("next/dist/client/components/redirect-error.js") as typeof import("next/dist/client/components/redirect-error.js");
  const { getURLFromRedirectError } = localRequire("next/dist/client/components/redirect.js") as typeof import("next/dist/client/components/redirect.js");
  const { cookies } = localRequire("next/headers") as typeof import("next/headers");
  async function start(slug: string, operation = randomUUID()) {
    return request(`/forms/${slug}`, async () => {
      try {
        const result = await actions.startPublicSubmissionSessionWithEmail(undefined,
          form({ slug, email: "merchant@example.test", startOperationId: operation }));
        return { path: null, cookie: "", result };
      } catch (error) {
        if (!isRedirectError(error)) throw error;
        return { path: getURLFromRedirectError(error),
          cookie: (await cookies()).getAll().map(c => `${c.name}=${c.value}`).join("; "), result: null };
      }
    });
  }

  for (const kind of kinds) {
    if (option("--case") && option("--case") !== kind) continue;
    const initiallyRequired = kind === "initially-required";
    const { state, path: statePath } = await newJourneyState(kind, option("--state"), Boolean(signedContinuation));
    let phase = "create";
    try {
      const context = await createJourneyOrganization(state) as unknown as AppContext;
      if (process.argv.includes("--interrupt-after-create")) {
        console.log("742 intentional interruption after owned organization creation");
        process.kill(process.pid, "SIGKILL"); await new Promise(() => {});
      }
      process.env.FULL_STANDARD_DRAFT_PILOT_USER_IDS = state.userId;
      const staff = onlineStaffActions(context);
      let applicationId: string, slug: string, originalCookie = "";
      let source: (typeof schema.onlineApplicationForms.$inferSelect & { slug: string }) | undefined;
      if (kind === "online") {
        try { await staff.createCanonicalOnlineForm({ error: null }, form({ name: state.runId })); }
        catch (error) { if (!isRedirectError(error)) throw error; }
        const [draft] = await db.select().from(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId, state.organizationId));
        assert.ok(draft); assert.equal(draft.slug, null);
        const { writeCanonicalFormNaming } = await import("@/modules/online-forms/canonical-form-naming");
        const setup = await writeCanonicalFormNaming(context, { id: draft.id, intent: "first_publish",
          internalName: state.runId, publicTitle: state.runId, expectedRevision: "" });
        assert.ok(setup.state?.slug);
        const [published] = await db.select().from(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.id, draft.id));
        assert.ok(published.slug);
        source = { ...published, slug: published.slug };
        assert.equal((await request(`/forms/${source.slug}`, () => actions.capturePublicSubmissionSessionEmail(undefined,
          form({ slug: source!.slug, email: "merchant@example.test" })))).error !== null, true);
        assert.equal((await db.select().from(schema.applications).where(eq(schema.applications.organizationId, state.organizationId))).length, 0,
          "email without intentional Start cannot create an Application");
        const started = await start(source.slug);
        assert.ok(started.path);
        slug = started.path.slice("/forms/".length);
        originalCookie = started.cookie;
        const session = await request(`/forms/${slug}`, () => queries.getActivePublicSubmissionSessionForSlug(slug));
        assert.ok(session?.sourceApplicationId);
        applicationId = session.sourceApplicationId;
        assert.equal((session.setupSnapshot as schema.IndividualPacketSetupSnapshot)?.sourceMetadata?.onlineApplicationFormId, source.id);
        assert.equal((session.setupSnapshot as schema.IndividualPacketSetupSnapshot)?.sourceMetadata?.formVersion, source.version);
        assert.equal((session.setupSnapshot as schema.IndividualPacketSetupSnapshot)?.sourceMetadata?.createdFrom, "online_form");
      } else {
        const created = await createFullStandardDraftActionCore({ signatureRequired: initiallyRequired, startOperationId: randomUUID() }, {
          getPilotPreflight: async () => context as ReadOnlyCurrentAppContext, getMutableAppContext: async () => context,
        });
        assert.ok(created.applicationId);
        applicationId = created.applicationId;
        const setup = await saveFullStandardPacketSetupActionCore({ applicationId,
          legalBusinessName: state.runId, primaryOwnerFirstName: "Avery", primaryOwnerLastName: "Merchant",
          primaryOwnerEmail: "merchant@example.test",
        }, { getCurrentAppContext: async () => context, revalidatePath: () => {} });
        assert.equal(setup.error, null);
        assert.deepEqual(setup.fieldErrors, {});
        const access = await ensureFullStandardCompletionLinkActionCore({ applicationId }, { getCurrentAppContext: async () => context });
        assert.ok(access.publicPath);
        slug = access.publicPath.slice("/forms/".length);
        const before = await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId, applicationId));
        assert.ok(before.length > 0);
        const started = await start(slug);
        assert.ok(started.path);
        originalCookie = started.cookie;
        assert.deepEqual(await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId, applicationId)), before,
          "Start must preserve Application-owned requirements");
      }
      const read = (cookie = "") => request(`/forms/${slug}`, () => queries.getActivePublicSubmissionSessionForSlug(slug), cookie);
      const session = await read();
      assert.ok(session);
      const sessionId = session.id, linkId = session.individualPacketCompletionLinkId;
      assert.ok(linkId);
      const originalLink = (await db.select().from(schema.individualPacketCompletionLinks)
        .where(eq(schema.individualPacketCompletionLinks.id, linkId)))[0];
      const originalEntry = (await db.select().from(schema.applications)
        .where(eq(schema.applications.id, applicationId)))[0].draftData.applicationEntry;
      assert.equal(session.sourceApplicationId, applicationId);
      for (const table of [schema.applications, schema.applicationPacketSetups, schema.applicationPricing,
        schema.applicationRecipients, schema.individualPacketCompletionLinks, schema.publicSubmissionSessions]) {
        assert.equal((await db.select().from(table).where(eq(table.organizationId, state.organizationId))).length, 1);
      }
      const initialRows = await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId, applicationId));
      assert.ok(initialRows.every(row => row.scopeType === "application" && row.scopeId === applicationId && row.publicSubmissionSessionId === null));
      // 744 carries browser response state; observation reads must not heal it.
      let responseBaseline = JSON.parse(JSON.stringify(session.autosaveData)) as Record<string, unknown>;
      const save = async (action: (previous: undefined, data: FormData) => Promise<{ saved?: boolean; autosaveData?: Record<string, unknown>; signingWriteAuthority?: string; fieldErrors: object; formError: string | null }>, values: Record<string, string>) => {
        const current = signedContinuation ? { autosaveData: responseBaseline } : await read(); assert.ok(current);
        const result = await request(`/forms/${slug}`, () => action(undefined,
          form({ slug, expectedAutosaveData: JSON.stringify(current.autosaveData), ...values })));
        assert.equal(result.saved, true, `public save failed: ${JSON.stringify(result.fieldErrors)} ${result.formError ?? ""}`);
        if (signedContinuation) {
          assert.ok(result.autosaveData || result.signingWriteAuthority, "successful save must carry response authority");
          responseBaseline = JSON.parse(JSON.stringify(result.autosaveData ?? {
            ...responseBaseline, signingWriteAuthority: result.signingWriteAuthority,
          }));
          assert.equal(typeof responseBaseline.signingWriteAuthority, "string");
        }
      };
      phase = "ordinary and protected saves";
      await save(actions.savePublicSubmissionSessionBusinessInfo, {
        legalName: state.runId, dba: "742 Synthetic", taxId: "12-3456789", companyStructure: "LLC",
        website: "https://example.test", legalAddressSameAsBusiness: "true", businessAddressStreet: "1 Test Way",
        businessAddressCity: "Mesa", businessAddressState: "AZ", businessAddressZip: "85201", phone: "6025550100",
        businessEmail: "business@example.test", businessStartDate: "2020-01-02", industry: "0742",
        productsServicesSold: "Synthetic goods", stateFiled: "AZ", hasAdditionalOwners25Pct: "No",
      });
      await save(actions.savePublicSubmissionSessionOwnersInfo, { firstName: "Avery", lastName: "Merchant",
        email: "owner@example.test", phone: "6025550101", homeAddress: "2 Test Way", city: "Mesa", state: "AZ",
        zip: "85201", title: "President", ownershipPct: "100" });
      for (const [fieldKey, value] of [["date_of_birth", protectedValues[0]], ["ssn", protectedValues[1]]] as const) {
        const result = await request(`/forms/${slug}`, () => actions.savePublicSubmissionSessionOwnerIdentityField({
          slug, ownerIndex: 0, fieldKey, value }));
        assert.equal(result.saved, true);
        if (signedContinuation) {
          assert.equal(typeof result.signingWriteAuthority, "string");
          responseBaseline = { ...responseBaseline, signingWriteAuthority: result.signingWriteAuthority };
        }
      }
      await save(actions.savePublicSubmissionSessionProcessingProfile, { grossMonthlySalesVolume: "10000", averageTicket: "10",
        highestTicketAmount: "100", currentlyProcessesCreditCards: "false", cardAcceptanceMethod: "in_person_only",
        averageTransactionToDeliveryTimeframe: "0-7 days", refundPolicyType: "Refund within 30 days" });
      const renderResume = async () => request(`/forms/${slug}`, async () => {
        const current = await read(); assert.ok(current);
        const bankSummary = await queries.getCurrentPublicSubmissionBankSummaryForSlug(slug);
        const ownerIdentitySummaries = await queries.getCurrentPublicSubmissionOwnerIdentitySummariesForSlug(slug);
        const documentSummaries = await queries.getCurrentPublicSubmissionDocumentSummariesForSlug(slug);
        const policy = await queries.getCurrentPublicSubmissionRequestedDocumentPolicyPropsForSlug({ slug, fallbackPacketPackage: "fiserv" });
        assert.notEqual(policy.unavailable, true);
        noProtected({ current: current.autosaveData, bankSummary, ownerIdentitySummaries, documentSummaries });
        return renderToStaticMarkup(React.createElement(PublicFormPacketShell, {
          form: { slug, productType: "payment_processing", packetPackage: "fiserv", signatureRequired: initiallyRequired,
            isApplicationDetailFullStandard: true }, currentSession: current,
          bankSummary, ownerIdentitySummaries, documentSummaries, requestedDocuments: policy.requestedDocuments,
          showRequestedDocuments: policy.showRequestedDocuments, showPricing: false, fiservPricingDisclosure: null,
          reviewLinks: [], showReviewLinks: false, showBusinessSavedMessage: false, showOwnersSavedMessage: false,
          showProcessingSavedMessage: false, showBankSavedMessage: false,
        }));
      });
      const atStep = (markup: string, label: string) => {
        const current = markup.match(/aria-current="step"[\s\S]*?<\/span>[\s\S]*?<span[^>]*>([^<]+)<\/span>/);
        assert.equal(current?.[1], label, "persisted requirements must select the actual rendered Resume step");
        noProtected(markup);
      };
      phase = "Resume before Bank";
      atStep(await renderResume(), "Bank account");
      await save(actions.savePublicSubmissionSessionBankInfo, { bankName: "Synthetic Bank", accountHolderName: state.runId,
        accountType: "checking", routingNumber: protectedValues[2], accountNumber: protectedValues[3], confirmAccountNumber: protectedValues[3] });
      const fresh = await read(); assert.ok(fresh);
      const detail = await getApplicationForOrganization({ applicationId, appContext: context }); assert.ok(detail);
      assert.deepEqual(getApplicationCurrentAnswers(detail.draftData), getApplicationCurrentAnswers(fresh.autosaveData));
      noProtected([detail.draftData, fresh.autosaveData]);
      const ownerRecords = await db.select().from(schema.publicSubmissionOwnerIdentityRecords).where(eq(schema.publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId, sessionId));
      const bankRecords = await db.select().from(schema.publicSubmissionBankAccounts).where(eq(schema.publicSubmissionBankAccounts.publicSubmissionSessionId, sessionId));
      assert.equal(ownerRecords.length, 2); assert.equal(bankRecords.length, 1);
      noProtected([ownerRecords, bankRecords]); // ciphertext and masks, never raw values
      phase = "publication and independent Resume";
      if (source) {
        await staff.unpublishOnlineApplicationForm(form({ onlineFormId: source.id }));
        assert.equal((await db.select().from(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.id, source.id)))[0].status, "draft");
        assert.equal((await start(source.slug)).path, null);
      }
      assert.equal((await read("tn_public_session_unrelated=stale"))?.id, sessionId);
      assert.equal((await read())?.individualPacketCompletionLinkId, linkId);
      atStep(await renderResume(), "Documents");
      const requested = initialRows.filter(row => row.status === "active" && row.source === "package_default" && row.requirementLevel === "required");
      assert.ok(requested.length > 0);
      async function upload(row: typeof requested[number], uploadId: string, fault?: "lost-response" | "interrupt" | "revoke") {
        const data = form({ requirementKey: row.requestKey, documentType: row.label, uploadId });
        data.set("file", new File([bytes], imageFormat ? `synthetic.${imageFormat}` : "synthetic.pdf", { type: imageFormat ? `image/${imageFormat}` : "application/pdf" }));
        return request(`/forms/${slug}`, () => uploads.handlePublicSubmissionDocumentUpload({
          request: new Request("http://localhost/api/public-document-upload", { method: "POST", body: data }), contextKey: slug,
          dependencies: fault ? { persistGuardedDocument: async input => {
            if (fault === "interrupt") { console.log("742 intentional interruption after real Blob PUT, before receipt"); process.kill(process.pid, "SIGKILL"); await new Promise(() => {}); }
            if (fault === "revoke") {
              assert.equal(await revokeApplicationCompletionAccessForContext(context, applicationId), true);
              return uploads.persistWritableFullStandardPublicSubmissionDocument(input);
            }
            const result = await uploads.persistWritableFullStandardPublicSubmissionDocument(input);
            assert.ok(result.ok); throw new Error("Synthetic loss after real receipt commit");
          } } : undefined,
        }));
      }
      if (imageFormat) {
        phase = "malformed image rejection before packet persistence";
        const before = await db.select().from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.publicSubmissionSessionId, sessionId));
        const attemptsBefore = await db.select().from(schema.documentUploadAttempts)
          .where(eq(schema.documentUploadAttempts.organizationId, state.organizationId));
        for (const fixture of imageFixtures.filter(fixture => !fixture.valid)) {
          const data = form({ requirementKey: requested[0].requestKey, documentType: requested[0].label, uploadId: randomUUID() });
          data.set("file", new File([fixture.bytes], fixture.name, { type: fixture.mime }));
          const response = await request(`/forms/${slug}`, () => uploads.handlePublicSubmissionDocumentUpload({
            request: new Request("http://localhost/api/public-document-upload", { method: "POST", body: data }), contextKey: slug,
          }));
          assert.equal(response.status, 400, fixture.name);
        }
        const after = await db.select().from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.publicSubmissionSessionId, sessionId));
        const attemptsAfter = await db.select().from(schema.documentUploadAttempts)
          .where(eq(schema.documentUploadAttempts.organizationId, state.organizationId));
        assert.deepEqual(after, before);
        assert.deepEqual(attemptsAfter, attemptsBefore);
      }
      if (kind === "revocation") {
        phase = "explicit access revocation";
        const { getFullStandardPublicApplicationEligibilityTarget } = await import("@/modules/online-forms/full-standard-public-application-eligibility");
        const { mutateWritableFullStandardPublicSession } = await import("@/modules/online-forms/full-standard-public-session-write");
        const target = getFullStandardPublicApplicationEligibilityTarget(fresh); assert.ok(target);
        const baseline = (await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId)))[0];
        const protectedBefore = [ownerRecords, bankRecords];
        assert.equal((await upload(requested[0], randomUUID(), "revoke")).status, 409,
          "revocation after real Blob PUT must reject the captured document writer");
        const abandoned = await db.select().from(schema.documentUploadAttempts)
          .where(eq(schema.documentUploadAttempts.organizationId, state.organizationId));
        assert.equal(abandoned.length, 1); assert.equal(abandoned[0].status, "abandoned");
        assert.equal(await storage.getPrivateDocumentAttachment(abandoned[0].storageKey), null);
        assert.equal((await db.select().from(schema.publicSubmissionDocuments)
          .where(eq(schema.publicSubmissionDocuments.applicationId, applicationId))).length, 0);
        assert.equal(await read(), null); assert.equal(await read(originalCookie), null);
        assert.equal((await mutateWritableFullStandardPublicSession({ target,
          mutation: { kind: "progress_save", autosaveData: { business: { legalName: "Must lose" } } } })).ok, false);
        const { upsertWritableFullStandardPublicSubmissionOwnerIdentityField } = await import("@/modules/online-forms/owner-identity-records");
        assert.equal((await upsertWritableFullStandardPublicSubmissionOwnerIdentityField({ target,
          organizationId: state.organizationId, publicSubmissionSessionId: sessionId, ownerIndex: 0, fieldKey: "ssn", value: "987654321" })).ok, false);
        const { upsertWritableFullStandardPublicSubmissionBankAccount } = await import("@/modules/online-forms/bank-account-records");
        assert.equal((await upsertWritableFullStandardPublicSubmissionBankAccount({ target,
          organizationId: state.organizationId, publicSubmissionSessionId: sessionId, bankName: "Must lose",
          accountHolderName: "Must lose", accountType: "checking", routingNumber: protectedValues[2], accountNumber: protectedValues[3] })).ok, false);
        assert.equal((await upload(requested[0], randomUUID())).status, 401);
        assert.deepEqual((await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId)))[0], baseline);
        assert.deepEqual([await db.select().from(schema.publicSubmissionOwnerIdentityRecords).where(eq(schema.publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId, sessionId)),
          await db.select().from(schema.publicSubmissionBankAccounts).where(eq(schema.publicSubmissionBankAccounts.publicSubmissionSessionId, sessionId))], protectedBefore);
        assert.equal((await db.select().from(schema.publicSubmissionSessions).where(eq(schema.publicSubmissionSessions.id, sessionId))).length, 1);
      } else {
        phase = "supporting exclusion";
        // Existing real internal upload action body, with only auth/scope supplied by fixture.
        const { documentUploadActionHarness } = await import("./document-upload-action-harness");
        const attempts = await import("@/modules/online-forms/document-upload-attempts");
        const rounds = await import("@/modules/online-forms/document-request-rounds");
        const harness = documentUploadActionHarness({ ...schema, ...attempts, ...storage, ...rows, ...rounds, and, eq,
          getDb, getMutableApplicationDocumentScope: async (id: string) => id === applicationId ? {
            scope: { organizationId: state.organizationId, scopeId: applicationId, scopeType: "application" },
            application: { id: applicationId, draftData: { documentRequestOwnershipVersion: 1 } },
            appContext: context, publicSubmission: null } : { error: "denied" } });
        const data = form({ applicationId, label: "742 Internal supporting", uploadId: randomUUID() });
        const supportingFilename = imageFormat ? `supporting.${imageFormat}` : "supporting.pdf";
        data.append("files", new File([bytes], supportingFilename, { type: imageFormat ? `image/${imageFormat}` : "application/pdf" }));
        assert.equal((await harness.uploadSupportingApplicationDocumentsAction(data)).error, null);
        const visible = await request(`/forms/${slug}`, () => queries.getCurrentPublicSubmissionDocumentSummariesForSlug(slug));
        assert.equal(visible.length, 0);
        assert.ok(visible.every(row => row.safeDisplayFilename !== supportingFilename));
        atStep(await renderResume(), "Documents");
        phase = "actual public uploads, lost response and retry";
        for (const [index, row] of requested.entries()) {
          const uploadId = randomUUID();
          let committedBeforeRetry: typeof schema.publicSubmissionDocuments.$inferSelect | undefined;
          if (index === 0) {
            assert.equal((await upload(row, uploadId, process.argv.includes("--interrupt-after-upload") ? "interrupt" : "lost-response")).status, 500);
            [committedBeforeRetry] = await db.select().from(schema.publicSubmissionDocuments)
              .where(eq(schema.publicSubmissionDocuments.documentRequestRowId, row.id));
            assert.ok(committedBeforeRetry, "lost response must retain the committed receipt");
            const stored = await storage.getPrivateDocumentAttachment(committedBeforeRetry.storageKey);
            assert.ok(stored && stored.statusCode === 200, "handler cleanup must retain committed bytes before retry");
            assert.equal(createHash("sha256").update(Buffer.from(await new Response(stored.stream).arrayBuffer())).digest("hex"), checksum);
          }
          assert.equal((await upload(row, uploadId)).status, 201);
          const receipts = await db.select().from(schema.publicSubmissionDocuments).where(and(eq(schema.publicSubmissionDocuments.applicationId, applicationId), eq(schema.publicSubmissionDocuments.documentRequestRowId, row.id)));
          assert.equal(receipts.length, 1);
          const receipt = receipts[0];
          if (committedBeforeRetry) assert.deepEqual(receipt, committedBeforeRetry, "retry must retain the exact committed receipt");
          assert.equal(receipt.checksumSha256, checksum); assert.equal(receipt.publicSubmissionSessionId, sessionId);
          const object = await storage.getPrivateDocumentAttachment(receipt.storageKey); assert.ok(object && object.statusCode === 200);
          const actual = Buffer.from(await new Response(object.stream).arrayBuffer());
          assert.equal(createHash("sha256").update(actual).digest("hex"), checksum);
          assert.equal(actual.length, bytes.length);
        }
        if (process.argv.includes("--break-invariant")) {
          await db.update(schema.publicSubmissionDocuments).set({ deletedAt: new Date() })
            .where(eq(schema.publicSubmissionDocuments.documentRequestRowId, requested[0].id));
        }
        atStep(await renderResume(), initiallyRequired ? "Review application" : "Review and submit");
        if (!initiallyRequired) {
          phase = "unsigned acceptance and immutable replay";
          const beforeReceipts = await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.applicationId, applicationId));
          const submit = (fromResponse = false) => request(`/forms/${slug}`, async () => {
            const current = fromResponse ? { autosaveData: responseBaseline } : await read();
            try { return await actions.submitPublicSubmissionSession(undefined, form({ slug, reviewAcknowledged: "true",
              expectedAutosaveData: JSON.stringify(current?.autosaveData ?? {}) })); }
            catch (error) { if (!isRedirectError(error)) throw error; return { success: true }; }
          });
          assert.deepEqual(await submit(Boolean(signedContinuation)), { success: true });
          const accepted = (await db.select().from(schema.publicSubmissionSessions).where(eq(schema.publicSubmissionSessions.id, sessionId)))[0];
          assert.equal(accepted.convertedApplicationId, applicationId); assert.ok(accepted.submittedAt);
          assert.deepEqual(await submit(), { success: true });
          assert.deepEqual((await db.select().from(schema.publicSubmissionSessions).where(eq(schema.publicSubmissionSessions.id, sessionId)))[0], accepted);
          assert.deepEqual(await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.applicationId, applicationId)), beforeReceipts);
          const finalDetail = await getApplicationForOrganization({ applicationId, appContext: context }); assert.ok(finalDetail?.acceptedSubmission);
          const confirmation = await request(`/forms/${slug}`, () => queries.getCurrentPublicSubmissionSessionForSlug(slug));
          assert.ok(confirmation?.acceptedSubmission);
          assert.deepEqual(confirmation.acceptedSubmission, finalDetail.acceptedSubmission);
          assert.equal(finalDetail.acceptedSubmission.id, sessionId);
          assert.equal(getApplicationActivity(finalDetail).filter(event => event.id === `submission:${sessionId}`).length, 1);
          assert.equal((await db.select().from(schema.operationalEmailNotifications).where(eq(schema.operationalEmailNotifications.applicationId, applicationId))).length, 1);
          noProtected([accepted.autosaveData, finalDetail.draftData, confirmation.acceptedSubmission]);
        }
        if (signedContinuation) {
          phase = "same-Application signed continuation";
          await signedContinuation({ context, applicationId, sessionId, linkId, slug, originalCookie, initiallyRequired, statePath });
        }
      }
      assert.deepEqual((await db.select().from(schema.documentRequestRows).where(and(eq(schema.documentRequestRows.applicationId, applicationId), eq(schema.documentRequestRows.source, "package_default")))).map(row => row.id).sort(), initialRows.map(row => row.id).sort());
      const finalApplications = await db.select().from(schema.applications).where(eq(schema.applications.organizationId, state.organizationId));
      assert.equal(finalApplications.length, 1);
      assert.equal(finalApplications[0].id, applicationId);
      assert.deepEqual(finalApplications[0].draftData.applicationEntry, originalEntry);
      if (kind !== "revocation") assert.deepEqual((await db.select().from(schema.individualPacketCompletionLinks)
        .where(eq(schema.individualPacketCompletionLinks.id, linkId)))[0], originalLink, "access identity/credential must not rotate");
      console.log(JSON.stringify({ runId: state.runId, kind, applicationId, sessionId, linkId, checksComplete: true, cleanupPending: true }));
    } catch (error) {
      console.error(`${signedContinuation ? "744" : "742"} ${kind} failed at ${phase}`);
      throw error;
    } finally { await cleanupJourney(statePath); }
    console.log(`${signedContinuation ? "744" : "742"} ${kind}: journey and zero-residue cleanup passed.`);
  }
  console.log(`${signedContinuation ? "744 signed" : "742 unsigned"} ${option("--case") ? `selected case ${option("--case")}` : "continuous integration proof"} passed. Browser/auth/UI and historical full-runtime certification are not claimed.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runCanonicalJourney().catch(error => {
  // Never dump SQL parameters, request credentials, or protected form values.
  console.error(error instanceof assert.AssertionError ? `742 assertion failed: ${error.message.split("\n")[0]}` : "742 failed; inspect the named phase and retained recovery state.");
  process.exitCode = 1;
});
