import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";

// Execute the complete token route with synthetic auth/read/provider boundaries.
// No database or Blob access: this proves authorization before token issuance,
// not provider behavior, persisted cleanup, or an authenticated browser upload.
const applicationId = "synthetic-application";
const sessionId = "historical-session";
const organizationId = "synthetic-organization";
const userId = "synthetic-user";
const rowId = "requested-row";
const pathname = "document-upload-attempts/synthetic-attempt";
type Scope = "application" | "public_submission_session";
type Fixture = {
  name: string;
  version?: unknown;
  session?: boolean;
  kind?: "requested" | "supporting";
  scope?: Scope;
  scopeId?: string;
  active?: boolean;
  deniedApplication?: boolean;
  deniedAttempt?: boolean;
  swappedPath?: boolean;
  expected: number;
};

async function check(fixture: Fixture) {
  const kind = fixture.kind ?? "requested";
  const application = {
    id: applicationId,
    draftData: fixture.version === undefined
      ? {}
      : { documentRequestOwnershipVersion: fixture.version },
    publicSubmission: fixture.session === false ? null : { id: sessionId },
  };
  const before = JSON.stringify(application);
  let tokensIssued = 0;
  let rowReads = 0;
  let attemptReads = 0;
  const modules: Record<string, unknown> = {
    "@vercel/blob/client": {
      handleUpload: async ({ body, onBeforeGenerateToken }: {
        body: { payload: { pathname: string; clientPayload: string } };
        onBeforeGenerateToken: (path: string, payload: string, multipart: boolean) => Promise<{
          allowedContentTypes: string[];
          maximumSizeInBytes: number;
          addRandomSuffix: boolean;
          allowOverwrite: boolean;
        }>;
      }) => {
        const options = await onBeforeGenerateToken(body.payload.pathname, body.payload.clientPayload, false);
        assert.deepEqual(Array.from(options.allowedContentTypes), ["application/pdf"]);
        assert.equal(options.maximumSizeInBytes, 10 * 1024 * 1024);
        assert.equal(options.addRandomSuffix, false);
        assert.equal(options.allowOverwrite, false);
        tokensIssued++;
        return { type: "blob.generate-client-token", clientToken: "synthetic-token" };
      },
    },
    "@/lib/app-context": {
      getCurrentAppContext: async () => ({ organization: { id: organizationId }, user: { id: userId } }),
    },
    "@/lib/visibility": {
      assertActiveApplicationForMutation: async (input: { applicationId: string }) => {
        assert.equal(input.applicationId, applicationId);
        return fixture.deniedApplication ? { ok: false, error: "Denied" } : { ok: true };
      },
    },
    "@/modules/applications/document-ownership": { applicationOwnsDocumentRequests },
    "@/modules/applications/queries": {
      getApplicationForOrganization: async (input: { applicationId: string; appContext: { organization: { id: string } } }) => {
        assert.equal(input.applicationId, applicationId);
        assert.equal(input.appContext.organization.id, organizationId);
        return application;
      },
    },
    "@/modules/online-forms/document-request-rows": {
      getDocumentRequestRowById: async (input: { organizationId: string; rowId: string }) => {
        rowReads++;
        assert.equal(input.organizationId, organizationId);
        assert.equal(input.rowId, rowId);
        const scope = fixture.scope ?? "application";
        return {
          id: rowId,
          status: fixture.active === false ? "removed" : "active",
          scopeType: scope,
          scopeId: fixture.scopeId ?? (scope === "application" ? applicationId : sessionId),
        };
      },
    },
    "@/modules/online-forms/document-upload-attempts": {
      getOwnedDocumentUploadAttempt: async (id: string, owner: unknown) => {
        attemptReads++;
        assert.equal(id, "synthetic-attempt");
        assert.deepEqual(JSON.parse(JSON.stringify(owner)), {
          organizationId, applicationId, actorKey: `internal_user:${userId}`,
        });
        return fixture.deniedAttempt ? null : {
          status: "pending", storageKey: pathname, safeDisplayFilename: "synthetic.pdf",
          sizeBytes: 63_000, mimeType: "application/pdf",
          documentRequestRowId: kind === "requested" ? rowId : null,
          supportingRowId: kind === "supporting" ? "supporting-group" : null,
          documentType: "Internal documents",
        };
      },
    },
    "@/modules/online-forms/document-storage": {
      getBlobReadWriteToken: () => "synthetic-provider-credential",
      getExpectedDocumentMimeTypeForFilename: () => "application/pdf",
      getPublicFormDocumentMaxUploadBytes: () => 10 * 1024 * 1024,
      isAcceptedDocumentMimeType: (value: string) => value === "application/pdf",
      sanitizeDocumentFilename: (value: string) => value,
    },
  };
  const route = {} as typeof import("../../app/(workspace)/applications/[id]/documents/upload/route");
  runInNewContext(ts.transpileModule(readFileSync(
    "app/(workspace)/applications/[id]/documents/upload/route.ts", "utf8",
  ), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports: route, Response,
    require: (name: string) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected route dependency: ${name}`);
      return modules[name];
    },
  });
  const response = await route.POST(new Request("https://example.invalid/applications/synthetic/documents/upload", {
    method: "POST",
    body: JSON.stringify({
      type: "blob.generate-client-token",
      payload: {
        pathname: fixture.swappedPath ? "other-path" : pathname,
        clientPayload: JSON.stringify({
          attemptId: "synthetic-attempt", applicationId, kind, rowId,
          label: "Internal documents", filename: "synthetic.pdf", sizeBytes: 63_000,
          contentType: "application/pdf",
        }),
      },
    }),
  }), { params: Promise.resolve({ id: applicationId }) });
  assert.equal(response.status, fixture.expected, fixture.name);
  assert.equal(tokensIssued, fixture.expected === 200 ? 1 : 0, fixture.name);
  if (fixture.expected === 400) {
    assert.deepEqual(await response.json(), { error: "Upload could not be authorized." });
  }
  const scopeDenied = fixture.deniedApplication || (fixture.version !== undefined && fixture.version !== 1);
  assert.equal(attemptReads, scopeDenied ? 0 : 1, `${fixture.name}: scope authority precedes attempt lookup`);
  const shouldReadRow = !scopeDenied && !fixture.deniedAttempt && !fixture.swappedPath && kind === "requested";
  assert.equal(rowReads, shouldReadRow ? 1 : 0, `${fixture.name}: requested-row authorization boundary`);
  assert.equal(JSON.stringify(application), before, "Ownership and historical lineage remain unchanged");
}

async function main() {
  const fixtures: Fixture[] = [
    { name: "Application ownership wins over historical session", version: 1, expected: 200 },
    { name: "Application ownership without session", version: 1, session: false, expected: 200 },
    { name: "Legacy session-owned requested row", scope: "public_submission_session", expected: 200 },
    { name: "Legacy Application fallback without session", session: false, expected: 200 },
    { name: "Application owner rejects historical session row", version: 1, scope: "public_submission_session", expected: 400 },
    { name: "Legacy session owner rejects Application row", expected: 400 },
    { name: "Wrong Application scope ID", version: 1, scopeId: "other-application", expected: 400 },
    { name: "Wrong legacy session scope ID", scope: "public_submission_session", scopeId: "other-session", expected: 400 },
    { name: "Inactive requested row", version: 1, active: false, expected: 400 },
    { name: "Application access denied", version: 1, deniedApplication: true, expected: 400 },
    { name: "Unowned attempt denied", version: 1, deniedAttempt: true, expected: 400 },
    { name: "Swapped storage path denied", version: 1, swappedPath: true, expected: 400 },
    { name: "Application supporting group with history", version: 1, kind: "supporting", expected: 200 },
    { name: "Legacy Application supporting group with history", kind: "supporting", expected: 200 },
    { name: "Supporting group without history", session: false, kind: "supporting", expected: 200 },
  ];
  for (const version of [0, 2, "1", null]) {
    for (const kind of ["requested", "supporting"] as const) {
      fixtures.push({ name: `Unsupported explicit version ${JSON.stringify(version)} (${kind})`, version, kind, expected: 400 });
    }
  }
  for (const fixture of fixtures) await check(fixture);
  console.log(`${fixtures.length} token-route ownership checks passed (mocked boundaries; no DB/Blob proof).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
