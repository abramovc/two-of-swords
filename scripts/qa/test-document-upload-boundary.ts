import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { documentUploadActionHarness } from "./document-upload-action-harness";

// Control-flow proof only. Real SQL concurrency and Blob evidence are separate.
async function main() {
  const applicationId = randomUUID();
  const organizationId = randomUUID();
  const userId = randomUUID();
  const rowId = randomUUID();
  const attemptId = randomUUID();
  const owner = {
    applicationId,
    organizationId,
    actorKey: `internal_user:${userId}`,
  };
  let authenticated = false;
  let owned = false;
  let committed = false;
  let reads = 0;
  const deletes: unknown[] = [];
  const actions = documentUploadActionHarness({
    getMutableApplicationDocumentScope: async () =>
      authenticated
        ? {
            scope: {
              organizationId,
              scopeId: applicationId,
              scopeType: "application",
            },
            application: { id: applicationId },
            appContext: { user: { id: userId } },
          }
        : { error: "Denied" },
    getOwnedDocumentUploadAttempt: async (_id: unknown, supplied: unknown) => {
      assert.deepEqual(JSON.parse(JSON.stringify(supplied)), owner);
      return owned
        ? {
            id: attemptId,
            documentRequestRowId: rowId,
            supportingRowId: null,
            storageKey: "server-owned-key",
          }
        : null;
    },
    getCommittedUploadDocument: async () =>
      committed ? { id: attemptId } : null,
    validateDirectUploadedPrivateDocument: async () => {
      reads++;
      throw new Error("Unexpected storage read");
    },
    deletePrivatePublicSubmissionDocument: async (input: unknown) => {
      deletes.push(input);
    },
    removeEmptyAbandonedUploadGroup: async () => {},
  });
  const blob = {
    attemptId,
    pathname: "attacker-supplied-key",
    originalFilename: "other.pdf",
    sizeBytes: 10,
  };
  assert.ok(
    (
      await actions.finalizeAgentDocumentUploadToRequestRowAction({
        applicationId,
        rowId,
        blob,
      })
    ).error,
  );
  assert.equal(
    deletes.length,
    0,
    "Denied finalization must not compensate client paths",
  );
  authenticated = true;
  assert.ok(
    (
      await actions.finalizeAgentDocumentUploadToRequestRowAction({
        applicationId,
        rowId,
        blob,
      })
    ).error,
  );
  owned = true;
  assert.ok(
    (
      await actions.finalizeAgentDocumentUploadToRequestRowAction({
        applicationId,
        rowId,
        blob,
      })
    ).error,
  );
  assert.equal(
    reads,
    0,
    "Ownership and exact identity must precede storage read",
  );
  assert.equal(deletes.length, 0);
  committed = true;
  assert.equal(
    (
      await actions.finalizeAgentDocumentUploadToRequestRowAction({
        applicationId,
        rowId,
        blob: { ...blob, pathname: "server-owned-key" },
      })
    ).error,
    null,
  );
  assert.equal(reads, 0, "Committed retry returns its durable outcome");
  await actions.cleanupApplicationDocumentDirectUploadsAction({
    applicationId,
    blobs: [blob],
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(deletes)),
    [{ attemptId, owner }],
    "Cleanup passes server identity plus authorized owner, never client storage values",
  );
  assert.ok(
    (
      await actions.finalizeSupportingApplicationDocumentsUploadAction({
        applicationId,
        label: "Internal",
        blobs: null as never,
      })
    ).error,
  );
  const clientSource = readFileSync("app/dashboard/documents/[id]/document-workspace-client.tsx", "utf8");
  const clientAst = ts.createSourceFile("client.tsx", clientSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const helper = clientAst.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "uploadApplicationDocumentBlob");
  assert.ok(helper);
  const client = { upload: undefined as unknown as (input: unknown) => Promise<unknown> };
  let failProvider = false;
  const compensated: Array<{ blobs: Array<{ attemptId: string; pathname: string }> }> = [];
  runInNewContext(ts.transpileModule(helper.getText(clientAst) + "\nexports.upload = uploadApplicationDocumentBlob;", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: client,
    getClientUploadId: randomUUID,
    prepareApplicationDocumentDirectUploadAction: async () => ({ attemptId, pathname: "server-owned-key", contentType: "image/heic" }),
    upload: async (key: string, _file: unknown, options: { contentType: string }) => {
      assert.equal(key, "server-owned-key");
      assert.equal(options.contentType, "image/heic", "Extensionless object keys need the server-approved MIME type");
      if (failProvider) throw new Error("Synthetic upload response loss");
      return { pathname: key, etag: "provider-version" };
    },
    cleanupApplicationDocumentDirectUploadsSafely: async (input: typeof compensated[number]) => { compensated.push(input); },
  });
  const uploadInput = { applicationId, kind: "requested", rowId, file: { name: "synthetic.heic", size: 10, type: "" } };
  await client.upload(uploadInput);
  failProvider = true;
  await assert.rejects(client.upload(uploadInput));
  assert.equal(compensated.length, 1);
  assert.equal(compensated[0].blobs[0].attemptId, attemptId);
  assert.equal(compensated[0].blobs[0].pathname, "server-owned-key");
  console.log(
    "Document upload boundary control-flow checks passed (SQL/Blob proof not claimed).",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
