import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const appContext = source("lib/app-context.ts");
const readOnlyAppContext = source("lib/read-only-app-context.ts");
const clientIdentity = source("components/auth/sentry-staff-identity.tsx");
const logoutCleanup = source("components/auth/assistant-session-cleanup.tsx");
const dashboard = source("components/dashboard/internal-dashboard-page.tsx");
const postHogIdentity = source("components/auth/posthog-staff-identity.tsx");
const clientConfig = source("instrumentation-client.ts");
const serverConfig = source("sentry.server.config.ts");
const edgeConfig = source("sentry.edge.config.ts");

function assertSetAfterResolvedContext(value: string) {
  const resolvedContext = value.indexOf("const currentAppContext");
  const setUser = value.indexOf("Sentry.setUser({", resolvedContext);
  const returnedContext = value.indexOf("return currentAppContext", setUser);

  assert.ok(resolvedContext >= 0);
  assert.ok(setUser > resolvedContext);
  assert.ok(returnedContext > setUser);
  assert.match(value.slice(setUser, returnedContext), /id: currentAppContext\.user\.id/);
  assert.match(value.slice(setUser, returnedContext), /email: currentAppContext\.user\.email/);
}

assertSetAfterResolvedContext(appContext);
assertSetAfterResolvedContext(readOnlyAppContext);
assert.equal(
  existsSync(join(process.cwd(), "modules/observability/sentry-identity.ts")),
  false,
);

assert.match(clientIdentity, /useEffect\(\(\) => \{/);
assert.match(clientIdentity, /Sentry\.setUser\(\{ id, email \}\)/);
for (const forbiddenDependency of [
  "@clerk/",
  "next/navigation",
  "@/db/",
  "posthog",
  "router",
  "history",
]) {
  assert.equal(clientIdentity.includes(forbiddenDependency), false);
}
assert.match(dashboard, /id=\{appContext\.user\.id\}/);
assert.match(dashboard, /email=\{appContext\.user\.email\}/);
assert.match(logoutCleanup, /Sentry\.setUser\(null\)/);

assert.equal(postHogIdentity.includes("Sentry"), false);
assert.equal(
  existsSync(join(process.cwd(), "components/auth/posthog-identity-lifecycle.tsx")),
  false,
);
assert.equal(
  existsSync(join(process.cwd(), "modules/analytics/posthog-identity.ts")),
  false,
);
assert.equal(clientConfig.includes("clearSentryIdentity"), false);
assert.equal(clientConfig.includes("installPostHogPublicRouteGuard"), false);

for (const config of [clientConfig, serverConfig, edgeConfig]) {
  assert.match(config, /sendDefaultPii: false/);
  assert.match(config, /enableLogs: false/);
  assert.match(config, /enableMetrics: false/);
  assert.match(config, /sendClientReports: false/);
  assert.equal(config.includes("tracesSampleRate"), false);
  assert.equal(config.includes("replayIntegration"), false);
  assert.equal(config.includes("profilesSampleRate"), false);
}
assert.match(clientConfig, /name !== "BrowserSession"/);
assert.match(clientConfig, /name !== "Breadcrumbs"/);
assert.match(clientConfig, /breadcrumbsIntegration\(\{ history: false \}\)/);

console.log(
  "Sentry identity/config QA passed (opportunistic product context, logout clear, PostHog disentanglement, and error-only SDK options).",
);
