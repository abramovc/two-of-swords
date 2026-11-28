import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { rejectLegacyNewWork } from "../../modules/applications/legacy-new-work";
import { getFullStandardDraftPilotPreflight } from "../../modules/applications/full-standard-draft-pilot";
import { createFullStandardDraftActionCore } from "../../modules/applications/full-standard-draft-action-core";
import type { ReadOnlyCurrentAppContext } from "../../lib/read-only-app-context";
import { getSafeRouteLink } from "../../modules/assistant/route-links";

// Execute the actual scoped function bodies; ambient auth/DB/navigation are
// substituted. This is author control-flow proof, not DB or full-route proof.
function functions(path: string, names: string[], ambient: Record<string, unknown>) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const bodies = names.map(name => {
    const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
    assert.ok(node, name);
    return node.getText(source).replace(/^export /, "");
  }).join("\n");
  return runInNewContext(ts.transpileModule(`${bodies}\n({${names.join(",")}})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { ...ambient, console, Set, Date }) as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

async function main() {
  const forbidden = () => { throw new Error("unexpected auth/DB access"); };
  for (const [path, names] of [
    ["modules/applications/actions.ts", ["createApplicationDraft", "createApplicationPacketDraft", "createStandardPreApplicationPacketLink", "createFiservPacketLink"]],
    ["modules/online-forms/actions.ts", ["createIndividualPacketCompletionLink", "createOnlineApplicationFormDraft", "createOnlineApplicationFormDraftFromApplicationSetup", "createPublishedStandardPreApplicationOnlineFormFromApplicationSetup", "createPublishedFiservOnlineFormFromApplicationSetup"]],
  ] as const) {
    const actions = functions(path, [...names], { rejectLegacyNewWork, getCurrentAppContext: forbidden, getDb: forbidden });
    for (const name of names) await assert.rejects(() => actions[name]({}, new FormData()), /New work starts from/);
  }

  const context = {
    user: { id: "88b27fb6-e859-45b5-8259-5a1a9b85db99", email: "qa@example.test", name: "QA" },
    organization: { id: "a3fbaaa1-9635-4f86-920f-a66d1125cf3c", name: "QA" },
    membership: { id: "membership", role: "standard", status: "active", canRevealSensitiveData: false },
  } satisfies ReadOnlyCurrentAppContext;
  for (const role of ["standard", "admin"] as const) for (const status of ["active", "invited"] as const) {
    const current = { ...context, membership: { ...context.membership, role, status } };
    assert.equal(await getFullStandardDraftPilotPreflight({ currentAppContext: current, environment: {
      NODE_ENV: "production", VERCEL_ENV: "production", FULL_STANDARD_DRAFT_PILOT_ENABLED: "0", FULL_STANDARD_DRAFT_PILOT_USER_IDS: "",
    } }), current);
  }
  assert.equal(await getFullStandardDraftPilotPreflight({ currentAppContext: null }), null);
  const input = { signatureRequired: false, startOperationId: "6a753a19-32b4-4814-aafc-c934175a7381", legalBusinessName: "Canonical name" };
  const denied = await createFullStandardDraftActionCore(input, {
    getPilotPreflight: async () => null, getMutableAppContext: forbidden, createDraft: forbidden,
  });
  assert.equal(denied.applicationId, null);
  for (const changed of [{ ...context, user: { ...context.user, id: "changed" } }, { ...context, organization: { ...context.organization, id: "other-org" } }]) {
    assert.equal((await createFullStandardDraftActionCore(input, {
      getPilotPreflight: async () => context, getMutableAppContext: async () => changed, createDraft: forbidden,
    })).applicationId, null);
  }
  let passedInput;
  const allowed = await createFullStandardDraftActionCore(input, {
    getPilotPreflight: async () => context, getMutableAppContext: async () => context,
    createDraft: async value => { passedInput = value; return { applicationId: "created", error: null }; },
  });
  assert.equal(allowed.applicationId, "created");
  assert.deepEqual(passedInput, { ...input, userId: context.user.id, organizationId: context.organization.id });

  const internal = functions("modules/applications/actions.ts", ["createFullStandardDraftAction"], { createFullStandardDraftActionCore: forbidden });
  assert.equal((await internal.createFullStandardDraftAction({ ...input, signatureRequired: true }) as { applicationId: null }).applicationId, null);

  let canonical = false, existing: null | { status: string } = null, canonicalCalls = 0, packetCalls = 0;
  const nav = (destination: string) => { throw new Error(`navigation:${destination}`); };
  const publicActions = functions("modules/online-forms/actions.ts", ["startPublicSubmissionSessionWithEmail"], {
    withLegacySourceAccess: async (_slug: string, _unavailable: unknown, operation: () => Promise<unknown>) => operation(),
    getRequiredFormText: (data: FormData, name: string) => data.get(name), isValidEmail: () => true,
    isPacketCompletionContextKey: (slug: string) => slug.startsWith("packet/"),
    getPacketCompletionTokenFromContextKey: () => "opaque", getPublicCompletionPath: () => "existing-packet",
    getActiveIndividualPacketCompletionLinkByToken: async () => { packetCalls++; return null; },
    getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{}] }) }) }),
    onlineApplicationForms: {}, eq: () => true,
    isCanonicalOnlineEntry: () => canonical,
    getActivePublicSubmissionSessionForSlug: async () => existing,
    isSubmittedPublicSubmissionSession: () => true,
    redirectToSubmittedPublicForm: () => nav("existing-completion"),
    startCanonicalOnlineApplication: async () => { canonicalCalls++; return { publicPath: "canonical-packet" }; },
    getUrlUtmParams: () => ({}), getOptionalFormText: () => null,
    redirect: nav, PUBLIC_LINK_UNAVAILABLE_MESSAGE: "unavailable",
  });
  const data = new FormData(); data.set("slug", "legacy"); data.set("email", "qa@example.test"); data.set("startOperationId", input.startOperationId);
  const start = () => publicActions.startPublicSubmissionSessionWithEmail({}, data);
  assert.equal((await start() as { error: string }).error, "unavailable");
  existing = { status: "submitted" };
  assert.equal((await start() as { error: string }).error, "unavailable", "legacy cookies no longer restore completion");
  existing = null; canonical = true;
  await assert.rejects(start, /navigation:canonical-packet/);
  assert.equal(canonicalCalls, 1);
  canonical = false; data.set("slug", "packet/opaque");
  assert.equal((await start() as { error: string }).error, "unavailable", "an unavailable packet denies first Start before mutation");
  assert.equal(packetCalls, 1);
  assert.equal(getSafeRouteLink({ kind: "create_online_form" })?.href, "/online-forms");
  assert.equal(getSafeRouteLink({ kind: "new_application" })?.href, "/applications");
  console.log("Canonical entry admission/orchestration checks passed (substituted ambient boundaries).");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
