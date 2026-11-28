import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ModuleKind, transpileModule } from "typescript";
import { getPartnerRuntime } from "@/modules/partner-access/runtime";
import { hasProductionApproval, withPartnerCallerCapability } from "@/modules/partner-access/authority";
import { assertInternalAppContext, getApplicationAccessVisibilityWhere } from "@/lib/visibility";
import type { CurrentAppContext } from "@/lib/app-context";

async function main() {
  const key = `pk_test_${Buffer.from("fixture.clerk.accounts.dev$").toString("base64")}`;
  assert.equal(getPartnerRuntime({}), null);
  assert.equal(getPartnerRuntime({ PARTNER_ACCESS_ENVIRONMENT: "preview", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key }), null);
  assert.equal(getPartnerRuntime({ PARTNER_ACCESS_ENVIRONMENT: "production" }), null);
  assert.deepEqual(getPartnerRuntime({ PARTNER_ACCESS_ENVIRONMENT: "sandbox", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key }),
    { environment: "sandbox", issuer: "https://fixture.clerk.accounts.dev" });
  assert.equal(hasProductionApproval({ environment: "sandbox", productionApprovedAt: null }), true);
  assert.equal(hasProductionApproval({ environment: "production", productionApprovedAt: null }), false);
  assert.equal(hasProductionApproval({ environment: "production", productionApprovedAt: new Date() }), true);
  for (const kind of ["partner_read", "platform_inspection"]) {
    // Even an accidental cast/copied membership must not turn a read context
    // into the internal predicate used by mutation and adjacent read boundaries.
    const forged = { kind, membership: { role: "admin" }, user: { id: "actor" }, organization: { id: "target" } } as unknown as CurrentAppContext;
    assert.throws(() => assertInternalAppContext(forged), /Internal workspace/);
    assert.throws(() => getApplicationAccessVisibilityWhere(forged), /Internal workspace/);
  }
  // Execute the real boundary for optional blank configuration without a live DB.
  const boundarySource = transpileModule(readFileSync("modules/partner-access/internal-boundary.ts", "utf8"),
    { compilerOptions: { module: ModuleKind.CommonJS } }).outputText;
  for (const scenario of [
    { environment: undefined, allowed: true, reads: 0 },
    { environment: "", allowed: true, reads: 0 },
    { environment: "  ", allowed: true, reads: 0 },
    { environment: "preview", allowed: false, reads: 0 },
    { environment: "sandbox", invalidKey: true, allowed: false, reads: 0 },
    { environment: "sandbox", allowed: true, reads: 1 },
    { environment: "sandbox", knownPartner: true, allowed: false, reads: 1 },
    { environment: "sandbox", orgId: "org_active", allowed: false, reads: 0 },
    { environment: "", orgId: "org_active", allowed: false, reads: 0 },
  ]) {
    const env = { PARTNER_ACCESS_ENVIRONMENT: scenario.environment,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: scenario.invalidKey ? "invalid" : key };
    let reads = 0;
    const boundary = { exports: {} as { permitsInternalIdentity(userId: string, orgId?: string): Promise<boolean> } };
    runInNewContext(boundarySource, { exports: boundary.exports, process: { env }, require: (name: string) => {
      if (name === "server-only") return {};
      if (name === "./runtime") return { getPartnerRuntime: () => getPartnerRuntime(env) };
      if (name === "drizzle-orm") return { sql: () => ({}) };
      if (name === "@/db/client") return { getDb: () => ({ execute: async () => {
        reads++; return { rows: scenario.knownPartner ? [{ id: "existing-admission" }] : [] };
      } }) };
      throw new Error(`Unexpected boundary dependency: ${name}`);
    } });
    assert.equal(await boundary.exports.permitsInternalIdentity("synthetic-user", scenario.orgId), scenario.allowed);
    assert.equal(reads, scenario.reads);
  }
  delete process.env.PARTNER_ACCESS_ENVIRONMENT;
  let ran = false;
  await assert.rejects(withPartnerCallerCapability({ tokenType: "api_key", issuer: "https://wrong", subject: "org_wrong", callerId: "not-an-id" },
    "applications:read", async () => { ran = true; }), /Partner access unavailable/);
  assert.equal(ran, false);
  // Execute the actual invitation action with request/provider seams replaced.
  // This catches a writer call bypassing the boundary; real-session admission
  // and isolation remain independent Development/Preview proof.
  const actionSource = transpileModule(readFileSync("app/(workspace)/invite-user/actions.ts", "utf8"),
    { compilerOptions: { module: ModuleKind.CommonJS } }).outputText;
  for (const scenario of ["anonymous", "partner", "foreign_org", "identity_mismatch", "provider_error", "internal", "sandbox_internal"]) {
    const session = { userId: scenario === "anonymous" ? null : "actor", orgId: scenario === "foreign_org" ? "org_foreign" : null };
    let calls = 0;
    const boundaryCalls: unknown[] = [];
    class Denied extends Error {}
    const seams: Record<string, unknown> = {
      "@/lib/sandbox-workspace": { isSandboxWorkspace: () => scenario === "sandbox_internal" },
      "@clerk/nextjs/server": {
        auth: async () => session,
        currentUser: async () => ({ id: scenario === "identity_mismatch" ? "other" : "actor" }),
      },
      "@/modules/partner-access/internal-boundary": { permitsInternalIdentity: async (userId: string, orgId: string | null) => {
        boundaryCalls.push([userId, orgId]);
        if (scenario === "provider_error") throw new Error("unavailable");
        return scenario !== "partner" && !orgId;
      } },
      "@/lib/invite-user": { InviteAuthorizationError: Denied, inviteUserForIdentity: async () => { calls++; return { status: "success" }; } },
    };
    const action = { exports: {} as { inviteUser(input: unknown): Promise<unknown> } };
    runInNewContext(actionSource, { exports: action.exports, require: (name: string) => {
      assert.ok(name in seams, `Unexpected action dependency: ${name}`);
      return seams[name];
    } });
    const invoke = () => action.exports.inviteUser({ actor: "forged", role: "admin", organizationId: "forged" });
    if (scenario === "internal") await invoke();
    else await assert.rejects(invoke);
    assert.equal(calls, scenario === "internal" ? 1 : 0, scenario);
    assert.deepEqual(boundaryCalls, ["anonymous", "sandbox_internal"].includes(scenario) ? [] : [[session.userId, session.orgId]], scenario);
  }
  console.log("Partner foundation static boundary tests passed.");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
