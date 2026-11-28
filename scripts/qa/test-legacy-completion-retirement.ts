import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isCanonicalPacketCompletion } from "@/modules/online-forms/canonical-completion";
import { getApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import { getEffectiveFiservDraftData } from "@/modules/applications/fiserv-draft";
import { getEffectiveStandardPreApplicationDraftData } from "@/modules/applications/standard-pre-application-draft";

// Actual repository function bodies, with explicitly substituted auth/DB/provider
// I/O. No environment loading, hosted database, browser, Blob or email operations.
function functions(file: string, names: string[], ambient: Record<string, unknown>) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const bodies = names
    .map((name) => {
      const n = source.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === name);
      assert.ok(n, `${file}: ${name}`);
      return n.getText(source).replace(/^export /, "");
    })
    .join("\n");
  return runInNewContext(
    ts.transpileModule(`${bodies}\n({${names.join(",")}})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    { ...ambient, Date, console, FormData },
  ) as Record<string, (...args: unknown[]) => Promise<unknown>>;
}
const unavailable = "This link is no longer available. Contact the person who sent it for help.";
const forbidden = () => assert.fail("Retired completion reached a side effect or protected reader");
const canonical = {
  id: "session",
  organizationId: "organization",
  applicationId: "application",
  sourceApplicationId: "application",
  applicationDraftData: {
    fiservApplicationFieldContractVersion: 3,
    documentRequestOwnershipVersion: 1,
    business: { legalName: "Canonical current value" },
  },
  setupSnapshot: {
    sourceType: "individual_packet",
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    fiservApplicationFieldContractVersion: 3,
    signatureRequired: false,
    sourceMetadata: { createdFrom: "applications_detail", mode: "individual_packet" },
  },
  autosaveData: {
    fiservApplicationFieldContractVersion: 3,
    business: { legalName: "Poisoned old mirror" },
  },
  status: "in_progress",
  submittedAt: null,
  convertedApplicationId: null,
  applicationArchivedAt: null,
  revokedAt: null,
  tokenExpiresAt: null,
  signatureAcquired: false,
};
function database(row: unknown) {
  const chain = new Proxy(
    { then: (resolve: (rows: unknown[]) => unknown) => resolve(row ? [row] : []) },
    {
      get(target, key) {
        return key === "then" ? target.then : () => chain;
      },
    },
  );
  return {
    select: () => chain,
    update: forbidden,
    insert: forbidden,
    delete: forbidden,
    execute: forbidden,
  };
}
const table = new Proxy({}, { get: (_t, p) => String(p) });
const queryAmbient = {
  applications: table,
  applicationPricing: table,
  individualPacketCompletionLinks: table,
  publicSubmissionSessions: table,
  onlineApplicationForms: table,
  sql: () => "synthetic-sql",
  and: () => true,
  or: () => true,
  eq: () => true,
  gt: () => true,
  ne: () => true,
  isNull: () => true,
  inArray: () => true,
  individualPacketAuthorityPredicate: () => true,
  acquiredApplicationSql: () => false,
  signingWriteAuthoritySql: () => "authority",
  getAcceptedFiservExecutionExistsSql: () => false,
  isPacketCompletionContextKey: (key: string) => key.startsWith("packet/"),
  getPacketCompletionTokenFromContextKey: (key: string) => key.slice(7),
  hashPublicCompletionLinkToken: () => "synthetic-hash",
  hashPublicSessionToken: () => "synthetic-hash",
  getPublicSessionCookieName: () => "cookie",
  cookies: async () => ({ get: () => ({ value: "synthetic-cookie" }) }),
  isCanonicalPacketCompletion,
  getApplicationCurrentAnswers,
  getApplicationSubmissionOccurrence: () => null,
  getFirstPublicContactForUserIds: async () => null,
};
async function main() {
  const variants = [
    { ...canonical, applicationDraftData: {} },
    { ...canonical, applicationDraftData: { fiservApplicationFieldContractVersion: 2 } },
    { ...canonical, applicationDraftData: { fiservApplicationFieldContractVersion: 4 } },
    {
      ...canonical,
      setupSnapshot: { ...canonical.setupSnapshot, fiservApplicationFieldContractVersion: 2 },
    },
    {
      ...canonical,
      setupSnapshot: { ...canonical.setupSnapshot, packetPackage: "pre_application" },
    },
    { ...canonical, setupSnapshot: { ...canonical.setupSnapshot, processorTarget: "other" } },
    { ...canonical, setupSnapshot: { ...canonical.setupSnapshot, signatureRequired: null } },
  ];
  variants.push(
    { ...canonical, applicationDraftData: { ...canonical.applicationDraftData, documentRequestOwnershipVersion: 2 } },
    { ...canonical, setupSnapshot: { ...canonical.setupSnapshot, sourceMetadata: { createdFrom: "unknown", mode: "individual_packet" } } },
  );
  assert.equal(isCanonicalPacketCompletion(canonical), true);
  assert.equal(isCanonicalPacketCompletion({ ...canonical, applicationDraftData: { fiservApplicationFieldContractVersion: 3 } }), true,
    "Existing v3 field contracts retain their independent unmarked document ownership contract");
  for (const fixture of variants) {
    assert.equal(isCanonicalPacketCompletion(fixture), false);
    for (const status of ["draft", "in_progress", "declined", "submitted"]) {
      const api = functions(
        "modules/online-forms/queries.ts",
        [
          "getActiveIndividualPacketCompletionLinkByToken",
          "getActivePublicSubmissionSessionForSlug",
        ],
        {
          ...queryAmbient,
          getDb: () => database({ ...fixture, applicationStatus: status, status: "active" }),
        },
      );
      assert.equal(
        await api.getActiveIndividualPacketCompletionLinkByToken({
          token: "synthetic",
          markOpened: true,
        }),
        null,
        "retirement must precede the opening timestamp",
      );
      assert.equal(
        await api.getActivePublicSubmissionSessionForSlug("packet/synthetic"),
        null,
        "an existing cookie/session and status never restore legacy authority",
      );
    }
  }
  const read = functions(
    "modules/online-forms/queries.ts",
    ["getActivePublicSubmissionSessionForSlug"],
    {
      ...queryAmbient,
      getDb: () => database(canonical),
    },
  );
  const current = (await read.getActivePublicSubmissionSessionForSlug(
    "packet/synthetic",
  )) as typeof canonical;
  assert.equal(
    (current.autosaveData.business as { legalName: string }).legalName,
    "Canonical current value",
  );
  const slug = functions(
    "modules/online-forms/queries.ts",
    ["getActivePublicSubmissionSessionForSlug"],
    {
      ...queryAmbient,
      getDb: forbidden,
      cookies: forbidden,
    },
  );
  assert.equal(await slug.getActivePublicSubmissionSessionForSlug("retired-slug"), null);

  const retiredStart = functions("modules/online-forms/actions.ts", ["startPublicSubmissionSessionWithEmail"], {
    getRequiredFormText: (data: FormData, key: string) => data.get(key),
    isValidEmail: () => true,
    isPacketCompletionContextKey: () => true,
    getPacketCompletionTokenFromContextKey: () => "synthetic",
    getActiveIndividualPacketCompletionLinkByToken: async () => null,
    getPublicCompletionPath: () => "/forms/packet/synthetic",
    redirect: forbidden,
    PUBLIC_LINK_UNAVAILABLE_MESSAGE: unavailable,
    getDb: forbidden,
    cookies: forbidden,
    startIndividualPacketSession: forbidden,
    generatePublicSessionToken: forbidden,
    snapshotApplicationDocumentRequestsToSession: forbidden,
  });
  assert.equal((await retiredStart.startPublicSubmissionSessionWithEmail({}, new FormData()) as { error: string }).error, unavailable);

  const names = [
    "capturePublicSubmissionSessionEmail",
    "savePublicSubmissionSessionBusinessInfo",
    "savePublicSubmissionSessionOwnersInfo",
    "savePublicSubmissionSessionProcessingProfile",
    "savePublicSubmissionSessionBankInfo",
    "savePublicSubmissionSessionOwnerIdentityField",
    "submitPublicSubmissionSession",
  ];
  const actions = functions("modules/online-forms/actions.ts", names, {
    getRequiredFormText: (data: FormData, key: string) => data.get(key),
    isValidEmail: () => true,
    isPublicSubmissionOwnerIdentityFieldKey: () => true,
    getActivePublicSubmissionSessionForSlug: async () => null,
    PUBLIC_LINK_UNAVAILABLE_MESSAGE: unavailable,
    getDb: forbidden,
    mutateWritableFullStandardPublicSession: forbidden,
    mutateIndividualPacketSession: forbidden,
    upsertWritableFullStandardPublicSubmissionBankAccount: forbidden,
    upsertWritableFullStandardPublicSubmissionOwnerIdentityField: forbidden,
    acceptCanonicalSubmission: forbidden,
    cookies: forbidden,
  });
  const data = new FormData();
  data.set("slug", "packet/synthetic");
  data.set("email", "synthetic@example.test");
  for (const name of names) {
    const result = (await actions[name](
      ...(name === "savePublicSubmissionSessionOwnerIdentityField"
        ? [{ slug: "packet/synthetic", ownerIndex: 0, fieldKey: "ssn", value: "synthetic" }]
        : [{}, data]),
    )) as { error?: string; formError?: string };
    assert.ok(result.error || result.formError, name);
  }
  const continuation = functions("app/forms/continue/[token]/route.ts", ["GET"], {
    URL,
    NextResponse: { redirect: (url: URL) => url.pathname },
    cookies: forbidden,
    getDb: forbidden,
  });
  assert.equal(
    await continuation.GET({ url: "https://synthetic.invalid/forms/continue/retired" }),
    "/forms/unavailable",
  );
  const upload = functions(
    "modules/online-forms/public-document-upload.ts",
    ["handlePublicSubmissionDocumentUpload"],
    {
      getActivePublicSubmissionSessionForSlug: async () => null,
      getDocumentRequestRowForPublicSubmissionUpload: forbidden,
      uploadPrivatePublicSubmissionDocument: forbidden,
      deletePrivatePublicSubmissionDocument: forbidden,
      persistWritableFullStandardPublicSubmissionDocument: forbidden,
      jsonError: (_error: string, status: number) => ({ status }),
      getDb: forbidden,
    },
  );
  assert.equal(
    (
      (await upload.handlePublicSubmissionDocumentUpload({
        request: {},
        contextKey: "retired-slug",
      })) as { status: number }
    ).status,
    401,
  );

  // Historical projections retain prior contract semantics without runtime writes.
  const historical = {
    draftData: { business: { legalName: "Historical Application" } },
    autosaveData: { business: { dba: "Historical session" } },
  };
  const before = JSON.stringify(historical);
  assert.equal(
    getEffectiveFiservDraftData(historical).business.legalName,
    "Historical Application",
  );
  assert.equal(getEffectiveFiservDraftData(historical).business.dba, "Historical session");
  assert.ok(getEffectiveStandardPreApplicationDraftData(historical));
  assert.equal(JSON.stringify(historical), before);
  console.log(
    "746 retirement admission/action/upload/continuation and canonical/historical projection checks passed (substituted I/O; no hosted operations).",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
