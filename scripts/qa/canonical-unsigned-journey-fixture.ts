import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { del, list } from "@vercel/blob";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";

// Only the isolated 742/744 journey organizations. Not a general fixture API.
export type JourneyState = {
  version: 1 | 2;
  kind: "internal" | "online" | "revocation" | "initially-required";
  runId: string;
  organizationId: string;
  userId: string;
  blobKeys: string[];
  applicationIds?: string[];
  signedRows?: Record<string, string[]>;
};
const signedTables = ["application_signing_input_snapshots", "application_signing_input_snapshot_protected_values",
  "application_signing_ceremonies", "application_final_artifact_versions", "application_final_artifact_objects",
  "application_finalization_attempts", "application_completed_copy_credentials"] as const;
const tables = [
  "organizations", "organization_memberships", "applications", "application_packet_setups",
  "application_pricing", "application_recipients", "online_application_forms",
  "individual_packet_completion_links", "public_submission_sessions", "public_submission_continuation_links",
  "public_submission_owner_identity_records", "public_submission_bank_accounts",
  "document_request_rows", "document_request_rounds", "document_request_round_items",
  "public_document_upload_links", "document_upload_attempts", "public_submission_documents",
  "operational_email_notifications",
] as const;

function validate(state: JourneyState) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.ok(state.version === 1 || state.version === 2);
  assert.ok((state.version === 1 ? ["internal", "online", "revocation"] : ["internal", "online", "initially-required"]).includes(state.kind));
  assert.match(state.organizationId, uuid);
  assert.match(state.userId, uuid);
  assert.equal(state.runId, `10n${state.version === 1 ? "742" : "744"}-${state.kind}-${state.organizationId}`);
  assert.ok(Array.isArray(state.blobKeys));
  if (state.version === 2) {
    assert.ok(Array.isArray(state.applicationIds));
    assert.ok(state.signedRows && typeof state.signedRows === "object" && !Array.isArray(state.signedRows));
  }
  for (const id of state.applicationIds ?? []) assert.match(id, uuid);
  for (const [table, ids] of Object.entries(state.signedRows ?? {})) {
    assert.ok((signedTables as readonly string[]).includes(table));
    for (const id of ids) assert.match(id, uuid);
  }
  for (const key of state.blobKeys) {
    if (/^document-upload-attempts\/[0-9a-f-]{36}$/.test(key)) continue;
    assert.equal(state.version, 2);
    assert.ok((state.applicationIds ?? []).some(id => signedPrefixes(id).some(prefix => key.startsWith(prefix))), "foreign artifact key");
    assert.match(key, /^applications\/[0-9a-f-]{36}\/fiserv-(?:signing-input-snapshots|final-artifacts)\/[0-9a-f-]{36}\/(?:attempts\/[0-9a-f-]{36}\/)?(?:signable-fiserv-mpa|signed-fiserv-mpa|esignature-certificate)\.pdf$/);
  }
}
function signedPrefixes(applicationId: string) {
  return [`applications/${applicationId}/fiserv-signing-input-snapshots/`, `applications/${applicationId}/fiserv-final-artifacts/`];
}
async function keysUnder(prefix: string, token: string) {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ token, prefix, cursor, limit: 1000 });
    keys.push(...page.blobs.map(blob => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return keys;
}
export async function writeJourneyState(path: string, state: JourneyState, initial = false) {
  validate(state);
  if (initial) await writeFile(path, JSON.stringify(state), { flag: "wx", mode: 0o600 });
  else {
    await writeFile(`${path}.next`, JSON.stringify(state), { mode: 0o600 });
    await rename(`${path}.next`, path);
  }
}
export async function readJourneyState(path: string): Promise<JourneyState> {
  const state = JSON.parse(await readFile(path, "utf8")) as JourneyState;
  validate(state);
  return state;
}
export async function scopedCounts(state: JourneyState) {
  const db = getDb();
  const result: Record<string, number> = {};
  for (const table of [...tables, ...(state.version === 2 ? signedTables : [])]) {
    const column = table === "organizations" ? "id" : "organization_id";
    const rows = await db.execute(sql`select count(*)::int as n from ${sql.identifier(table)}
      where ${sql.identifier(column)} = ${state.organizationId}`);
    result[table] = Number(rows.rows[0].n);
  }
  result.users = (await db.select({ id: schema.users.id }).from(schema.users)
    .where(eq(schema.users.id, state.userId))).length;
  return result;
}
export async function newJourneyState(kind: JourneyState["kind"], explicitPath?: string, signed = false) {
  const organizationId = randomUUID();
  const state: JourneyState = { version: signed ? 2 : 1, kind, organizationId, userId: randomUUID(),
    runId: `10n${signed ? "744" : "742"}-${kind}-${organizationId}`, blobKeys: [],
    ...(signed ? { applicationIds: [], signedRows: {} } : {}) };
  const path = explicitPath ?? join(tmpdir(), `${state.runId}.json`);
  assert.ok(Object.values(await scopedCounts(state)).every(n => n === 0), "owned baseline must be empty");
  // Recovery ownership exists before the first resource mutation. No bearer secrets.
  await writeJourneyState(path, state, true);
  console.log(JSON.stringify({ runId: state.runId, recoveryState: path, baseline: 0 }));
  return { state, path };
}
export async function createJourneyOrganization(state: JourneyState) {
  const db = getDb();
  const [organization] = await db.insert(schema.organizations).values({ id: state.organizationId,
    name: state.runId, slug: state.runId }).returning();
  const [user] = await db.insert(schema.users).values({ id: state.userId,
    name: "742 Synthetic", email: `${state.runId}@example.test` }).returning();
  const [membership] = await db.insert(schema.organizationMemberships).values({
    organizationId: state.organizationId, userId: state.userId, role: "admin", status: "active",
  }).returning();
  return { organization, user, membership };
}
export async function cleanupJourney(path: string) {
  const state = await readJourneyState(path);
  const db = getDb();
  const [organization] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, state.organizationId));
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, state.userId));
  if (organization) assert.equal(organization.slug, state.runId, "refuse foreign organization");
  if (user) assert.equal(user.email, `${state.runId}@example.test`, "refuse foreign user");
  // Product persists an attempt BEFORE PUT. Discover even pending/no-receipt attempts.
  const attempts = await db.select().from(schema.documentUploadAttempts)
    .where(eq(schema.documentUploadAttempts.organizationId, state.organizationId));
  for (const attempt of attempts) {
    assert.equal(attempt.storageKey, `document-upload-attempts/${attempt.id}`);
    if (!state.blobKeys.includes(attempt.storageKey)) state.blobKeys.push(attempt.storageKey);
  }
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  assert.ok(token);
  if (state.version === 2) {
    const applications = await db.select({ id: schema.applications.id }).from(schema.applications)
      .where(eq(schema.applications.organizationId, state.organizationId));
    state.applicationIds = [...new Set([...(state.applicationIds ?? []), ...applications.map(row => row.id)])];
    if (state.applicationIds.length) {
      const existing = await db.select({ organizationId: schema.applications.organizationId }).from(schema.applications)
        .where(inArray(schema.applications.id, state.applicationIds));
      assert.ok(existing.every(row => row.organizationId === state.organizationId), "refuse foreign Application namespace");
    }
    // Persist namespaces before listing: a PUT may have committed without an
    // object-row/returned key, and subsequent DB deletion must not lose scope.
    await writeJourneyState(path, state);
    for (const table of signedTables) {
      const rows = await db.execute(sql`select id from ${sql.identifier(table)} where organization_id = ${state.organizationId}`);
      state.signedRows![table] = [...new Set([...(state.signedRows![table] ?? []), ...rows.rows.map(row => String(row.id))])];
    }
    for (const id of state.applicationIds) for (const prefix of signedPrefixes(id)) {
      for (const key of await keysUnder(prefix, token)) if (!state.blobKeys.includes(key)) state.blobKeys.push(key);
    }
  }
  // Retain discovered keys before deleting any DB ownership, including cleanup interruption.
  await writeJourneyState(path, state);
  for (const key of state.blobKeys) {
    // Exact attempt key, never the shared attempt prefix.
    const found = await list({ token, prefix: key, limit: 2 });
    assert.ok(found.blobs.every(blob => blob.pathname === key), "unexpected prefix neighbor");
    await del(key, { token });
    assert.equal((await list({ token, prefix: key, limit: 2 })).blobs.length, 0);
  }
  if (state.version === 2) {
    for (const id of state.applicationIds!) for (const prefix of signedPrefixes(id)) assert.deepEqual(await keysUnder(prefix, token), []);
    await db.delete(schema.applicationCompletedCopyCredentials).where(eq(schema.applicationCompletedCopyCredentials.organizationId, state.organizationId));
    // Published Online sources guard membership deletion; remove owned sources first.
    await db.delete(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId, state.organizationId));
  }
  await db.delete(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.organizationId, state.organizationId));
  await db.delete(schema.documentUploadAttempts).where(eq(schema.documentUploadAttempts.organizationId, state.organizationId));
  await db.delete(schema.organizations).where(eq(schema.organizations.id, state.organizationId));
  await db.delete(schema.users).where(eq(schema.users.id, state.userId));
  const counts = await scopedCounts(state);
  assert.ok(Object.values(counts).every(n => n === 0), "database cleanup must return every scoped table to zero");
  await unlink(path);
  console.log(JSON.stringify({ runId: state.runId, databaseResidue: counts, blobResidue: 0 }));
}
