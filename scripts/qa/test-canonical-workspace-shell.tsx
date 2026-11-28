import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repositoryRoot = process.cwd();

function source(relativePath: string) {
  return readFileSync(path.join(repositoryRoot, relativePath), "utf8");
}

function assertInOrder(value: string, expected: string[]) {
  let previousIndex = -1;

  for (const item of expected) {
    const nextIndex = value.indexOf(item, previousIndex + 1);
    assert.notEqual(nextIndex, -1, `Missing ${item}`);
    assert.ok(nextIndex > previousIndex, `${item} is out of order`);
    previousIndex = nextIndex;
  }
}

const shell = source("components/dashboard/dashboard-shell.tsx");
const accountItems = source("components/dashboard/account-menu-items.tsx");
const accountAnchor = shell.slice(
  shell.indexOf("function AccountAnchor"),
  shell.indexOf("function ExpandedSidebar")
);
const topNav = shell.slice(
  shell.indexOf("function TopNav"),
  shell.indexOf("export function DashboardShell")
);
const dashboardShell = shell.slice(shell.indexOf("export function DashboardShell"));
// Keep route-owned absolute descendants inside the route scroller's containing
// block. Browser QA must also exercise focus/navigation and measure shell scroll.
const routeMain = dashboardShell.match(
  /<main\b[^>]*className="([^"]+)">\s*\{sandboxWorkspace \? children : <OnlineFormCreationProvider\s+key=\{pathname\}>\s*\{children\}\s*<\/OnlineFormCreationProvider>\}\s*<\/main>/
);
assert.ok(routeMain, "Route content must remain inside the shared main");
const routeMainClasses = new Set(routeMain[1].split(/\s+/));
for (const requiredClass of ["relative", "flex-1", "overflow-y-auto", "overflow-x-hidden"]) {
  assert.ok(routeMainClasses.has(requiredClass), `Shared main must retain ${requiredClass}`);
}

const workspaceLayout = source("app/(workspace)/layout.tsx");
const dashboardLayout = source("app/dashboard/layout.tsx");
const dashboardRedirect = source("app/dashboard/page.tsx");
const canonicalDashboard = source("components/dashboard/internal-dashboard-page.tsx");
const clerkProvider = source("components/auth/clerk-route-provider.tsx");
const accessPending = source("app/access-pending/page.tsx");
const authRedirects = source("lib/auth-redirects.ts");
const placeholderPage = source("components/dashboard/placeholder-page.tsx");
const assistantPageContext = source("modules/assistant/page-context.ts");

assert.match(shell, /useClerk, useUser/);
assert.doesNotMatch(shell, /\bUserButton\b/);
assert.match(shell, /openUserProfile\(\{apiKeysProps:\{hide:true\}\}\)/);
assert.match(shell, /void signOut\(\{ redirectUrl: "\/sign-in" \}\)/);
assert.doesNotMatch(shell, /\/login/);
assert.match(shell, /label: "Dashboard", href: "\/"/);
assert.match(shell, /item\.href === "\/"[\s\S]*pathname === "\/"/);
assert.match(shell, /WorkspaceShellRole = "admin" \| "standard"/);
assert.match(accountItems, /!item\.adminOnly \|\| role === "admin"/);
assert.match(accountItems, /!item\.standardOnly \|\| role === "standard"/);
assert.match(accountAnchor, /<AccountMenuItems sandboxWorkspace=\{sandboxWorkspace\} role=\{role\}/);
assert.match(shell, /const inviteMenuFont = Inter\(\{ subsets: \["latin"\], display: "swap" \}\)/);
assert.match(accountAnchor, /inviteClassName=\{inviteMenuFont\.className\}/);
assert.match(accountItems, /item\.action === "invite-user" && inviteClassName/);
assertInOrder(accountItems, [
  'label: "Invite User"',
  'label: "Monthly Bonuses"',
  'label: "Software Intelligence"',
  'label: "Activity"',
  'label: "My Economics"',
  'label: "Account Settings"',
  'label: "Log out"'
]);
assert.match(accountItems, /label: "Log out"[\s\S]*separated: true/);
assert.doesNotMatch(accountItems, /danger: true/);
assert.equal((shell.match(/<NotificationBell /g) ?? []).length, 1);
assert.match(topNav, /<NotificationBell side="bottom"/);
assert.match(shell, /item.href === "\/developers" \? false : true/);
assert.match(accountAnchor, /aria-haspopup="menu"/);
assert.match(accountAnchor, /if \(event\.defaultPrevented\) return/);
assert.match(accountAnchor, /event\.key === "Escape" \|\| event\.key === "Tab"/);
assert.match(accountAnchor, /if \(event\.key === "Escape"\) event\.preventDefault\(\)/);
assert.match(accountAnchor, /entriesOnOpen\[openAtLast\.current \? entriesOnOpen\.length - 1 : 0\]\?\.focus\(\)/);
for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
  assert.ok(accountAnchor.includes(`event.key === "${key}"`), `Menu keyboard support retains ${key}`);
}
assert.match(accountItems, /role="menuitem"\s+tabIndex=\{-1\}/);
assert.match(accountAnchor, /event\.preventDefault\(\)/);
assert.match(accountAnchor, /triggerRef\.current\?\.focus\(\)/);
assert.match(
  accountAnchor,
  /document\.addEventListener\("mousedown", handleOutsideClick\)/
);
assert.match(
  accountAnchor,
  /document\.addEventListener\("keydown", handleEscape\)/
);
assert.match(
  accountAnchor,
  /document\.removeEventListener\("keydown", handleEscape\)/
);

assert.match(
  topNav,
  /mobileNavTriggerRef: RefObject<HTMLButtonElement \| null>/
);
assert.match(topNav, /ref=\{mobileNavTriggerRef\}/);
assert.match(
  dashboardShell,
  /const mobileNavTriggerRef = useRef<HTMLButtonElement>\(null\)/
);
assert.match(dashboardShell, /mobileNavTriggerRef=\{mobileNavTriggerRef\}/);
assert.match(
  dashboardShell,
  /if \(!isMobileNavOpen\) \{\s*return;\s*\}/
);
assert.match(
  dashboardShell,
  /event\.key !== "Escape" \|\| event\.defaultPrevented/
);
assert.match(
  dashboardShell,
  /event\.preventDefault\(\);\s*setIsMobileNavOpen\(false\);\s*window\.requestAnimationFrame\(\(\) => mobileNavTriggerRef\.current\?\.focus\(\)\)/
);
assert.match(
  dashboardShell,
  /window\.addEventListener\("keydown", handleEscape\)/
);
assert.equal(
  dashboardShell.match(/window\.addEventListener\("keydown", handleEscape\)/g)
    ?.length,
  1
);
assert.match(
  dashboardShell,
  /window\.removeEventListener\("keydown", handleEscape\)/
);
assert.match(dashboardShell, /\}, \[isMobileNavOpen\]\);/);

// Structural regression guards; real keyboard behavior is exercised in Chrome.
assert.match(topNav, /aria-controls="mobile-workspace-navigation"/);
assert.match(dashboardShell, /id="mobile-workspace-navigation"[\s\S]*inert=\{!isMobileNavOpen\}/);
assert.match(dashboardShell, /<div inert=\{isMobileNavOpen\}/);
assert.match(dashboardShell, /desktop\.removeEventListener\("change", handleBreakpoint\)/);
assert.match(dashboardShell, /window\.removeEventListener\("keydown", handleTab\)/);
assert.match(dashboardShell, /mobileNavigationRef\.current !== pathname/);
assert.match(dashboardShell, /workspaceRef\.current\?\.focus\(\)/);

for (const file of [
  "app/dashboard/applications/[id]/application-detail-workspace.tsx",
  "app/dashboard/documents/[id]/document-workspace-client.tsx"
]) {
  const detail = source(file);
  for (const role of ["tablist", "tab", "tabpanel"]) {
    assert.ok(detail.includes(`role="${role}"`), `${file} retains ${role} semantics`);
  }
  assert.match(detail, /aria-selected=\{isActive\}/);
  assert.match(detail, /aria-controls=\{`\$\{id\}-panel`\}/);
  assert.match(detail, /<select[\s\S]*onChange=/);
}
const documents = source("app/dashboard/documents/documents-list-client.tsx");
const listControls = source("components/lists/list-controls.tsx");
// the related implementation removed local search; the related implementation moved selection semantics into shared controls.
assert.doesNotMatch(documents, /<input\b/);
assert.match(topNav, /<span\b[^>]*>Search Two of Swords<\/span>/);
assert.match(documents, /<ListControlRow\s+quickViews=\{quickViews\.map/);
assert.match(
  documents,
  /<ListQuickView\s+key=\{item\}\s+active=\{view === item\}\s+onSelect=\{\(\) => setView\(item\)\}/
);
assert.match(documents, /key: "status",\s+label: "Collection status"/);
assert.match(
  documents,
  /<ListFiltersButton\s+dimensions=\{dimensions\}\s+active=\{active\}\s+onToggle=\{\(\{ key, value \}\) =>\s+setFilters\(/
);
assert.match(listControls, /<nav\s+aria-label="Quick views"[^>]*>\s*\{quickViews\}\s*<\/nav>/);
assert.match(listControls, /<button\s+type="button"\s+aria-pressed=\{active\}\s+onClick=\{onSelect\}/);
assert.match(listControls, /role="menuitemcheckbox"\s+aria-checked=\{selected\}/);

for (const layout of [workspaceLayout, dashboardLayout]) {
  assert.match(layout, /getCurrentAppContext/);
  assert.match(layout, /role=\{appContext\.membership\.role\}/);
  assert.match(layout, /<ClerkRouteProvider>/);
}

assert.match(dashboardRedirect, /import \{ redirect \} from "next\/navigation"/);
assert.match(dashboardRedirect, /redirect\("\/"\)/);
for (const legacyRuntime of [
  "DashboardAgentDevDashboard",
  "listApplicationsForOrganization",
  "buildAgentMetrics",
  "buildDevMetrics"
]) {
  assert.doesNotMatch(dashboardRedirect, new RegExp(legacyRuntime));
}

assert.doesNotMatch(canonicalDashboard, /searchParams|fixture/i);
assert.match(clerkProvider, /signInFallbackRedirectUrl="\/"/);
assert.match(clerkProvider, /signUpFallbackRedirectUrl="\/"/);
assert.match(clerkProvider, /afterSignOutUrl="\/sign-in"/);
assert.match(clerkProvider, /<AssistantSessionCleanup \/>/);
assert.match(accessPending, /\bUserButton\b/);
assert.match(authRedirects, /"\/activity"/);
assert.match(authRedirects, /"\/software-intelligence"/);
assert.match(placeholderPage, /<Link href="\/">Back to dashboard<\/Link>/);
assert.match(assistantPageContext, /routePattern: "\/"/);

for (const deletedPath of [
  "components/dashboard/dashboard-agent-dev-dashboard.tsx",
  "components/dashboard/dashboard-nav-link.tsx",
  "components/dashboard/dashboard-assistant-default-open.tsx",
  "components/dashboard/dashboard-top-actions.tsx"
]) {
  assert.equal(existsSync(path.join(repositoryRoot, deletedPath)), false);
}

assert.equal(existsSync(path.join(repositoryRoot, "app/agent/page.tsx")), false);
assert.equal(
  existsSync(path.join(repositoryRoot, "app/dashboard-exploration/page.tsx")),
  false
);

for (const revalidationPath of [
  "modules/applications/actions.ts",
  "modules/applications/full-standard-setup-action-core.ts",
  "modules/online-forms/actions.ts"
]) {
  const value = source(revalidationPath);
  assert.doesNotMatch(value, /revalidatePath\("\/dashboard"\)/);
  assert.match(value, /revalidatePath\("\/"\)/);
}

console.log(
  "Canonical workspace shell contract QA passed (single Dashboard, role-aware v0 menu, real Clerk actions, and bounded legacy cleanup)."
);
