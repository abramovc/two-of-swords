import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { createRequire } from "node:module";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type * as Actions from "@/modules/online-forms/document-request-actions";

// Execute the real action bodies, as in test-workflow-document-analytics.ts.
// Only Next's ambient auth/scope and revalidation are supplied by the fixture.
// This does not certify Clerk, routing, or Application visibility; browser proof
// against the unchanged auth boundary remains mandatory.
export function documentUploadActionHarness(
  dependencies: Record<string, unknown>,
) {
  const { getAcceptedFiservExecutionExistsSql } = createRequire(import.meta.url)(
    "../../modules/applications/fiserv-accepted-execution-authority",
  ) as typeof import("@/modules/applications/fiserv-accepted-execution-authority");
  const source = readFileSync(
    "modules/online-forms/document-request-actions.ts",
    "utf8",
  );
  const ast = ts.createSourceFile(
    "actions.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const names = new Set([
    "uploadOwner",
    "isScopedRow",
    "normalizeLabel",
    "cleanupDirectUploadBlobs",
    "validateDirectUploadBlob",
    "touchApplicationDocumentParent",
    "prepareApplicationDocumentDirectUploadAction",
    "finalizeAgentDocumentUploadToRequestRowAction",
    "finalizeSupportingApplicationDocumentsUploadAction",
    "cleanupApplicationDocumentDirectUploadsAction",
    "getFormText",
    "getFormFile",
    "getFormFiles",
    "uploadInternalFormData",
    "uploadAgentDocumentToRequestRowAction",
    "uploadSupportingApplicationDocumentsAction",
  ]);
  const statements = ast.statements.filter(
    (node) =>
      ts.isFunctionDeclaration(node) && names.has(node.name?.text ?? ""),
  );
  if (statements.length !== names.size)
    throw new Error(
      "Upload action harness does not match current production functions.",
    );
  const output = {};
  runInNewContext(
    ts.transpileModule(statements.map((node) => node.getText(ast)).join("\n"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports: output,
      applicationOwnsDocumentRequests,
      signingWriteAuthoritySql,
      getAcceptedFiservExecutionExistsSql,
      sql,
      File,
      Date,
      Array,
      Error,
      SUPPORTING_DOCUMENT_UPLOAD_SAFE_ERROR:
        "Document could not be saved securely.",
      revalidateDocumentScope: () => {},
      ...dependencies,
    },
  );
  return output as typeof Actions;
}
