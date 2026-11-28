import * as signingAuthority from "@/modules/applications/signing-write-authority";
import * as acceptedAuthority from "@/modules/applications/fiserv-accepted-execution-authority";
import * as documentOwnership from "@/modules/applications/document-ownership";
import assert from "node:assert/strict";
import { validatePublicSubmissionDocumentFile } from "@/modules/online-forms/document-storage";
import { documentImageFixtures } from "./document-image-fixtures";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as orm from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import ts from "typescript";
import * as schema from "@/db/schema";
import type * as Links from "@/modules/online-forms/document-public-upload-links";
import type * as Upload from "@/modules/online-forms/document-public-upload";
import type * as Tokens from "@/modules/online-forms/session-tokens";
import type { DocumentRequestRoundRowWithFiles } from "@/modules/online-forms/document-request-rounds";
import type { uploadPrivateApplicationDocument } from "@/modules/online-forms/document-storage";

// Execute the complete production resolver and handler. SQL and Blob effects are
// substituted: this proves target selection, write parameters and failure control
// flow, NOT database eligibility/locking, trigger behavior or Blob durability.
function load<T>(path: string, imports: Record<string, unknown>): T {
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, File, Date, Buffer,
    require: (name: string) => {
      if (name === "server-only") return {};
      if (name in imports) return imports[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return exports as T;
}

const id = crypto.randomUUID;
const organizationId = id();
const applicationId = id();
const roundId = id();
const token = "synthetic-document-link";
const link = {
  id: id(), organizationId, applicationId, status: "active", revokedAt: null,
  publicSubmissionSessionId: null, requestScopeType: "application", requestScopeId: applicationId,
};
function row(label: string): DocumentRequestRoundRowWithFiles {
  return {
    id: id(), roundId, roundItemId: id(), scopeType: "application", scopeId: applicationId,
    requestKey: `request-${label}`, label, requirementLevel: "required",
    source: "agent_added", sourcePackageDocumentKey: null, status: "active", displayOrder: 0, files: [],
  };
}
const a = row("A"), b = row("B"), x = row("X");
let rows = [a, b];
let activeRoundId: string = roundId;
let currentToken = token;
let writerOutcome: "insert" | "duplicate" | "reject" | "response-loss" = "insert";
let afterUpload = () => {};
let committed: Record<string, unknown> | null = null;
let cleanupFails = false;
let realImageValidation = false;
const uploads: Parameters<typeof uploadPrivateApplicationDocument>[0][] = [];
const cleanup: unknown[] = [];
const statements: ReturnType<PgDialect["sqlToQuery"]>[] = [];
const attemptId = id();
const receipt = { safeDisplayFilename: "synthetic.pdf", status: "uploaded", uploadedAt: new Date() };
const targetReceipt = (target: typeof a) => ({
  ...receipt, organizationId, applicationId,
  documentRequestRowId: target.id, documentRequestRoundId: target.roundId,
  documentRequestRoundItemId: target.roundItemId,
});
function query(result: unknown[]) {
  const q = {
    from: () => q, where: () => q, innerJoin: () => q, leftJoin: () => q, limit: () => q,
    then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
  };
  return q;
}
const database = {
  async batch(queries: Promise<unknown>[]) { return Promise.all(queries); },
  select(fields: Record<string, unknown>) {
    if ("applicationDraftData" in fields) return query([{
      applicationDraftData: {}, applicationArchivedAt: null,
      merchantLegalName: "Synthetic", createdByUserName: "Synthetic",
    }]);
    if ("tokenExpiresAt" in fields) return query([link]);
    return query([{ id: applicationId }]);
  },
  async execute(statement: orm.SQL) {
    const query = new PgDialect().sqlToQuery(statement);
    if (query.sql.includes("as token")) return { rows: [{ token: "synthetic-authority" }] };
    if (query.sql.includes("for update") && !query.sql.includes("with ")) return { rows: [{ id: applicationId }] };
    statements.push(query);
    if (writerOutcome === "response-loss") throw new Error("Synthetic lost SQL acknowledgment");
    return { rows: writerOutcome === "reject" ? [] : [{ document: writerOutcome === "duplicate" ? null : receipt }] };
  },
};
const tokens = load<typeof Tokens>("modules/online-forms/session-tokens.ts", { "node:crypto": crypto });
const links = load<typeof Links>("modules/online-forms/document-public-upload-links.ts", {
  "@/modules/applications/document-ownership": documentOwnership,
  "drizzle-orm": orm, "@/db/client": { getDb: () => database }, "@/db/schema": schema,
  "@/lib/datetime": { formatOperationalTimestamp: () => "" },
  "@/modules/online-forms/document-request-rounds": {
    getCurrentActiveDocumentRequestRound: async () => ({ id: activeRoundId, status: "active", expiresAt: null }),
    getLatestSubmittedDocumentRequestRound: async () => null,
    // Eligibility/filtering belongs to this real reader's separate SQL proof.
    listDocumentRequestRoundRowsWithFiles: async () => rows,
  },
  "@/modules/online-forms/public-paths": {},
  "@/modules/online-forms/session-tokens": tokens,
  "@/modules/online-forms/public-contact": { getPublicFormContact: () => null },
});
const upload = load<typeof Upload>("modules/online-forms/document-public-upload.ts", {
  "@/modules/applications/signing-write-authority": signingAuthority,
  "@/modules/applications/fiserv-accepted-execution-authority": acceptedAuthority,
  "drizzle-orm": orm, "@/db/client": { getDb: () => database }, "@/db/schema": schema,
  "next/server": { NextResponse: { json: (body: unknown, options: { status: number }) => Response.json(body, options) } },
  "./document-upload-attempts": { getCommittedUploadDocument: async () => committed },
  "@/lib/email/document-request-completed": {},
  "@/modules/online-forms/document-public-upload-links": links,
  "@/modules/online-forms/session-tokens": tokens,
  "@/modules/online-forms/document-storage": {
    PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER: "vercel_blob",
    validatePublicSubmissionDocumentFile: async (file: File) => realImageValidation ? validatePublicSubmissionDocumentFile(file) : ({ ok: true, file: {
      ...receipt, mimeType: "application/pdf", sizeBytes: 10, checksumSha256: "synthetic-checksum",
    } }),
    uploadPrivateApplicationDocument: async (input: Parameters<typeof uploadPrivateApplicationDocument>[0]) => {
      uploads.push(input);
      afterUpload();
      return { storageKey: "synthetic-private-key", storageVersion: "v1", attemptId };
    },
    deletePrivatePublicSubmissionDocument: async (input: unknown) => {
      cleanup.push(input);
      if (cleanupFails) throw new Error("Synthetic cleanup failure");
    },
  },
});
async function selection(target = a) {
  const resolved = await links.resolveDocumentPublicUploadLinkByToken({ token: currentToken });
  assert.ok("serverAccess" in resolved);
  const key = resolved.public.documents.find((d) => d.label === target.label)!.viewKey;
  assert.match(key, /^[a-f0-9]{64}$/);
  for (const value of [target.id, target.roundId, target.roundItemId, token, tokens.hashDocumentPublicUploadToken(currentToken)]) {
    assert.ok(!key.includes(value), "Public key must not expose internal identity or token/hash");
  }
  return key;
}
const requestId = id();
async function post(key: string, file = new File(["synthetic"], "synthetic.pdf", { type: "application/pdf" })) {
  const body = new FormData();
  body.set("documentKey", key);
  body.set("uploadId", requestId);
  body.set("file", file);
  return upload.handleDocumentPublicUploadRequest({
    request: new Request("https://example.test/forms/documents/synthetic/documents", { method: "POST", body }),
    token: currentToken,
  });
}
function reset() {
  rows = [a, b]; activeRoundId = roundId; currentToken = token;
  uploads.length = cleanup.length = statements.length = 0;
  writerOutcome = "insert"; afterUpload = () => {}; committed = null; cleanupFails = false;
}
async function main() {
  realImageValidation = true;
  for (const fixture of await documentImageFixtures()) {
    reset();
    const response = await post(await selection(), new File([fixture.bytes], fixture.name, { type: fixture.mime }));
    assert.equal(response.status, fixture.valid ? 201 : 400, fixture.name);
    assert.equal(uploads.length, fixture.valid ? 1 : 0);
    assert.equal(statements.length, fixture.valid ? 1 : 0);
    if (fixture.valid) {
      assert.ok(uploads[0].file.body.equals(fixture.bytes));
      assert.equal(uploads[0].file.checksumSha256, crypto.createHash("sha256").update(fixture.bytes).digest("hex"));
    }
  }
  realImageValidation = false;

  for (const [name, changed, expected] of [
    ["unchanged", [a, b], a], ["reordered", [b, a], a],
    ["removed selected", [b], null], ["inserted/reincluded before selected", [x, a, b], a],
    ["ineligible selected omitted by reader", [b, x], null],
    ["same row in later round", [{ ...a, roundId: id(), roundItemId: id() }], null],
    ["later round replacement", [{ ...b, roundId: id(), roundItemId: id() }], null],
  ] as const) {
    reset();
    const key = await selection();
    rows = [...changed]; activeRoundId = rows[0].roundId;
    const response = await post(key);
    assert.equal(response.status, expected ? 201 : 400, name);
    if (expected) {
      assert.equal(await selection(), key, "Key must survive order and unrelated membership changes");
      assert.equal(uploads[0].uploadContext.documentRequestRowId, a.id);
      assert.equal(uploads[0].uploadContext.requestId, requestId);
      assert.ok(uploads[0].uploadContext.actorKey.includes(a.roundId));
      assert.ok(uploads[0].uploadContext.actorKey.includes(a.roundItemId));
      assert.equal(statements.length, 1);
      for (const value of [a.id, a.roundId, a.roundItemId, organizationId, applicationId]) {
        assert.ok(statements[0].params.includes(value), "Final writer must receive the exact tuple and owner");
      }
      for (const value of [b.id, b.roundItemId, x.id, x.roundItemId]) assert.ok(!statements[0].params.includes(value));
    } else {
      assert.equal(uploads.length, 0); assert.equal(statements.length, 0);
    }
    assert.equal(cleanup.length, 0);
    console.log(`PASS targeting: ${name}`);
  }
  reset();
  const key = await selection();
  for (const invalid of ["document-1", "document-2", a.id, a.roundItemId, "malformed", "0".repeat(64)]) {
    assert.equal((await post(invalid)).status, 400);
  }
  currentToken = "different-link-token";
  assert.notEqual(await selection(), key);
  assert.equal((await post(key)).status, 400, "Another link's key must not resolve");
  assert.equal(uploads.length, 0);

  reset();
  afterUpload = () => { rows = [b]; writerOutcome = "reject"; };
  assert.equal((await post(await selection())).status, 409);
  assert.equal(statements.length, 1);
  assert.ok(statements[0].params.includes(a.id));
  assert.ok(!statements[0].params.includes(b.id), "In-flight removal cannot substitute B");
  assert.deepEqual(JSON.parse(JSON.stringify(cleanup[0])), { attemptId, owner: {
    organizationId, applicationId, actorKey: uploads[0].uploadContext.actorKey,
  } });

  reset();
  writerOutcome = "duplicate"; committed = targetReceipt(a);
  assert.equal((await post(await selection())).status, 201);
  assert.equal(cleanup.length, 0, "Committed duplicate returns existing receipt");
  committed = targetReceipt({ ...a, roundItemId: id() });
  assert.equal((await post(await selection())).status, 409, "A different membership's receipt is not success");

  reset();
  writerOutcome = "reject"; committed = targetReceipt(a);
  assert.equal((await post(await selection())).status, 409, "Committed lookup cannot bypass rejected eligibility");

  reset();
  committed = targetReceipt(a); writerOutcome = "response-loss"; cleanupFails = true;
  assert.equal((await post(await selection())).status, 500);
  assert.equal(cleanup.length, 1, "Response loss uses only owned attempt cleanup");
  assert.deepEqual(JSON.parse(JSON.stringify(cleanup[0])), { attemptId, owner: {
    organizationId, applicationId, actorKey: uploads[0].uploadContext.actorKey,
  } });
  writerOutcome = "duplicate";
  assert.equal((await post(await selection())).status, 201, "Same-membership retry can recover committed receipt");
  assert.equal(uploads[0].uploadContext.actorKey, uploads[1].uploadContext.actorKey);
  console.log("PASS legacy/foreign keys, in-flight rejection, exact committed receipt, response-loss/cleanup control flow.");
  console.log("SQL locks/triggers, actual Blob survival and browser behavior remain independent Profile 3 proof.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
