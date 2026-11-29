import type { OnlineApplicationFormDetail } from "@/modules/online-forms/queries";
import type { PublicFormShellProps } from "@/components/online-forms/public-form-shell";
import type { DocumentCollectionRow } from "@/modules/documents/queries";
import type { MerchantDetailRecord } from "@/modules/merchants/queries";
import type { PartnerDetail } from "@/modules/partners/contracts";
import type { WorkspaceActivityRow } from "@/modules/activity/read-model";
import { names, stamp, application } from "./fixtures";
const at = new Date(stamp);
export const form: OnlineApplicationFormDetail = {
  id: "demo-retail",
  organizationId: "demo-workspace",
  createdByUserId: "demo-user",
  assignedAgentUserId: "demo-user",
  name: "Retail business intake",
  slug: "demo-retail",
  publicTitle: "Retail business intake",
  internalDescription: "A reusable intake for independent retailers.",
  productType: "payment_processing",
  packetPackage: "standard-pre-application",
  processorTarget: null,
  signatureRequired: false,
  pricingMode: null,
  selectedPricingTemplateKey: null,
  pricingData: {},
  modifiedFromTemplate: false,
  defaultUtmParams: { utm_source: "northstar", utm_campaign: "autumn-retail" },
  status: "published",
  version: 1,
  publishedAt: new Date("2026-11-02T16:00:00Z"),
  archivedAt: null,
  createdAt: new Date("2026-11-01T16:00:00Z"),
  updatedAt: at,
  namingRevision: "demo-revision",
  assignedAgentUserName: "Morgan Ellis",
  assignedAgentUserEmail: "morgan@example.test",
  submissionsInProgressCount: 3,
  submissionsSubmittedCount: 7,
  submissionsConvertedCount: 4,
  lastSubmissionAt: at,
};
export const publicForm: PublicFormShellProps = {
  form: {
    ...form,
    slug: "demo-retail",
    publicContact: {
      contactName: "Morgan Ellis",
      contactEmail: "morgan@example.test",
    },
  },
  currentSession: {
    status: "in_progress",
    email: "avery@juniper.example",
    autosaveData: {
      business: {
        legalName: names[0] + " LLC",
        dba: names[0],
        entityType: "LLC",
        industry: "Outdoor retail",
        businessStartDate: "2019-03-01",
        streetAddress: "100 Example Avenue",
        city: "Sample City",
        state: "AZ",
        zip: "85001",
        email: "avery@juniper.example",
        website: "https://juniper.example",
        phone: "202-555-0146",
      },
    },
    submittedAt: null,
    formSnapshot: {},
  },
  showEmailSavedMessage: false,
  showBusinessSavedMessage: false,
  showOwnersSavedMessage: false,
  showProcessingSavedMessage: false,
  showBankSavedMessage: false,
  bankSummary: null,
  ownerIdentitySummaries: [],
  documentSummaries: [],
  requestedDocumentPolicy: {
    requestedDocuments: [],
    showRequestedDocuments: false,
  },
  utmParamsJson: "{}",
  referrer: "",
  landingPageUrl: "https://forms.example.test/demo-retail",
  embedOrigin: "",
};
export const documents: DocumentCollectionRow[] = names
  .slice(0, 4)
  .map((name, i) => ({
    id: "demo-" + i,
    applicationId: "demo-" + i,
    applicationHref: "/applications/demo-juniper",
    applicationLabel: "APP-DEMO-" + (101 + i),
    applicationStatusLabel: i ? "Submitted" : "In review",
    merchantId: null,
    merchantHref: null,
    merchantName: name,
    contact: i ? "Morgan Ellis" : "Avery Quinn",
    product: "pp",
    productType: "Payment Processing",
    status:
      i === 0
        ? "Partially received"
        : i === 1
          ? "Uploaded"
          : i === 2
            ? "Requested"
            : "Supporting docs only",
    statusDetail:
      i === 0
        ? "2 of 3 requested documents received"
        : i === 1
          ? "All requested documents received"
          : i === 2
            ? "Waiting for requested documents"
            : "1 supporting document",
    docs: application.documents.map((d) => ({
      id: d.id!,
      name: d.name,
      category: "Requested",
      status: d.status === "received" ? "received" : "requested",
      fileCount: d.files.length,
      safeFilenames: d.files.map((f) => f.safeDisplayFilename),
    })),
    packageLabel: "Full Standard",
    source: "Individual packet",
    activity: "Documents updated",
    lastActivityAt: stamp,
    requiredCount: i === 3 ? 0 : 3,
    receivedRequiredCount: i === 1 ? 3 : i === 2 ? 0 : 2,
    activitySub: "Morgan Ellis",
    owner: "Morgan Ellis",
    ownerInitials: "ME",
    requestedCount: 3,
    receivedRequestedCount: i === 1 ? 3 : i === 2 ? 0 : 2,
    supportingCount: i === 3 ? 1 : 0,
  }));
export const merchant: MerchantDetailRecord = {
  ownerFilterId: "demo-user",
  ownerSearchText: "Morgan Ellis",
  operations: {
    status: "live",
    statusReason: null,
    waitingOn: null,
    ownerUserId: "demo-user",
    assigneeUserId: "demo-user",
    assigneeName: "Morgan Ellis",
    mid: "DEMO-MID-101",
    revision: 1,
    canEdit: true,
    canAssign: true,
    statusSince: at,
    waitingSince: null,
    assigneeSince: at,
  },
  id: "demo-juniper",
  legalName: names[0] + " LLC",
  dbaName: names[0],
  displayName: names[0],
  contact: "Avery Quinn",
  businessEmail: "avery@juniper.example",
  businessPhone: null,
  website: "https://juniper.example",
  createdAt: new Date("2026-08-15T16:00:00Z"),
  updatedAt: at,
  lastActivityAt: at,
  ownerName: "Morgan Ellis",
  ownerInitials: "ME",
  revenueKind: "est",
  estimatedMonthlyRecurringRevenueCents: "680000",
  revenueDisplay: "$6,800.00/mo",
  revenueBasis: "From $340,000.00 approved monthly volume at promotion.",
  productApplicationCount: 1,
  uniqueProductCount: 1,
  applications: [
    {
      id: "demo-juniper",
      externalReference: "APP-DEMO-081",
      href: "/applications/demo-juniper",
      status: "approved",
      statusLabel: "Approved",
      statusTone: "green",
      productType: "payment_processing",
      product: "pp",
      productName: "Payment Processing",
      processorTarget: "Fiserv",
      packageLabel: "Full Standard",
      stageLabel: "Approved",
      createdAt: new Date("2026-08-12T16:00:00Z"),
      updatedAt: at,
      ownerName: "Morgan Ellis",
      ownerInitials: "ME",
    },
  ],
  notes: [
    {
      id: "demo-note",
      applicationId: "demo-juniper",
      applicationLabel: "APP-DEMO-101",
      opportunityId: null,
      authorName: "Morgan Ellis",
      authorInitials: "ME",
      body: "Avery is preparing the winter product launch. Review the equipment list at the next check-in.",
      createdAt: at,
    },
  ],
  activity: [
    {
      id: "demo-promoted",
      kind: "application",
      label: "Promoted Application to Merchant",
      meta: "Morgan Ellis",
      at: new Date("2026-08-15T16:00:00Z"),
    },
  ],
};
export const partner: PartnerDetail = {
  partner: {
    id: "demo-northstar",
    kind: "agent",
    stamp,
    userId: "demo-partner",
    access: "Active",
    merchantCount: 5,
    name: "Rowan Blake",
    email: "rowan@northstar.example",
    phone: null,
    businessName: "Northstar Partners",
  },
  admin: true,
  month: "2026-10-01",
  scheduleId: "demo-agreement",
  generation: 1,
  terms: [
    {
      id: "demo-term",
      scheduleId: "demo-agreement",
      month: "2026-08-01",
      generation: 1,
      low: "50",
      moderate: "50",
      high: "50",
      rate: null,
      status: "Current",
      actor: "Morgan Ellis",
      reason: "Illustrative partner terms",
      cancellationReason: null,
    },
  ],
  documents: [],
  candidates: [],
  merchants: names.map((name, i) => ({
    id: "demo-" + i,
    name,
    canOpenMerchant: true,
    accounts: [
      {
        id: "demo-account-" + i,
        provider: "CardConnect / Fiserv",
        kind: "processor",
        identifier: "DEMO-MID-" + (101 + i),
        namespace: "mid",
      },
    ],
  })),
};
export const activity: WorkspaceActivityRow[] = [
  {
    id: "demo-note",
    occurredAt: stamp,
    actorKind: "internal",
    actorDisplay: "Morgan Ellis",
    activityLabel: "Note added",
    recordKey: "demo-juniper",
    recordLabel: names[0],
    destination: "/applications/demo-juniper",
    sourceType: "note_added",
    result: "success",
  },
  ...names
    .slice(0, 4)
    .map((name, i) => ({
      id: "demo-activity-" + i,
      occurredAt: `2026-11-${18 - i}T16:00:00Z`,
      actorKind: "merchant" as const,
      actorDisplay: i ? "Merchant" : "Avery Quinn",
      activityLabel: i
        ? "Application submitted"
        : "Requested documents submitted",
      recordKey: "demo-" + i,
      recordLabel: name,
      destination: "/applications/demo-juniper",
      sourceType: "application_submitted" as const,
      result: "success" as const,
    })),
];
// Each collection is internally consistent; these are file metadata only, not uploads.
for (const [i, row] of documents.entries()) {
  row.lastActivityAt = stamp;
  row.docs =
    i === 3
      ? [
          {
            id: "demo-support",
            name: "Storefront photo",
            category: "Supporting",
            status: "supporting",
            fileCount: 1,
            safeFilenames: ["willow-storefront-demo.jpg"],
          },
        ]
      : application.documents.map((d, j) => ({
          id: d.id!,
          name: d.name,
          category: "Required",
          status: i === 2 || (i === 0 && j === 2) ? "missing" : "received",
          fileCount: i === 2 || (i === 0 && j === 2) ? 0 : 1,
          safeFilenames:
            i === 2 || (i === 0 && j === 2) ? [] : [`demo-${i}-${j}.pdf`],
        }));
  row.requestedCount = i === 3 ? 0 : 3;
  row.receivedRequestedCount = i === 3 ? 0 : i === 1 ? 3 : i === 2 ? 0 : 2;
}
