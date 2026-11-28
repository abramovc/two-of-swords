import { verifyDocumentBlobTarget } from "./document-upload-blob-target";
import { getFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { list } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";

// Shared exact non-Production database, Blob assignment and migration gates.
function vercelRead(path: string): Record<string, unknown> {
  const result = spawnSync("vercel", ["api", path], { encoding: "utf8" });
  if (result.status !== 0)
    throw new Error("Read-only Vercel mapping verification failed.");
  return JSON.parse(result.stdout);
}

export async function verifyDocumentUploadIntegrationTarget() {
  assert.equal(
    process.env.DOCUMENT_UPLOAD_SAFETY_ALLOW,
    "1",
    "Explicit Development test opt-in required",
  );
  const expected = getFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL }).target;
  const identity = await getDb()
    .execute(sql`select current_database() as database,
    current_setting('neon.project_id', true) as project, current_setting('neon.branch_id', true) as branch`);
  assert.deepEqual(identity.rows[0], {
    database: expected.databaseName,
    project: expected.projectId,
    branch: expected.branchId,
  });
  const { storeId } = verifyDocumentBlobTarget(process.env, getBlobReadWriteToken(), vercelRead);
  await list({ token: getBlobReadWriteToken(), limit: 1 }); // Verify the current credential actually works; do not print object metadata.
  const hash = createHash("sha256")
    .update(readFileSync("db/migrations/0044_document_upload_attempts.sql"))
    .digest("hex");
  const history = await getDb().execute(
    sql`select count(*)::int as count from drizzle.__drizzle_migrations where hash = ${hash}`,
  );
  assert.equal(
    history.rows[0]?.count,
    1,
    "Thread B must first apply/prove the exact migration artifact",
  );
  const triggers = await getDb()
    .execute(sql`select count(*)::int as count from pg_trigger where not tgisinternal
    and tgrelid in ('public.public_submission_documents'::regclass, 'public.document_upload_attempts'::regclass)
    and tgname in ('commit_document_upload_attempt', 'record_document_upload_commit', 'protect_document_upload_attempt') and tgenabled = 'O'`);
  assert.equal(triggers.rows[0]?.count, 3);
  return { database: identity.rows[0], blobStore: storeId, migrationHash: hash };
}
