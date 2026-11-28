import { opportunityCorrelation } from "@/modules/opportunities/correlation";
import { initialOpportunityWorkingState } from "@/modules/opportunities/initial-working-state";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parseOperationalRequest, operationalCapabilities } from "@/modules/opportunities/operations";
import { projectQueueRow, type QueueRecord } from "@/modules/opportunities/queue-view";
import { filterOpportunityQueue, defaultQueueFilters, inDateWindow, UNASSIGNED } from "@/modules/opportunities/queue-filters";
import { changeOpportunityField, EMPTY_WORKING_STATE } from "@/modules/opportunities/working-state";

const actor = { userId: randomUUID(), role: "standard" as const };
const context = { intake: { business_legal_name: "Original intake" }, creatorName: "QA", creatorEmail: "qa@example.test", source: "internal_manual" };
let state = initialOpportunityWorkingState({ candidateReference: "synthetic", selectedCandidate: { name: "Current name" } });
let revision = 0;
for (const [fieldId, value] of [["business_city", "Tempe"], ["business_state", "AZ"]] as const) {
  state = changeOpportunityField({ context, state, actor: { id: actor.userId, name: "QA" }, now: "2026-09-25T12:00:00Z", currentRevision: revision, request: { operationId: randomUUID(), expectedRevision: revision++, kind: "edit", fieldId, value } }).state;
}
const record: QueueRecord = { ...context, id: randomUUID(), workingState: state, workingRevision: revision, createdAt: "2026-09-01T12:00:00Z", ownerUserId: actor.userId, assigneeUserId: null, status: "follow_up", waitingOn: "merchant", ownerName: "QA", ownerEmail: "qa@example.test", assigneeName: null, assigneeEmail: null, updatedAt: "2026-09-25T06:59:59Z", archivedAt: null, closureReason: null, operationalRevision: 3 };
const before = JSON.stringify(record);
const row = projectQueueRow(record, actor);
assert.equal(row.displayName, "Current name"); assert.equal(row.city, ""); assert.equal(row.state, "", "Working Values are not captured locality");
assert.equal(row.lastActivityAt, "2026-09-24", "Date boundaries use Phoenix, not UTC");
assert.equal(row.assignee, null); assert.equal(row.capabilities.assign, false); assert.equal(row.capabilities.status, true);
assert.equal(JSON.stringify(record), before, "Read projection never writes intake/history");
assert.ok(!JSON.stringify(row).includes("Original intake")); assert.ok(!("workingState" in row));
// Historical clears remain readable; the new writer cannot create another.
assert.throws(() => changeOpportunityField({ context, state, actor: { id: actor.userId, name: "QA" }, now: "2026-09-25T12:01:00Z", currentRevision: revision, request: { operationId: randomUUID(), expectedRevision: revision, kind: "edit", fieldId: "business_legal_name", value: "" } }), /fixed/);
const cleared = structuredClone(state);
cleared.fields.business_legal_name = { current: { value: null, origin: { class: "internal", actorName: "QA" } }, decision: { kind: "clear", actor: { id: actor.userId, name: "QA" }, at: "2026-09-25T12:01:00Z" }, history: [], alternatives: [] };
assert.equal(projectQueueRow({ ...record, workingState: cleared }, actor).displayName, "Opportunity", "Clear does not revive immutable intake");
const correlation = { candidateReference: "synthetic-candidate", selectedCandidate: { name: "Correlation label", address: "123 Example St" } };
assert.equal(projectQueueRow({ ...record, intake: {}, workingState: EMPTY_WORKING_STATE, correlation }, actor).displayName, "Correlation label");
assert.equal(projectQueueRow({ ...record, correlation }, actor).displayName, "Current name", "Canonical decisions outrank correlation labels");
assert.equal(projectQueueRow({ ...record, workingState: cleared, correlation }, actor).displayName, "Opportunity", "Human clear also suppresses correlation fallback");
// Both native/internal and upstream receipts retain the selected location. Structured
// components take precedence; missing parts may come only from that same receipt.
for (const [candidate, expected] of [
  [{ name: "Structured", address: "1 Example St, Dover, DE 19901", city: "Phoenix", state: "AZ" }, ["Phoenix", "AZ"]],
  [{ name: "Address only", address: "1 Example St, Suite 2, Dover, de 19901-1234" }, ["Dover", "DE"]],
  [{ name: "Partial structured", city: "Phoenix", address: "1 Example St, Phoenix, AZ 85001" }, ["Phoenix", "AZ"]],
  [{ name: "City only", city: "  Tempe  " }, ["Tempe", ""]],
  [{ name: "State only", state: "AZ", address: "123 Example St" }, ["", "AZ"]],
  [{ name: "Empty components", city: " ", state: "", address: "1 Example St, Dover, DE 19901" }, ["Dover", "DE"]],
  [{ name: "Incomplete address", address: "1 Example St, Dover" }, ["", ""]],
  [{ name: "Ambiguous address", address: "1 Example St Phoenix AZ 85001" }, ["", ""]],
  [{ name: "Unavailable" }, ["", ""]],
] as const) {
  const receipt = { candidateReference: "locality-candidate", selectedCandidate: candidate };
  for (const captured of [opportunityCorrelation(receipt, null), opportunityCorrelation(null, receipt)]) {
    const serialized = JSON.stringify(captured);
    for (const workingState of [EMPTY_WORKING_STATE, state]) {
      const projected = projectQueueRow({ ...record, workingState, correlation: captured }, actor);
      assert.deepEqual([projected.city, projected.state], expected);
    }
    let edited = state;
    let editRevision = revision;
    for (const fieldId of ["business_city", "business_state", "legal_city", "legal_state"] as const) {
      edited = changeOpportunityField({ context, state: edited, actor: { id: actor.userId, name: "QA" }, now: "2026-09-25T12:00:00Z", currentRevision: editRevision, request: { operationId: randomUUID(), expectedRevision: editRevision++, kind: "edit", fieldId, value: "" } }).state;
    }
    const projected = projectQueueRow({ ...record, workingState: edited, correlation: captured, status: "closed", closureReason: "Other" }, actor);
    assert.deepEqual([projected.city, projected.state], expected, "Working Value clears do not change saved locality");
    assert.equal(projected.closureReason, "Other");
    assert.equal(JSON.stringify(captured), serialized, "Projection never rewrites saved correlation");
  }
}
const upstreamPartial = { candidateReference: "upstream", selectedCandidate: { name: "Selected", city: "Phoenix" } };
const internalOther = { candidateReference: "internal", selectedCandidate: { name: "Other", state: "DE" } };
const selectedOnly = projectQueueRow({ ...record, correlation: opportunityCorrelation(upstreamPartial, internalOther) }, actor);
assert.deepEqual([selectedOnly.city, selectedOnly.state], ["Phoenix", ""], "Do not combine separate selection receipts");
const rows = [row, { ...row, id: randomUUID(), status: "New" as const, waitingOn: "Two of Swords" as const }, { ...row, id: randomUUID(), archived: true }];
assert.equal(filterOpportunityQueue(rows, defaultQueueFilters, actor.userId, "2026-09-25").length, 2);
assert.equal(filterOpportunityQueue(rows, { ...defaultQueueFilters, filters: [{ key: "archived", value: "Archived" }] }, actor.userId, "2026-09-25").length, 1);
assert.equal(filterOpportunityQueue(rows, { ...defaultQueueFilters, filters: [{ key: "status", value: "New" }, { key: "status", value: "Follow-up" }, { key: "waitingOn", value: "Merchant" }] }, actor.userId, "2026-09-25").length, 1, "OR within, AND across");
assert.equal(filterOpportunityQueue(rows, { ...defaultQueueFilters, filters: [{ key: "assignee", value: UNASSIGNED }] }, actor.userId, "2026-09-25").length, 2);
assert.equal(filterOpportunityQueue(rows, { ...defaultQueueFilters, lensId: "mine" }, actor.userId, "2026-09-25").length, 0, "Assigned to me is not Owned by me");
assert.equal(inDateWindow("2026-08-27", "30d", "", "", "2026-09-25"), true);
assert.equal(inDateWindow("2026-08-26", "30d", "", "", "2026-09-25"), false);
assert.equal(inDateWindow("2026-09-26", "30d", "", "", "2026-09-25"), false);
assert.equal(inDateWindow("2026-01-01", "custom", "", "2026-01-01", "2026-09-25"), true);
// Any time is an independent date predicate over existing Phoenix day keys.
const old = { ...row, id: "old", lastActivityAt: "2020-01-01", assignee: { id: actor.userId, name: "QA", initials: "QA" } };
const other = { ...old, id: "other", assignee: { id: "other-user", name: "Other", initials: "O" }, status: "New" as const };
const archived = { ...old, id: "archive", archived: true };
const datedRows = [old, other, archived, row];
const anyTime = { ...defaultQueueFilters, datePreset: "any" as const };
assert.deepEqual(filterOpportunityQueue(datedRows, anyTime, actor.userId, "2026-09-25").map(r => r.id), [old.id, other.id, row.id], "All + Any time preserves authorized input order and excludes archived rows");
assert.deepEqual(filterOpportunityQueue(datedRows, { ...anyTime, lensId: "mine" }, actor.userId, "2026-09-25").map(r => r.id), [old.id], "Any time retains Assigned to me");
assert.deepEqual(filterOpportunityQueue(datedRows, { ...anyTime, filters: [{ key: "archived", value: "Archived" }, { key: "waitingOn", value: "Merchant" }] }, actor.userId, "2026-09-25").map(r => r.id), [archived.id], "Any time retains archive and secondary filters");
assert.deepEqual(filterOpportunityQueue(datedRows, { ...anyTime, lensId: "follow-up", filters: [{ key: "assignee", value: UNASSIGNED }] }, actor.userId, "2026-09-25").map(r => r.id), [row.id], "Quick and secondary filters still compose with Any time");
assert.deepEqual(filterOpportunityQueue(datedRows, defaultQueueFilters, actor.userId, "2026-09-25").map(r => r.id), [row.id], "Reset still means 30 days");
assert.equal(inDateWindow("2026-09-24", "today", "", "", "2026-09-24"), true, "Already projected day is not shifted again");
assert.equal(inDateWindow("2026-09-18", "7d", "", "", "2026-09-24"), true);
assert.equal(inDateWindow("2026-09-17", "7d", "", "", "2026-09-24"), false);
assert.equal(inDateWindow("2026-09-24", "custom", "2026-09-24", "2026-09-24", "2026-09-25"), true);
for (const change of [{ kind: "status", status: "Application created" }, { kind: "status", status: "Closed" }, { kind: "status", status: "Closed", reason: "" }, { kind: "waiting", waiting: "Application" }, { kind: "owner", userId: "wrong" }, { kind: "assignee" }, { kind: "unarchive" }]) assert.throws(() => parseOperationalRequest({ expectedRevision: 0, change }));
assert.deepEqual(parseOperationalRequest({ expectedRevision: 1, change: { kind: "owner", userId: null } }).change, { kind: "owner", userId: null });
assert.deepEqual(parseOperationalRequest({ expectedRevision: 1, change: { kind: "status", status: "Closed", reason: "Other" } }).change, { kind: "status", status: "Closed", reason: "Other" });
for (const expectedRevision of [-1, 0.5, NaN, "0"]) assert.throws(() => parseOperationalRequest({ expectedRevision, change: { kind: "archive" } }));
assert.deepEqual(operationalCapabilities("admin", actor.userId, { ownerUserId: null, assigneeUserId: null, status: "application_created" }), { assign: true, archive: true, status: false, waiting: false });
assert.deepEqual(operationalCapabilities("standard", randomUUID(), record), { assign: false, archive: false, status: false, waiting: false });
assert.equal(operationalCapabilities("standard", actor.userId, { ...record, status: "closed" }).waiting, false);
console.log("PASS: effective queue projection/clear, date boundaries, filters, null responsibility, command validation, lifecycle capability display. Database authority/concurrency not exercised.");
