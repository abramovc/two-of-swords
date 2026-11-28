/** Synthetic Development only. Run with NODE_OPTIONS=--conditions=react-server. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import * as links from "@/modules/online-forms/document-public-upload-links";
import * as rounds from "@/modules/online-forms/document-request-rounds";
import { hashDocumentPublicUploadToken } from "@/modules/online-forms/session-tokens";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import type * as Actions from "@/modules/documents/actions";

config({ path: ".env.local", quiet: true });
const require = createRequire(import.meta.url);
const org = randomUUID(), actor = randomUUID(), stranger = randomUUID(), app = randomUUID();
let currentActor = actor;
// Execute the complete action module. Only ambient Clerk context and Next cache
// are supplied by the fixture; the writer, scope selection and database are real.
const actions = {} as typeof Actions;
runInNewContext(ts.transpileModule(readFileSync("modules/documents/actions.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
  exports: actions, Date,
  require: (name: string) => name === "@/lib/app-context" ? {
    getCurrentAppContext: async () => ({ user: { id: currentActor }, organization: { id: org }, membership: { role: "standard", status: "active" } }),
  } : name === "next/cache" ? { revalidatePath: () => {} } : require(name),
});

async function main() {
  await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  const db = getDb();
  const snapshot = async () => ({
    links: await db.select().from(schema.publicDocumentUploadLinks).where(eq(schema.publicDocumentUploadLinks.applicationId, app)),
    rounds: await db.select().from(schema.documentRequestRounds).where(eq(schema.documentRequestRounds.applicationId, app)),
    application: await db.select().from(schema.applications).where(eq(schema.applications.id, app)),
  });
  try {
    await db.insert(schema.organizations).values({ id: org, name: "10N-878 synthetic persistence QA", slug: `qa-878-${org}` });
    await db.insert(schema.users).values([actor, stranger].map(id => ({ id, clerkUserId: `qa-878-${id}`, name: "Synthetic QA", email: `${id}@example.test` })));
    await db.insert(schema.organizationMemberships).values([actor, stranger].map(userId => ({ organizationId: org, userId, role: "standard" as const, status: "active" as const })));
    await db.insert(schema.applications).values({ id: app, organizationId: org, createdByUserId: actor, ownerUserId: actor, assigneeUserId: actor, productType: "payment_processing", processorTarget: "fiserv", status: "submitted", draftData: { documentRequestOwnershipVersion: 1, business: { legalName: "Synthetic link QA" } } });
    const input = { applicationId: app };
    const concurrent = await Promise.all(Array.from({ length: 4 }, () => actions.startDocumentRequestLinkAction(input)));
    assert(concurrent.every(result => !result.error && result.publicPath));
    assert.equal(new Set(concurrent.map(result => result.publicPath)).size, 1, "concurrent Create reuses one credential");
    const created = concurrent[0];
    let state = await snapshot();
    assert.equal(state.links.length, 1);
    const original = state.links[0];
    const token = created.publicPath!.slice("/forms/documents/".length);
    assert.equal(original.tokenHash, hashDocumentPublicUploadToken(token));
    assert.equal(original.publicPath, created.publicPath);
    for (let i = 0; i < 3; i++) assert.equal((await actions.getDocumentRequestLinkForCopyAction(input)).publicPath, created.publicPath);
    assert.equal((await actions.startDocumentRequestLinkAction(input)).publicPath, created.publicPath, "lost-response retry");
    assert.deepEqual(await snapshot(), state, "copy/read/retry does not write durable state");
    const round = await rounds.ensureActiveDocumentRequestRound({ link: original, createdByUserId: actor });
    assert(round);
    await db.update(schema.documentRequestRounds).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.documentRequestRounds.id, round.id));
    state = await snapshot();
    assert.equal((await links.resolveDocumentPublicUploadLinkByToken({ token })).state, "expired");
    assert.equal((await actions.getDocumentRequestLinkForCopyAction(input)).publicPath, created.publicPath);
    assert.deepEqual(await snapshot(), state, "copy does not renew expired round");
    await db.update(schema.documentRequestRounds).set({ status: "submitted", submittedAt: new Date() }).where(eq(schema.documentRequestRounds.id, round.id));
    state = await snapshot();
    assert.equal((await links.resolveDocumentPublicUploadLinkByToken({ token })).state, "submitted");
    assert.equal((await actions.getDocumentRequestLinkForCopyAction(input)).publicPath, created.publicPath);
    assert.deepEqual(await snapshot(), state);
    currentActor = stranger;
    assert((await actions.getDocumentRequestLinkForCopyAction(input)).error);
    assert((await actions.revokeDocumentRequestLinkAction({ ...input, linkId: original.id, expectedUpdatedAt: original.updatedAt.toISOString(), expectedPublicPath: original.publicPath })).error);
    assert((await actions.startDocumentRequestLinkAction(input)).error);
    assert.deepEqual(await snapshot(), state, "unassigned actor cannot read or mutate");
    currentActor = actor;
    const revoked = await actions.revokeDocumentRequestLinkAction({ ...input, linkId: original.id, expectedUpdatedAt: original.updatedAt.toISOString(), expectedPublicPath: original.publicPath });
    assert.equal(revoked.error, null);
    assert.equal((await links.resolveDocumentPublicUploadLinkByToken({ token })).state, "invalid");
    assert((await actions.getDocumentRequestLinkForCopyAction(input)).error);
    const replacement = await actions.startDocumentRequestLinkAction(input);
    assert.equal(replacement.error, null);
    assert.equal(replacement.linkId, original.id);
    assert.notEqual(replacement.publicPath, created.publicPath);
    assert.equal((await links.resolveDocumentPublicUploadLinkByToken({ token })).state, "invalid");
    assert((await actions.revokeDocumentRequestLinkAction({ ...input, linkId: original.id, expectedUpdatedAt: original.updatedAt.toISOString(), expectedPublicPath: original.publicPath })).error, "stale revoke cannot revoke replacement");
    assert.deepEqual((await snapshot()).rounds, state.rounds, "replacement preserves submitted rounds");
    assert.deepEqual((await snapshot()).application, state.application, "submitted Application untouched");
    // Simulate an untouched pre-migration hash-only credential, not a backfill.
    await db.update(schema.publicDocumentUploadLinks).set({ publicPath: null }).where(eq(schema.publicDocumentUploadLinks.id, original.id));
    state = await snapshot();
    const replacementToken = replacement.publicPath!.slice("/forms/documents/".length);
    assert.equal((await links.resolveDocumentPublicUploadLinkByToken({ token: replacementToken })).state, "submitted");
    assert((await actions.getDocumentRequestLinkForCopyAction(input)).error);
    assert.equal((await actions.startDocumentRequestLinkAction(input)).publicPath, null);
    assert.deepEqual(await snapshot(), state, "legacy retrieval never rotates/backfills");
    await db.update(schema.applications).set({ archivedAt: new Date() }).where(eq(schema.applications.id, app));
    assert((await actions.getDocumentRequestLinkForCopyAction(input)).error);
    assert((await actions.startDocumentRequestLinkAction(input)).error);
    console.log("PASS: concurrent/retried Create, hash/path, read-only copy, submitted/expired rounds, denied scope, revoke/replacement/stale revoke, legacy, archived; submitted Application and round history preserved.");
  } finally {
    await db.delete(schema.applications).where(eq(schema.applications.id, app));
    await db.delete(schema.organizationMemberships).where(eq(schema.organizationMemberships.organizationId, org));
    await db.delete(schema.organizations).where(eq(schema.organizations.id, org));
    for (const id of [actor, stranger]) await db.delete(schema.users).where(eq(schema.users.id, id));
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : "QA failed"); process.exitCode = 1; });
