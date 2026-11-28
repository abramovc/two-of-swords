import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Execute the actual client handlers and analytics helper, substituting only
// their browser/writer dependencies. Real Development upload proof is separate.
const source = readFileSync("app/dashboard/documents/[id]/document-workspace-client.tsx", "utf8");
const ast = ts.createSourceFile("workspace.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const handlers: string[] = [];
function visit(node: ts.Node) {
  if (ts.isFunctionDeclaration(node) && ["uploadDocumentFiles", "uploadSupportingFiles"].includes(node.name?.text ?? "")) {
    handlers.push(node.getText(ast));
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(handlers.length, 2);
const transpile = (text: string) => ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const analyticsSource = transpile(readFileSync("modules/workflow/client-analytics.ts", "utf8"));
const handlerSource = transpile(handlers.join("\n") + "\nexports.uploadDocumentFiles = uploadDocumentFiles; exports.uploadSupportingFiles = uploadSupportingFiles;");

async function exercise(kind: "requested" | "supporting", count: number, failAt = 0, captureThrows = false) {
  const events: Array<{ name: string; properties: Record<string, unknown> }> = [];
  const finalized: number[] = [];
  let attempts = 0;
  let refreshes = 0;
  let finish!: () => void;
  const finished = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Upload handler did not finish")), 2_000);
    finish = () => { clearTimeout(timer); resolve(); };
  });
  const analytics = { exports: {} as { captureWorkflowEvent: unknown; getWorkflowRouteTemplate: (path: string) => string } };
  runInNewContext(analyticsSource, {
    exports: analytics.exports, window: {},
    require: () => ({ capture: (name: string, properties: Record<string, unknown>) => {
      if (captureThrows) throw new Error("synthetic analytics failure");
      events.push({ name, properties: JSON.parse(JSON.stringify(properties)) });
    } }),
  });
  assert.equal(analytics.exports.getWorkflowRouteTemplate("/documents/private-id?private=value#fragment"), "/documents/[id]");
  const finalize = async () => {
    attempts++;
    if (attempts === failAt) return { error: "synthetic finalization failure" };
    finalized.push(attempts);
    return { error: null };
  };
  const output: Record<string, (...args: unknown[]) => void> = {};
  runInNewContext(handlerSource, {
    exports: output,
    workspace: { applicationId: "11111111-1111-4111-8111-111111111111", actionAvailability: { canUploadSupportingDocuments: true } },
    supportingDraft: { name: "PRIVATE DOCUMENT NAME" },
    captureWorkflowEvent: analytics.exports.captureWorkflowEvent,
    uploadApplicationDocumentBlob: async () => ({ storageKey: "PRIVATE STORAGE KEY" }),
    finalizeAgentDocumentUploadToRequestRowAction: finalize,
    finalizeSupportingApplicationDocumentsUploadAction: finalize,
    cleanupApplicationDocumentDirectUploadsSafely: async () => {},
    getDocumentUploadValidationError: () => null,
    getDocumentUploadErrorMessage: () => "safe failure",
    setDocumentUploadFeedback: () => {}, clearDocumentUploadFeedback: () => {},
    setSupportingFeedback: () => {}, setLocalFeedback: () => {}, setSupportingDraft: () => {},
    setUploadingDocumentId: (id: unknown) => { if (id === null) finish(); },
    setSupportingUploadPending: (pending: boolean) => { if (!pending) finish(); },
    startDocumentTransition: (run: () => void) => run(),
    router: { refresh: () => { refreshes++; } },
  });
  const files = Array.from({ length: count }, () => ({ name: "PRIVATE FILENAME", size: 42 }));
  if (kind === "requested") output.uploadDocumentFiles({ id: "request", canUpload: true, label: "PRIVATE LABEL" }, files);
  else output.uploadSupportingFiles(files);
  await finished;
  const expectedOccurrences = captureThrows ? 0 : kind === "requested" ? finalized.length : failAt ? 0 : 1;
  assert.equal(events.length, expectedOccurrences);
  for (const event of events) {
    assert.equal(event.name, "workflow_supporting_document_uploaded");
    assert.deepEqual(event.properties, {
      workflow_area: "document_upload", route: "/documents/[id]",
      document_kind: kind, document_count: kind === "requested" ? 1 : count,
      response_status: "success",
    });
    assert.doesNotMatch(JSON.stringify(event), /PRIVATE/);
  }
  assert.equal(finalized.length, failAt ? failAt - 1 : kind === "requested" ? count : 1);
  assert.equal(refreshes, 1, "Analytics failure must not prevent the ordinary refresh");
}

async function main() {
  await exercise("requested", 2);
  await exercise("supporting", 2);
  await exercise("requested", 2, 1);
  await exercise("supporting", 2, 1);
  await exercise("requested", 3, 2);
  await exercise("requested", 2, 0, true);
  await exercise("supporting", 2, 0, true);
  console.log("Documents client-handler analytics checks passed: safe payloads, acknowledgment counts, failure, partial batch, nonblocking capture.");
}
void main();
