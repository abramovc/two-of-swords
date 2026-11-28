import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { getApplicationOwnerDisplay } from "@/modules/applications/owner-display";
import { getApplicationResponsibilityCapabilities } from "@/modules/applications/responsibility";

const repositoryRoot = process.cwd();
const pageSource = readFileSync(
  path.join(repositoryRoot, "modules/applications/application-detail-data.ts"),
  "utf8"
);
const workspaceSource = readFileSync(
  path.join(
    repositoryRoot,
    "app/dashboard/applications/[id]/application-detail-workspace.tsx"
  ),
  "utf8"
);
const querySource = readFileSync(
  path.join(repositoryRoot, "modules/applications/queries.ts"),
  "utf8"
);

function getFunctionSource(source: string, start: string, end: string) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex);

  assert.ok(startIndex >= 0, `missing source boundary: ${start}`);
  assert.ok(endIndex > startIndex, `missing source boundary: ${end}`);

  return source.slice(startIndex, endIndex);
}

assert.equal(
  getApplicationOwnerDisplay({
    name: "  Jane Smith  ",
    email: "jane.smith@example.com"
  }),
  "Jane Smith"
);
assert.equal(
  getApplicationOwnerDisplay({
    name: null,
    email: "jane.smith@example.com"
  }),
  "jane.smith@example.com"
);
assert.equal(
  getApplicationOwnerDisplay({
    name: " \t\n ",
    email: "jane.smith@example.com"
  }),
  "jane.smith@example.com"
);
assert.equal(
  getApplicationOwnerDisplay({ name: undefined, email: undefined }),
  "Owner unavailable"
);

const adminCapabilities = getApplicationResponsibilityCapabilities({
  actor: { userId: "admin-user", role: "admin" },
  application: { ownerUserId: "owner-user", assigneeUserId: "assignee-user" }
});
assert.deepEqual(adminCapabilities, {
  canReassignAssignee: true,
  canUpdateWaitingOn: true
});

for (const userId of ["owner-user", "assignee-user"]) {
  assert.deepEqual(
    getApplicationResponsibilityCapabilities({
      actor: { userId, role: "standard" },
      application: {
        ownerUserId: "owner-user",
        assigneeUserId: "assignee-user"
      }
    }),
    {
      canReassignAssignee: false,
      canUpdateWaitingOn: true
    }
  );
}

assert.deepEqual(
  getApplicationResponsibilityCapabilities({
    actor: { userId: "owner-assignee-user", role: "standard" },
    application: {
      ownerUserId: "owner-assignee-user",
      assigneeUserId: "owner-assignee-user"
    }
  }),
  {
    canReassignAssignee: false,
    canUpdateWaitingOn: true
  }
);
assert.deepEqual(
  getApplicationResponsibilityCapabilities({
    actor: { userId: "unrelated-user", role: "standard" },
    application: { ownerUserId: "owner-user", assigneeUserId: "assignee-user" }
  }),
  {
    canReassignAssignee: false,
    canUpdateWaitingOn: false
  }
);

const headerSource = getFunctionSource(
  workspaceSource,
  "function AppHeader(",
  "function ArchivedApplicationBanner"
);
assert.match(headerSource, /Owner · \{application\.ownerName\}/);
assert.doesNotMatch(headerSource, /application\.applicationReference/);
assert.match(
  pageSource,
  /getApplicationOwnerDisplay\(\{\s*name: application\.ownerUserName,\s*email: application\.ownerUserEmail/
);

const assignmentSource = getFunctionSource(
  workspaceSource,
  "function AssignmentCard(",
  "function PricingCard"
);
assert.match(assignmentSource, /<AssignmentRow label="Assignee">/);
assert.match(assignmentSource, /<ApplicationAssigneeControl/);
assert.match(assignmentSource, /assignee=\{application\.assignee\}/);
assert.match(assignmentSource, /options=\{application\.eligibleAssignees\}/);
assert.match(assignmentSource, /<AssignmentRow label="Waiting On">/);
assert.match(assignmentSource, /<ApplicationWaitingOnControl/);
assert.match(assignmentSource, /value=\{application\.waitingOn\}/);
assert.match(assignmentSource, /application\.archivedAt === null/);
const assigneeControlSource = getFunctionSource(
  assignmentSource, "<ApplicationAssigneeControl", "/>"
);
const waitingOnControlSource = getFunctionSource(
  assignmentSource, "<ApplicationWaitingOnControl", "/>"
);
assert.match(
  assigneeControlSource,
  /editable=\{\s*responsibilityEditable &&\s*application\.responsibilityCapabilities\.canReassignAssignee\s*\}/
);
assert.match(
  waitingOnControlSource,
  /editable=\{\s*responsibilityEditable &&\s*application\.responsibilityCapabilities\.canUpdateWaitingOn\s*\}/
);
assert.doesNotMatch(
  assignmentSource,
  /application\.ownerName|application\.ownerEmail|>\s*Reassign\s*</
);

assert.match(
  pageSource,
  /assignee: \{\s*userId: application\.assigneeUserId,\s*name: application\.assigneeUserName,\s*email: application\.assigneeUserEmail/
);
assert.match(pageSource, /waitingOn: application\.waitingOn/);
assert.match(
  pageSource,
  /application\.archivedAt === null &&\s*responsibilityCapabilities\.canReassignAssignee\s*\? await listEligibleApplicationAssignees/
);
assert.match(pageSource, /: \[\];/);

assert.match(
  querySource,
  /assigneeUserName: applicationAssigneeUsers\.name,\s*waitingOn: applications\.waitingOn,/
);

const recordSource = getFunctionSource(
  workspaceSource,
  "function RecordCard(",
  "function Rail("
);
assert.match(recordSource, /<FieldRow label="Application reference">/);
assert.match(recordSource, /\{application\.applicationReference\}/);

const railSource = getFunctionSource(
  workspaceSource,
  "function Rail(",
  "function SectionCard("
);
const assignmentIndex = railSource.indexOf("<AssignmentCard");
const agreementIndex = railSource.indexOf(
  "<ApplicationSignedAgreementRailSection"
);
const pricingIndex = railSource.indexOf("<PricingCard");
const sourceIndex = railSource.indexOf("<SourceCard");
const recordIndex = railSource.indexOf("<RecordCard");
assert.ok(
  assignmentIndex >= 0 &&
    assignmentIndex < agreementIndex &&
    agreementIndex < pricingIndex &&
    pricingIndex < sourceIndex &&
    sourceIndex < recordIndex,
  "rail ordering must remain Assignment → Signed Agreement → Pricing → Source → Record"
);

assert.doesNotMatch(workspaceSource, /function DraftIntro\(/);
assert.doesNotMatch(workspaceSource, /function SubmittedSummary\(/);
assert.doesNotMatch(workspaceSource, /<DraftIntro\b/);
assert.doesNotMatch(workspaceSource, /<SubmittedSummary\b/);
assert.match(workspaceSource, /function DocumentsCard\(/);
assert.match(workspaceSource, /function NotesCard\(/);
assert.match(workspaceSource, /function ActivityCard\(/);

const overviewSource = getFunctionSource(
  workspaceSource,
  "function OverviewColumn(",
  "function getSignedAgreementMetadata"
);
const setupIndex = overviewSource.indexOf("<FullStandardSetupCard");
const draftLifecycleIndex = overviewSource.indexOf("<CompletionCard");
const draftDocumentsIndex = overviewSource.indexOf("<DocumentsCard");
const draftNotesIndex = overviewSource.indexOf("<NotesCard");
const draftActivityIndex = overviewSource.indexOf("<ActivityCard");
assert.ok(
  setupIndex >= 0 &&
    setupIndex < draftLifecycleIndex &&
    draftLifecycleIndex < draftDocumentsIndex &&
    draftDocumentsIndex < draftNotesIndex &&
    draftNotesIndex < draftActivityIndex,
  "Draft Overview must remain Setup (when incomplete) → Lifecycle → Documents → Notes → Activity"
);
assert.match(
  overviewSource,
  /application\.fullStandardSetup \? \([\s\S]*?<FullStandardSetupCard[\s\S]*?\) : null\}\s*<CompletionCard/,
  "Draft/in-progress without incomplete setup must begin with Lifecycle"
);

const submittedSource = overviewSource.slice(
  overviewSource.indexOf("  return (", draftActivityIndex)
);
const submittedLifecycleIndex = submittedSource.indexOf("<SubmittedProgressCard");
const submittedAdminIndex = submittedSource.indexOf("<AdminSummaryCard");
const submittedDocumentsIndex = submittedSource.indexOf("<DocumentsCard");
const submittedNotesIndex = submittedSource.indexOf("<NotesCard");
const submittedActivityIndex = submittedSource.indexOf("<ActivityCard");
assert.ok(
  submittedLifecycleIndex >= 0 &&
    submittedLifecycleIndex < submittedAdminIndex &&
    submittedAdminIndex < submittedDocumentsIndex &&
    submittedDocumentsIndex < submittedNotesIndex &&
    submittedNotesIndex < submittedActivityIndex,
  "Submitted Overview must remain Lifecycle → Admin summary → Documents → Notes → Activity"
);

const sectionsSource = getFunctionSource(
  workspaceSource,
  "const SECTIONS:",
  "function getVisibleSections"
);
for (const label of [
  "Overview",
  "Business",
  "Owners",
  "Processing",
  "Bank",
  "Pricing",
  "Equipment",
  "Admin"
]) {
  assert.match(sectionsSource, new RegExp(`label: "${label}"`));
}
assert.match(workspaceSource, /<DesktopTabs/);
assert.match(workspaceSource, /grid grid-cols-\[1fr_320px\] gap-6 pt-5/);
assert.match(
  workspaceSource,
  /active === "overview" \? <Rail application=\{localApplication\} \/> : null/
);
// the related implementation intentionally exposes safe responsibility facts in Assistant context.
// Record metadata above still owns the Application reference; Assistant labels
// must not reuse the UI's email fallback or imply permission from visibility.
const safeLabelSource = getFunctionSource(
  workspaceSource,
  "function getAssistantSafeDisplayLabel(",
  "function getAssistantWaitingOnLabel("
);
assert.match(safeLabelSource, /const trimmed = value\?\.trim\(\)/);
assert.match(safeLabelSource, /return trimmed && !trimmed\.includes\("@"\) \? trimmed : fallback/);
const waitingOnLabelSource = getFunctionSource(
  workspaceSource,
  "function getAssistantWaitingOnLabel(",
  "const EMPTY_BANK_DRAFT:"
);
assert.match(waitingOnLabelSource, /if \(value === "payline"\) \{\s*return "Two of Swords";/);
assert.match(waitingOnLabelSource, /if \(value === "merchant"\) \{\s*return "Merchant";/);
assert.match(waitingOnLabelSource, /return "None \(shown as Complete in the queue\)"/);

const assistantContextSource = getFunctionSource(
  workspaceSource,
  "const pageContext = useMemo(() => {",
  "useAssistantPageContextRegistration(pageContext)"
);
assert.match(assistantContextSource, /const ownerLabel = getAssistantSafeDisplayLabel\(\s*localApplication\.ownerName,\s*"Owner assigned"\s*\)/);
assert.match(assistantContextSource, /const assigneeLabel = getAssistantSafeDisplayLabel\(\s*localApplication\.assignee\.name,\s*"Assignee assigned"\s*\)/);
assert.match(assistantContextSource, /\{ label: "Owner", value: ownerLabel \}/);
assert.match(assistantContextSource, /\{ label: "Assignee", value: assigneeLabel \}/);
assert.match(assistantContextSource, /label: "Waiting On",\s*value: getAssistantWaitingOnLabel\(localApplication\.waitingOn\)/);
assert.doesNotMatch(assistantContextSource, /localApplication\.(?:ownerEmail|ownerUserId|eligibleAssignees|assignee\.(?:email|userId))/);
assert.match(assistantContextSource, /const responsibilityEditable = localApplication\.archivedAt === null/);
for (const [capability, factLabel, actionLabel] of [
  ["canReassignAssignee", "Can reassign Assignee", "Reassign Assignee"],
  ["canUpdateWaitingOn", "Can update Waiting On", "Update Waiting On"]
]) {
  assert.match(assistantContextSource, new RegExp(
    `const ${capability} =\\s*responsibilityEditable &&\\s*localApplication\\.responsibilityCapabilities\\.${capability};`
  ));
  assert.match(assistantContextSource, new RegExp(
    `label: "${factLabel}",\\s*value: ${capability} \\? "Yes" : "No"`
  ));
  assert.match(assistantContextSource, new RegExp(
    `label: "${actionLabel}",\\s*kind: "modify_responsibility",\\s*disabled: !${capability},\\s*disabledReason: ${capability}\\s*\\? undefined`
  ));
}
assert.match(assistantContextSource, /label: "Archived Application",\s*kind: "status",\s*disabled: true/);

console.log("Application Detail responsibility tests passed.");
