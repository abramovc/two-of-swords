import assert from "node:assert/strict";
import { getSoftwareIntelligenceBlobTarget, verifySoftwareIntelligenceBlobBinding } from "./software-intelligence-blob-target";
import { snapshotFixture } from "./software-intelligence-snapshot-fixture";
import { parseSnapshot } from "@/modules/software-intelligence/snapshot";

const env = {
  SI_BLOB_QA_ALLOW: "1",
  QA_VERCEL_PROJECT_ID: "prj_ownSynthetic", QA_VERCEL_TEAM_ID: "team_ownSynthetic",
  SOFTWARE_INTELLIGENCE_HOST: "own-synthetic.example.test",
  SOFTWARE_INTELLIGENCE_VERCEL_PROJECT_ID: "prj_ownSynthetic",
  SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT: "syntheticdev",
  SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION: "syntheticprod",
  BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_syntheticdev_fixture",
};
const target = getSoftwareIntelligenceBlobTarget(env);
assert.deepEqual(target, { project: env.QA_VERCEL_PROJECT_ID, team: env.QA_VERCEL_TEAM_ID,
  developmentStore: "syntheticdev", productionStore: "syntheticprod" });
for (const key of Object.keys(env)) assert.throws(() => getSoftwareIntelligenceBlobTarget({ ...env, [key]: "" }), `Missing ${key} must deny before network`);
for (const changed of [
  { VERCEL_ENV: "production" }, { VERCEL_TARGET_ENV: "production" },
  { QA_VERCEL_PROJECT_ID: "prj_foreign" }, { QA_VERCEL_TEAM_ID: "team_bad/path" },
  { SOFTWARE_INTELLIGENCE_HOST: "host' injection" },
  { SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION: "syntheticdev" },
  { BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_syntheticprod_fixture" },
]) assert.throws(() => getSoftwareIntelligenceBlobTarget({ ...env, ...changed }));

let prodToken = "vercel_blob_rw_syntheticprod_fixture";
const paths: string[] = [];
const read = (path: string): Record<string, unknown> => {
  paths.push(path);
  assert.ok(path.includes(env.QA_VERCEL_PROJECT_ID) && path.endsWith(`teamId=${env.QA_VERCEL_TEAM_ID}`));
  if (path.startsWith("/v9/")) return { envs: [
    { id: "dev", key: "BLOB_READ_WRITE_TOKEN", target: ["development"] },
    { id: "prod", key: "BLOB_READ_WRITE_TOKEN", target: ["production"] },
  ] };
  return { value: path.includes("/env/dev?") ? env.BLOB_READ_WRITE_TOKEN : prodToken };
};
verifySoftwareIntelligenceBlobBinding(target, env.BLOB_READ_WRITE_TOKEN, read);
assert.equal(paths.length, 3);
prodToken = env.BLOB_READ_WRITE_TOKEN;
assert.throws(() => verifySoftwareIntelligenceBlobBinding(target, env.BLOB_READ_WRITE_TOKEN, read));
prodToken = "vercel_blob_rw_otherstore_fixture";
assert.throws(() => verifySoftwareIntelligenceBlobBinding(target, env.BLOB_READ_WRITE_TOKEN, read));
assert.throws(() => verifySoftwareIntelligenceBlobBinding(target, "vercel_blob_rw_syntheticdev_wrong", read));

const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
try {
  Object.assign(process.env, env);
  const identity = { environment: "development", organizationId: "qa-synthetic" } as const;
  const now = new Date();
  const fixture = snapshotFixture(identity, now);
  assert.ok(parseSnapshot(fixture, identity, now), "Fixture uses configured host/project accepted by actual snapshot validator");
  assert.equal(fixture.report.experience.data?.host, env.SOFTWARE_INTELLIGENCE_HOST);
  assert.equal(fixture.report.productionChanges.data?.projectId, env.SOFTWARE_INTELLIGENCE_VERCEL_PROJECT_ID);
  assert.equal(process.env.BLOB_READ_WRITE_TOKEN, env.BLOB_READ_WRITE_TOKEN);
  assert.equal(process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT, env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT);
  assert.equal(process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION, env.SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION);
} finally {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
console.log("PASS non-network Blob QA opt-in/target/store guards, operator project/team binding and configured snapshot fixture identity; no live Blob proof claimed.");
