import assert from "node:assert/strict";
import { registrationStanding } from "@/modules/opportunities/registration-standing";
import { readEnrichmentEvidence, type EnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { registrationFixture, registrationReport } from "./registration-standing-fixture";

const fixture = registrationFixture("registration-multiple");
const before = JSON.stringify(fixture);
const result = registrationStanding(readEnrichmentEvidence(fixture));
assert.deepEqual(result.rows.map(({ jurisdiction, standing, source, conflict }) => ({ jurisdiction, standing, source, conflict })), [
  { jurisdiction: "Delaware", standing: "Unknown", source: "DE Registry", conflict: false },
  { jurisdiction: "Illinois", standing: "Inactive (Dissolved; Revoked)", source: "IL Registry", conflict: false },
]);
assert.equal(result.notice, "");
assert.equal(JSON.stringify(fixture), before, "The display projection cannot mutate persisted evidence");

const project = (observations: EnrichmentEvidence["observations"], limitations: string[] = []) => registrationStanding(readEnrichmentEvidence({ version: 2, observations, limitations }));
assert.equal(project([registrationReport("AZ", "constructor")]).rows[0].standing, "constructor", "Unknown labels must not use inherited object properties");
for (const [status, expected] of [["active", "Active"], ["inactive", "Inactive"], ["dissolved", "Dissolved"], ["revoked", "Revoked"], ["unknown", "Unknown"], ["pending review", "pending review"], [undefined, "Status not reported"]]) {
  assert.equal(project([registrationReport("AZ", status)]).rows[0].standing, expected);
}
assert.match(registrationStanding(null).notice, /unavailable/);
assert.match(project([]).notice, /No registration evidence reported/);
assert.match(project([], ["Middesk acquisition is incomplete"]).notice, /incomplete/);
assert.match(project(fixture.observations, ["Observation limit reached"]).notice, /may not show every registration or disagreement/);
assert.equal(project(fixture.observations, ["Business website is unavailable"]).notice, "", "Unrelated partial outcome is not incomplete registration evidence");

const report = registrationReport("IL", "inactive");
const duplicate = structuredClone(report);
duplicate.provenance = { surface: "rest", responseId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" };
const deduped = project([report, duplicate]);
assert.equal(deduped.rows.length, 1);
assert.deepEqual(deduped.rows[0].responseIds, [report.provenance!.responseId, duplicate.provenance.responseId]);
const ambiguousDisplay = project([registrationReport("IL", "inactive", { sub_status: "revoked" }), registrationReport("IL", "Inactive (Revoked)")]);
assert.equal(ambiguousDisplay.rows.length, 2, "Equal formatted text cannot erase distinct status evidence");
assert(ambiguousDisplay.rows.every(row => row.conflict));
for (const competing of [registrationReport("IL", "active"), registrationReport("IL", "unknown"), registrationReport("IL", "inactive", { sub_status: "DISSOLVED" })]) {
  const original = registrationReport("IL", "inactive", { sub_status: "REVOKED" });
  const rows = project([original, competing]).rows;
  assert.equal(rows.length, 2);
  assert(rows.every(row => row.conflict), "Disagreement in status or reported substatus stays visible");
  assert.deepEqual(project([competing, original]).rows, rows, "No first/last provider report wins");
}
const distinct = registrationReport("IL", "active");
distinct.providerId = "different-filing";
assert(project([report, distinct]).rows.every(row => !row.conflict), "Different filings are not a single conflicting registration");
const noId = registrationReport("IL", "inactive", { file_number: "ABC" });
delete noId.providerId;
assert(project([noId, { ...noId, attributes: { ...noId.attributes, status: "active" } }]).rows.every(row => row.conflict));
const noIdentity = registrationReport("IL", "inactive");
delete noIdentity.providerId;
assert.equal(project([noIdentity, noIdentity]).rows.length, 2, "Do not silently merge unidentified filings");

const unmapped = project([registrationReport("", "revoked", { jurisdiction: "FOREIGN" })]).rows[0];
assert.equal(unmapped.jurisdiction, "Jurisdiction not reported");
assert.equal(unmapped.source, "");
const missingJurisdiction = { ...report, attributes: { status: "inactive" } };
assert(project([report, missingJurisdiction]).rows.every(row => !row.conflict), "Absent jurisdiction is not a contradictory jurisdiction");
assert(project([report, { ...report, attributes: { state: "DE", status: "inactive" } }]).rows.every(row => row.conflict), "Contradictory jurisdictions on one filing stay qualified");
const foreign = project([registrationReport("CA", "active", { country_code: "CA" })]).rows[0];
assert.equal(foreign.jurisdiction, "CA, CA");
assert.equal(foreign.source, "", "Do not turn a non-US jurisdiction into California Registry");
assert.equal(project([{ ...report, attributes: { ...report.attributes, submitted: true } }]).rows.length, 0);
const missing = project([registrationReport("IL", undefined, { status_details: "Revoked" })]).rows[0];
assert.equal(missing.standing, "Status not reported (Revoked)", "Do not infer an inactive status from details");
assert.equal(readEnrichmentEvidence({ version: 3, observations: [], limitations: [] }), null);
assert.equal(project([registrationReport("IL", "12-3456789")]).rows[0].standing, "Status not reported", "Use the existing sensitive-value read boundary");
console.log("PASS: registration jurisdictions, statuses, missing/incomplete evidence, conflicts, duplicate provenance, source attribution and immutable inputs.");
