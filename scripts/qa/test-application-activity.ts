import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getApplicationActivity } from "@/modules/applications/activity";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";

type Sources = Parameters<typeof getApplicationActivity>[0];
const created = "2026-09-10T10:00:00.000Z";
const later = "2026-09-10T11:00:00.000Z";
const application: Sources = {
  id: "application-a",
  createdAt: created,
  createdByUserId: "creator",
  createdByUserName: "Creator",
  externalReference: null,
  publicSubmission: null,
  notes: [],
  responsibilityHistory: [],
};
const creation = getApplicationActivity(application);
assert.deepEqual(creation, [{
  id: "application:application-a", label: "Application created",
  actor: "Creator", occurredAt: created,
}]);

// Current state and generic recency cannot manufacture earlier occurrences.
const mutableState = {
  ...application, status: "submitted", updatedAt: later,
  statusChangedAt: later, assigneeUserId: "other", waitingOn: "merchant",
  pricing: { updatedAt: later }, packetSetup: { updatedAt: later },
};
assert.deepEqual(getApplicationActivity(mutableState), creation);
const submission = {
  id: "session-a", convertedApplicationId: application.id,
  sourceType: "individual_packet", submittedAt: later,
};
assert.deepEqual(getApplicationActivity({ ...application, publicSubmission: submission }).at(-1), {
  id: "submission:session-a", label: "Submitted · Country unavailable", actor: "Merchant", occurredAt: later,
});
assert.deepEqual(getApplicationActivity({ ...application, publicSubmission: null,
  acceptedSubmission: getApplicationSubmissionOccurrence(application.id, submission),
}).at(-1), {
  id: "submission:session-a", label: "Submitted · Country unavailable", actor: "Merchant", occurredAt: later,
}, "Durable history does not depend on current public-session access selection.");
for (const invalid of [
  { ...submission, submittedAt: null },
  { ...submission, submittedAt: "invalid" },
  { ...submission, submittedAt: "2026-09-09T10:00:00Z" },
  { ...submission, convertedApplicationId: "application-b" },
  { ...submission, convertedApplicationId: null },
]) {
  assert.deepEqual(getApplicationActivity({ ...application, publicSubmission: invalid }), creation);
}
const publicApplication = {
  ...application, externalReference: "public-session:session-a",
  publicSubmission: { ...submission, sourceType: "evergreen_online_form" },
};
assert.equal(getApplicationActivity(publicApplication)[0].actor, "Two of Swords");
assert.equal(getApplicationActivity({ ...publicApplication, publicSubmission: null })[0].actor, "Unknown");
assert.equal(getApplicationActivity({ ...publicApplication, publicSubmission: submission })[0].actor, "Creator");

const note = {
  id: "note-a", createdAt: later, createdByUserId: "author",
  createdByUserName: "  Note author  ", body: "NOTE_BODY_SENTINEL",
  createdByUserEmail: "EMAIL_SENTINEL", protectedValues: "PROTECTED_SENTINEL",
};
assert.deepEqual(getApplicationActivity({ ...application, notes: [{ ...note, opportunityId: "opportunity-a" }] }), creation,
  "Inherited Opportunity history must not manufacture an Application note-added event, even at/after its creation time");
const history = {
  id: "history-a", responsibilityType: "assignee", occurredAt: later,
  actorUserId: "actor", actorName: "Administrator", nextUserName: "NOT_THE_ACTOR_SENTINEL",
};
const mixed = {
  ...application, publicSubmission: submission,
  notes: [note, { ...note, id: "note-b", createdByUserId: null, createdByUserName: null }],
  responsibilityHistory: [
    { ...history, id: "history-c", responsibilityType: "owner" },
    { ...history, id: "history-b", responsibilityType: "waiting_on", occurredAt: "2026-09-10T10:30:00Z" },
    history,
    { ...history, id: "history-d", actorName: " " },
  ],
};
const rows = getApplicationActivity(mixed);
assert.deepEqual(rows.map(({ id }) => id), [
  "application:application-a", "responsibility:history-b", "note:note-a", "note:note-b",
  "responsibility:history-a", "responsibility:history-d", "submission:session-a",
]);
assert.equal(rows[1].label, "Waiting On changed");
assert.equal(rows[2].actor, "Note author");
assert.equal(rows[3].actor, "Unknown");
assert.equal(rows[4].actor, "Administrator");
assert.equal(rows[5].actor, "Internal user");
assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length);
assert.deepEqual(getApplicationActivity({
  ...mixed, notes: [...mixed.notes].reverse(), responsibilityHistory: [...mixed.responsibilityHistory].reverse(),
}), rows, "Tied occurrences retain deterministic order across refreshes.");
for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["actor", "id", "label", "occurredAt"]);
assert.doesNotMatch(JSON.stringify(rows), /SENTINEL|status|finalization|Not yet/);
assert.deepEqual(getApplicationActivity({ ...mixed, createdAt: "invalid" }), []);

// Supplemental wiring inspection, not a substitute for Thread B's real-route auth proof.
const query = readFileSync("modules/applications/queries.ts", "utf8");
const loader = query.slice(query.indexOf("export async function getApplicationForOrganization"));
const historyRead = loader.slice(loader.indexOf("  const responsibilityHistory"), loader.indexOf("  const publicSubmissions"));
assert.ok(loader.indexOf("if (!application)") < loader.indexOf("const responsibilityHistory"));
assert.match(loader, /getApplicationDirectVisibilityWhere\(appContext\)/);
assert.match(historyRead, /eq\(applicationResponsibilityHistory.applicationId, applicationId\)/);
assert.match(historyRead, /eq\(applicationResponsibilityHistory.organizationId, appContext.organization.id\)/);
assert.doesNotMatch(historyRead, /email|previousUserId|nextUserId|WaitingOn|body/);
const page = readFileSync("modules/applications/application-detail-data.ts", "utf8");
assert.match(page, /activity: getApplicationActivity\(application\)/);
assert.doesNotMatch(page, /getWorkspaceActivity/);
const workspace = readFileSync("app/dashboard/applications/[id]/application-detail-workspace.tsx", "utf8");
assert.match(workspace, /<li key=\{item.id\}/);
assert.match(workspace, /function addLocalNote[\s\S]*?router.refresh\(\)/);
console.log("Application Activity: durable sources, actor semantics, chronology, repeated rows, safe payload and scoped wiring passed.");

const acquired = {...application, publicSubmission: submission, packetSetup: {
  id: "setup-a", signatureAddedAt: "2026-09-10T12:00:00.000Z", signatureAddedByUserId: "admin-a", signatureAddedByName: "Admin A",
}};
assert.deepEqual(getApplicationActivity(acquired).slice(1), [
  {id:"submission:session-a",label:"Submitted · Country unavailable",actor:"Merchant",occurredAt:later},
  {id:"signature-added:setup-a",label:"Signature added",actor:"Admin A",occurredAt:"2026-09-10T12:00:00.000Z"},
]);
assert.deepEqual(getApplicationActivity({...acquired, packetSetup:{...acquired.packetSetup,updatedAt:"2026-09-11T12:00:00.000Z"}}),getApplicationActivity(acquired));

// Promotion is a profile occurrence, never current state or a Note body.
const promoted = { ...mixed, promotion: { id: "profile-a", occurredAt: later } };
const promotionRow = { id: "application_promoted:profile-a", label: "Promoted Application to Merchant", actor: "Unknown", occurredAt: later };
assert.deepEqual(getApplicationActivity(promoted).filter(row => row.id.startsWith("application_promoted:")), [promotionRow]);
assert.deepEqual(getApplicationActivity({ ...promoted, updatedAt: "2026-09-12T12:00:00Z" } as Sources), getApplicationActivity(promoted));
assert.deepEqual(getApplicationActivity({ ...promoted, promotion: null }), getApplicationActivity(mixed));
const historicalNote = { ...note, body: "Promoted application to Merchant with Payment Processing Economics v1." };
assert.deepEqual(getApplicationActivity({ ...promoted, notes: [historicalNote] }).filter(row => row.id.startsWith("note:")), [
  { id: "note:note-a", label: "Note added", actor: "Note author", occurredAt: later },
]);
assert.equal(getApplicationActivity({ ...promoted, notes: [] }).some(row => row.id === promotionRow.id), true);

// The durable source link qualifies one existing creation occurrence. An
// inaccessible Opportunity removes only its destination, not Application history.
const fromOpportunity = { ...application, fromOpportunity: true, activityOpportunityId: "opportunity-a" };
const qualified = getApplicationActivity(fromOpportunity);
assert.deepEqual(qualified, [{
  ...creation[0], label: "Application created from Opportunity", opportunityHref: "/opportunities/opportunity-a",
}]);
assert.deepEqual(getApplicationActivity({ ...fromOpportunity, activityOpportunityId: null }), [{
  ...creation[0], label: "Application created from Opportunity",
}]);
assert.equal(getApplicationActivity({ ...fromOpportunity, createdByUserName: "Actual materializer", ownerUserId: "different-owner" } as Sources)[0].actor, "Actual materializer");
assert.equal(getApplicationActivity({ ...fromOpportunity, createdByUserName: null })[0].actor, "Internal user");
assert.equal(getApplicationActivity({ ...publicApplication, fromOpportunity: true })[0].actor, "Creator", "Durable materialization identifies the actual internal actor");
assert.deepEqual(getApplicationActivity({ ...fromOpportunity, notes: [{ ...note, opportunityId: "opportunity-a" }] }), qualified);
assert.deepEqual(getApplicationActivity({ ...fromOpportunity, createdAt: "invalid" }), []);
assert.equal(new Set(qualified.map(row => row.id)).size, 1);
