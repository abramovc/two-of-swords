import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { writeFile, unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import type { ReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { journeyRequest as request } from "./canonical-unsigned-journey-request";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });
const require = createRequire(import.meta.url);
export const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
export const business = {
  legalName: "747 Synthetic", dba: "747 Synthetic", taxId: "12-3456789", companyStructure: "LLC",
  website: "https://example.test", legalAddressSameAsBusiness: "true", businessAddressStreet: "1 Test Way",
  businessAddressCity: "Mesa", businessAddressState: "AZ", businessAddressZip: "85201", phone: "6025550100",
  businessEmail: "business@example.test", businessStartDate: "2020-01-02", industry: "0742",
  productsServicesSold: "Synthetic goods", stateFiled: "AZ", hasAdditionalOwners25Pct: "No",
};
export const owner = { firstName: "Avery", lastName: "Merchant", email: "owner@example.test", phone: "6025550101",
  homeAddress: "2 Test Way", city: "Mesa", state: "AZ", zip: "85201", title: "President", ownershipPct: "100" };
export const processing = { grossMonthlySalesVolume: "10000", averageTicket: "10", highestTicketAmount: "100",
  currentlyProcessesCreditCards: "false", cardAcceptanceMethod: "in_person_only",
  averageTransactionToDeliveryTimeframe: "0-7 days", refundPolicyType: "Refund within 30 days" };
export const bank = { accountHolderName: "747 Synthetic", bankName: "Synthetic Bank", accountType: "checking",
  routingNumber: "122105155", accountNumber: "000123456789", confirmAccountNumber: "000123456789" };
export async function verifyTarget() {
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const hash = (await import("node:crypto")).createHash("sha256")
    .update(readFileSync("db/migrations/0045_signature_acquisition.sql")).digest("hex");
  assert.equal((await getDb().execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations where hash = ${hash}`)).rows[0]?.n, 1);
  process.env.RESEND_API_KEY = "";
  console.log("747 Development target", target.target);
}
// Actual source actions, with only ambient staff context and cache invalidation supplied.
function onlineStaff(context: AppContext) {
  const exports = {};
  const moduleRequire = createRequire(`${process.cwd()}/modules/online-forms/actions.ts`);
  runInNewContext(ts.transpileModule(readFileSync("modules/online-forms/actions.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, File, Date, Buffer, console, process, FormData,
    require: (name: string) => {
      if (name === "@/lib/app-context") return { getCurrentAppContext: async () => context };
      if (name === "next/cache") return { revalidatePath: () => {} };
      if (name === "@/modules/applications/full-standard-draft-pilot") return {
        ...moduleRequire(name), getFullStandardDraftPilotPreflight: async () => context,
      };
      return moduleRequire(name);
    },
  });
  return exports as typeof import("@/modules/online-forms/actions");
}
export type FixtureOwner = { organizationId: string; userId: string; marker: string };
export function newOwner(): FixtureOwner {
  const organizationId = randomUUID();
  return { organizationId, userId: randomUUID(), marker: `10n747-${organizationId}` };
}
export async function createPacket(owned: FixtureOwner, origin: "internal" | "online", signed: boolean) {
  const db = getDb();
  const [organization] = await db.insert(schema.organizations).values({ id: owned.organizationId, name: owned.marker, slug: owned.marker }).returning();
  const [user] = await db.insert(schema.users).values({ id: owned.userId, name: "747 Synthetic", email: `${owned.marker}@example.test` }).returning();
  const [membership] = await db.insert(schema.organizationMemberships).values({ organizationId: organization.id, userId: user.id, role: "admin", status: "active" }).returning();
  const context = { organization, user, membership } as unknown as AppContext;
  const actions = await import("@/modules/online-forms/actions");
  const queries = await import("@/modules/online-forms/queries");
  const { isRedirectError } = require("next/dist/client/components/redirect-error.js") as typeof import("next/dist/client/components/redirect-error.js");
  const { getURLFromRedirectError } = require("next/dist/client/components/redirect.js") as typeof import("next/dist/client/components/redirect.js");
  let slug: string;
  if (origin === "online") {
    const staff = onlineStaff(context);
    try { await staff.createCanonicalOnlineForm({ error: null }, form({ name: owned.marker })); }
    catch (error) { if (!isRedirectError(error)) throw error; }
    const [source] = await db.select().from(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId, organization.id));
    assert.ok(source);
    assert.equal(source.slug, null);
    const { writeCanonicalFormNaming } = await import("@/modules/online-forms/canonical-form-naming");
    const setup = await writeCanonicalFormNaming(context, { id: source.id, intent: "first_publish",
      internalName: owned.marker, publicTitle: owned.marker, expectedRevision: "" });
    assert.ok(setup.state?.slug);
    slug = setup.state.slug;
  } else {
    const { createFullStandardDraftActionCore } = await import("@/modules/applications/full-standard-draft-action-core");
    const { saveFullStandardPacketSetupActionCore } = await import("@/modules/applications/full-standard-setup-action-core");
    const { ensureFullStandardCompletionLinkActionCore } = await import("@/modules/applications/full-standard-completion-link-action-core");
    const created = await createFullStandardDraftActionCore({ signatureRequired: signed, startOperationId: randomUUID() }, {
      getPilotPreflight: async () => context as ReadOnlyCurrentAppContext, getMutableAppContext: async () => context,
    });
    assert.ok(created.applicationId);
    const setup = await saveFullStandardPacketSetupActionCore({ applicationId: created.applicationId, legalBusinessName: owned.marker,
      primaryOwnerFirstName: "Avery", primaryOwnerLastName: "Merchant", primaryOwnerEmail: "merchant@example.test",
    }, { getCurrentAppContext: async () => context, revalidatePath: () => {} });
    assert.equal(setup.error, null); assert.deepEqual(setup.fieldErrors, {});
    const access = await ensureFullStandardCompletionLinkActionCore({ applicationId: created.applicationId }, { getCurrentAppContext: async () => context });
    assert.ok(access.publicPath); slug = access.publicPath.slice("/forms/".length);
  }
  let cookie = "";
  await request(`/forms/${slug}`, async () => {
    try {
      const result = await actions.startPublicSubmissionSessionWithEmail(undefined, form({ slug, email: "merchant@example.test", startOperationId: randomUUID() }));
      assert.fail(`Start did not redirect: ${result.error}`);
    } catch (error) {
      if (!isRedirectError(error)) throw error;
      slug = getURLFromRedirectError(error).split("?")[0].slice("/forms/".length);
      const { cookies } = require("next/headers") as typeof import("next/headers");
      cookie = (await cookies()).getAll().map(c => `${c.name}=${c.value}`).join("; ");
    }
  });
  let session = await request(`/forms/${slug}`, () => queries.getActivePublicSubmissionSessionForSlug(slug), cookie);
  assert.ok(session?.sourceApplicationId);
  const applicationId = session.sourceApplicationId;
  if (origin === "online" && signed) {
    const { acquireApplicationSignature } = await import("@/modules/applications/signature-acquisition");
    assert.ok(await acquireApplicationSignature(db, { applicationId, organizationId: organization.id, actorUserId: user.id, actorIsAdmin: true }));
    session = await request(`/forms/${slug}`, () => queries.getActivePublicSubmissionSessionForSlug(slug), cookie);
    assert.ok(session);
  }
  assert.equal((session.setupSnapshot as schema.IndividualPacketSetupSnapshot).sourceMetadata?.createdFrom, origin === "internal" ? "applications_detail" : "online_form");
  return { ...owned, applicationId, slug, cookie, session };
}
export async function cleanupPacket(owned: FixtureOwner) {
  const db = getDb();
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, owned.organizationId));
  if (org) assert.equal(org.slug, owned.marker);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, owned.userId));
  if (user) assert.equal(user.email, `${owned.marker}@example.test`);
  await db.delete(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId, owned.organizationId));
  await db.delete(schema.organizations).where(eq(schema.organizations.id, owned.organizationId));
  await db.delete(schema.users).where(eq(schema.users.id, owned.userId));
  for (const table of ["organizations", "applications", "application_packet_setups", "application_recipients", "application_pricing",
    "public_submission_sessions", "individual_packet_completion_links", "public_submission_owner_identity_records", "public_submission_bank_accounts",
    "document_request_rows", "online_application_forms"]) {
    assert.equal((await db.execute(sql`select count(*)::int as n from ${sql.identifier(table)} where ${sql.identifier(table === "organizations" ? "id" : "organization_id")} = ${owned.organizationId}`)).rows[0]?.n, 0);
  }
  console.log("747 fixture DB residue zero", owned.marker);
}
async function main() {
  await verifyTarget();
  const db = getDb();
  const actions = await import("@/modules/online-forms/actions");
  const { signingWriteAuthoritySql } = await import("@/modules/applications/signing-write-authority");
  for (const origin of ["internal", "online"] as const) {
    const owned = newOwner(), recovery = `/tmp/${owned.marker}.json`;
    await writeFile(recovery, JSON.stringify(owned), { flag: "wx", mode: 0o600 });
    try {
      const fixture = await createPacket(owned, origin, true);
      // This is the ONLY initial read. Subsequent browser baselines come exclusively from successful responses.
      let baseline = JSON.parse(JSON.stringify(fixture.session.autosaveData)) as Record<string, unknown>;
      const path = `/forms/${fixture.slug}`;
      const durable = async () => (await db.select().from(schema.applications).where(eq(schema.applications.id, fixture.applicationId)))[0];
      const authority = async () => (await db.execute<{ token: string }>(sql`select ${signingWriteAuthoritySql(fixture.applicationId)} as token`)).rows[0].token;
      const assertReceipt = async () => {
        // Observation only: never assign this independently read token to the browser baseline.
        assert.equal(baseline.signingWriteAuthority, await authority());
        assert.equal(Object.hasOwn((await durable()).draftData!, "signingWriteAuthority"), false);
      };
      const save = async (action: (previous: undefined, data: FormData) => Promise<{ saved?: boolean; autosaveData?: Record<string, unknown>; formError: string | null; fieldErrors: object }>, values: Record<string, string>) => {
        const result = await request(path, () => action(undefined, form({ slug: fixture.slug, expectedAutosaveData: JSON.stringify(baseline), ...values })), fixture.cookie);
        assert.equal(result.saved, true, `${origin} ${action.name}: ${result.formError} ${JSON.stringify(result.fieldErrors)}`);
        assert.ok(result.autosaveData);
        baseline = JSON.parse(JSON.stringify(result.autosaveData));
        await assertReceipt();
      };
      await save(actions.savePublicSubmissionSessionBusinessInfo, business);
      await save(actions.savePublicSubmissionSessionOwnersInfo, owner);
      const protectedSave = async (fieldKey: "date_of_birth" | "ssn", value: string, succeeds = true) => {
        const before = baseline.signingWriteAuthority;
        const result = await request(path, () => actions.savePublicSubmissionSessionOwnerIdentityField({ slug: fixture.slug, ownerIndex: 0, fieldKey, value }), fixture.cookie);
        if (!succeeds) {
          assert.notEqual(result.saved, true); assert.equal(result.signingWriteAuthority, undefined);
          assert.equal(baseline.signingWriteAuthority, before); await assertReceipt(); return;
        }
        assert.equal(result.saved, true); assert.ok(result.ownerIdentitySummary);
        assert.equal(typeof result.signingWriteAuthority, "string");
        assert.notEqual(result.signingWriteAuthority, before, "protected replacement must advance signed authority");
        baseline = { ...baseline, signingWriteAuthority: result.signingWriteAuthority };
        await assertReceipt();
      };
      await protectedSave("date_of_birth", "1990-01-02");
      await protectedSave("ssn", "invalid", false);
      // Retry starts with accepted ordinary + DOB response state, as the Owner component must retain.
      await save(actions.savePublicSubmissionSessionOwnersInfo, owner);
      await protectedSave("ssn", "321456789");
      await save(actions.savePublicSubmissionSessionProcessingProfile, processing);
      for (const [i, values] of [bank, bank, { ...bank, bankName: "Replacement Synthetic Bank" }, { ...bank, routingNumber: "bad" }].entries()) {
        const before = baseline.signingWriteAuthority;
        const result = await request(path, () => actions.savePublicSubmissionSessionBankInfo(undefined, form({ slug: fixture.slug, ...values })), fixture.cookie);
        if (i === 3) { assert.notEqual(result.saved, true); assert.equal(result.signingWriteAuthority, undefined); }
        else {
          assert.equal(result.saved, true); assert.ok(result.bankSummary); assert.equal(typeof result.signingWriteAuthority, "string");
          if (i === 1) assert.equal(result.signingWriteAuthority, before, "unchanged Bank retains authority");
          else assert.notEqual(result.signingWriteAuthority, before);
          baseline = { ...baseline, signingWriteAuthority: result.signingWriteAuthority };
        }
        await assertReceipt();
      }
      const queries = await import("@/modules/online-forms/queries");
      // Prior persisted Review fixture, including an acquired packet with both
      // historical unsigned review and signedReview. Resume reads once; every
      // subsequent save must use only the previous accepted response.
      const review = { acknowledged: true, acknowledgedAt: "2026-01-02T00:00:00.000Z",
        packetPackage: "fiserv", showReviewLinks: false, reviewedResources: [] };
      const [beforeReviewChain] = await db.select().from(schema.publicSubmissionSessions)
        .where(eq(schema.publicSubmissionSessions.id, fixture.session.id));
      const reviewEvidence = { ...beforeReviewChain.autosaveData, ...(origin === "online"
        ? { review: { ...review, acknowledgedAt: "2025-01-02T00:00:00.000Z" }, signedReview: review }
        : { review }) };
      await db.update(schema.publicSubmissionSessions).set({ autosaveData: reviewEvidence })
        .where(eq(schema.publicSubmissionSessions.id, fixture.session.id));
      const resumed = await request(path, () => queries.getActivePublicSubmissionSessionForSlug(fixture.slug), fixture.cookie);
      assert.ok(resumed); baseline = JSON.parse(JSON.stringify(resumed.autosaveData));
      assert.deepEqual(baseline.review, review);
      for (const [action, values] of [
        [actions.savePublicSubmissionSessionBusinessInfo, { ...business, legalName: "747 after Review" }],
        [actions.savePublicSubmissionSessionOwnersInfo, owner],
        [actions.savePublicSubmissionSessionProcessingProfile, processing],
        [actions.savePublicSubmissionSessionBusinessInfo, business],
      ] as const) {
        await save(action, values);
        assert.deepEqual(baseline.review, review, "accepted response must preserve the reader's Review projection");
        assert.equal(Object.hasOwn(baseline, "signedReview"), false);
      }
      const [afterReviewChain] = await db.select().from(schema.publicSubmissionSessions)
        .where(eq(schema.publicSubmissionSessions.id, fixture.session.id));
      assert.deepEqual(afterReviewChain.autosaveData, reviewEvidence, "ordinary saves must not rewrite Review evidence");
      // Delay delivery AFTER commit, then accept an independent write before the first
      // caller receives its response. The first receipt must retain its own authority.
      const observed = await request(path, () => queries.getActivePublicSubmissionSessionForSlug(fixture.slug), fixture.cookie);
      assert.ok(observed);
      const { getFullStandardPublicApplicationEligibilityTarget } = await import("@/modules/online-forms/full-standard-public-application-eligibility");
      const { mutateWritableFullStandardPublicSession } = await import("@/modules/online-forms/full-standard-public-session-write");
      const target = getFullStandardPublicApplicationEligibilityTarget(observed); assert.ok(target);
      let committed!: () => void, deliver!: () => void;
      const atCommit = new Promise<void>(resolve => { committed = resolve; });
      const delivery = new Promise<void>(resolve => { deliver = resolve; });
      const delayedDb = Object.create(db) as typeof db;
      delayedDb.batch = (async (statements: Parameters<typeof db.batch>[0]) => {
        const result = await db.batch(statements);
        committed(); await delivery;
        return result;
      }) as unknown as typeof db.batch;
      const firstWrite = mutateWritableFullStandardPublicSession({ database: delayedDb, target,
        expectedAutosaveData: baseline, mutation: { kind: "progress_save", autosaveData: { ...baseline,
          business: { ...(baseline.business as object), legalName: "747 delayed receipt" } } } });
      await atCommit;
      const firstAuthority = await authority();
      try {
        // Separate actor reads independently; it never supplies the original caller's baseline.
        const otherSession = await request(path, () => queries.getActivePublicSubmissionSessionForSlug(fixture.slug), fixture.cookie);
        assert.ok(otherSession);
        const otherResult = await request(path, () => actions.savePublicSubmissionSessionBusinessInfo(undefined,
          form({ slug: fixture.slug, expectedAutosaveData: JSON.stringify(otherSession.autosaveData), legalName: "747 later accepted writer" })), fixture.cookie);
        assert.equal(otherResult.saved, true);
        assert.notEqual(await authority(), firstAuthority);
      } finally { deliver(); }
      const delayed = await firstWrite; assert.equal(delayed.ok, true);
      if (!delayed.ok) assert.fail("delayed write unavailable");
      assert.equal(delayed.session.autosaveData.signingWriteAuthority, firstAuthority);
      const afterLaterWriter = await durable();
      const delayedRetry = await request(path, () => actions.savePublicSubmissionSessionBusinessInfo(undefined,
        form({ slug: fixture.slug, expectedAutosaveData: JSON.stringify(delayed.session.autosaveData), legalName: "747 delayed loser" })), fixture.cookie);
      assert.notEqual(delayedRetry.saved, true);
      assert.deepEqual(await durable(), afterLaterWriter);
      // End this chain. A separate fresh editor starts the following stale/missing-input negatives.
      const freshEditor = await request(path, () => queries.getActivePublicSubmissionSessionForSlug(fixture.slug), fixture.cookie);
      assert.ok(freshEditor); baseline = freshEditor.autosaveData;
      const stale = structuredClone(baseline);
      // Independent editor captures the same authority and wins through the real internal writer.
      const beforeWinner = await durable();
      const { updateFiservApplicationDraftInputsForContext } = await import("@/modules/applications/application-signed-input-write");
      const nextDraft = structuredClone(beforeWinner.draftData!);
      (nextDraft.business as Record<string, unknown>).legalName = "747 independent winner";
      assert.equal((await updateFiservApplicationDraftInputsForContext(db, { applicationId: fixture.applicationId,
        organizationId: owned.organizationId, actorUserId: owned.userId, actorIsAdmin: true,
        expectedSigningAuthority: baseline.signingWriteAuthority as string, expectedDraftData: beforeWinner.draftData!,
        expectedSubmissionId: null, draftData: nextDraft })).ok, true);
      const winner = await durable();
      const winnerSession = await request(path, () => queries.getActivePublicSubmissionSessionForSlug(fixture.slug), fixture.cookie);
      assert.ok(winnerSession);
      for (const expected of [stale,
        { ...stale, signingWriteAuthority: winnerSession.autosaveData.signingWriteAuthority },
        { ...winnerSession.autosaveData, signingWriteAuthority: undefined }]) {
        const rejected = await request(path, () => actions.savePublicSubmissionSessionBusinessInfo(undefined,
          form({ slug: fixture.slug, expectedAutosaveData: JSON.stringify(expected), legalName: "747 loser" })), fixture.cookie);
        assert.notEqual(rejected.saved, true); assert.equal(rejected.autosaveData, undefined);
        assert.deepEqual(await durable(), winner);
      }
      const bankBeforeStale = await db.select().from(schema.publicSubmissionBankAccounts)
        .where(eq(schema.publicSubmissionBankAccounts.publicSubmissionSessionId, fixture.session.id));
      const { upsertWritableFullStandardPublicSubmissionBankAccount } = await import("@/modules/online-forms/bank-account-records");
      const staleBank = await upsertWritableFullStandardPublicSubmissionBankAccount({ target,
        organizationId: owned.organizationId, publicSubmissionSessionId: fixture.session.id,
        ...bank, accountType: "checking", bankName: "747 stale bank loser" });
      assert.equal(staleBank.ok, false); assert.equal("signingWriteAuthority" in staleBank, false);
      assert.deepEqual(await db.select().from(schema.publicSubmissionBankAccounts)
        .where(eq(schema.publicSubmissionBankAccounts.publicSubmissionSessionId, fixture.session.id)), bankBeforeStale);
      assert.deepEqual(await durable(), winner);
      console.log("747 response chain PASS", { origin, signature: origin === "online" ? "acquired" : "initially-required",
        protectedPartialRetry: true, bankReplacementAndNoop: true, staleBankRejected: true, resumedReviewResponseChain: true,
        delayedResponseKeepsOwnAuthority: true, staleRejectedWinnerUnchanged: true });
    } finally { await cleanupPacket(owned); await unlink(recovery); }
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error); process.exitCode = 1; });
