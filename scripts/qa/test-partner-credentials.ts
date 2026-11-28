import * as naming from "@/modules/partner-access/credential-name";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ClerkAPIResponseError, isClerkAPIResponseError } from "@clerk/backend/errors";
import { ModuleKind, transpileModule } from "typescript";
import { CALLER_CLAIM, ATTEMPT_CLAIM } from "@/modules/partner-access/credential-contract";
import { partnerMachineFromAuth } from "@/modules/partner-access/machine-identity";
import { sanitizeSentryEvent } from "@/modules/observability/sentry-privacy";
import { PartnerAccessDenied, validCallerId, hasProductionApproval } from "@/modules/partner-access/authority";
import { getSafeClerkRedirectUrl } from "@/lib/auth-redirects";

const caller = "11111111-1111-4111-8111-111111111111";
const actor = "22222222-2222-4222-8222-222222222222";
const ids = Array.from({ length: 24 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, "0")}`);
const subject = "org_fixture";
assert.equal(getSafeClerkRedirectUrl({ redirect_url: `/partner-access/${caller}` }), `/partner-access/${caller}`);
assert.equal(getSafeClerkRedirectUrl({ redirect_url: "https://attacker.example/partner-access/" }), null);
const target = { callerId: caller, clerkOrganizationId: subject, environment: "sandbox", clerkIssuer: "https://fixture.clerk.accounts.dev",
  organizationName: "Fixture", callerEnabled: true, bindingEnabled: true, capabilities: ["applications:read"], productionApprovedAt: null };
const claims = { [CALLER_CLAIM]: caller, [ATTEMPT_CLAIM]: ids[0] };
const verified = { isAuthenticated: true, tokenType: "api_key", id: "ak_fixture", subject, scopes: ["applications:read"], claims };
assert.ok(partnerMachineFromAuth(verified, "applications:read"));
for (const invalid of [
  { ...verified, isAuthenticated: false }, { ...verified, tokenType: "session_token" },
  { ...verified, subject: "user_fixture" }, { ...verified, scopes: [] }, { ...verified, claims: null },
  { ...verified, claims: { [CALLER_CLAIM]: caller } }, { ...verified, claims: { ...claims, [CALLER_CLAIM]: "foreign" } },
]) assert.equal(partnerMachineFromAuth(invalid, "applications:read"), null);

for (const path of [`/partner-access/${caller}`, `/api/partner-access/${caller}/credentials`, "/api/partner-access/capability-check"]) {
  const result = sanitizeSentryEvent({ type: undefined, message: "SENSITIVE_KEY", request: { url: `https://fixture.example${path}`,
    headers: { authorization: "SENSITIVE_KEY" }, data: "SENSITIVE_KEY" }, extra: { secret: "SENSITIVE_KEY" },
    exception: { values: [{ value: "SENSITIVE_KEY" }] }, breadcrumbs: [{ message: "SENSITIVE_KEY" }] }, path);
  assert.equal(JSON.stringify(result).includes("SENSITIVE_KEY"), false);
}

// Execute the actual orchestration with provider/transaction seams. This proves
// control flow and response projection, not SQL locks, live Clerk or browser QA.
type Row = { name: string | null; id: string; caller_id: string; actor_user_id: string | null; actor_principal_id: string | null; clerk_actor_id: string; environment: string;
  clerk_issuer: string; subject: string; scopes: string[]; predecessor_key_id: string | null;
  provider_key_id: string | null; state: string; created_at: Date | string; delivered_at: Date | null };
type Key = { id: string; subject: string; claims: Record<string, unknown>; scopes: string[]; secret?: string; revoked: boolean; expired: boolean };
let rows = new Map<string, Row>();
const keys = new Map<string, Key>();
let creates = 0; let revokes = 0;
let nextCreateError: unknown = null; let nextRecheckError: unknown = null; let postCreateError: unknown = null;
let lostProviderResponse = false; let failActivationCommit = false;
let failIssueGate = 0;
let afterReservation: (() => Promise<void>) | null = null;
let denyIssue = false; let denyManage = false;
let principalId: string | undefined;
let providerCreatedBy: string | null | undefined;
const provider = { apiKeys: {
  create: async (input: { subject: string; scopes: string[]; claims: Record<string, unknown>; createdBy?: string }) => {
    if (nextCreateError) { const error = nextCreateError; nextCreateError = null; throw error; }
    assert.ok(Array.isArray(input.scopes), "Provider scopes must be a decoded array");
    providerCreatedBy = input.createdBy;
    creates++; const key = { id: `ak_${creates}`, ...input, secret: "SENSITIVE_KEY", revoked: false, expired: false };
    keys.set(key.id, key);
    if (postCreateError) { const error = postCreateError; postCreateError = null; throw error; }
    if (lostProviderResponse) { lostProviderResponse = false; throw new Error("SENSITIVE_KEY"); }
    return key;
  },
  get: async (id: string) => { const key = keys.get(id); assert.ok(key); return key; },
  list: async () => ({ data: [...keys.values()], totalCount: keys.size }),
  revoke: async ({ apiKeyId }: { apiKeyId: string }) => { revokes++; const key = keys.get(apiKeyId)!; key.revoked = true; return key; },
  getSecret: () => { throw new Error("Recovery must never retrieve a secret"); },
} };
const db = { query: async (sql: string, values: unknown[]) => {
  const [first, second, third] = values;
  if (sql.startsWith("select pg_advisory")) return { rows: [] };
  if (sql.startsWith("insert")) {
    const columns = sql.match(/\(([^)]+)\)\s*values/)?.[1].split(",").map(name => name.trim());
    assert.ok(columns); assert.equal(columns.length, values.length);
    const inserted = Object.fromEntries(columns.map((column, index) => [column, values[index]]));
    assert.equal(inserted.clerk_actor_id, "user_fixture");
    assert.ok(Array.isArray(inserted.scopes));
    const row = { ...inserted, state: "reserved", provider_key_id: null, created_at: new Date(), delivered_at: null } as Row;
    rows.set(row.id, row); return { rows: [] };
  }
  if (sql.startsWith("update")) {
    const row = rows.get(first as string)!;
    if (sql.includes("set name = $2")) row.name = second as string | null;
    else if (sql.includes("state = 'pending'")) row.state = "pending";
    else if (sql.includes("state = 'abandoned'")) {
      if (["reserved", "pending"].includes(row.state) && !row.provider_key_id) row.state = "abandoned";
    }
    else if (sql.includes("state = 'issued'")) { row.provider_key_id = second as string; row.state = "issued"; }
    else if (sql.includes("state = 'delivered'")) { row.state = "delivered"; row.delivered_at = new Date(); }
    else if (sql.includes("state = 'revoking'")) { row.provider_key_id = second as string; row.state = "revoking"; assert.equal(third, principalId ? null : actor);
      assert.equal(values[3], principalId ?? null); }
    else if (sql.includes("state = 'revoked'")) row.state = "revoked";
    else assert.fail(`Unexpected update: ${sql}`);
    return { rows: [] };
  }
  if (sql.includes("where id = $1 or")) return { rows: [...rows.values()].filter(row => row.id === first ||
    row.caller_id === second && ["reserved", "pending", "issued", "revoking"].includes(row.state)).slice(0, 1) };
  if (sql.includes("where id = $1 and caller_id = $2")) return { rows: [...rows.values()].filter(row => row.id === first && row.caller_id === second) };
  if (sql.includes("provider_key_id = $2 and state = 'delivered'")) return { rows: [...rows.values()].filter(row =>
    row.caller_id === first && row.provider_key_id === second && row.state === "delivered") };
  if (sql.startsWith("select exists")) return { rows: [{ unresolved: [...rows.values()].some(row => row.caller_id === first && ["reserved", "pending", "issued", "revoking"].includes(row.state)) }] };
  if (sql.includes("order by (state")) return { rows: [...rows.values()].filter(row => row.caller_id === first) };
  assert.fail(`Unexpected query: ${sql}`);
} };
const withManager = async (id: string, purpose: string, run: (db: unknown, manager: unknown, recheck: () => Promise<void>) => Promise<unknown>) => {
  if (purpose === "issue" && failIssueGate > 0 && --failIssueGate === 0) throw new PartnerAccessDenied();
  if (id !== caller || purpose === "issue" && denyIssue || purpose === "manage" && denyManage) throw new PartnerAccessDenied();
  const before = structuredClone(rows);
  try {
    const result = await run(db, { target, userId: principalId ? null : actor, principalId, clerkUserId: "user_fixture" }, async () => { if (nextRecheckError) { const error = nextRecheckError; nextRecheckError = null; throw error; } });
    if (failActivationCommit && [...rows.values()].some(row => row.state === "issued" && before.get(row.id)?.state === "pending")) {
      failActivationCommit = false; throw new Error("Lost commit");
    }
    if (afterReservation && [...rows.values()].some(row => row.state === "reserved" && !before.has(row.id))) {
      const intervene = afterReservation; afterReservation = null; await intervene();
    }
    return result;
  } catch (error) { rows = before; throw error; }
};
const seams: Record<string, unknown> = {
  "./credential-name": naming,
  "server-only": {}, "@clerk/backend/errors": { isClerkAPIResponseError }, "@clerk/nextjs/server": { clerkClient: async () => provider },
  "./authority": { PartnerAccessDenied, validCallerId, hasProductionApproval, partnerTransaction: async (run: (db: unknown) => Promise<unknown>) => run(db) },
  "./credential-manager": { withCredentialManager: withManager },
  "./credential-contract": { CALLER_CLAIM, ATTEMPT_CLAIM },
};
type Service = typeof import("@/modules/partner-access/credentials");
const module_ = { exports: {} as Service };
runInNewContext(transpileModule(readFileSync("modules/partner-access/credentials.ts", "utf8"),
  { compilerOptions: { module: ModuleKind.CommonJS } }).outputText,
{ exports: module_.exports, require: (name: string) => { if (name.endsWith("credential-timing")) return {recordCredentialPhase() {}, collectCredentialPhases() {}, credentialPhase: (_phase: string, run: () => Promise<unknown>) => run(), withCredentialTiming: (run: () => Promise<Response>) => run()}; assert.ok(name in seams, name); return seams[name]; } });
const service = module_.exports;
const invoke = (run: () => ReturnType<Service["issueCredential"]>) => service.safeCredentialOperation(run);

async function main() {
  const initial = await invoke(() => service.issueCredential(caller, ids[0], null, undefined, "  Local development  "));
  assert.equal(initial.status, "issued"); assert.equal(creates, 1);
  assert.equal((await invoke(() => service.issueCredential(caller, ids[0], null))).status, "review");
  assert.equal(creates, 1);
  assert.equal((await service.acknowledgeCredential(caller, ids[0])).status, "complete");
  // Native ESM shares the Neon parser registry with Drizzle, as the deployed
  // source runtime does. Mixed CJS/ESM imports can mask this initialization effect.
  // Constructing the synthetic client below makes no database/network request.
  const timestamps = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import { neon, types } from '@neondatabase/serverless';
    import { drizzle } from 'drizzle-orm/neon-http';
    const wire = '2026-10-29 12:34:56.789+00';
    const before = types.getTypeParser(1184)(wire);
    assert.ok(before instanceof Date);
    drizzle(neon('postgresql://fixture:fixture@fixture.invalid/fixture'));
    const after = types.getTypeParser(1184)(wire);
    assert.equal(typeof after, 'string');
    process.stdout.write(JSON.stringify({ before: before.toISOString(), after }));
  `], { encoding: "utf8" })) as { before: string; after: string };
  for (const createdAt of [new Date(timestamps.before), timestamps.after]) {
    rows.get(ids[0])!.created_at = createdAt;
    const overview = await service.credentialOverview(caller);
    assert.equal(overview.credentials[0].createdAt, "2026-10-29T12:34:56.789Z");
    assert.equal(overview.credentials[0].status, "Active");
    assert.equal(JSON.stringify(overview).includes("SENSITIVE_KEY"), false);
  }
  assert.equal(JSON.stringify(await service.credentialOverview(caller)).includes("SENSITIVE_KEY"), false);
  assert.equal((await service.revokeCredential(caller, ids[0], true)).status, "complete"); assert.equal(revokes, 0, "Check must not revoke acknowledged delivery");
  assert.equal(rows.get(ids[0])!.name, "Local development");
  const beforeRename = structuredClone(rows.get(ids[0])!);
  const effects = [creates, revokes];
  denyIssue = true; // Approval withdrawal only disables issuance.
  assert.equal((await service.renameCredential(caller, ids[0], "  CI 🚀  ")).status, "renamed");
  assert.equal(rows.get(ids[0])!.name, "CI 🚀");
  assert.deepEqual({...rows.get(ids[0])!, name: beforeRename.name}, beforeRename);
  assert.deepEqual([creates, revokes], effects);
  denyIssue = false;
  for (const invalid of ["line\nbreak", "tab\tname", "hidden\u0000", "\u2028", "🚀".repeat(101)]) {
    assert.equal((await invoke(() => service.renameCredential(caller, ids[0], invalid))).status, "invalid-name");
    assert.equal(rows.get(ids[0])!.name, "CI 🚀");
    assert.equal((await invoke(() => service.issueCredential(caller, ids[2], null, undefined, invalid))).status, "invalid-name");
    assert.deepEqual([creates, revokes], effects, "Invalid name never reaches provider");
  }
  const keyId = rows.get(ids[0])!.provider_key_id;
  rows.get(ids[0])!.provider_key_id = null;
  assert.equal((await invoke(() => service.renameCredential(caller, ids[0], "Pending"))).status, "denied");
  rows.get(ids[0])!.provider_key_id = keyId;
  rows.get(ids[0])!.environment = "production";
  assert.equal((await invoke(() => service.renameCredential(caller, ids[0], "Other environment"))).status, "denied");
  rows.get(ids[0])!.environment = "sandbox";
  assert.equal(naming.credentialName(" " + "🚀".repeat(100) + " "), "🚀".repeat(100));
  const replacement = await service.issueCredential(caller, ids[1], "ak_1");
  assert.equal(replacement.status, "issued"); assert.equal(keys.get("ak_1")?.revoked, false);
  assert.equal(rows.get(ids[1])!.name, "CI 🚀", "Replacement snapshots canonical name");
  await service.renameCredential(caller, ids[0], " ");
  assert.equal(rows.get(ids[0])!.name, null);
  assert.equal(rows.get(ids[1])!.name, "CI 🚀", "Names are independent after reservation");
  await service.acknowledgeCredential(caller, ids[1]);
  denyIssue = true;
  assert.equal((await invoke(() => service.issueCredential(caller, ids[2], null))).status, "denied");
  await service.revokeCredential(caller, ids[0]); assert.equal(keys.get("ak_1")?.revoked, true);
  await service.renameCredential(caller, ids[0], "Revoked history");
  assert.equal(rows.get(ids[0])!.name, "Revoked history");
  keys.get("ak_2")!.expired = true;
  await service.renameCredential(caller, ids[1], "Expired history");
  keys.get("ak_2")!.expired = false;
  denyManage = true;
  assert.equal((await invoke(() => service.renameCredential(caller, ids[1], "Forbidden"))).status, "denied");
  assert.equal((await invoke(() => service.revokeCredential(caller, ids[1]))).status, "denied");
  denyManage = false; denyIssue = false;
  assert.equal((await invoke(() => service.revokeCredential("44444444-4444-4444-8444-444444444444", ids[1]))).status, "denied");
  for (const failure of ["provider", "commit"]) {
    const id = failure === "provider" ? ids[2] : ids[3];
    if (failure === "provider") lostProviderResponse = true; else failActivationCommit = true;
    assert.equal((await invoke(() => service.issueCredential(caller, id, null))).status, "review");
    assert.equal(rows.get(id)?.state, "pending");
    const count: number = creates;
    await invoke(() => service.issueCredential(caller, id, null)); assert.equal(creates, count);
    await service.revokeCredential(caller, id, true);
    assert.equal(rows.get(id)?.state, "revoked");
    assert.equal(keys.get(`ak_${count}`)?.revoked, true);
  }
  // Authorization may change before dispatch or before the provider invocation.
  // Proven never-dispatched attempts retain a terminal receipt and do not lock
  // out a restored manager. No provider call is retried for the same attempt.
  for (const gate of [2, 3]) {
    const id = ids[gate + 4]; const before: number = creates;
    failIssueGate = gate;
    assert.equal((await invoke(() => service.issueCredential(caller, id, null))).status, "denied");
    assert.equal(creates, before); assert.equal(rows.get(id)?.state, "abandoned");
    assert.equal((await service.revokeCredential(caller, id, true)).status, "complete");
    assert.equal((await service.credentialOverview(caller)).canIssue, true);
    assert.equal((await service.issueCredential(caller, id, null)).status, "review");
  }
  const raceId = ids[8]; const beforeRace = creates;
  afterReservation = async () => { assert.equal((await service.revokeCredential(caller, raceId, true)).status, "complete"); };
  assert.equal((await service.issueCredential(caller, raceId, null)).status, "review");
  assert.equal(rows.get(raceId)?.state, "abandoned"); assert.equal(creates, beforeRace);
  assert.equal((await service.issueCredential(caller, ids[9], null)).status, "issued");
  await service.acknowledgeCredential(caller, ids[9]);
  assert.equal((await service.credentialOverview(caller)).canIssue, true);
  const providerError = (status: number) => new ClerkAPIResponseError("Synthetic rejection", {
    status, data: [{ code: "bad_request", message: "Synthetic rejection" }],
  });
  for (const [index, status] of [400, 401, 403, 404, 422, 429].entries()) {
    const id = ids[10 + index]; const before: number = creates;
    nextCreateError = providerError(status);
    assert.equal((await invoke(() => service.issueCredential(caller, id, null))).status, "review");
    assert.equal(rows.get(id)?.state, "abandoned"); assert.equal(creates, before);
    assert.equal((await service.revokeCredential(caller, id, true)).status, "complete");
    assert.equal((await service.credentialOverview(caller)).canIssue, true);
  }
  // The same typed400 from a later auth check cannot cancel an actual create.
  // A typed500 response may hide success, so it also requires scoped revocation.
  for (const [index, failure] of ["recheck", "provider500"].entries()) {
    const id = ids[16 + index];
    if (failure === "recheck") nextRecheckError = providerError(400); else postCreateError = providerError(500);
    assert.equal((await invoke(() => service.issueCredential(caller, id, null))).status, "review");
    assert.equal(rows.get(id)?.state, "pending");
    assert.equal((await service.credentialOverview(caller)).canIssue, false);
    assert.equal((await service.revokeCredential(caller, id, true)).status, "complete");
    assert.equal(rows.get(id)?.state, "revoked");
  }
  // Reuse the real lifecycle with the new foreign actor shape: no Sandbox human
  // is supplied to Clerk, while durable evidence identifies the Production actor.
  principalId = "55555555-5555-4555-8555-555555555555";
  const owned = ids[20];
  assert.equal((await service.issueCredential(caller, owned, null)).status, "issued");
  assert.equal(providerCreatedBy, undefined);
  assert.equal(rows.get(owned)?.actor_user_id, null);
  assert.equal(rows.get(owned)?.actor_principal_id, principalId);
  const expectedPrincipal = principalId;
  principalId = "66666666-6666-4666-8666-666666666666";
  assert.equal((await service.acknowledgeCredential(caller, owned)).status, "review");
  principalId = expectedPrincipal;
  denyIssue = true;
  assert.equal((await invoke(() => service.acknowledgeCredential(caller, owned))).status, "denied");
  assert.equal((await service.revokeCredential(caller, owned, true)).status, "complete");
  assert.equal(rows.get(owned)?.state, "revoked");
  denyIssue = false;
  assert.equal((await service.acknowledgeCredential(caller, owned)).status, "review");
  principalId = undefined;
  // An empty inventory is not evidence a delayed request can safely be retried.
  const pending = structuredClone(rows.get(ids[3])!);
  Object.assign(pending, { id: ids[4], state: "pending", provider_key_id: null }); rows.set(ids[4], pending);
  assert.equal((await service.revokeCredential(caller, ids[4], true)).status, "review");
  const count = creates;
  assert.equal((await service.issueCredential(caller, ids[5], null)).status, "review"); assert.equal(creates, count);
  const wrongKey = { ...keys.get("ak_2")!, claims: { ...claims, [CALLER_CLAIM]: "another-caller" } };
  assert.equal(service.keyMatchesOperation(wrongKey, rows.get(ids[1])!), false);
  console.log("906 author checks passed: actual orchestration with synthetic provider/transaction seams; live provider and SQL concurrency remain independent QA.");
}
main().catch(error => { console.error("906 synthetic author check failed", error); process.exitCode = 1; });
