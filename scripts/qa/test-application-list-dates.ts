import assert from "node:assert/strict";
import { DEFAULT_LIST_DATE_RANGE, isInListDateRange, restoreListDateRange, type ListDateRange } from "../../lib/list-date-range";
import { restoreApplicationQueueFilters } from "../../app/dashboard/applications/application-queue-return";
import { filterApplicationQueueRows, getDefaultApplicationQueueFilterState, type ApplicationQueueFilterRow, type ApplicationQueueFilterState } from "../../modules/applications/application-queue-filters";

const today = "2026-10-09";
const preset = (value: ListDateRange["preset"]): ListDateRange => ({ preset: value, from: "", to: "" });
assert.equal(isInListDateRange("2026-10-10T06:59:59Z", preset("today"), today), true, "Phoenix day includes UTC next-day instants");
assert.equal(isInListDateRange("2026-10-09T06:59:59Z", preset("today"), today), false);
assert.equal(isInListDateRange("2026-10-10T07:00:00Z", preset("today"), today), false);
for (const [range, boundary] of [["7d", "2026-10-03"], ["30d", "2026-09-10"]] as const) {
  assert.equal(isInListDateRange(`${boundary}T07:00:00Z`, preset(range), today), true);
  assert.equal(isInListDateRange(`${boundary}T06:59:59Z`, preset(range), today), false);
}
const custom: ListDateRange = { preset: "custom", from: "2026-09-10", to: "2026-09-11" };
assert.equal(isInListDateRange("2026-09-12T06:59:59Z", custom, today), true, "custom end is inclusive in Phoenix");
assert.equal(isInListDateRange("2026-09-12T07:00:00Z", custom, today), false);
assert.equal(isInListDateRange("2020-01-01T00:00:00Z", preset("any"), today), true);
const base: ApplicationQueueFilterRow = { id: "recent", status: "draft", assigneeUserId: "me", ownerUserId: "owner", waitingOn: "payline", packageFilterValue: "fiserv", sourceFilterValue: "unknown", documentFilterValue: "none" };
const rows = [
  { ...base, lastActivityAt: "2026-10-09T12:00:00Z" },
  { ...base, id: "old", lastActivityAt: "2020-01-01T12:00:00Z" },
  { ...base, id: "other", assigneeUserId: "other", lastActivityAt: "2026-10-09T12:00:00Z" }
];
const run = (state: ApplicationQueueFilterState) => filterApplicationQueueRows(rows, state, "me").filter((r) => isInListDateRange(r.lastActivityAt, state.date ?? DEFAULT_LIST_DATE_RANGE, today)).map((r) => r.id);
const state = getDefaultApplicationQueueFilterState("standard");
assert.deepEqual(run(state), ["recent"]);
assert.deepEqual(run({ ...state, date: preset("any") }), ["recent", "old"], "Any time does not clear Assigned to me");
assert.deepEqual(run({ ...state, quick: null }), ["recent", "other"], "All does not clear the date restriction");
assert.deepEqual(run({ quick: null, advanced: [], date: preset("any") }), rows.map((r) => r.id), "unrestricted authorized cohort and order restored, including old rows");
assert.deepEqual(run({ quick: null, advanced: [{ key: "assignee", value: "other" }], date: preset("any") }), ["other"]);
assert.equal(rows.length, 3, "filtering never changes denominator");
const legacy = restoreApplicationQueueFilters(JSON.stringify({ quick: null, advanced: [{ key: "waitingOn", value: null }] }), "standard").state;
assert.equal(legacy.quick, null, "explicit retained All overrides role default");
assert.deepEqual(legacy.advanced, [{ key: "waitingOn", value: null }]);
assert.deepEqual(legacy.date, DEFAULT_LIST_DATE_RANGE);
assert.deepEqual(restoreApplicationQueueFilters(JSON.stringify({ ...state, date: custom }), "standard").state.date, custom);
for (const bad of [null, {}, { preset: "custom", from: "2026-02-30", to: "" }, { preset: "custom", from: "2026-10-10", to: "2026-10-09" }, { preset: "never" }]) assert.deepEqual(restoreListDateRange(bad), DEFAULT_LIST_DATE_RANGE);
console.log("Application list date boundaries, independent filters, denominator and retention passed.");
