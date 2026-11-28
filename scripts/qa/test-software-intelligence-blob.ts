import { getSoftwareIntelligenceBlobTarget, verifySoftwareIntelligenceBlobBinding } from "./software-intelligence-blob-target";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { config } from "dotenv";
import { del, list } from "@vercel/blob";
import { refreshSoftwareIntelligence } from "@/modules/software-intelligence/refresh.server";
import { snapshotPath, snapshotStorage, snapshotToken } from "@/modules/software-intelligence/snapshot-storage.server";
import { parseSnapshot, SOURCE_NAMES, type SnapshotIdentity } from "@/modules/software-intelligence/snapshot";
import { fixtureCollectors, snapshotFixture } from "./software-intelligence-snapshot-fixture";

config({ path: ".env.local", quiet: true });
const target = getSoftwareIntelligenceBlobTarget(process.env);
const identity: SnapshotIdentity = { environment: "development", organizationId: process.env.SI_BLOB_QA_ORG ?? `qa-10n733-${randomUUID()}` };
assert.match(identity.organizationId, /^qa-10n733-[a-f0-9-]{36}$/);
const token = snapshotToken(identity); // Also rejects the Production store token.
const key = snapshotPath(identity);
const prefix = key.slice(0, key.lastIndexOf("/") + 1);

function vercelRead(path: string): Record<string, unknown> {
  const result = spawnSync("vercel", ["api", path], { encoding: "utf8" });
  assert.equal(result.status, 0, "Read-only live environment verification failed.");
  return JSON.parse(result.stdout);
}
function barrier() {
  let release!: () => void;
  return { promise: new Promise<void>((resolve) => { release = resolve; }), release: () => release() };
}
async function objects() { return (await list({ prefix, token, limit: 100 })).blobs; }

async function main() {
  if (process.argv.includes("--read-only-child")) {
    const stored = await snapshotStorage.read(identity);
    const report = parseSnapshot(stored?.value, identity, new Date())!;
    assert.ok(report);
    for (const name of SOURCE_NAMES) {
      assert.notEqual(report.report[name].data, null);
      assert.equal(report.report[name].refreshFailed, true);
    }
    console.log("Fresh process read persisted last-known-good evidence for six failed sources.");
    return;
  }
  verifySoftwareIntelligenceBlobBinding(target, token, vercelRead);
  assert.equal((await objects()).length, 0);
  const fixture = snapshotFixture(identity, new Date(Date.now() - 1_000));
  const collectors = fixtureCollectors(fixture);
  try {
    assert.equal(await snapshotStorage.read(identity), null);
    assert.equal((await refreshSoftwareIntelligence({ identity, collectors })).result, "written");
    const first = await snapshotStorage.read(identity);
    assert.ok(first && /^"[^"\r\n]+"$/.test(first.etag));
    assert.equal((await refreshSoftwareIntelligence({ identity, collectors })).result, "written");
    assert.deepEqual((await objects()).map((blob) => blob.pathname), [key]);
    assert.equal(await snapshotStorage.write(fixture, first.etag), "conflict");
    // Existing-object overlap and first-creation overlap, both completion orders.
    for (const create of [false, true]) for (const winner of [0, 1]) {
      if (create) await del(key, { token });
      const gates = [barrier(), barrier()];
      const entered = [barrier(), barrier()];
      const runs = gates.map((gate, i) => refreshSoftwareIntelligence({ identity, collectors: {
        ...collectors, experience: async () => {
          entered[i].release(); await gate.promise;
          return { ...fixture.report.experience, limitations: [`Synthetic actor ${i}`] };
        },
      } }));
      await Promise.all(entered.map((item) => item.promise));
      gates[winner].release(); assert.equal((await runs[winner]).result, "written");
      const winning = await snapshotStorage.read(identity);
      gates[1 - winner].release(); assert.equal((await runs[1 - winner]).result, "conflict");
      assert.deepEqual(await snapshotStorage.read(identity), winning);
      assert.deepEqual((await objects()).map((blob) => blob.pathname), [key]);
    }
    const failureCollectors = { ...collectors };
    for (const name of SOURCE_NAMES) failureCollectors[name] = async () => { throw new Error("synthetic failure"); };
    assert.equal((await refreshSoftwareIntelligence({ identity, collectors: failureCollectors })).failedSources, 6);
    const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/qa/test-software-intelligence-blob.ts", "--read-only-child"], {
      encoding: "utf8", env: { ...process.env, SI_BLOB_QA_ORG: identity.organizationId },
    });
    assert.equal(child.status, 0, "Fresh-process fallback check failed.");
    console.log(child.stdout.trim());
    // Lose only the acknowledgment after the real write; no retry or compensation.
    await assert.rejects(refreshSoftwareIntelligence({ identity, collectors, storage: {
      ...snapshotStorage, write: async (...args) => { await snapshotStorage.write(...args); throw new Error("lost response"); },
    } }));
    assert.ok(parseSnapshot((await snapshotStorage.read(identity))?.value, identity, new Date()));
    assert.deepEqual((await objects()).map((blob) => blob.pathname), [key]);
    const privateUrl = (await objects())[0].url;
    const denial = await fetch(privateUrl);
    assert.ok([401, 403, 404].includes(denial.status), "Private snapshot must not be public.");
    const started = performance.now();
    const value = await snapshotStorage.read(identity);
    assert.ok(parseSnapshot(value?.value, identity, new Date()));
    console.log(JSON.stringify({ store: target.developmentStore, objectCount: 1, blobReadAndValidateMs: Math.round(performance.now() - started),
      passed: ["first creation", "stable replacement", "stale ETag", "four controlled overlap orders", "process restart", "response loss", "private access"] }));
  } finally {
    await del(key, { token });
    assert.equal((await objects()).length, 0);
    console.log("Synthetic Development Blob cleanup: zero scoped residue.");
  }
}
void main();
