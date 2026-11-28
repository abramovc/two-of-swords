import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const clientConfig = source("instrumentation-client.ts");
const clerkProvider = source("components/auth/clerk-route-provider.tsx");
const staffIdentity = source("components/auth/posthog-staff-identity.tsx");
const logoutCleanup = source("components/auth/assistant-session-cleanup.tsx");
const dashboard = source("components/dashboard/internal-dashboard-page.tsx");
const rootLayout = source("app/layout.tsx");
const vercelWrapper = source("components/analytics/production-analytics.tsx");

assert.equal(
  existsSync(join(process.cwd(), "components/auth/posthog-identity-lifecycle.tsx")),
  false,
);
assert.equal(
  existsSync(join(process.cwd(), "modules/analytics/posthog-identity.ts")),
  false,
);

assert.match(clientConfig, /defaults: "2026-01-30"/);
assert.match(clientConfig, /capture_pageview: "history_change"/);
assert.match(clientConfig, /capture_pageleave: false/);
assert.match(clientConfig, /web_vitals: true/);
assert.match(clientConfig, /network_timing: false/);
assert.match(clientConfig, /web_vitals_attribution: false/);
assert.match(clientConfig, /person_profiles: "identified_only"/);
assert.match(clientConfig, /advanced_disable_flags: true/);

for (const disabledConfig of [
  "autocapture: false",
  "capture_dead_clicks: false",
  "capture_exceptions: false",
  "capture_heatmaps: false",
  "disable_session_recording: true",
  "disable_surveys: true",
  "disable_surveys_automatic_display: true",
  "disable_product_tours: true",
]) {
  assert.ok(clientConfig.includes(disabledConfig), disabledConfig);
}

for (const removedLifecycle of [
  "loaded:",
  "set_config",
  "installPostHogPublicRouteGuard",
  "history.pushState",
  "history.replaceState",
  "addEventListener",
]) {
  assert.equal(clientConfig.includes(removedLifecycle), false, removedLifecycle);
}

assert.match(staffIdentity, /useEffect\(\(\) => \{/);
assert.match(staffIdentity, /posthog\.identify\(id, \{ email \}\)/);
for (const forbiddenDependency of [
  "@clerk/",
  "next/navigation",
  "@/db/",
  "router",
  "history",
  "currentUser",
  "useAuth",
]) {
  assert.equal(staffIdentity.includes(forbiddenDependency), false);
}
assert.match(dashboard, /<PostHogStaffIdentity/);
assert.match(dashboard, /id=\{appContext\.user\.id\}/);
assert.match(dashboard, /email=\{appContext\.user\.email\}/);

assert.equal(clerkProvider.includes("currentUser"), false);
assert.equal(clerkProvider.includes("getReadOnlyCurrentAppContext"), false);
assert.equal(clerkProvider.includes("async function ClerkRouteProvider"), false);
assert.equal(clerkProvider.includes("posthog"), false);
assert.match(logoutCleanup, /Sentry\.setUser\(null\)/);
assert.match(logoutCleanup, /posthog\.reset\(\)/);

assert.equal(rootLayout.includes('"use client"'), false);
assert.match(rootLayout, /<ProductionAnalytics \/>/);
assert.ok(vercelWrapper.startsWith('"use client"'));
for (const forbiddenNavigation of [
  "usePathname",
  "useRouter",
  "useSearchParams",
  "addEventListener",
  "Suspense",
]) {
  assert.equal(vercelWrapper.includes(forbiddenNavigation), false);
}

console.log(
  "PostHog identity/config QA passed (SDK-native capture, opportunistic resolved identity, logout reset, and server-root Vercel boundary).",
);
