import assert from "node:assert/strict";
import {
  filterOnlineForms,
  onlineFormListStatus,
} from "../../modules/online-forms/list-filters";
import { DEFAULT_LIST_DATE_RANGE } from "../../lib/list-date-range";

const base = {
  id: "recent",
  name: "Spring partner",
  publicTitle: "Merchant intake",
  slug: "spring-link",
  status: "published",
  archivedAt: null,
  updatedAt: new Date("2026-10-09T12:00:00Z"),
  packetPackage: "fiserv",
  assignedAgentUserName: "Jordan Tate",
  assignedAgentUserEmail: "jordan@example.test",
};
const rows = [
  base,
  { ...base, id: "boundary", updatedAt: new Date("2026-09-10T07:00:00Z") },
  {
    ...base,
    id: "old",
    updatedAt: new Date("2026-09-10T06:59:59Z"),
    packetPackage: "pre_application",
  },
  {
    ...base,
    id: "draft",
    status: "draft",
    slug: null,
    assignedAgentUserName: null,
    assignedAgentUserEmail: "other@example.test",
  },
  { ...base, id: "archived", status: "archived" },
  {
    ...base,
    id: "archive-marker",
    archivedAt: new Date("2026-10-09T12:00:00Z"),
  },
  { ...base, id: "historical", status: "paused" },
];
const state: Parameters<typeof filterOnlineForms>[1] = {
  query: "",
  view: "All",
  date: DEFAULT_LIST_DATE_RANGE,
  today: "2026-10-09",
  filters: [],
};
const run = (patch: Partial<typeof state> = {}) =>
  filterOnlineForms(rows, { ...state, ...patch }).map((row) => row.id);
assert.deepEqual(
  run(),
  ["recent", "boundary", "draft", "historical"],
  "30 days uses updatedAt and excludes archives, without concealing historical status",
);
const any = { preset: "any" as const, from: "", to: "" };
assert.deepEqual(run({ date: any }), [
  "recent",
  "boundary",
  "old",
  "draft",
  "historical",
]);
assert.deepEqual(
  run({ date: any, view: "Draft" }),
  ["draft"],
  "Any time preserves the quick view",
);
assert.deepEqual(
  run({
    query: "  MERCHANT  ",
    filters: [{ key: "package", value: "pre_application" }],
  }),
  [],
  "search/package respect the date restriction",
);
assert.deepEqual(
  run({
    date: any,
    query: "spring-link",
    filters: [{ key: "package", value: "pre_application" }],
  }),
  ["old"],
  "slug search and package work together",
);
assert.deepEqual(
  run({ filters: [{ key: "owner", value: "other@example.test" }] }),
  ["draft"],
  "owner email fallback is filterable",
);
assert.deepEqual(run({ filters: [{ key: "status", value: "archived" }] }), [
  "archived",
  "archive-marker",
]);
assert.deepEqual(
  run({ view: "Published", filters: [{ key: "status", value: "archived" }] }),
  [],
  "contradictory predicates are truthful, not silently overridden",
);
assert.deepEqual(
  run({
    filters: [
      { key: "status", value: "archived" },
      { key: "status", value: "draft" },
    ],
  }),
  ["draft", "archived", "archive-marker"],
  "OR within dimensions",
);
assert.deepEqual(
  run({
    filters: [
      { key: "status", value: "draft" },
      { key: "owner", value: "Jordan Tate" },
    ],
  }),
  [],
  "AND across dimensions",
);
assert.deepEqual(
  run({ date: { preset: "custom", from: "2026-09-09", to: "2026-09-09" } }),
  ["old"],
  "Phoenix custom day boundaries are inclusive",
);
assert.equal(onlineFormListStatus(rows[5]), "archived");
assert.equal(
  rows[5].status,
  "published",
  "archive display normalization does not write source data",
);
assert.equal(rows.length, 7, "full authorized denominator remains unchanged");
assert.equal(rows[6].status, "paused", "historical status is never migrated");
console.log(
  "Online Forms date/search/package/status/owner composition, archive exclusion and historical truth passed.",
);
