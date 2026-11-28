import { DEFAULT_LIST_DATE_RANGE } from "../../lib/list-date-range";
import assert from "node:assert/strict";

import {
  APPLICATION_QUEUE_DOCUMENT_OPTIONS,
  APPLICATION_QUEUE_SOURCE_LABELS,
  APPLICATION_QUEUE_SOURCE_OPTIONS,
  APPLICATION_QUEUE_PACKAGE_OPTIONS,
  hasApplicationQueuePacketSource,
  addApplicationQueueFilter,
  classifyApplicationDocuments,
  clearApplicationQueueFilters,
  deriveApplicationQueuePackageOptions,
  deriveApplicationQueuePersonOptions,
  filterApplicationQueueRows,
  getDefaultApplicationQueueFilterState,
  normalizeApplicationQueuePackage,
  normalizeApplicationQueueSource,
  removeApplicationQueueFilter,
  toggleApplicationQueueQuickFilter,
  type ApplicationQueueFilterRow,
  type ApplicationQueueFilterState
} from "@/modules/applications/application-queue-filters";

type TestRow = ApplicationQueueFilterRow & { marker: string };

const rows: TestRow[] = [
  {
    id: "one",
    marker: "first",
    status: "draft",
    assigneeUserId: "current-user",
    ownerUserId: "owner-a",
    waitingOn: "payline",
    packageFilterValue: "pre_application",
    sourceFilterValue: "individual_packet",
    documentFilterValue: "complete"
  },
  {
    id: "two",
    marker: "second",
    status: "in_review",
    assigneeUserId: "other-user",
    ownerUserId: "owner-b",
    waitingOn: "merchant",
    packageFilterValue: "fiserv",
    sourceFilterValue: "evergreen_online_form",
    documentFilterValue: "partial"
  },
  {
    id: "three",
    marker: "third",
    status: "draft",
    assigneeUserId: "other-user",
    ownerUserId: "owner-a",
    waitingOn: null,
    packageFilterValue: "legacy_application_packet",
    sourceFilterValue: "unknown",
    documentFilterValue: "missing"
  },
  {
    id: "four",
    marker: "fourth",
    status: "live",
    assigneeUserId: "current-user",
    ownerUserId: "owner-c",
    waitingOn: "merchant",
    packageFilterValue: "package_not_selected",
    sourceFilterValue: "unknown",
    documentFilterValue: "none"
  }
];

const adminDefault = getDefaultApplicationQueueFilterState("admin");
const standardDefault = getDefaultApplicationQueueFilterState("standard");
assert.deepEqual(adminDefault, { quick: null, advanced: [], date: DEFAULT_LIST_DATE_RANGE });
assert.deepEqual(standardDefault, { quick: "assigned_to_me", advanced: [], date: DEFAULT_LIST_DATE_RANGE });
assert.deepEqual(clearApplicationQueueFilters("admin"), adminDefault);
assert.deepEqual(clearApplicationQueueFilters("standard"), standardDefault);

const sameDimension: ApplicationQueueFilterState = {
  quick: null,
  advanced: [
    { key: "status", value: "draft" },
    { key: "status", value: "in_review" }
  ]
};
assert.deepEqual(
  filterApplicationQueueRows(rows, sameDimension, "current-user").map((row) => row.id),
  ["one", "two", "three"],
  "same-dimension values must use OR without changing source order"
);

const acrossDimensions: ApplicationQueueFilterState = {
  quick: null,
  advanced: [
    { key: "status", value: "draft" },
    { key: "owner", value: "owner-a" },
    { key: "waitingOn", value: "payline" }
  ]
};
assert.deepEqual(
  filterApplicationQueueRows(rows, acrossDimensions, "current-user").map(
    (row) => row.id
  ),
  ["one"],
  "different dimensions must use AND"
);

let quickState = toggleApplicationQueueQuickFilter(adminDefault, "assigned_to_me");
assert.equal(quickState.quick, "assigned_to_me");
quickState = toggleApplicationQueueQuickFilter(quickState, "waiting_on_payline");
assert.equal(quickState.quick, "waiting_on_payline", "a new quick filter replaces the old one");
quickState = toggleApplicationQueueQuickFilter(quickState, "waiting_on_payline");
assert.equal(quickState.quick, null, "clicking the active quick filter clears it");

const quickAndAdvanced: ApplicationQueueFilterState = {
  quick: "waiting_on_merchant",
  advanced: [{ key: "status", value: "in_review" }]
};
assert.deepEqual(
  filterApplicationQueueRows(rows, quickAndAdvanced, "current-user").map(
    (row) => row.id
  ),
  ["two"]
);

const contradictory: ApplicationQueueFilterState = {
  quick: "assigned_to_me",
  advanced: [{ key: "assignee", value: "other-user" }]
};
assert.deepEqual(filterApplicationQueueRows(rows, contradictory, "current-user"), []);
assert.deepEqual(
  filterApplicationQueueRows(rows, standardDefault, "current-user").map(
    (row) => row.id
  ),
  ["one", "four"],
  "Assigned to me must use the stable assignee ID only"
);

assert.equal(classifyApplicationDocuments({ requestedCount: 3, receivedCount: 3 }), "complete");
assert.equal(classifyApplicationDocuments({ requestedCount: 3, receivedCount: 5 }), "complete");
assert.equal(classifyApplicationDocuments({ requestedCount: 3, receivedCount: 1 }), "partial");
assert.equal(classifyApplicationDocuments({ requestedCount: 3, receivedCount: 0 }), "missing");
assert.equal(classifyApplicationDocuments({ requestedCount: 0, receivedCount: 0 }), "none");
assert.deepEqual(
  APPLICATION_QUEUE_DOCUMENT_OPTIONS.map((option) => option.value),
  ["complete", "partial", "missing", "none"],
  "Documents must not expose the v0 fixture-only requested state"
);

assert.equal(
  normalizeApplicationQueuePackage({
    runtimePackageKey: "fiserv",
    productType: "payment_processing"
  }),
  "fiserv"
);
assert.equal(
  normalizeApplicationQueuePackage({
    runtimePackageKey: null,
    productType: "payment_processing"
  }),
  "legacy_application_packet"
);
assert.equal(
  normalizeApplicationQueuePackage({ runtimePackageKey: null, productType: "other" }),
  "package_not_selected"
);
assert.deepEqual(
  deriveApplicationQueuePackageOptions(rows).map((option) => option.value),
  [
    "pre_application",
    "fiserv",
    "legacy_application_packet",
    "package_not_selected"
  ]
);

assert.equal(
  normalizeApplicationQueueSource({
    sourceType: "individual_packet",
    hasIndividualPacketCompletionLink: false
  }),
  "individual_packet"
);
assert.equal(
  normalizeApplicationQueueSource({
    sourceType: "evergreen_online_form",
    hasIndividualPacketCompletionLink: false
  }),
  "evergreen_online_form"
);
assert.equal(
  normalizeApplicationQueueSource({
    sourceType: "unknown",
    hasIndividualPacketCompletionLink: true
  }),
  "individual_packet"
);
assert.equal(
  normalizeApplicationQueueSource({
    sourceType: "unknown",
    hasIndividualPacketCompletionLink: false
  }),
  "unknown"
);

// Canonical origin is durable even though its runtime is an individual packet.
// These are reporting classifications; runtime session/access types stay intact.
const sourceCohorts = [
  { id: "canonical-online", draftData: { applicationEntry: { kind: "online_form", formId: "source", formVersion: 1 } }, sourceType: "individual_packet", hasIndividualPacketCompletionLink: true },
  { id: "internal-packet", draftData: {}, sourceType: "individual_packet", hasIndividualPacketCompletionLink: true },
  { id: "legacy-reusable", draftData: {}, sourceType: "evergreen_online_form", hasIndividualPacketCompletionLink: false },
  { id: "manual", draftData: {}, sourceType: null, hasIndividualPacketCompletionLink: false },
  { id: "opportunity", fromOpportunity: true, sourceType: null, hasIndividualPacketCompletionLink: false },
  { id: "opportunity-packet", fromOpportunity: true, sourceType: "individual_packet", hasIndividualPacketCompletionLink: true },
  { id: "snapshot-online", formSnapshot: { sourceMetadata: { createdFrom: "online_form" } }, sourceType: "individual_packet", hasIndividualPacketCompletionLink: true }
];
const classifiedSources = sourceCohorts.map((cohort) => ({
  ...rows[0],
  id: cohort.id,
  sourceFilterValue: normalizeApplicationQueueSource(cohort)
}));
for (const [value, expected] of [
  ["evergreen_online_form", ["canonical-online", "legacy-reusable", "snapshot-online"]],
  ["individual_packet", ["internal-packet"]],
  ["unknown", ["manual"]],
  ["opportunity", ["opportunity", "opportunity-packet"]]
] as const) {
  assert.deepEqual(
    filterApplicationQueueRows(classifiedSources, {
      quick: null, advanced: [{ key: "source", value }]
    }, "current-user").map((row) => row.id),
    expected
  );
}
assert.equal(normalizeApplicationQueueSource({
  draftData: sourceCohorts[0].draftData,
  sourceType: null,
  hasIndividualPacketCompletionLink: false
}), "evergreen_online_form", "Origin survives without source or session continuity");

const people = [
  {
    assigneeUserId: "assignee-a",
    assigneeName: " Alex Smith ",
    assigneeEmail: "alex.one@example.com",
    ownerUserId: "owner-a",
    ownerName: "Owner One",
    ownerEmail: "owner.one@example.com"
  },
  {
    assigneeUserId: "assignee-b",
    assigneeName: "Alex Smith",
    assigneeEmail: "alex.two@example.com",
    ownerUserId: "owner-b",
    ownerName: null,
    ownerEmail: "owner.two@example.com"
  },
  {
    assigneeUserId: "assignee-a",
    assigneeName: "Alex Smith",
    assigneeEmail: "alex.one@example.com",
    ownerUserId: "owner-a",
    ownerName: "Owner One",
    ownerEmail: "owner.one@example.com"
  }
];
const assignees = deriveApplicationQueuePersonOptions(people, "assignee");
const owners = deriveApplicationQueuePersonOptions(people, "owner");
assert.deepEqual(
  assignees,
  [
    { value: "assignee-a", label: "Alex Smith (alex.one@example.com)" },
    { value: "assignee-b", label: "Alex Smith (alex.two@example.com)" }
  ],
  "duplicate names must retain stable IDs and be visibly disambiguated"
);
assert.deepEqual(
  owners,
  [
    { value: "owner-a", label: "Owner One" },
    { value: "owner-b", label: "owner.two@example.com" }
  ],
  "Owner and Assignee identities must remain separate"
);

const completeSourcePeople = deriveApplicationQueuePersonOptions(
  [...people, {
    assigneeUserId: "filtered-out-person",
    assigneeName: "Visible before filtering",
    assigneeEmail: "source@example.com",
    ownerUserId: "filtered-out-owner",
    ownerName: "Source Owner",
    ownerEmail: "source-owner@example.com"
  }],
  "assignee"
);
assert.ok(
  completeSourcePeople.some((option) => option.value === "filtered-out-person"),
  "person options must derive from the complete authorized source, not filtered rows"
);

let removable = addApplicationQueueFilter(adminDefault, {
  key: "status",
  value: "draft"
});
removable = addApplicationQueueFilter(removable, {
  key: "status",
  value: "in_review"
});
removable = removeApplicationQueueFilter(removable, 0);
assert.deepEqual(removable.advanced, [{ key: "status", value: "in_review" }]);
assert.deepEqual(clearApplicationQueueFilters("admin"), adminDefault);

console.log("Application queue filter contract checks passed.");

assert.deepEqual(APPLICATION_QUEUE_SOURCE_OPTIONS.map((option) => option.label),
  ["Partner API", "Individual packet", "Reusable online form", "Opportunity", "Unknown source"]);
for (const cohort of sourceCohorts) {
  assert.ok(APPLICATION_QUEUE_SOURCE_LABELS[normalizeApplicationQueueSource(cohort)]);
}
assert.deepEqual(deriveApplicationQueuePackageOptions([]), []);
assert.deepEqual(deriveApplicationQueuePackageOptions([{ packageFilterValue: "fiserv" }]),
  [{ value: "fiserv", label: "Full Standard Application" }]);
assert.deepEqual(deriveApplicationQueuePackageOptions(APPLICATION_QUEUE_PACKAGE_OPTIONS.map((option) =>
  ({ packageFilterValue: option.value as TestRow["packageFilterValue"] }))), APPLICATION_QUEUE_PACKAGE_OPTIONS);
assert.deepEqual(filterApplicationQueueRows(classifiedSources.map((row, i) => ({
  ...row, packageFilterValue: i === 5 ? "fiserv" : "pre_application"
})), { quick: null, advanced: [
  { key: "source", value: "opportunity" }, { key: "package", value: "fiserv" }
] }, "current-user").map((row) => row.id), ["opportunity-packet"]);
assert.deepEqual(filterApplicationQueueRows(rows, { quick: null, advanced: [
  { key: "package", value: "cardconnect" }
] }, "current-user"), [], "a retained absent package is not reinterpreted or cleared");
// Completion eligibility must be identical to the prior source-only/link predicate,
// irrespective of the new creation-origin classification.
for (const sourceType of [null, "individual_packet", "evergreen_online_form", "future_source"]) {
  for (const hasIndividualPacketCompletionLink of [false, true]) {
    const expected = sourceType === "individual_packet" ||
      (sourceType !== "evergreen_online_form" && hasIndividualPacketCompletionLink);
    assert.equal(hasApplicationQueuePacketSource({ sourceType, hasIndividualPacketCompletionLink }), expected);
  }
}

assert.equal(normalizeApplicationQueueSource({ createdByCallerId: "caller", sourceType: "individual_packet", hasIndividualPacketCompletionLink: true }), "partner_api");
const unassigned = { ...rows[0], ownerUserId: null, assigneeUserId: null };
assert.deepEqual(filterApplicationQueueRows([unassigned], { ...getDefaultApplicationQueueFilterState("admin"), advanced: [{ key: "owner", value: null }, { key: "assignee", value: null }] }, "current-user"), [unassigned]);
