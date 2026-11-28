import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import * as naming from "@/modules/partner-access/credential-name";
import { PartnerAccessDenied, hasProductionApproval } from "@/modules/partner-access/authority";
import { ATTEMPT_CLAIM, CALLER_CLAIM } from "@/modules/partner-access/credential-contract";

type Service = typeof import("@/modules/partner-access/credentials");
const caller = "11111111-1111-4111-8111-111111111111";
const target = { callerId: caller, clerkOrganizationId: "org_qa964", environment: "sandbox", clerkIssuer: "https://qa964.invalid",
  organizationName: "QA", callerEnabled: true, bindingEnabled: true, capabilities: ["applications:read"], productionApprovedAt: null };
const fixture = (index: number) => ({ id: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`, name: `Key ${index}`,
  caller_id: caller, subject: target.clerkOrganizationId, environment: target.environment, clerk_issuer: target.clerkIssuer,
  provider_key_id: `ak_qa964_${index}`, state: "delivered", scopes: ["applications:read"], predecessor_key_id: null,
  created_at: "2026-11-13T00:00:00Z" });
type Row = ReturnType<typeof fixture>;
const keyFor = (row: Row) => ({ id: row.provider_key_id, subject: row.subject, claims: { [CALLER_CLAIM]: caller, [ATTEMPT_CLAIM]: row.id },
  scopes: ["applications:read", "must-not-leak"], revoked: false, expired: false, secret: "SENSITIVE_QA_SECRET" });
type Key = ReturnType<typeof keyFor>;
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function harness(input = Array.from({ length: 21 }, (_, i) => fixture(i))) {
  const pending = new Map<string, ReturnType<typeof deferred<Key>>>();
  let active = 0, peak = 0, gets = 0, rechecks = 0, transactionOpen = false, denied = false, finalDenied = false;
  let changed = deferred<void>();
  const signal = () => { changed.resolve(); changed = deferred<void>(); };
  const wait = async (predicate: () => boolean) => { while (!predicate()) await changed.promise; };
  const db = { query: async (sql: string) => ({ rows: sql.includes("select exists") ? [{ unresolved: false }] : input }) };
  const provider = { apiKeys: { get: async (id: string) => {
    assert.ok(transactionOpen); gets++; active++; peak = Math.max(peak, active);
    const gate = deferred<Key>(); pending.set(id, gate); signal();
    try { return await gate.promise; } finally { active--; pending.delete(id); signal(); }
  } } };
  const manager = async (id: string, purpose: string, run: (db: unknown, manager: unknown, recheck: () => Promise<void>) => Promise<unknown>) => {
    if (denied || id !== caller) throw new PartnerAccessDenied();
    assert.equal(purpose, "manage"); transactionOpen = true;
    try { return await run(db, { target }, async () => { assert.equal(active, 0); rechecks++; if (finalDenied) throw new PartnerAccessDenied(); }); }
    finally { assert.equal(active, 0, "All started reads must settle before transaction exit"); transactionOpen = false; signal(); }
  };
  const seams: Record<string, unknown> = { "server-only": {}, "./credential-name": naming,
    "@clerk/nextjs/server": { clerkClient: async () => provider }, "@clerk/backend/errors": {},
    "./authority": { PartnerAccessDenied, hasProductionApproval }, "./credential-manager": { withCredentialManager: manager },
    "./credential-contract": { CALLER_CLAIM, ATTEMPT_CLAIM } };
  const module_ = { exports: {} as Service };
  runInNewContext(transpileModule(readFileSync("modules/partner-access/credentials.ts", "utf8"),
    { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText,
  { exports: module_.exports, require: (name: string) => { if (name.endsWith("credential-timing")) return {recordCredentialPhase() {}, collectCredentialPhases() {}, credentialPhase: (_phase: string, run: () => Promise<unknown>) => run(), withCredentialTiming: (run: () => Promise<Response>) => run()}; assert.ok(name in seams, name); return seams[name]; } });
  return { service: module_.exports, pending, input, wait, deny: () => { denied = true; }, denyFinal: () => { finalDenied = true; },
    counts: () => ({ active, peak, gets, rechecks, transactionOpen }),
    drain: async () => { while (transactionOpen) { if (!pending.size) { await changed.promise; continue; }
      for (const [id, gate] of [...pending].reverse()) gate.resolve(keyFor(input.find(row => row.provider_key_id === id)!));
      await new Promise<void>(resolve => setImmediate(resolve));
    } } };
}
async function main() {
  const h = harness(); const timings = {};
  const result = h.service.credentialOverview(caller, 0, undefined, timings);
  await h.wait(() => h.counts().gets === 4);
  assert.equal(h.counts().active, 4); assert.equal(h.counts().rechecks, 0);
  await h.drain(); const overview = await result;
  assert.equal(h.counts().peak, 4); assert.equal(h.counts().gets, 20); assert.equal(h.counts().rechecks, 1);
  assert.deepEqual(Array.from(overview.credentials, row => row.attemptId), h.input.slice(0, 20).map(row => row.id));
  assert.equal(overview.hasMore, true); assert.equal(overview.canIssue, true);
  assert.equal(JSON.stringify(overview).includes("SENSITIVE_QA_SECRET"), false);
  assert.equal(JSON.stringify(overview).includes("must-not-leak"), false);
  assert.deepEqual(Object.keys(timings).sort(), ["authorizationAndTransactionMs", "providerMs", "queryMs", "recheckMs", "totalMs"]);
  assert.ok(Object.values(timings).every(value => typeof value === "number" && Number.isFinite(value) && value >= 0));
  assert.equal("totalMs" in overview, false);

  for (const [field, value] of [["caller_id", "foreign"], ["subject", "org_foreign"], ["environment", "production"], ["clerk_issuer", "https://foreign.invalid"]]) {
    const rows = [fixture(0), { ...fixture(1), [field]: value }]; const denied = harness(rows);
    await assert.rejects(() => denied.service.credentialOverview(caller), PartnerAccessDenied);
    assert.equal(denied.counts().gets, 0, `No provider dispatch for foreign ${field}`);
  }
  const denied = harness(); denied.deny(); await assert.rejects(() => denied.service.credentialOverview(caller), PartnerAccessDenied);
  assert.equal(denied.counts().gets, 0);

  for (const failure of ["provider", "subject", "caller", "attempt", "key-id", "final-auth"]) {
    const f = harness(Array.from({ length: 4 }, (_, i) => fixture(i))); let settled = false;
    const run = f.service.credentialOverview(caller).finally(() => { settled = true; });
    const rejected = assert.rejects(run); // Attach before releasing a rejection; no unhandled promise.
    await f.wait(() => f.counts().gets === 4);
    const first = f.pending.get(f.input[0].provider_key_id)!;
    const bad = keyFor(f.input[0]);
    if (failure === "provider") first.reject(new Error("SENSITIVE_PROVIDER_ERROR"));
    else {
      if (failure === "subject") bad.subject = "org_foreign";
      if (failure === "caller") bad.claims[CALLER_CLAIM] = "foreign";
      if (failure === "attempt") bad.claims[ATTEMPT_CLAIM] = "foreign";
      if (failure === "key-id") bad.id = "foreign";
      if (failure === "final-auth") f.denyFinal();
      first.resolve(bad);
    }
    await f.wait(() => f.counts().active === 3);
    assert.equal(settled, false); assert.equal(f.counts().transactionOpen, true);
    await f.drain(); await rejected;
    assert.equal(f.counts().transactionOpen, false);
    assert.equal(f.counts().rechecks, failure === "final-auth" ? 1 : 0);
  }
  const empty = harness([]); assert.equal((await empty.service.credentialOverview(caller)).credentials.length, 0);
  assert.equal(empty.counts().gets, 0); assert.equal(empty.counts().rechecks, 1);
  console.log("964 overview proof passed: bounded overlapping reads, stable order/page, no partial response, settled transaction lifetime, ownership/final-auth denial, secret-free timings. Synthetic provider/manager/SQL seams only.");
}
main().catch(() => { console.error("964 overview proof failed; inspect the assertion without provider payloads."); process.exitCode = 1; });
