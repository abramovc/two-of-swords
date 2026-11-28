/** Synthetic canonical Development only; complete actions with ambient Clerk/cache supplied. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import type * as Actions from "@/modules/online-forms/document-request-actions";
import { getDocumentWorkspaceForAppContext } from "@/modules/documents/queries";
import { getApplicationDocumentDownloadFile } from "@/modules/online-forms/document-downloads";
import { resolveDocumentPublicUploadLinkByToken, markDocumentPublicUploadLinkSubmitted } from "@/modules/online-forms/document-public-upload-links";
import { hashDocumentPublicUploadToken } from "@/modules/online-forms/session-tokens";
import type { AppContext } from "@/lib/visibility";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });
const require = createRequire(`${process.cwd()}/modules/online-forms/document-request-actions.ts`);
const org = randomUUID(), actor = randomUUID(), stranger = randomUUID(), app = randomUUID();
const row = randomUUID(), initial = randomUUID(), link = randomUUID(), active = randomUUID(), historical = randomUUID(), file = randomUUID();
const token = randomUUID(), hash = hashDocumentPublicUploadToken(token);
let currentActor = actor;
let currentRole: "standard" | "admin" = "standard";
const context = () => ({ user: { id: currentActor }, organization: { id: org }, membership: { role: currentRole, status: "active" } }) as AppContext;
const actions = {} as typeof Actions;
runInNewContext(ts.transpileModule(readFileSync("modules/online-forms/document-request-actions.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: actions, Date, File, FormData, require: (name: string) =>
  name === "@/lib/app-context" ? { getCurrentAppContext: async () => context() }
    : name === "next/cache" ? { revalidatePath: () => {} } : require(name),
});
async function main() {
  await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const db = getDb();
  const input = { scopeType: "application" as const, scopeId: app, rowId: row };
  const snapshot = async () => ({
    application: await db.select().from(schema.applications).where(eq(schema.applications.id, app)),
    rounds: await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.applicationId, app)),
    files: await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.applicationId, app)),
    historical: await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.documentRequestRoundId, historical)),
  });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const rowState = () => db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.id, row));
  async function assignmentRace(operation: "edit" | "archive") {
    const beforeRow = await rowState();
    const beforeEvidence = await snapshot();
    const beforeActive = await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.documentRequestRoundId, active));
    const client = await pool.connect();
    let pending: Promise<{ error: string | null }> | undefined;
    try {
      await client.query("begin");
      await client.query("set local statement_timeout = '20s'");
      const pid = (await client.query("select pg_backend_pid() as pid")).rows[0].pid;
      await client.query("select id from applications where id=$1 for update", [app]);
      await client.query("update applications set owner_user_id=$1, assignee_user_id=$1 where id=$2", [stranger, app]);
      pending = operation === "edit"
        ? actions.updateDocumentRequestRowAction({ ...input, label: "Unauthorized race", requirementLevel: "required" })
        : actions.removeDocumentRequestRowAction(input);
      const deadline = Date.now() + 15000;
      let blocked = false;
      while (Date.now() < deadline) {
        const barrier = await client.query("select exists (select 1 from pg_stat_activity where $1=any(pg_blocking_pids(pid))) as blocked", [pid]);
        if (barrier.rows[0].blocked) { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert(blocked, `${operation} must reach the independent Application lock barrier after passing old visibility`);
      await client.query("commit");
      assert((await pending).error, `${operation} must reject the actor after reassignment commits`);
      assert.deepEqual(await rowState(), beforeRow);
      const after = await snapshot();
      assert.deepEqual(after.rounds, beforeEvidence.rounds);
      assert.deepEqual(after.files, beforeEvidence.files);
      assert.deepEqual(after.historical, beforeEvidence.historical);
      assert.deepEqual(await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.documentRequestRoundId, active)), beforeActive);
      assert.equal(after.application[0].ownerUserId, stranger);
      assert.equal(after.application[0].assigneeUserId, stranger);
    } finally {
      await client.query("rollback");
      await pending?.catch(() => {});
      client.release();
      await db.update(schema.applications).set({ ownerUserId: actor, assigneeUserId: actor }).where(eq(schema.applications.id, app));
    }
  }
  async function editAndArchiveProbe(label: string) {
    const probe = randomUUID();
    await db.insert(schema.documentRequestRows).values({ id: probe, organizationId: org, applicationId: app,
      scopeType: "application", scopeId: app, source: "agent_added", requestKey: probe, label, requirementLevel: "requested" });
    const before = await snapshot();
    const target = { ...input, rowId: probe };
    assert.equal((await actions.updateDocumentRequestRowAction({ ...target, label, requirementLevel: "required" })).error, null, label);
    assert.equal((await actions.removeDocumentRequestRowAction(target)).error, null, label);
    assert.equal((await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.id, probe)))[0].status, "removed");
    assert.deepEqual(await snapshot(), before, `${label}: parent and evidence must remain unchanged`);
  }
  try {
    await db.insert(schema.organizations).values({ id: org, name: "879 synthetic", slug: `qa-879-${org}` });
    await db.insert(schema.users).values([actor, stranger].map(id => ({ id, clerkUserId: `qa-879-${id}`, email: `${id}@example.test` })));
    await db.insert(schema.organizationMemberships).values([actor, stranger].map(userId => ({ organizationId: org, userId, role: "standard" as const, status: "active" as const })));
    await db.insert(schema.applications).values({ id: app, organizationId: org, createdByUserId: actor, ownerUserId: actor, assigneeUserId: actor,
      productType: "payment_processing", processorTarget: "fiserv", status: "submitted", draftData: { documentRequestOwnershipVersion: 1 } });
    await db.insert(schema.documentRequestRows).values([
      { id: row, requestKey: "qa_additional", label: "Synthetic request", source: "agent_added" as const },
      { id: initial, requestKey: "qa_initial", label: "Synthetic Initial", source: "package_default" as const },
    ].map(r => ({ ...r, organizationId: org, applicationId: app, scopeType: "application" as const, scopeId: app, requirementLevel: "requested" as const })));
    await db.insert(schema.publicDocumentUploadLinks).values({ id: link, organizationId: org, applicationId: app, createdByUserId: actor, requestScopeType: "application", requestScopeId: app, tokenHash: hash });
    await db.insert(schema.documentRequestRounds).values([
      { id: historical, status: "submitted" as const, submittedAt: new Date() }, { id: active, status: "active" as const, submittedAt: null },
    ].map(r => ({ ...r, organizationId: org, applicationId: app, publicDocumentUploadLinkId: link, activatedAt: new Date() })));
    await db.insert(schema.documentRequestRoundItems).values([historical, active].map(roundId => ({ organizationId: org, documentRequestRoundId: roundId, documentRequestRowId: row })));
    // Derive cases from the actual enum, not another implementation allowlist.
    for (const status of schema.applicationStatus.enumValues) {
      await db.update(schema.applications).set({ status }).where(eq(schema.applications.id, app));
      await editAndArchiveProbe(`Lifecycle ${status}`);
    }
    await db.update(schema.applications).set({ status: "submitted" }).where(eq(schema.applications.id, app));
    for (const permission of ["owner", "assignee", "admin"] as const) {
      await db.update(schema.applications).set({
        ownerUserId: permission === "owner" ? actor : stranger,
        assigneeUserId: permission === "assignee" ? actor : stranger,
      }).where(eq(schema.applications.id, app));
      currentRole = permission === "admin" ? "admin" : "standard";
      await db.update(schema.organizationMemberships).set({ role: currentRole }).where(eq(schema.organizationMemberships.userId, actor));
      await editAndArchiveProbe(`Authorized ${permission}`);
    }
    currentRole = "standard";
    await db.update(schema.organizationMemberships).set({ role: currentRole }).where(eq(schema.organizationMemberships.userId, actor));
    await db.update(schema.applications).set({ ownerUserId: actor, assigneeUserId: actor }).where(eq(schema.applications.id, app));
    await assignmentRace("edit");
    await assignmentRace("archive");
    console.log("PASS all Application statuses, owner-only/assignee-only/admin Edit+Archive, and independently blocked reassignment races for both actions.");
    const stale = await resolveDocumentPublicUploadLinkByToken({ token });
    assert.equal(stale.state, "active");
    assert("serverAccess" in stale);
    const before = await snapshot();
    assert.equal((await actions.updateDocumentRequestRowAction({ ...input, label: "Synthetic request", requirementLevel: "required" })).error, null);
    assert.equal(await markDocumentPublicUploadLinkSubmitted({ access: stale.serverAccess, tokenHash: hash }), null, "stale optional page cannot complete a newly required unfulfilled request");
    assert.deepEqual(await snapshot(), before, "edit does not touch submitted Application or round history");
    assert((await actions.updateDocumentRequestRowAction({ ...input, rowId: initial, label: "Initial changed", requirementLevel: "required" })).error);
    assert((await actions.removeDocumentRequestRowAction({ ...input, rowId: initial })).error);
    currentActor = stranger;
    assert((await actions.updateDocumentRequestRowAction({ ...input, label: "Denied", requirementLevel: "requested" })).error);
    assert((await actions.removeDocumentRequestRowAction(input)).error);
    currentActor = actor;
    await db.insert(schema.publicSubmissionDocuments).values({ id: file, organizationId: org, applicationId: app, documentRequestRowId: row,
      documentRequestRoundId: historical, requirementKey: "qa_additional", documentType: "Synthetic request", safeDisplayFilename: "synthetic.pdf",
      mimeType: "application/pdf", sizeBytes: 123, storageKey: "synthetic/879/no-blob", uploadedAt: new Date() });
    const withReceipt = await snapshot();
    const visible = await getDocumentWorkspaceForAppContext({ appContext: context(), applicationId: app });
    assert(visible?.requestedItems.find(r => r.id === row)?.canEdit);
    assert.equal((await actions.removeDocumentRequestRowAction(input)).error, null);
    assert.deepEqual(await snapshot(), withReceipt, "archive preserves submitted Application, all rounds, submitted memberships and receipt bytes");
    const [membership] = await db.select().from(schema.documentRequestRoundItems).where(eq(schema.documentRequestRoundItems.documentRequestRoundId, active));
    assert.equal(membership.status, "removed");
    const archived = await getDocumentWorkspaceForAppContext({ appContext: context(), applicationId: app });
    const archivedRow = archived?.requestedItems.find(r => r.id === row);
    assert.equal(archivedRow?.status, "archived");
    assert.equal(archivedRow?.files.length, 1);
    assert(!archivedRow?.canEdit && !archivedRow?.canRemove && !archivedRow?.canUpload && !archivedRow?.canIncludeInRequest);
    assert.equal(archived?.requiredCount, 0);
    assert.equal(archived?.merchantRequest.currentRequestCount, 0);
    assert(archived?.activityEvents.some(e => e.id === `upload-${file}`));
    assert(archived?.activityEvents.some(e => e.id === `request-round-${historical}-submitted`));
    assert.equal((await getApplicationDocumentDownloadFile({ appContext: context(), applicationId: app, fileId: file }))?.id, file);
    const publicAfter = await resolveDocumentPublicUploadLinkByToken({ token });
    assert("serverAccess" in publicAfter && publicAfter.serverAccess.documentRows.length === 0);
    assert((await actions.updateDocumentRequestRowAction({ ...input, label: "Archived changed", requirementLevel: "requested" })).error);
    console.log("PASS Additional submitted action edit/archive, Initial and actor denials, stale completion, active-only membership, preserved parent/round/receipts, archived read-only view/count/activity/download authorization. Blob retrieval is independent browser QA.");
  } finally {
    await pool.end();
    await db.delete(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.organizationId, org));
    await db.delete(schema.applications).where(eq(schema.applications.id, app));
    await db.delete(schema.organizationMemberships).where(eq(schema.organizationMemberships.organizationId, org));
    await db.delete(schema.organizations).where(eq(schema.organizations.id, org));
    for (const id of [actor, stranger]) await db.delete(schema.users).where(eq(schema.users.id, id));
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : "QA failed"); process.exitCode = 1; });
