import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { redirectSignedOutWorkspace } from "../../components/auth/workspace-session-guard";
import {
  getClerkSignInPathWithReturnTarget,
  getSafeClerkRedirectUrl
} from "../../lib/auth-redirects";

const repositoryRoot = process.cwd();

function source(relativePath: string) {
  return readFileSync(path.join(repositoryRoot, relativePath), "utf8");
}

function countMatches(value: string, pattern: RegExp) {
  return value.match(pattern)?.length ?? 0;
}

function createLocation() {
  const assignedUrls: string[] = [];

  return {
    assignedUrls,
    location: {
      pathname: "/applications/application-123",
      search: "?tab=documents&filter=needs-review",
      assign(url: string) {
        assignedUrls.push(url);
      }
    }
  };
}

const loading = createLocation();
redirectSignedOutWorkspace(
  false,
  undefined,
  loading.location,
  { current: false }
);
assert.deepEqual(loading.assignedUrls, []);

const signedIn = createLocation();
redirectSignedOutWorkspace(true, true, signedIn.location, { current: false });
assert.deepEqual(signedIn.assignedUrls, []);

const signedOut = createLocation();
const redirectStarted = { current: false };
redirectSignedOutWorkspace(
  true,
  false,
  signedOut.location,
  redirectStarted
);
redirectSignedOutWorkspace(
  true,
  false,
  signedOut.location,
  redirectStarted
);
assert.deepEqual(signedOut.assignedUrls, [
  "/sign-in?redirect_url=%2Fapplications%2Fapplication-123%3Ftab%3Ddocuments%26filter%3Dneeds-review"
]);
assert.equal(redirectStarted.current, true);

const signInPath = getClerkSignInPathWithReturnTarget(signedOut.location);
const signInSearchParams = Object.fromEntries(
  new URL(signInPath, "https://payline.local").searchParams
);
assert.equal(
  getSafeClerkRedirectUrl(signInSearchParams),
  "/applications/application-123?tab=documents&filter=needs-review"
);

const middleware = source("middleware.ts");
// Notification new-tab entry must use the same signed-out route guard and
// safe return-target handling as the other authenticated workspace routes.
assert.match(middleware, /createRouteMatcher\(\[[\s\S]*?"\/notifications\(\.\*\)"[\s\S]*?\]\)/);
const notificationPath = "/notifications/11111111-1111-4111-8111-111111111111";
const notificationSignIn = getClerkSignInPathWithReturnTarget({
  pathname: notificationPath,
  search: ""
});
assert.equal(getSafeClerkRedirectUrl(Object.fromEntries(
  new URL(notificationSignIn, "https://payline.local").searchParams
)), notificationPath);
for (const redirect_url of ["//example.test/notifications/id", "/notifications-other/id"]) {
  assert.equal(getSafeClerkRedirectUrl({ redirect_url }), null);
}
const guard = source("components/auth/workspace-session-guard.tsx");
const workspaceLayout = source("app/(workspace)/layout.tsx");
const dashboardLayout = source("app/dashboard/layout.tsx");
const clerkProvider = source("components/auth/clerk-route-provider.tsx");

const multipartGuard = `  if (
    req.method === "POST" &&
    (req.nextUrl.pathname === "/" || req.nextUrl.pathname === "/index") &&
    req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("multipart/form-data")
  ) {
    return new NextResponse(null, {
      status: 405,
      headers: {
        Allow: "GET, HEAD"
      }
    });
  }`;

assert.equal(middleware.includes(multipartGuard), true);
assert.equal(countMatches(middleware, /req\.method === "POST"/g), 1);
assert.match(
  middleware,
  /req\.method !== "GET" && req\.method !== "HEAD"[\s\S]*sec-fetch-dest[\s\S]*destination === "document"[\s\S]*destination === "iframe"[\s\S]*includes\("text\/html"\)/
);
assert.match(middleware, /if \(isDocumentNavigationRequest\(req\)\)/);
assert.match(
  middleware,
  /await auth\.protect\(\{[\s\S]*?unauthenticatedUrl: getSignInUrlWithReturnTarget\(req\)[\s\S]*?\}\);/
);
assert.match(middleware, /else \{\s*await auth\.protect\(\);\s*\}/);
assert.doesNotMatch(middleware, /next-action|nextAction|NextAction/);

for (const value of [guard, middleware]) {
  assert.doesNotMatch(
    value,
    /getToken|skipCache|visibilitychange|mousemove|setInterval|setTimeout/
  );
}
assert.doesNotMatch(guard, /addEventListener|\bfocus\b|\bpoll/i);

for (const layout of [workspaceLayout, dashboardLayout]) {
  assert.equal(countMatches(layout, /<WorkspaceSessionGuard \/>/g), 1);
  assert.match(
    layout,
    /<ClerkRouteProvider>[\s\S]*<WorkspaceSessionGuard \/>[\s\S]*<DashboardShell/
  );
}
assert.doesNotMatch(clerkProvider, /WorkspaceSessionGuard/);

console.log(
  "Workspace session guard QA passed (Clerk state redirect, safe return target, native non-navigation auth, and preserved multipart guard)."
);
