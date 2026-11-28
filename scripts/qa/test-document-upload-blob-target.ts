import assert from "node:assert/strict";
import { verifyDocumentBlobTarget } from "./document-upload-blob-target";

const env = { QA_VERCEL_PROJECT_ID: "prj_synthetic", QA_VERCEL_TEAM_ID: "team_synthetic", QA_BLOB_STORE_ID: "syntheticdev" };
const token = "vercel_blob_rw_syntheticdev_fixture";
const own = { id: "own", key: "BLOB_READ_WRITE_TOKEN", target: ["development", "preview"] };
let assignments = [own];
let productionToken: unknown = "vercel_blob_rw_syntheticprod_fixture";
let calls: string[] = [];
const read = (path: string): Record<string, unknown> => {
  calls.push(path);
  assert.ok(path.includes(env.QA_VERCEL_PROJECT_ID) && path.endsWith(`teamId=${env.QA_VERCEL_TEAM_ID}`));
  if (path.startsWith("/v9/")) return { envs: assignments };
  return { value: path.includes("/env/own?") ? token : productionToken };
};
assert.deepEqual(verifyDocumentBlobTarget(env, token, read), { environment: "development", storeId: "syntheticdev", productionAssignments: 0 });
assert.equal(calls.length, 2, "Absent Production assignment is established by live listing without reading nonexistent credentials");
assert.equal(verifyDocumentBlobTarget({ ...env, QA_VERCEL_ENVIRONMENT: "preview" }, token, read).environment, "preview");
assignments = [own, { id: "prod", key: "BLOB_READ_WRITE_TOKEN", target: ["production"] }];
assert.equal(verifyDocumentBlobTarget(env, token, read).productionAssignments, 1);
for (const value of [token, "vercel_blob_rw_syntheticdev_otherkey", "", null]) {
  productionToken = value;
  assert.throws(() => verifyDocumentBlobTarget(env, token, read));
}
for (const patch of [
  { QA_VERCEL_PROJECT_ID: "" }, { QA_VERCEL_TEAM_ID: "" }, { QA_BLOB_STORE_ID: "" },
  { QA_BLOB_STORE_ID: "differentstore" }, { QA_VERCEL_ENVIRONMENT: "production" },
  { VERCEL_ENV: "production" }, { VERCEL_TARGET_ENV: "production" },
]) {
  calls = [];
  assert.throws(() => verifyDocumentBlobTarget({ ...env, ...patch }, token, read));
  assert.equal(calls.length, 0, "Invalid local target must deny before provider access");
}
assignments = [];
assert.throws(() => verifyDocumentBlobTarget(env, token, read));
assignments = [own, { ...own, id: "duplicate" }];
assert.throws(() => verifyDocumentBlobTarget(env, token, read));
console.log("PASS exact Development/Preview Blob binding; verified absent Production allowed; mismatched/shared/unknown Production stores denied; no provider calls made.");
