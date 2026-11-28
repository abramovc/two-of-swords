import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sourcePath = resolve(
  process.cwd(),
  "app/dashboard/applications/applications-operational-queue.tsx"
);
const source = readFileSync(sourcePath, "utf8");
const choiceMenu = readFileSync(
  resolve(process.cwd(), "components/lists/list-menu.tsx"),
  "utf8"
);

function sourceBetween(start: string, end: string) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex);

  assert.notEqual(startIndex, -1, `Missing source boundary: ${start}`);
  assert.notEqual(endIndex, -1, `Missing source boundary: ${end}`);

  return source.slice(startIndex, endIndex);
}

const copyLinkButton = sourceBetween("function CopyLinkButton({", "function QuickAction({");
const quickAction = sourceBetween("function QuickAction({", "type MenuItem = {");
const overflowGroups = sourceBetween("function overflowGroups({", "function OverflowMenu({");
const overflowMenu = sourceBetween("function OverflowMenu({", "function AppsTable({");
const appsTable = sourceBetween("function AppsTable({", "function EmptyState(");
const assistantPageContext = sourceBetween(
  "const pageContext = useMemo(() => {",
  "useAssistantPageContextRegistration(pageContext);"
);

assert.doesNotMatch(
  assistantPageContext,
  /assistantVisibleField\(\s*"Owner"/,
  "Owner must not be serialized as a visible Applications queue field"
);
assert.doesNotMatch(
  assistantPageContext,
  /\n\s+owner:/,
  "Owner must not be serialized on a visible Applications queue record"
);
assert.match(
  assistantPageContext,
  /assistantVisibleField\(\s*"Waiting On"/,
  "Waiting On must remain visible in Applications queue Assistant context"
);
assert.match(
  assistantPageContext,
  /assistantVisibleField\("Assignee", assigneeLabel, "text"\)/,
  "Assignee must remain visible in Applications queue Assistant context"
);

const orderedActions = [
  'label: "Manage Documents"',
  'label: "Open Merchant"',
  'label: "Promote to Merchant"',
  'label: "Archive"'
];
let previousIndex = -1;

for (const action of orderedActions) {
  const actionIndex = overflowGroups.indexOf(action);
  assert.ok(actionIndex > previousIndex, `${action} must retain the accepted menu order`);
  previousIndex = actionIndex;
}

assert.match(overflowGroups, /href: `\/documents\/\$\{app\.id\}`/);
assert.match(overflowGroups, /if \(app\.merchantPath\)/);
assert.match(overflowGroups, /href: app\.merchantPath/);
assert.match(
  overflowGroups,
  /app\.canPromoteApplications &&\s+!app\.merchantPath &&\s+!app\.promoteDisabledReason/,
  "Promote must be omitted for non-Admins and when ineligible"
);
assert.match(overflowGroups, /if \(canArchiveApplications\)/);
assert.match(overflowGroups, /variant: "destructive"/);
assert.match(overflowGroups, /groups\.push\(normalActions\)/);
assert.match(
  overflowMenu,
  /groupIndex > 0 && "mt-1\.5 border-t border-\[#F1F4F7\] pt-1\.5"/
);

assert.doesNotMatch(overflowGroups, /copyItem|app\.copyLink|Copy merchant-facing link/);
assert.doesNotMatch(
  overflowMenu,
  /copyPending|copyErrorMessage|cachedContinuationUrl|copyMerchantFacingLink|copyLabel|copyItem/
);
assert.doesNotMatch(overflowMenu, /createPublicSubmissionContinuationLink/);

assert.doesNotMatch(copyLinkButton, /cachedContinuationUrl|createPublicSubmissionContinuationLink/);
assert.match(copyLinkButton, /writeCopyTextToClipboard\(recordHref\)/);
assert.match(source, /application\.draftData\?\.fiservApplicationFieldContractVersion === 3/,
  "Retired Applications must not receive the merchant completion quick action");
assert.match(copyLinkButton, /"Copying"/);
assert.match(copyLinkButton, /"Copied"/);
assert.match(copyLinkButton, /"Copy failed"/);
assert.match(copyLinkButton, /pending && "cursor-wait opacity-80"/);

assert.match(quickAction, /if \(!copyLink\) \{\s+return null;/);
assert.match(quickAction, /<CopyLinkButton copyLink=\{copyLink\}/);
assert.match(appsTable, /<QuickAction copyLink=\{app\.copyLink\} \/>/);
assert.equal(
  (source.match(/<QuickAction\b/g) ?? []).length,
  1,
  "The canonical table exposes one Copy quick action at every width"
);

assert.equal(
  (source.match(/<OverflowMenu\b/g) ?? []).length,
  1,
  "The canonical table keeps the same ellipsis at every width"
);
assert.doesNotMatch(`${overflowGroups}\n${overflowMenu}`, /Copy merchant-facing link|<Copy\b/);

for (const fixtureAction of [
  "Open record",
  "Send reminder",
  "Edit application",
  "Restore",
  "Add note",
  "Related Applications",
  "View Activity",
  "Continue",
  "Replace"
]) {
  assert.doesNotMatch(
    `${overflowGroups}\n${overflowMenu}`,
    new RegExp(fixtureAction),
    `${fixtureAction} is fixture/future behavior and must not enter the queue menu`
  );
}

assert.match(source, /const OVERFLOW_MENU_WIDTH = 200;/);
assert.match(source, /const OVERFLOW_MENU_OFFSET = 4;/);
assert.match(
  overflowMenu,
  /inline-flex size-7 items-center justify-center rounded-lg text-\[#94A3B8\]/
);
assert.match(overflowMenu, /hover:bg-\[#EEF2F6\] hover:text-\[#536170\]/);
assert.match(overflowMenu, /focus-visible:ring-\[#0F766E\]\/40/);
assert.match(
  overflowMenu,
  /w-\[200px\].*rounded-xl border border-\[#E5EAF0\] bg-white p-1 shadow-\[0_8px_32px_rgba\(23,32,51,0\.12\)\]/
);
assert.match(
  overflowMenu,
  /gap-2\.5 rounded-lg px-2\.5 py-1\.5 text-left text-\[12\.5px\] font-medium text-\[#0F766E\]/
);
assert.match(overflowMenu, /text-\[#B42318\] hover:bg-\[#FDECEC\]/);

assert.match(overflowMenu, /aria-label=\{`More actions for \$\{/);
assert.match(overflowMenu, /aria-haspopup="menu"/);
assert.match(overflowMenu, /aria-expanded=\{open\}/);
assert.match(overflowMenu, /aria-controls=\{open \? menuId : undefined\}/);
assert.match(overflowMenu, /role="menu"/);
assert.equal((overflowMenu.match(/\n\s+role="menuitem"/g) ?? []).length, 2);
assert.match(overflowMenu, /case "ArrowDown":/);
assert.match(overflowMenu, /case "ArrowUp":/);
assert.match(overflowMenu, /case "Home":/);
assert.match(overflowMenu, /case "End":/);
assert.match(overflowMenu, /event\.key === "Escape"/);
assert.match(overflowMenu, /closeMenu\(true\)/);
const tabHandlingStart = overflowMenu.indexOf('if (event.key === "Tab") {');
const tabHandlingEnd = overflowMenu.indexOf(
  "const menuItems = Array.from(",
  tabHandlingStart
);
assert.notEqual(tabHandlingStart, -1, "OverflowMenu must handle Tab explicitly");
assert.notEqual(tabHandlingEnd, -1, "OverflowMenu Tab handling must remain bounded");
const tabHandling = overflowMenu.slice(tabHandlingStart, tabHandlingEnd);
assert.match(tabHandling, /event\.preventDefault\(\)/);
assert.match(tabHandling, /event\.stopPropagation\(\)/);
assert.match(tabHandling, /closeMenuForTabTraversal\(event\.shiftKey\)/);
assert.doesNotMatch(
  tabHandling,
  /closeMenu\(true\)/,
  "Tab must continue page traversal instead of using Escape focus restoration"
);
assert.match(overflowMenu, /getApplicationMenuTabTarget\(trigger, menu, reverse\)/);
assert.match(choiceMenu, /document\.querySelectorAll<HTMLElement>\(PAGE_TAB_STOP_SELECTOR\)/);
assert.match(choiceMenu, /menu\?\.contains\(candidate\)/);
assert.match(choiceMenu, /triggerIndex \+ \(reverse \? -1 : 1\)/);
assert.match(overflowMenu, /focusTarget\?\.isConnected/);
assert.match(overflowMenu, /max-h-\[calc\(100vh-24px\)\] overflow-y-auto/);

console.log("Application queue action and Assistant context source contract: passed");
