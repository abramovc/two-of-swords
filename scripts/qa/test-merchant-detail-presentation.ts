import assert from "node:assert/strict";
import {
  merchantDetailPageContext,
  merchantDetailTimeline,
} from "../../modules/merchants/detail-presentation";
import type { MerchantDetailRecord } from "../../modules/merchants/queries";
const at = new Date("2026-09-20T16:12:00Z");
const application = {
  id: "application-one",
  externalReference: "APP-1",
  href: "/applications/application-one",
  status: "submitted",
  statusLabel: "Submitted",
  statusTone: "blue" as const,
  productType: "payment_processing",
  product: "pp" as const,
  productName: "Payment Processing",
  processorTarget: "Fiserv",
  packageLabel: "Full Standard",
  stageLabel: "Submitted",
  createdAt: at,
  updatedAt: at,
  ownerName: "Alex",
  ownerInitials: "A",
};
const merchant: MerchantDetailRecord = {
  ownerFilterId: null,
  ownerSearchText: "Owner",
  operations: { status: "boarding", statusReason: null, waitingOn: "payline", ownerUserId: null, assigneeUserId: null, assigneeName: "Unassigned", mid: null, revision: 0, canEdit: true, canAssign: true, statusSince: null, waitingSince: null, assigneeSince: null },
  id: "merchant",
  legalName: "Merchant LLC",
  dbaName: null,
  displayName: "Merchant LLC",
  contact: "Not provided",
  businessEmail: null,
  businessPhone: null,
  website: null,
  createdAt: at,
  updatedAt: at,
  lastActivityAt: at,
  ownerName: "Alex",
  ownerInitials: "A",
  revenueKind: "est",
  estimatedMonthlyRecurringRevenueCents: "0",
  revenueDisplay: "$0.00/mo",
  revenueBasis: "From $50.00 approved monthly volume at promotion.",
  productApplicationCount: 2,
  uniqueProductCount: 1,
  applications: [
    application,
    {
      ...application,
      id: "application-two",
      href: "/applications/application-two",
      externalReference: "APP-2",
    },
  ],
  notes: [
    {
      id: "one",
      applicationId: "application-one",
      applicationLabel: "APP-1",
      opportunityId: null,
      authorName: "Original author",
      authorInitials: "OA",
      body: "Private note body",
      createdAt: at,
    },
    {
      id: "two",
      applicationId: "application-two",
      applicationLabel: "APP-2",
      opportunityId: "opportunity",
      authorName: "Original Opportunity author",
      authorInitials: "OO",
      body: "Opportunity body",
      createdAt: new Date("2026-09-19T12:00:00Z"),
    },
  ],
  activity: [
    {
      id: "note-one",
      kind: "note",
      label: "Application note added",
      meta: "Original author",
      at,
    },
    {
      id: "promotion",
      kind: "application",
      label: "Promoted Application to Merchant",
      meta: "Unknown",
      at: new Date("2026-09-18T12:00:00Z"),
    },
    {
      id: "unmatched-note-event",
      kind: "note",
      label: "Application note added",
      meta: "Historical event",
      at: new Date("2026-09-17T12:00:00Z"),
    },
  ],
};
const before = JSON.stringify(merchant);
const timeline = merchantDetailTimeline(merchant);
assert.deepEqual(
  timeline.map((x) => x.id),
  ["note-one", "note-two", "promotion", "unmatched-note-event"],
);
assert.equal(
  timeline[0].text,
  "Private note body",
  "a note body replaces only its own marker",
);
assert.equal(timeline[0].attribution, "Original author · Application note");
assert.equal(
  timeline[1].attribution,
  "Original Opportunity author · Opportunity note",
);
assert.equal(timeline[1].applicationId, "application-two");
assert.equal(
  timeline[2].attribution,
  "Unknown",
  "the current Owner must not become the promotion actor",
);
assert.equal(
  JSON.stringify(merchant),
  before,
  "presentation must not mutate the read model",
);
const snapshot = merchantDetailPageContext(merchant, true, true);
const submissionTime = new Date("2026-09-16T16:49:16.438Z");
const countryTimeline = merchantDetailTimeline({ ...merchant, activity: [
  ...merchant.activity,
  { id: "country-summary:application-one", kind: "application", label: "Submitted from India", meta: "Merchant", at: submissionTime,
    applicationId: "application-one", applicationLabel: "APP-1" },
  { id: "country-summary:application-two", kind: "application", label: "Started from United States", meta: "Merchant", at,
    applicationId: "application-two", applicationLabel: "APP-2" },
] });
const inheritedCountry = countryTimeline.find(item => item.id === "country-summary:application-one")!;
assert.equal(inheritedCountry.applicationId, "application-one");
assert.equal(inheritedCountry.applicationLabel, "APP-1");
assert.equal(inheritedCountry.at, submissionTime, "Promotion time must not replace the original occurrence");
assert.equal(inheritedCountry.attribution, "Merchant");
assert.equal(inheritedCountry.kind, "event");
assert.equal(countryTimeline.filter(item => item.id.startsWith("country-summary:")).length, 2);
assert.equal(new Set(countryTimeline.map(item => item.id)).size, countryTimeline.length);
assert.equal(snapshot.currentRecord?.status, "Boarding");
assert.ok(!snapshot.actions?.some(action => action.kind === "create_application"), "Merchant detail must not advertise removed creation action");
assert.equal(snapshot.actions?.find(x => x.label === "Add MID")?.disabled, false);
const serialized = JSON.stringify(snapshot);
for (const forbidden of [
  "Private note body",
  "Opportunity body",
])
  assert.ok(
    !serialized.includes(forbidden),
    `${forbidden} must not become Assistant fact`,
  );
assert.ok(
  serialized.includes("$0.00/mo"),
  "estimated zero must remain estimated",
);
for (const id of ["application-one", "application-two"]) {
  assert.ok(serialized.includes(`/applications/${id}`));
  assert.ok(serialized.includes(`/documents/${id}`));
}
assert.ok(!serialized.includes("/documents/merchant"));
for (const label of ["Upload"])
  assert.equal(
    snapshot.actions?.find((x) => x.label === label)?.disabled,
    !merchant.operations.canEdit,
  );
assert.equal(snapshot.actions?.find(x => x.label === "Add note")?.disabled, !merchant.operations.canEdit);
assert.equal(merchantDetailPageContext({ ...merchant, operations: { ...merchant.operations, canEdit: false } }, true, false).actions?.find(x => x.label === "Add note")?.disabled, true);
const empty = merchantDetailPageContext(
  {
    ...merchant,
    applications: [],
    notes: [],
    activity: [],
    revenueKind: "none",
    estimatedMonthlyRecurringRevenueCents: null,
    revenueBasis: "Promotion economics are not available.",
    revenueDisplay: "Not available",
    ownerName: "Unassigned",
  },
  false,
  false,
);
assert.deepEqual(empty.visibleRecords, []);
assert.ok(JSON.stringify(empty).includes("Not available"));
assert.ok(!JSON.stringify(empty).includes("$0"));
console.log(
  "Merchant detail: attribution, chronology, marker replacement, factual Assistant context and destination preservation passed.",
);
