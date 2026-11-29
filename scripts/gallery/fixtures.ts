import { overviewFixture } from "@/scripts/qa/application-overview-fixture";
import { workspaceFixture } from "@/scripts/qa/opportunity-workspace-fixture";
import type { AdminDashboardModel } from "@/modules/dashboard/canonical-dashboard-model";
import type { WorkspaceActions } from "@/components/opportunities/use-workspace";
export const names = [
  "Juniper Trail Outfitters",
  "Harborlight Coffee",
  "Aster Cycle Works",
  "Willow & Pine Home",
  "Cedar Grove Studio",
];
export const stamp = "2026-11-18T17:30:00Z";
export const application = overviewFixture("submitted-unsigned");
Object.assign(application, {
  id: "demo-juniper",
  displayName: names[0],
  applicationReference: "APP-DEMO-101",
  organizationName: "Two of Swords",
  status: "in_review",
  statusLabel: "In review",
  ownerName: "Morgan Ellis",
  assignee: {
    userId: "demo-user",
    name: "Morgan Ellis",
    email: "morgan@example.test",
  },
  recipientName: "Avery Quinn",
  recipientEmail: "avery@juniper.example",
  createdLabel: "Nov 12, 2026",
  updatedLabel: "Nov 18, 2026, 10:30 AM MST",
  submittedLabel: "Nov 17, 2026",
  completionLinkLabel: "https://forms.example.test/demo-juniper",
  requestedDocumentCount: 3,
  receivedRequestedDocumentCount: 2,
  activeDocumentFileCount: 2,
});
application.eligibleAssignees = [
  { userId: "demo-user", name: "Morgan Ellis", email: "morgan@example.test" },
];
application.documents = application.documents
  .slice(0, 3)
  .map((d, i) => ({
    ...d,
    name: ["Business registration", "Storefront photo", "Equipment list"][i],
    status: i === 2 ? "pending" : "received",
    files:
      i === 2
        ? []
        : d.files.map((f) => ({
            ...f,
            safeDisplayFilename: [
              "juniper-registration-demo.pdf",
              "juniper-storefront-demo.jpg",
            ][i],
            downloadUrl: "/demo-documents/" + i,
            uploadedAt: "Nov 17, 2026",
          })),
  }));
application.overview!.activity = [
  {
    id: "demo-note",
    label: "Note added",
    actor: "Morgan Ellis",
    occurredAt: stamp,
    timeLabel: "Nov 18, 2026, 10:30 AM MST",
    body: "Avery confirmed the seasonal launch date. Registration received; waiting for the equipment list before the final review.",
  },
  {
    id: "demo-submit",
    label: "Application submitted",
    actor: "Avery Quinn",
    occurredAt: "2026-11-17T16:00:00Z",
    timeLabel: "Nov 17, 2026, 9:00 AM MST",
  },
  {
    id: "demo-create",
    label: "Application created",
    actor: "Morgan Ellis",
    occurredAt: "2026-11-12T16:00:00Z",
    timeLabel: "Nov 12, 2026, 9:00 AM MST",
  },
];
application.overview!.statusSinceLabel = "Nov 18, 2026";
application.overview!.waitingSinceLabel = "Nov 18, 2026";
export const opportunity = workspaceFixture("settled");
opportunity.id = "demo-juniper";
opportunity.context.intake = { business_legal_name: names[0] + " LLC" };
opportunity.context.creatorName = "Morgan Ellis";
opportunity.owner = "Morgan Ellis";
opportunity.assignee = "Morgan Ellis";
opportunity.createdAt = "2026-11-12T16:00:00Z";
opportunity.updatedAt = stamp;
opportunity.settledAt = stamp;
opportunity.people = [{ id: opportunity.assigneeId!, name: "Morgan Ellis" }];
const values: Record<string, string> = {
  business_dba: names[0],
  business_website: "https://juniper.example",
  business_address: "100 Example Avenue",
  business_city: "Sample City",
  business_state: "AZ",
  business_zip: "85001",
  legal_address: "100 Example Avenue",
  legal_city: "Sample City",
  legal_state: "AZ",
  legal_zip: "85001",
  owner_first_name: "Avery",
  owner_last_name: "Quinn",
  products_services_sold: "Outdoor apparel and camping equipment",
};
for (const [k, v] of Object.entries(values)) {
  const field =
    opportunity.state.fields[k as keyof typeof opportunity.state.fields];
  if (field?.current) field.current.value = v;
}
opportunity.notes = [];
opportunity.execution = {
  startedAt: "2026-11-12T16:00:00Z",
  businessId: "demo-business",
};
export const opportunityActions: WorkspaceActions = {
  check: async () => {
    throw Error("Read-only demo");
  },
  note: async () => {
    throw Error("Read-only demo");
  },
  read: async () => opportunity,
  evidence: async () => {
    throw Error("No provider in synthetic demo");
  },
  save: async () => {
    throw Error("Read-only demo");
  },
  operate: async () => {
    throw Error("Read-only demo");
  },
  create: async () => {
    throw Error("Read-only demo");
  },
};
const apps = names.map((name, i) => ({
  id: "demo-" + i,
  name,
  status: (i % 2 ? "submitted" : "in_review") as "submitted" | "in_review",
  waitingOn: "payline" as const,
  assigneeName: "Morgan Ellis",
  createdAt: "2026-11-12T16:00:00Z",
  statusChangedAt: stamp,
}));
export const dashboard: AdminDashboardModel = {
  kind: "admin",
  completedMonths: [],
  estimatedMrr: {
    estimatedMonthlyRecurringRevenueCents: "2240000",
    isLowerBound: false,
    comparisonDate: "2026-10-18",
    deltaCents: "185000",
  },
  submitted: {
    total: 5,
    payline: [{ name: "Morgan Ellis", applications: apps }],
    merchant: [],
    unavailable: [],
  },
  preSubmitted: {
    total: 2,
    groups: [
      {
        name: "Morgan Ellis",
        applications: apps.slice(0, 2).map((a) => ({ ...a, status: "draft" })),
      },
    ],
  },
  partners: {
    monthLabel: "November 2026",
    activeCount: 8,
    newCount: 2,
    newPartnerApplicationCount: 3,
    creatingCount: 4,
    applicationCount: 7,
    activity: [
      {
        id: "demo-northstar",
        name: "Northstar Partners",
        createdAt: "2026-11-02T12:00:00Z",
        applications: apps,
      },
    ],
  },
  publication: {
    ok: true,
    value: {
      hasResidualEntitlement: false,
      residual: null,
      residualHistory: [],
      latestMonth: "2026-10-01",
      company: [
        {
          month: "2026-10-01",
          revisionId: "demo-october",
          revision: 1,
          revenue: "22400.00",
          earningsCents: "1120000",
          businesses: 5,
          mids: 5,
          gateways: 0,
          partial: false,
          unknownCount: 0,
          excludedCount: 0,
          excludedSourceCount: 0,
        },
      ],
      manualCompany: [],
      manualEarnings: [],
    },
  },
};
application.overview!.lastActivityLabel = "Nov 18, 10:30 AM";
application.notes = [
  {
    id: "demo-note",
    who: "Morgan Ellis",
    when: "Nov 18, 10:30 AM",
    createdAt: stamp,
    body: "Avery confirmed the seasonal launch date. Review the equipment list before completing the additional-location application.",
  },
];
application.promoteDetails = {
  ...application.promoteDetails,
  merchantName: names[0],
  reference: "APP-DEMO-101",
};
for (const [k, value] of Object.entries(values))
  opportunity.state.fields[k as keyof typeof opportunity.state.fields] = {
    current: { value, origin: { class: "provider", source: "Middesk" } },
    decision: null,
    alternatives: [],
    history: [],
  };
opportunity.enrichment.evidence = {
  version: 2,
  limitations: [],
  peopleEvidenceComplete: true,
  observations: [
    {
      kind: "formation",
      attributes: {
        entity_type: "LLC",
        formation_date: "2019-03-01",
        formation_state: "AZ",
      },
      sources: [],
    },
    {
      kind: "registration",
      providerId: "demo-registration",
      attributes: {
        name: names[0] + " LLC",
        state: "AZ",
        status: "active",
        entity_type: "LLC",
        file_number: "DEMO-FILING-101",
        registration_date: "2019-03-01",
        source: "AZ Registry",
      },
      sources: [],
    },
    {
      kind: "classification",
      attributes: {
        name: "Outdoor apparel and camping equipment",
        naics_codes: ["459110"],
        mcc_codes: ["5941"],
      },
      sources: [],
    },
    {
      kind: "person",
      providerId: "demo-owner",
      attributes: { name: "Avery Quinn", titles: ["Managing member"] },
      sources: [],
    },
    {
      kind: "website",
      attributes: {
        url: "https://juniper.example",
        title: names[0],
        status: "active",
      },
      sources: [],
    },
  ],
};
