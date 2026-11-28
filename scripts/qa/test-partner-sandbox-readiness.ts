import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { sandboxReadiness, sandboxSqlIdentity } from "@/modules/partner-access/sandbox-readiness";

const now = 1_793_130_000_000;
const timestamp = String(now / 1000);
const nonce = "a".repeat(64);
const env = {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "partner-sandbox",
  VERCEL_PROJECT_ID: "prj_example",
  SANDBOX_VERCEL_PROJECT_ID: "prj_example", SANDBOX_CLERK_ISSUER: "https://clerk.sandbox.example.invalid",
  SANDBOX_NEON_PROJECT_ID: "synthetic-project", SANDBOX_NEON_BRANCH_ID: "br-synthetic-sandbox",
  SANDBOX_NEON_ENDPOINT_ID: "ep-synthetic", SANDBOX_DATABASE_NAME: "neondb", SANDBOX_DATABASE_ROLE: "neondb_owner",
  VERCEL_DEPLOYMENT_ID: "dpl_test", VERCEL_URL: "example-app-test-example-hyphen.vercel.app",
  PARTNER_ACCESS_ENVIRONMENT: "sandbox",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.sandbox.example.invalid$").toString("base64")}`,
  FISERV_PDF_WORKER_SIGNING_SECRET: "synthetic-worker-key-".repeat(3),
  VERCEL_AUTOMATION_BYPASS_SECRET: "synthetic-project-default",
  PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET: "synthetic-dedicated-bypass",
};
function request(body = JSON.stringify({ nonce }), overrides: Record<string, string> = {}, key = env.FISERV_PDF_WORKER_SIGNING_SECRET) {
  return new Request("https://sandbox.example.invalid/api/internal/partner-sandbox-readiness", {
    method: "POST", body,
    headers: { "x-sandbox-proof-timestamp": timestamp,
      "x-sandbox-proof-signature": createHmac("sha256", key).update(`10n905:readiness:v1:${timestamp}:${body}`).digest("hex"),
      ...overrides },
  });
}
async function main() {
  let reads = 0;
  const deps = { now: () => now, readIdentity: async () => { reads++; return { ...sandboxSqlIdentity(env) }; } };
  const ok = await sandboxReadiness(request(), env, deps);
  assert.equal(ok.status, 200); assert.equal(reads, 1);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  const proof = await ok.json();
  assert.deepEqual(proof.identity, sandboxSqlIdentity(env));
  assert.equal(proof.bypassProof, createHmac("sha256", env.PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET)
    .update(`10n905:bypass:v1:${nonce}:${env.VERCEL_DEPLOYMENT_ID}:${env.VERCEL_URL}`).digest("hex"));
  assert.notEqual(proof.bypassProof, createHmac("sha256", "synthetic-other-default")
    .update(`10n905:bypass:v1:${nonce}:${env.VERCEL_DEPLOYMENT_ID}:${env.VERCEL_URL}`).digest("hex"));
  assert.ok(!JSON.stringify(proof).includes(env.PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET));
  assert.ok(!JSON.stringify(proof).includes(env.FISERV_PDF_WORKER_SIGNING_SECRET));

  for (const patch of [
    { VERCEL: "" }, { VERCEL_ENV: "production" }, { VERCEL_ENV: "development" },
    { VERCEL_TARGET_ENV: "preview" }, { VERCEL_TARGET_ENV: "production" },
    { VERCEL_PROJECT_ID: "prj_other" }, { PARTNER_ACCESS_ENVIRONMENT: "production" },
    { PARTNER_ACCESS_ENVIRONMENT: "" }, { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_invalid" },
  ]) {
    assert.equal((await sandboxReadiness(request(), { ...env, ...patch }, deps)).status, 404);
  }
  const invalidHeaders: Record<string, string>[] = [
    { "x-sandbox-proof-signature": "0".repeat(64) }, { "x-sandbox-proof-signature": "bad" },
    { "x-sandbox-proof-timestamp": String(Number(timestamp) - 61) },
    { "x-sandbox-proof-timestamp": String(Number(timestamp) + 61) },
  ];
  for (const headers of invalidHeaders) assert.equal((await sandboxReadiness(request(undefined, headers), env, deps)).status, 401);
  assert.equal((await sandboxReadiness(request(undefined, {}, "wrong-key"), env, deps)).status, 401);
  const workerMac = createHmac("sha256", env.FISERV_PDF_WORKER_SIGNING_SECRET)
    .update(`${timestamp}.${JSON.stringify({ nonce })}`).digest("hex");
  assert.equal((await sandboxReadiness(request(undefined, { "x-sandbox-proof-signature": workerMac }), env, deps)).status, 401);
  assert.equal((await sandboxReadiness(request(undefined, { origin: "https://sandbox.example.invalid" }), env, deps)).status, 404);
  for (const body of ["bad json", "null", JSON.stringify({ nonce: "bad" }), JSON.stringify({ nonce, sql: "select 1" })]) {
    assert.equal((await sandboxReadiness(request(body), env, deps)).status, 400);
  }
  assert.equal((await sandboxReadiness(request("x".repeat(257)), env, deps)).status, 413);
  assert.equal((await sandboxReadiness(request(), { ...env, PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET: "" }, deps)).status, 503);
  for (const value of [undefined, "   "]) {
    assert.equal((await sandboxReadiness(request(), { ...env, PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET: value }, deps)).status, 503);
  }
  assert.equal(reads, 1, "All denied requests stop before SQL");

  for (const key of Object.keys(sandboxSqlIdentity(env))) {
    const result = await sandboxReadiness(request(), env, { ...deps,
      readIdentity: async () => ({ ...sandboxSqlIdentity(env), [key]: "wrong-target" }) });
    assert.equal(result.status, 503);
    assert.ok(!(await result.text()).includes("wrong-target"));
  }
  const failure = await sandboxReadiness(request(), env, { ...deps, readIdentity: async () => { throw new Error("secret-provider-error"); } });
  assert.equal(failure.status, 503);
  assert.ok(!(await failure.text()).includes("secret-provider-error"));
  console.log("Sandbox readiness authentication, target denial, bounded input, nonce proof and error redaction passed (synthetic unit proof only).");
}
main().catch(() => { console.error("Sandbox readiness test failed"); process.exitCode = 1; });
