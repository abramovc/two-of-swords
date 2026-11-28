import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Socket } from "node:net";
import { runInThisContext } from "node:vm";
import ts from "typescript";

// Execute the real middleware, Clerk SDK, and route handlers in-process. Only
// telemetry and job dependencies are substituted; no server, DB, or HTTP calls.
const localRequire = createRequire(import.meta.url);
const savedEnv = { ...process.env };
const saved = { fetch: globalThis.fetch, connect: Socket.prototype.connect, warn: console.warn, info: console.info };
let networkAttempts = 0;
const denyNetwork = () => { networkAttempts++; throw new Error("994 QA forbids network access"); };
globalThis.fetch = denyNetwork;
Socket.prototype.connect = denyNetwork;
Object.assign(process.env, {
  NODE_ENV: "production",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("review-only.clerk.accounts.dev$").toString("base64")}`,
  CLERK_SECRET_KEY: "sk_test_review_only_synthetic",
  CLERK_TELEMETRY_DISABLED: "1",
  PARTNER_ACCESS_ENVIRONMENT: "production",
});
const events = [], warnings = [];
console.warn = (...args) => warnings.push(args);
console.info = () => {};

function load(file, overrides = {}) {
  const loaded = { exports: {} };
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  runInThisContext(`(function(require,module,exports){${outputText}\n})`, { filename: file })(
    (id) => Object.hasOwn(overrides, id) ? overrides[id] : localRequire(id), loaded, loaded.exports,
  );
  return loaded.exports;
}

async function main() {
  const clerk = localRequire("@clerk/nextjs/server");
  const { NextRequest } = localRequire("next/server");
  let clerkCalls = 0, clerkResponse, jobCalls = 0;
  const middleware = load("middleware.ts", {
    "@clerk/nextjs/server": {
      ...clerk,
      clerkMiddleware: (...args) => {
        const authenticate = clerk.clerkMiddleware(...args);
        return async (...requestArgs) => {
          clerkCalls++;
          clerkResponse = await authenticate(...requestArgs);
          return clerkResponse;
        };
      },
    },
    "@/lib/sandbox-workspace": load("lib/sandbox-workspace.ts"),
    "@/lib/auth-redirects": load("lib/auth-redirects.ts"),
    "@/modules/security/action-body": load("modules/security/action-body.ts"),
    "@/modules/observability/request-rejection": load("modules/observability/request-rejection.ts"),
    "@sentry/nextjs": { captureEvent: (event) => events.push(event), flush: async () => true },
  }).default;
  const job = async () => { jobCalls++; return { synthetic: true }; };
  const routes = [
    ["/api/cron/opportunities", load("app/api/cron/opportunities/route.ts", {
      "@/modules/opportunities/activation": { productionActivationEnabled: () => true },
      "@/modules/opportunities/reconciliation": { reconcileOpportunityProviders: job },
      "@/modules/opportunities/intake": { isOpportunityUuid: () => true },
    }).GET],
    ["/api/cron/software-intelligence", load("app/api/cron/software-intelligence/route.ts", {
      "@/modules/software-intelligence/refresh.server": { refreshCurrentSoftwareIntelligence: job },
    }).GET],
  ];
  async function run(path, { method = "GET", authorization, body, headers = {} } = {}, reason = null) {
    const request = new NextRequest(`https://review.example.test${path}`, {
      method, body, headers: { ...(authorization === undefined ? {} : { authorization }), ...headers },
    });
    const before = { events: events.length, warnings: warnings.length, clerk: clerkCalls };
    const pending = [];
    const response = await middleware(request, { waitUntil: (promise) => pending.push(promise) });
    await Promise.all(pending);
    const expected = reason ? 1 : 0;
    assert.equal(events.length - before.events, expected, `${method} ${path}: event count`);
    assert.equal(warnings.length - before.warnings, expected, `${method} ${path}: warning count`);
    if (reason) assert.equal(events.at(-1).tags.security_rejection, reason);
    if (reason?.startsWith("action-") && reason !== "action-unauthenticated") {
      assert.equal(clerkCalls, before.clerk, "body guard must still precede Clerk");
    } else {
      assert.equal(clerkCalls, before.clerk + 1, "Clerk must execute even for valid cron credentials");
      assert.equal(response, clerkResponse, "return Clerk's exact response object");
    }
    return { request, response };
  }

  // Expected statuses are checked against each actual handler, not a copied
  // auth helper. Headers normalizes outer whitespace; internal spacing remains.
  const secret = "synthetic-994-cron";
  const cases = [
    ["valid", secret, `Bearer ${secret}`, 200, null],
    ["wrong", secret, "Bearer synthetic-wrong", 401, "auth-token-invalid"],
    ["missing", secret, undefined, 401, null],
    ["unset", undefined, `Bearer ${secret}`, 401, "auth-token-invalid"],
    ["empty", "", `Bearer ${secret}`, 401, "auth-token-invalid"],
    ["blank", "   ", `Bearer ${secret}`, 401, "auth-token-invalid"],
    ["leading space exact", ` ${secret}`, `Bearer  ${secret}`, 200, null],
    ["leading space mismatch", ` ${secret}`, `Bearer ${secret}`, 401, "auth-token-invalid"],
    ["trailing space mismatch", `${secret} `, `Bearer ${secret}`, 401, "auth-token-invalid"],
    ["extra bearer space", secret, `Bearer  ${secret}`, 401, "auth-token-invalid"],
  ];
  for (const [path, handler] of routes) {
    for (const [label, configured, authorization, status, reason] of cases) {
      if (configured === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = configured;
      const { request, response } = await run(path, { authorization }, reason);
      assert.equal(response.status, 200, `${path} ${label}: middleware continues`);
      const before = jobCalls;
      const result = await handler(request);
      assert.equal(result.status, status, `${path} ${label}: handler credential parity`);
      assert.equal(jobCalls - before, status === 200 ? 1 : 0, `${path} ${label}: job gate`);
    }
  }
  process.env.CRON_SECRET = secret;
  const authorization = `Bearer ${secret}`;
  for (const [path] of routes) {
    await run(`${path}?review=synthetic`, { authorization });
    for (const suffix of ["/", "/extra", "-extra", ".json"]) {
      await run(path + suffix, { authorization }, "auth-token-invalid");
    }
    for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await run(path, { method, authorization }, "auth-token-invalid");
    }
  }
  for (const path of ["/api/cron/unknown", "/api/cron/Opportunities", "/api/cron/%6fpportunities", "/forms/demo", "/forms/packet/[token]", "/sign-in"]) {
    await run(path, { authorization }, "auth-token-invalid");
  }
  // A valid cron credential never exempts a different rejection category.
  for (const path of [...routes.map(([path]) => path), "/forms/demo", "/forms/packet/[token]", "/forms/review.js"]) {
    const { response } = await run(path, {
      method: "POST", authorization, body: "%%%not-json%%%", headers: { "next-action": "synthetic", "content-type": "text/plain" },
    }, "action-json");
    assert.equal(response.status, 400);
  }
  const oversized = await run(routes[0][0], {
    method: "POST", authorization, body: JSON.stringify("x".repeat(1024 * 1024)), headers: { "next-action": "synthetic" },
  }, "action-size");
  assert.equal(oversized.response.status, 413);
  const protectedAction = await run("/activity", {
    method: "POST", body: "[]", headers: { "next-action": "synthetic", "content-type": "text/plain" },
  }, "action-unauthenticated");
  assert.equal(protectedAction.response.status, 401);
  assert.equal(JSON.stringify({ events, warnings }).includes(secret), false, "no credential in intercepted telemetry");
  assert.equal(networkAttempts, 0, "no attempted external effects");
  console.log("994 passed: exact GET/path suppression, actual-handler credential parity, Clerk execution/response identity, retained rejection categories; synthetic jobs and telemetry, zero network attempts.");
}

try {
  await main();
} finally {
  globalThis.fetch = saved.fetch;
  Socket.prototype.connect = saved.connect;
  console.warn = saved.warn;
  console.info = saved.info;
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
}
