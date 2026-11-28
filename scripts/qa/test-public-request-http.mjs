import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Run against this checkout's local Next server. Never replay probes at a live
// customer deployment. Remote proof must separately verify its Preview target.
const base = new URL(process.env.QA990_LOCAL_URL || "http://localhost:3990");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
assert.equal(base.protocol, "http:");
const observations = [];
async function send(name, path, init, expected) {
  const response = await fetch(new URL(path, base), { ...init, redirect: "manual", signal: AbortSignal.timeout(15000) });
  const body = await response.text();
  assert.equal(response.status, expected, name);
  observations.push({ name, status: response.status, bytes: Buffer.byteLength(body) });
  return { response, body };
}

await send("sign-in", "/sign-in", {}, 200);
// A malformed credential is not authority: sign-in may still render, but an
// authenticated-only route must not release protected data.
await send("malformed-cookie-sign-in", "/sign-in", { headers: { cookie: "__session=!.!.!; __client_uat=1; __clerk_db_jwt=synthetic-990" } }, 200);
await send("malformed-bearer-intake", "/api/opportunities/intake", {
  method: "POST", headers: { authorization: "Bearer !.!.!", "content-type": "application/json" }, body: "{}",
}, 401);
for (const cookie of ["__session=!.!.!", "__session=YQ.YQ.YQ", "__session=e30.e30.eA"]) {
  const { response, body } = await send("malformed-cookie-protected", "/applications", {
    headers: { cookie: `${cookie}; __client_uat=1; __clerk_db_jwt=synthetic-990`, accept: "text/html", "sec-fetch-dest": "document" },
  }, 307);
  const location = new URL(response.headers.get("location"), base);
  assert.ok(location.pathname.startsWith("/sign-in") ||
    (location.hostname.endsWith(".clerk.accounts.dev") && location.pathname === "/v1/client/handshake"));
  assert.ok(body.length < 1024, "no protected application document returned");
  assert.equal(body.includes("private-marker-990"), false);
}

await send("unissued-form-with-extension", "/forms/qa990.js", {}, 200);
const manifest = JSON.parse(await readFile(".next/server/server-reference-manifest.json", "utf8"));
const action = Object.entries(manifest.node).find(([, v]) => v.exportedName === "invalidateCacheAction")?.[0];
assert.ok(action, "compile sign-in first to expose the real Clerk cache action");
const publicAction = Object.entries(manifest.node).find(([, v]) => v.exportedName === "startPublicSubmissionSessionWithEmail")?.[0];
assert.ok(publicAction, "compile the actual public route's action; a forwarded Clerk action can hide matcher gaps");
await send("direct-public-action-extension", "/forms/qa990.js", {
  method: "POST", headers: { "next-action": publicAction, origin: base.origin, "content-type": "text/plain" },
  body: "%%%not-json%%%",
}, 400);
const actionHeaders = { "next-action": action, origin: base.origin, "content-type": "text/plain;charset=UTF-8" };
for (const path of ["/sign-in", "/forms/demo", "/forms/packet/[token]", "/partner-access/probe-caller-1/docs"]) {
  const { response, body } = await send("malformed-action-json", path, {
    method: "POST", headers: actionHeaders, body: "%%%not-json%%%private-marker-990",
  }, 400);
  assert.equal(body, "");
  assert.equal(response.headers.get("cache-control"), "no-store");
}
await send("oversized-action", "/sign-in", {
  method: "POST", headers: actionHeaders, body: JSON.stringify("x".repeat(1024 * 1024)),
}, 413);
const valid = await send("valid-Clerk-cache-action", "/sign-in", {
  method: "POST", headers: actionHeaders, body: "[]",
}, 200);
assert.equal(/\d+:E\{/.test(valid.body), false);
const multipart = new FormData(); multipart.set("0", "[]");
const multi = await send("valid-multipart-Clerk-action", "/sign-in", {
  method: "POST", headers: { "next-action": action, origin: base.origin }, body: multipart,
}, 200);
assert.equal(/\d+:E\{/.test(multi.body), false);
// Use a production build for this regression: its manifest contains the actual
// protected worker, even though signed-out navigation never renders that page.
const internalAction = Object.entries(manifest.node).find(([, v]) => v.exportedName === "readBonusEditorAction")?.[0];
assert.ok(internalAction, "run against a production build containing the actual internal action");
for (const extra of [{}, { "next-url": "/" }]) {
  const headers = { "next-action": internalAction, origin: base.origin, "content-type": "text/plain", ...extra };
  const denied = await send("signed-out-direct-internal-action", "/", {
    method: "POST", headers, body: '["2026-11-01"]',
  }, 401);
  assert.equal(denied.body, "");
  assert.equal(denied.response.headers.get("cache-control"), "no-store");
  const forwarded = await send("signed-out-forwarded-internal-action", "/sign-in", {
    method: "POST", headers, body: '["2026-11-01"]',
  }, 200);
  // Next wraps a non-RSC worker denial in an empty object. This is neither an
  // action result nor independent proof of unchanged database/external effects.
  assert.equal(forwarded.body, "{}");
}
await send("unknown-public-action", "/sign-in", {
  method: "POST", headers: { ...actionHeaders, "next-action": "0".repeat(40) }, body: "[]",
}, 404);
await send("unknown-protected-action", "/applications", {
  method: "POST", headers: { ...actionHeaders, "next-action": "0".repeat(40) }, body: "[]",
}, 401);
await send("intake-options", "/api/opportunities/intake", { method: "OPTIONS" }, 204);

console.log(JSON.stringify({ target: base.origin, observations }, null, 2));
