import "./software-intelligence-env";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isAdmin } from "@/lib/visibility";
import * as wire from "@/modules/software-intelligence/snapshot";
import { refreshSoftwareIntelligence, type SourceCollectors } from "@/modules/software-intelligence/refresh.server";
import { snapshotEnvironment, snapshotPath, snapshotToken, type SnapshotStorage, type StoredSnapshot } from "@/modules/software-intelligence/snapshot-storage.server";
import type { createSoftwareIntelligenceReadModelLoader } from "@/modules/software-intelligence/read-model.server";
import { fixtureCollectors, snapshotFixture } from "./software-intelligence-snapshot-fixture";

const identity = { environment: "development", organizationId: "synthetic-10n733" } as const;
const anchor = new Date("2026-09-16T12:00:00.000Z");
const at = (ms: number) => new Date(anchor.getTime() + ms);
const fixture = snapshotFixture(identity, anchor);
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const context = { user: { id: "synthetic", email: "synthetic@example.test", name: "Synthetic" },
  organization: { id: identity.organizationId, name: "Synthetic" },
  membership: { id: "synthetic", role: "admin", status: "active", canRevealSensitiveData: false } } as const;

function memoryStorage(initial: StoredSnapshot | null = null) {
  let stored = copy(initial);
  let writes = 0;
  const storage: SnapshotStorage = {
    read: async () => copy(stored),
    write: async (snapshot, etag) => {
      if ((stored?.etag ?? null) !== etag) return "conflict";
      stored = { value: copy(snapshot), etag: `"${++writes}"` };
      return "written";
    },
  };
  return { storage, current: () => copy(stored), writes: () => writes };
}

function loadModule(file: string, imports: Record<string, unknown>, extra = {}) {
  const exports: Record<string, unknown> = {};
  runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, Date, Response, Request, console, process, ...extra,
    require: (name: string) => {
      assert.ok(Object.hasOwn(imports, name), `Unexpected dependency: ${name}`);
      return imports[name];
    } });
  return exports;
}

async function readerProof() {
  let blobReads = 0;
  let providerReads = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { providerReads++; throw new Error("Forbidden network read"); };
  try {
    // Execute the real page reader with a closed import boundary. A direct DB,
    // adapter or refresh dependency fails this harness instead of being mocked away.
    const readerModule = loadModule("modules/software-intelligence/read-model.server.ts", {
      "server-only": {}, "@/lib/read-only-app-context": { getReadOnlyCurrentAppContext: async () => context },
      "@/lib/visibility": { isAdmin }, "./snapshot": wire,
      "./snapshot-storage.server": { snapshotStorage: { read: async () => { throw new Error("Unexpected default storage"); } }, snapshotEnvironment: () => "development" },
    });
    const makeReader = readerModule.createSoftwareIntelligenceReadModelLoader as typeof createSoftwareIntelligenceReadModelLoader;
    const partial = copy(fixture);
    partial.report.experience.availability = "partial";
    const malformedSource = copy(fixture);
    Object.assign(malformedSource.report.experience, { data: {} });
    const failedRefresh = copy(fixture);
    failedRefresh.refresh.experience.succeeded = false;
    const cases: Array<{ value: unknown; elapsed?: number; available: boolean }> = [
      { value: fixture, available: true }, { value: null, available: false },
      { value: partial, available: true }, { value: malformedSource, available: false },
      { value: failedRefresh, available: true },
      { value: "not-json", available: false }, { value: {}, available: false },
      { value: { ...fixture, formatVersion: 2 }, available: false },
      { value: { ...fixture, environment: "production" }, available: false },
      { value: { ...fixture, organizationId: "other" }, available: false },
      { value: fixture, elapsed: wire.HOUR_MS, available: true },
      { value: fixture, elapsed: wire.MAX_EVIDENCE_AGE_MS, available: false },
    ];
    for (const test of cases) {
      const reader = makeReader({ getContext: async () => context, now: () => at(test.elapsed ?? 0),
        storage: { read: async (requested) => {
          blobReads++;
          assert.deepEqual({ ...requested }, identity);
          return test.value === null ? null : { value: test.value, etag: '"1"' };
        } },
      });
      const result = await reader();
      assert.equal(result.experience.data !== null, test.available);
      if (!test.available) assert.equal(result.experience.outcome, "unknown");
      if (test.value === partial) assert.equal(result.experience.availability, "partial");
      if (test.value === failedRefresh) assert.equal(result.experience.refreshFailed, true);
    }
    const before = blobReads;
    for (const denied of [null, { ...context, membership: { ...context.membership, role: "standard" as const } },
      { ...context, membership: { ...context.membership, status: "invited" as const } }]) {
      const reader = makeReader({ getContext: async () => denied,
        storage: { read: async () => { blobReads++; return null; } } });
      await assert.rejects(reader(), { name: "SoftwareIntelligenceAuthorizationError" });
    }
    assert.equal(blobReads, before);
    const failedRead = makeReader({ getContext: async () => context, storage: { read: async () => { throw new Error("secret"); } } });
    assert.equal((await failedRead()).experience.availability, "unavailable");
    assert.equal(providerReads, 0);
  } finally { globalThis.fetch = originalFetch; }
}

function freshnessProof() {
  for (const name of wire.SOURCE_NAMES) {
    for (const [elapsed, freshness, available] of [
      [0, "fresh", true], [wire.HOUR_MS - 1, "fresh", true], [wire.HOUR_MS, "stale", true],
      [wire.MAX_EVIDENCE_AGE_MS - 1, "stale", true], [wire.MAX_EVIDENCE_AGE_MS, "unknown", false],
      [wire.MAX_EVIDENCE_AGE_MS + 1, "unknown", false],
    ] as const) {
      const source = wire.parseSnapshot(fixture, identity, at(elapsed))!.report[name];
      assert.equal(source.freshness, freshness, `${name}: ${elapsed}`);
      assert.equal(source.data !== null, available);
      assert.equal(source.fetchedAt, fixture.report[name].fetchedAt);
      assert.equal(source.asOf, fixture.report[name].asOf);
      if (!available) assert.equal(source.outcome, "unknown");
    }
  }
  const malformed = copy(fixture);
  (malformed.report.experience.data as unknown as { metrics: unknown }).metrics = [{ currentSamples: -1 }];
  const parsed = wire.parseSnapshot(malformed, identity, anchor)!;
  assert.equal(parsed.report.experience.availability, "unavailable");
  assert.equal(parsed.report.journeys.availability, "complete");
  const unknownField = copy(fixture);
  Object.assign(unknownField.report.journeys.data!, { protectedValue: "must not escape" });
  assert.equal(wire.parseSnapshot(unknownField, identity, anchor)!.report.journeys.data, null);
}

async function refreshProof() {
  const memory = memoryStorage();
  const run = (collectors: SourceCollectors, elapsed = 0) => refreshSoftwareIntelligence({ identity, storage: memory.storage,
    collectors, now: () => at(elapsed) });
  assert.equal((await run(fixtureCollectors(fixture))).result, "written");
  assert.equal((await run(fixtureCollectors(fixture))).result, "written");
  assert.equal(memory.writes(), 2);
  // Simulate a new process: only serialized durable bytes enter the next writer.
  const restarted = memoryStorage(JSON.parse(JSON.stringify(memory.current())));
  const fail = async (): Promise<never> => { throw new Error("private failure"); };
  const failures: SourceCollectors = { experience: fail, usageWhere: fail, usageCapabilities: fail, journeys: fail, reliability: fail, productionChanges: fail };
  const failed = await refreshSoftwareIntelligence({ identity, storage: restarted.storage, collectors: failures, now: () => at(wire.HOUR_MS) });
  assert.equal(failed.failedSources, 6);
  const retained = wire.parseSnapshot(restarted.current()!.value, identity, at(wire.HOUR_MS))!;
  for (const name of wire.SOURCE_NAMES) {
    assert.deepEqual(retained.report[name].data, fixture.report[name].data);
    assert.equal(retained.report[name].fetchedAt, fixture.report[name].fetchedAt);
    assert.equal(retained.report[name].freshness, "stale");
    assert.equal(retained.report[name].refreshFailed, true);
  }
  assert.doesNotMatch(JSON.stringify(retained), /private failure/);
  const partial = snapshotFixture(identity, at(wire.HOUR_MS + 100));
  partial.report.journeys.availability = "partial";
  partial.report.journeys.limitations = ["One synthetic family unavailable."];
  await refreshSoftwareIntelligence({ identity, storage: restarted.storage, collectors: fixtureCollectors(partial), now: () => at(wire.HOUR_MS + 100) });
  const recovered = wire.parseSnapshot(restarted.current()!.value, identity, at(wire.HOUR_MS + 100))!;
  assert.equal(recovered.report.journeys.availability, "partial");
  assert.equal(recovered.report.journeys.refreshFailed, false);
  assert.deepEqual(recovered.report.journeys.limitations, partial.report.journeys.limitations);
  const older = snapshotFixture(identity, anchor);
  await refreshSoftwareIntelligence({ identity, storage: restarted.storage, collectors: fixtureCollectors(older), now: () => at(2 * wire.HOUR_MS) });
  assert.equal(wire.parseSnapshot(restarted.current()!.value, identity, at(2 * wire.HOUR_MS))!.report.experience.fetchedAt, partial.report.experience.fetchedAt);
  await refreshSoftwareIntelligence({ identity, storage: restarted.storage, collectors: failures, now: () => at(26 * wire.HOUR_MS) });
  const expired = wire.parseSnapshot(restarted.current()!.value, identity, at(26 * wire.HOUR_MS))!;
  assert.equal(expired.report.journeys.data, null);
  assert.equal(expired.report.journeys.outcome, "unknown");
  for (const wrong of [{ ...fixture, formatVersion: 2 }, { ...fixture, environment: "production" }, { ...fixture, organizationId: "other" }]) {
    let calls = 0;
    await assert.rejects(refreshSoftwareIntelligence({ identity, storage: memoryStorage({ value: wrong, etag: '"wrong"' }).storage,
      collectors: { ...fixtureCollectors(fixture), experience: async () => { calls++; return fixture.report.experience; } } }));
    assert.equal(calls, 0);
  }
  const corrupt = memoryStorage({ value: null, etag: '"corrupt"' });
  await refreshSoftwareIntelligence({ identity, storage: corrupt.storage, collectors: fixtureCollectors(fixture), now: () => anchor });
  assert.ok(wire.parseSnapshot(corrupt.current()!.value, identity, anchor));
  const lost = memoryStorage();
  await assert.rejects(refreshSoftwareIntelligence({ identity, collectors: fixtureCollectors(fixture), now: () => anchor,
    storage: { ...lost.storage, write: async (...args) => { await lost.storage.write(...args); throw new Error("response lost"); } } }));
  assert.equal(lost.writes(), 1);
  assert.ok(wire.parseSnapshot(lost.current()!.value, identity, anchor));
}

function barrier() {
  let release!: () => void;
  return { promise: new Promise<void>((resolve) => { release = resolve; }), release: () => release() };
}

async function overlapProof() {
  for (const initiallyPresent of [false, true]) for (const winner of [0, 1]) {
    const memory = memoryStorage(initiallyPresent ? { value: fixture, etag: '"base"' } : null);
    const gates = [barrier(), barrier()];
    const entered = [barrier(), barrier()];
    const snapshots = [snapshotFixture(identity, at(100)), snapshotFixture(identity, at(200))];
    const runs = snapshots.map((snapshot, i) => refreshSoftwareIntelligence({ identity, storage: memory.storage,
      now: () => at(1000), collectors: { ...fixtureCollectors(snapshot), experience: async () => {
        entered[i].release(); await gates[i].promise; return snapshot.report.experience;
      } } }));
    await Promise.all(entered.map((item) => item.promise));
    gates[winner].release();
    assert.equal((await runs[winner]).result, "written");
    const winningBytes = JSON.stringify(memory.current());
    gates[1 - winner].release();
    assert.equal((await runs[1 - winner]).result, "conflict");
    assert.equal(JSON.stringify(memory.current()), winningBytes);
    assert.equal(memory.writes(), 1);
  }
}

async function authAndEnvironmentProof() {
  let refreshes = 0;
  const env: Record<string, string | undefined> = {};
  const route = loadModule("app/api/cron/software-intelligence/route.ts", {
    "@/modules/software-intelligence/refresh.server": { refreshCurrentSoftwareIntelligence: async () => { refreshes++; return { result: "written", failedSources: 0 }; } },
  }, { process: { env } }).GET as (r: Request) => Promise<Response>;
  for (const secret of [undefined, "", "   ", "expected"]) {
    env.CRON_SECRET = secret;
    assert.equal((await route(new Request("https://example.test/api/cron/software-intelligence", { headers: { authorization: "Bearer undefined" } }))).status, 401);
  }
  assert.equal(refreshes, 0);
  const allowed = await route(new Request("https://example.test/api/cron/software-intelligence", { headers: { authorization: "Bearer expected" } }));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("cache-control"), "no-store");
  assert.equal(refreshes, 1);
  const saved = { token: process.env.BLOB_READ_WRITE_TOKEN, environment: process.env.VERCEL_ENV, vercel: process.env.VERCEL };
  try {
    const paths = new Set<string>();
    for (const environment of ["production", "preview", "development"] as const) {
      process.env.VERCEL_ENV = environment;
      assert.equal(snapshotEnvironment(), environment);
      paths.add(snapshotPath({ ...identity, environment }));
      process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_exampledevelopment_synthetic";
      if (environment === "production") assert.throws(() => snapshotToken({ ...identity, environment }));
      else assert.ok(snapshotToken({ ...identity, environment }));
    }
    assert.equal(paths.size, 3);
    assert.notEqual(snapshotPath(identity), snapshotPath({ ...identity, organizationId: "other" }));
    assert.throws(() => snapshotPath({ ...identity, organizationId: "../production" }));
    process.env.VERCEL_ENV = "unknown";
    assert.throws(snapshotEnvironment);
  } finally {
    for (const [key, value] of [["BLOB_READ_WRITE_TOKEN", saved.token], ["VERCEL_ENV", saved.environment], ["VERCEL", saved.vercel]]) {
      if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
    }
  }
}

async function main() {
  await readerProof(); freshnessProof(); await refreshProof(); await overlapProof(); await authAndEnvironmentProof();
  console.log("SI snapshot checks passed: reader isolation/auth, freshness, fallback/recovery, four controlled races, Cron auth and environment isolation.");
}
void main();
