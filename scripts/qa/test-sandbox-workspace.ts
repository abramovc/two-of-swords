import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { isSandboxWorkspace, permitsSandboxRequest } from "../../lib/sandbox-workspace";

assert.equal(isSandboxWorkspace({ PARTNER_ACCESS_ENVIRONMENT: "sandbox" }), true);
for (const environment of [undefined, "production", "preview", "Sandbox"]) {
  assert.equal(isSandboxWorkspace({ PARTNER_ACCESS_ENVIRONMENT: environment }), false);
}
const caller = "11111111-1111-4111-8111-111111111111";
for (const path of ["/", "/partner-access", `/partner-access/${caller}/applications`,
  `/partner-access/${caller}/applications/${caller}/details`, "/sign-in", "/sign-in/factor-one",
  `/api/partner-access/${caller}/applications/${caller}/artifacts/${caller}/signed_pdf`]) {
  assert.equal(permitsSandboxRequest(path, "GET", false), true, path);
  assert.equal(permitsSandboxRequest(path, "POST", true), !path.startsWith("/api/"), `${path}: Clerk page-action transport`);
  assert.equal(permitsSandboxRequest(path, "POST", false), false, `${path}: ordinary page mutation`);
}
for (const path of ["/applications", "/applications/new", "/dashboard/applications", "/opportunities",
  "/documents", "/settings/developer", "/invite-user", "/api/global-search", "/api/assistant",
  "/api/developer-settings/credentials", `/api/partner-access/${caller}/credentials`, "/unknown"]) {
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) assert.equal(permitsSandboxRequest(path, method, false), false, path);
}
for (const path of ["/dashboard", "/dashboard/"]) {
  assert.equal(permitsSandboxRequest(path, "GET", false), true);
  assert.equal(permitsSandboxRequest(path, "HEAD", false), true);
  assert.equal(permitsSandboxRequest(path, "POST", false), false);
  assert.equal(permitsSandboxRequest(path, "POST", true), false);
}
for (const path of ["/api/internal/developer-credentials", "/api/internal/partner-sandbox-readiness", "/api/internal/developer-eligibility",
  "/api/v1/applications", "/api/opportunities/intake", "/api/webhooks/middesk"]) {
  assert.equal(permitsSandboxRequest(path, "POST", false), true, path);
  assert.equal(permitsSandboxRequest(path, "POST", true), false, `${path}: internal action replay`);
}
for (const path of ["/forms/packet/token", "/forms/packet/token/review", "/forms/documents/token/submit",
  "/forms/packet/token/review/completed-copy/download"]) assert.equal(permitsSandboxRequest(path, "POST", true), true, path);

// Signing preparation calls this separately HMAC-authenticated worker. Only its
// exact POST route may pass the workspace filter; it is not an action transport.
assert.equal(permitsSandboxRequest("/api/fiserv_pdf_writer", "POST", false), true);
for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
  assert.equal(permitsSandboxRequest("/api/fiserv_pdf_writer", method, false), false, method);
}
assert.equal(permitsSandboxRequest("/api/fiserv_pdf_writer", "POST", true), false);
for (const path of ["/api/fiserv_pdf_writer/", "/api/fiserv_pdf_writer/other", "/api/fiserv_pdf_writer_extra"]) {
  assert.equal(permitsSandboxRequest(path, "POST", false), false, path);
}

// Execute the actual entry resolver; only external Clerk/SQL/authority seams are
// substituted here. Independent browser/Development evidence covers real paths.
function load<T>(path: string, seams: Record<string, unknown>): T {
  const exports = {};
  const code = transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, require: (key: string) => { assert.ok(key in seams, key); return seams[key]; } });
  return exports as T;
}
class Denied extends Error {}
async function main() {
  let session: { userId: string | null; orgId: string | null; sessionClaims: { iss: string } } = { userId: "user_partner", orgId: null, sessionClaims: { iss: "https://clerk.test" } };
  let environment = "sandbox", candidates: string[] = [], calls: string[] = [], queryCalls = 0;
  const failures = new Map<string, Error>();
  const resolver = load<typeof import("../../modules/partner-access/workspace")>("modules/partner-access/workspace.ts", {
    "server-only": {}, "@clerk/nextjs/server": { auth: async () => session },
    "./runtime": { getPartnerRuntime: () => ({ environment, issuer: "https://clerk.test" }) },
    "./authority": { PartnerAccessDenied: Denied, partnerTransaction: async (run: (db: unknown) => unknown) => run({ query: async (query: string, values: unknown[]) => {
      queryCalls++;
      assert.deepEqual([...values], [session.userId, "sandbox", "https://clerk.test", session.orgId]);
      for (const clause of ["a.enabled", "b.enabled", "c.enabled", "b.environment = $2", "b.clerk_issuer = $3", "b.clerk_organization_id = $4", "applications:read"]) assert.ok(query.includes(clause));
      return { rows: candidates.map(callerId => ({ callerId })) };
    } }) },
    "./context": { withPartnerInspectionCapability: async (id: string, mode: string, run: () => unknown) => {
      assert.equal(mode, "partner", "Root must never infer operator inspection"); calls.push(id);
      if (failures.has(id)) throw failures.get(id); return run();
    } },
  });
  const resolve = resolver.resolveSandboxWorkspace;
  assert.equal((await resolve()).kind, "unavailable");
  candidates = [caller]; assert.equal((await resolve() as { callerId: string }).callerId, caller);
  candidates = [caller, "foreign"]; assert.equal((await resolve()).kind, "ambiguous");
  failures.set("foreign", new Denied()); assert.equal((await resolve() as { callerId: string }).callerId, caller);
  failures.set(caller, new Denied()); assert.equal((await resolve()).kind, "unavailable", "disabled admission/owner denied at existing capability boundary");
  failures.clear(); failures.set("foreign", new Error("provider unavailable")); assert.equal((await resolve()).kind, "unavailable", "Cannot select partial discovery after provider failure");
  candidates = [caller]; failures.clear(); session = { ...session, orgId: "org_selected" }; assert.equal((await resolve()).kind, "ready");
  const before = queryCalls;
  session = { ...session, userId: null }; assert.equal((await resolve()).kind, "unavailable");
  session = { ...session, userId: "user_partner", sessionClaims: { iss: "https://foreign.test" } }; assert.equal((await resolve()).kind, "unavailable");
  session = { ...session, sessionClaims: { iss: "https://clerk.test" } }; environment = "production"; assert.equal((await resolve()).kind, "unavailable");
  assert.equal(queryCalls, before, "Invalid session/environment never discovers callers");
  environment = "sandbox"; candidates = Array.from({ length: 26 }, (_, n) => String(n)); calls = [];
  assert.equal((await resolve()).kind, "ambiguous"); assert.equal(calls.length, 0);
  // Prove the actual internal context rejects Sandbox *before* auth/activation,
  // independently of the path carrying a Server Action (including allowed pages).
  let activationCalls = 0, authCalls = 0;
  const redirected = new Error("redirect");
  const internal = load<typeof import("../../lib/app-context")>("lib/app-context.ts", {
    "server-only": {}, "@clerk/nextjs/server": { auth: async () => { authCalls++; return {}; } },
    "@sentry/nextjs": {}, "next/navigation": { redirect: (path: string) => { assert.equal(path, "/partner-access"); throw redirected; } },
    "@/lib/first-login": { activateAppContextForClerkUser: async () => { activationCalls++; } },
    "@/modules/partner-access/internal-boundary": {}, "@/lib/sandbox-workspace": { isSandboxWorkspace: () => true },
  });
  await assert.rejects(internal.getCurrentAppContext(), error => error === redirected);
  assert.equal(authCalls, 0); assert.equal(activationCalls, 0);
  console.log("919 route/method contracts and actual root resolver fail-closed cases passed (external identity/SQL seams; no browser/live-DB claim).");
}
void main();
