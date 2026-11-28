import assert from "node:assert/strict";
import { resolveMerchantOwner } from "@/modules/merchants/owner";
import {
  filterMerchantRows,
  merchantFilterDimensions,
  merchantListPageContext,
  type MerchantListSelection,
} from "../../modules/merchants/list-presentation";
import type { MerchantListRow } from "../../modules/merchants/queries";
import { DEFAULT_LIST_DATE_RANGE } from "../../lib/list-date-range";
const today = "2026-10-09";
const recent = new Date("2026-10-09T12:00:00Z");
const base: MerchantListRow = {
  operations: { status: "boarding", statusReason: null, waitingOn: "payline", ownerUserId: "owner-a", assigneeUserId: "user-a", assigneeName: "Same Name", mid: null, revision: 0, canEdit: true, canAssign: true, statusSince: null, waitingSince: null, assigneeSince: null },
  id: "recent",
  legalName: "Legal Name",
  dbaName: "DBA",
  displayName: "DBA",
  contact: "Contact",
  businessEmail: "merchant@example.invalid",
  businessPhone: null,
  website: null,
  createdAt: recent,
  updatedAt: recent,
  lastActivityAt: recent,
  ownerFilterId: "owner-a",
  ownerSearchText: "Alex Baker",
  ownerName: "Alex Baker",
  ownerInitials: "AB",
  revenueKind: "est",
  estimatedMonthlyRecurringRevenueCents: "0",
  revenueDisplay: "$0.00/mo",
  revenueBasis: "From $50.00 approved monthly volume at promotion.",
  applications: [
    {
      id: "linked-application",
      status: "draft",
      statusLabel: "Draft",
      productType: "payment_processing",
      product: "pp",
      processorTarget: "Fiserv",
      updatedAt: recent,
      createdAt: recent,
      ownerName: "Alex Baker",
      ownerInitials: "AB",
    },
  ],
};
const rows = [
  base,
  {
    ...base,
    id: "missing",
    ownerFilterId: "user-a",
    operations: { ...base.operations, status: "live" as const, waitingOn: "merchant", ownerUserId: "user-a", assigneeUserId: "user-b" },
    ownerName: "Alex Baker",
    revenueKind: "none" as const,
    estimatedMonthlyRecurringRevenueCents: null,
    revenueBasis: "Promotion economics are not available.",
    revenueDisplay: "Not available",
    applications: [],
  },
  {
    ...base,
    id: "old",
    ownerFilterId: null,
    operations: { ...base.operations, status: "closed" as const, waitingOn: null, ownerUserId: null, assigneeUserId: null, assigneeName: "Unassigned" },
    lastActivityAt: new Date("2020-01-01T12:00:00Z"),
    ownerName: "Owner unavailable",
  },
];
const selection: MerchantListSelection = {
  quick: null,
  query: "",
  date: DEFAULT_LIST_DATE_RANGE,
  filters: [],
};
const any = {
  ...selection,
  date: { preset: "any" as const, from: "", to: "" },
};
const ids = (s: MerchantListSelection) =>
  filterMerchantRows(rows, s, today, "user-a").map((row) => row.id);
assert.deepEqual(ids(selection), ["recent", "missing"]);
assert.deepEqual(
  ids(any),
  ["recent", "missing", "old"],
  "Any time restores the full authorized input without reordering",
);
assert.deepEqual(ids({ ...any, filters: [{ key: "owner", value: "owner-a" }] }), ["recent"], "same owner display names retain separate IDs");
assert.deepEqual(ids({ ...any, filters: [{ key: "assignee", value: "user-b" }] }), ["missing"], "same assignee display names retain separate IDs");
assert.deepEqual(ids({ ...any, filters: [{ key: "assignee", value: null }] }), ["old"]);
assert.deepEqual(ids({ ...any, filters: [{ key: "owner", value: null }] }), ["old"]);
assert.deepEqual(ids({ ...any, filters: [{ key: "waitingOn", value: null }] }), ["old"], "null waiting means Complete");
assert.deepEqual(ids({ ...any, filters: [{ key: "status", value: "canceled" }] }), []);
assert.deepEqual(ids({ ...any, filters: [
  { key: "status", value: "boarding" },
  { key: "status", value: "live" },
  { key: "waitingOn", value: "merchant" },
] }), ["missing"], "OR within a dimension, AND across dimensions");
for (const [quick, expected] of [
  ["assigned_to_me", ["recent"]],
  ["boarding", ["recent"]],
  ["live", ["missing"]],
  ["waiting_on_payline", ["recent"]],
  ["waiting_on_merchant", ["missing"]],
] as const) assert.deepEqual(ids({ ...any, quick }), expected);
assert.deepEqual(filterMerchantRows(rows, { ...any, quick: "assigned_to_me" }, today, "user-b").map(row => row.id), ["missing"], "current user identity is an input, not a name or cached default");
assert.deepEqual(filterMerchantRows(rows, { ...any, quick: "assigned_to_me" }, today, "unknown"), []);
const composed: MerchantListSelection = { ...any, quick: "boarding", filters: [
  { key: "status", value: "boarding" }, { key: "status", value: "live" },
] };
assert.deepEqual(ids(composed), ["recent"]);
assert.deepEqual(ids({ ...composed, quick: "live" }), ["missing"], "switching quick views retains independent OR selections");
assert.deepEqual(ids({ ...composed, quick: null }), ["recent", "missing"], "All changes only the quick predicate");
assert.deepEqual(ids({ ...any, quick: "boarding", filters: [{ key: "status", value: "live" }] }), [], "conflicting independent predicates produce no results");
assert.deepEqual(ids({ ...composed, date: { preset: "custom", from: "2026-10-08", to: "2026-10-08" } }), [], "date intersects quick/detail using Phoenix day");
assert.deepEqual(ids({ ...composed, date: { preset: "custom", from: "2026-10-09", to: "2026-10-09" } }), ["recent"]);
for (const query of [
  "legal name",
  "merchant@example.invalid",
  "linked-application",
  "Fiserv",
])
  assert.deepEqual(
    ids({ ...selection, query }),
    query.includes("application") || query === "Fiserv"
      ? ["recent"]
      : ["recent", "missing"],
  );
for (const query of ["Boarding", "Complete"])
  assert.deepEqual(
    ids({ ...any, query }),
    [],
    "operational search expansion remains deferred",
  );
const dimensions = merchantFilterDimensions(rows);
assert.deepEqual(dimensions.map((d) => d.key), ["status", "waitingOn", "assignee", "owner"]);
assert.deepEqual(dimensions.find(d => d.key === "assignee")?.options, [
  { value: "user-a", label: "Same Name" }, { value: "user-b", label: "Same Name" }, { value: null, label: "Unassigned" },
]);
assert.deepEqual(dimensions.find(d => d.key === "owner")?.options, [
  { value: "owner-a", label: "Alex Baker" }, { value: "user-a", label: "Alex Baker" }, { value: null, label: "Owner unavailable" },
]);
assert.deepEqual(
  ids({ ...any, query: "PP" }),
  ["recent", "old"],
  "product short-name search is retained",
);
const context = merchantListPageContext(
  rows,
  filterMerchantRows(rows, selection, today, "user-a"),
  selection,
);
const json = JSON.stringify(context);
assert.ok(json.includes("Boarding"));
assert.ok(json.includes("Two of Swords"));
assert.ok(json.includes("Same Name"));
assert.deepEqual(context.tabs?.filter(tab => tab.active).map(tab => tab.label), ["All"]);
const quickContext = merchantListPageContext(rows, filterMerchantRows(rows, composed, today, "user-a"), composed);
assert.deepEqual(quickContext.tabs?.filter(tab => tab.active).map(tab => tab.label), ["Boarding"]);
assert.ok(JSON.stringify(quickContext).includes("1 visible of 3"));
assert.deepEqual(quickContext.visibleRecords?.map(row => row.id), ["recent"]);
assert.deepEqual(quickContext.filters?.filter(filter => filter.label === "Status").map(filter => filter.value), ["Boarding", "Live"]);
assert.ok(json.includes("linked-application"));
assert.ok(json.includes("2 visible of 3"));
assert.equal(
  merchantListPageContext([], [], selection).emptyState?.title,
  "No merchants in this portfolio yet",
);
assert.equal(
  merchantListPageContext(rows, [], selection).emptyState?.title,
  "No merchants match your filters",
);
assert.equal(rows[0].estimatedMonthlyRecurringRevenueCents, "0");
assert.equal(rows.length, 3);
console.log(
  "Merchant quick/detail/date composition, stable identities, counts, navigation and Assistant context passed.",
);

// Partner identity, never nullable user ownership, controls the Owner filter.
const blankLegacyOwner = resolveMerchantOwner({ primaryPartnerId: null, partner: null, ownerUserId: "legacy-user", user: { name: "  ", email: "  " } });
assert.deepEqual(blankLegacyOwner, { ownerName: "Unassigned", ownerInitials: "UN", ownerFilterId: "legacy-user", ownerSearchText: "Unassigned" });
assert.equal(resolveMerchantOwner({ primaryPartnerId: null, partner: null, ownerUserId: null, user: null }).ownerName, "Owner unavailable");
assert.equal(resolveMerchantOwner({ primaryPartnerId: "missing-partner", partner: null, ownerUserId: "legacy-user", user: { name: "Legacy", email: "legacy@example.test" } }).ownerName, "Owner unavailable");
const partners = [
  { ...base, id: "partner-one", operations: { ...base.operations, ownerUserId: null }, ownerName: "Shared label", ownerInitials: "SL", ownerFilterId: "partner:one", ownerSearchText: "Shared label First Contact" },
  { ...base, id: "partner-two", operations: { ...base.operations, ownerUserId: null }, ownerName: "Shared label", ownerInitials: "SL", ownerFilterId: "partner:two", ownerSearchText: "Shared label Second Contact" },
];
assert.equal(merchantFilterDimensions(partners).find(d => d.key === "owner")!.options.length, 2);
assert.deepEqual(filterMerchantRows(partners, { ...any, filters: [{ key: "owner", value: "partner:two" }] }, today, "user-a").map(r => r.id), ["partner-two"]);
assert.deepEqual(filterMerchantRows(partners, { ...any, query: "First Contact" }, today, "user-a").map(r => r.id), ["partner-one"]);
