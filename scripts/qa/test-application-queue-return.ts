import { DEFAULT_LIST_DATE_RANGE } from "../../lib/list-date-range";
import assert from "node:assert/strict";
import { mock } from "node:test";
import {
  applicationQueueFilterStorageKey,
  restoreApplicationQueueFilters,
  subscribeToApplicationQueueReturns
} from "../../app/dashboard/applications/application-queue-return";
import {
  filterApplicationQueueRows,
  getDefaultApplicationQueueFilterState,
  type ApplicationQueueFilterRow,
  type ApplicationQueueFilterState
} from "../../modules/applications/application-queue-filters";

mock.timers.enable({ apis: ["setTimeout"] });
try {
  const browser = new EventTarget();
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  let refreshes = 0;
  const mount = () => subscribeToApplicationQueueReturns(() => { refreshes++; }, browser, page);
  const emit = (type: string) => browser.dispatchEvent(new Event(type));
  const visibility = (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };

  // React Strict Mode setup/cleanup/setup must still cause only one entry refresh.
  mount()();
  let dispose = mount();
  emit("focus");
  emit("pageshow");
  mock.timers.tick(0);
  assert.equal(refreshes, 1, "entry and overlapping browser signals coalesce");

  for (let i = 0; i < 5; i++) {
    emit("focus");
    emit("pageshow");
    visibility("visible");
    mock.timers.tick(0);
  }
  mock.timers.tick(60_000);
  assert.equal(refreshes, 1, "remaining visible causes no repeat refresh or polling");

  emit("blur");
  visibility("hidden");
  emit("focus");
  mock.timers.tick(0);
  assert.equal(refreshes, 1, "hidden documents do not refresh");
  visibility("visible");
  emit("focus");
  emit("pageshow");
  mock.timers.tick(0);
  assert.equal(refreshes, 2, "tab return refreshes once");

  emit("blur");
  emit("focus");
  emit("blur");
  emit("focus");
  mock.timers.tick(0);
  assert.equal(refreshes, 3, "window returns without visibility changes coalesce");

  emit("pagehide");
  emit("pageshow");
  emit("focus");
  mock.timers.tick(0);
  assert.equal(refreshes, 4, "restored browser documents refresh once");

  emit("blur");
  emit("focus");
  visibility("hidden");
  mock.timers.tick(0);
  assert.equal(refreshes, 4, "leaving before a scheduled refresh cancels its work");
  visibility("visible");
  dispose();
  mock.timers.tick(0);
  emit("blur");
  emit("focus");
  emit("pagehide");
  emit("pageshow");
  visibility("hidden");
  visibility("visible");
  mock.timers.tick(0);
  assert.equal(refreshes, 4, "cleanup cancels the timer and every event listener");

  dispose = mount();
  mock.timers.tick(0);
  assert.equal(refreshes, 5, "a new queue mount requests fresh data on entry");
  dispose();
  visibility("hidden");
  dispose = mount();
  mock.timers.tick(0);
  assert.equal(refreshes, 5, "a background mount waits for return");
  visibility("visible");
  mock.timers.tick(0);
  assert.equal(refreshes, 6);
  dispose();
} finally {
  mock.timers.reset();
}

const selected: ApplicationQueueFilterState = {
  date: DEFAULT_LIST_DATE_RANGE,
  quick: "assigned_to_me",
  advanced: [{ key: "status", value: "in_progress" }, { key: "waitingOn", value: null }]
};
// Only filter selections are serialized, independent of the changing rows.
const tabStorage = new Map<string, string>();
const key = applicationQueueFilterStorageKey("org-a", "user-a", "admin");
tabStorage.set(key, JSON.stringify(selected));
const restored = restoreApplicationQueueFilters(tabStorage.get(key) ?? null, "admin").state;
assert.deepEqual(restored, selected, "selections round-trip across a queue remount");
assert.notEqual(restored, selected);
const row: ApplicationQueueFilterRow = {
  id: "application-a", status: "in_progress", assigneeUserId: "user-a", ownerUserId: "user-a",
  waitingOn: null, packageFilterValue: "fiserv", sourceFilterValue: "individual_packet", documentFilterValue: "none"
};
assert.equal(filterApplicationQueueRows([row], restored, "user-a").length, 1);
assert.equal(filterApplicationQueueRows([{ ...row, status: "submitted" }], restored, "user-a").length, 0,
  "fresh rows are refiltered; retaining selections must not retain obsolete results");
assert.deepEqual(restored, selected, "data refresh does not clear selections");

for (const [org, user, role] of [
  ["org-b", "user-a", "admin"], ["org-a", "user-b", "admin"], ["org-a", "user-a", "standard"]
] as const) {
  const otherKey = applicationQueueFilterStorageKey(org, user, role);
  assert.notEqual(otherKey, key);
  assert.deepEqual(restoreApplicationQueueFilters(tabStorage.get(otherKey) ?? null, role).state, getDefaultApplicationQueueFilterState(role));
}
for (const stored of [null, "broken", "null", "{}", '{"quick":"invalid","advanced":[]}',
  '{"quick":null,"advanced":[null]}', '{"quick":null,"advanced":[{"key":"unknown","value":"x"}]}',
  '{"quick":null,"advanced":[{"key":"status","value":{}}]}']) {
  assert.deepEqual(restoreApplicationQueueFilters(stored, "standard").state, getDefaultApplicationQueueFilterState("standard"));
}
const cleared = getDefaultApplicationQueueFilterState("admin");
tabStorage.set(key, JSON.stringify(cleared));
assert.deepEqual(restoreApplicationQueueFilters(tabStorage.get(key)!, "admin").state, cleared, "cleared filters remain cleared on return");

console.log("Application queue return and filter retention checks passed.");

const retained = { date: { preset: "any", from: "", to: "" }, quick: "waiting_on_merchant", advanced: [
  { key: "package", value: "cardconnect" },
  { key: "source", value: "evergreen_online_form" },
  { key: "source", value: "individual_packet" },
  { key: "waitingOn", value: null }
] };
const obsolete = { ...retained, advanced: [
  ...retained.advanced, { key: "source", value: "manual_internal" }
] };
const cleaned = restoreApplicationQueueFilters(JSON.stringify(obsolete), "standard");
assert.equal(cleaned.removedObsoleteSource, true);
assert.deepEqual(cleaned.state, retained, "only the obsolete source selection is removed");
const reopened = restoreApplicationQueueFilters(JSON.stringify(cleaned.state), "standard");
assert.equal(reopened.removedObsoleteSource, false, "cleaned persisted state does not repeat the notice");
assert.deepEqual(reopened.state, retained);
assert.equal(restoreApplicationQueueFilters("malformed", "admin").removedObsoleteSource, false);
