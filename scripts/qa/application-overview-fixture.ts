import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";
import { getOverviewSignatureState, getOverviewStandingTimestamps } from "@/modules/applications/application-overview";

/** Author-only display fixture. No persisted signing or artifact claim. */
export function overviewFixture(
  scenario = "unsigned",
): ApplicationDetailWorkspaceData {
  const accepted = ["finalizing", "available", "failed", "archived"].includes(
    scenario,
  );
  const submitted = accepted || scenario === "submitted-unsigned";
  const required = accepted || ["added", "awaiting"].includes(scenario);
  const artifactState =
    scenario === "available" || scenario === "archived"
      ? "finalized"
      : scenario === "failed"
        ? "failed"
        : "preparing";
  const application: ApplicationDetailWorkspaceData = {
    id: "10n-815-synthetic",
    displayName: submitted ? "Coastal Yoga Studio" : "Untitled application",
    status: submitted ? "submitted" : "draft",
    statusLabel: submitted ? "Submitted" : "Draft",
    statusChangedAt: new Date("2026-10-03T16:42:00Z"),
    archivedAt:
      scenario === "archived" ? new Date("2026-10-04T16:42:00Z") : null,
    archivedByUserId: null,
    progressStatusLabel: submitted ? "Submitted" : "Link available",
    view: submitted ? "submitted" : "draft",
    packageName: "Full Standard",
    sourceLabel: "Manual/internal",
    sourceDetailLabel: null,
    sourceDetail: null,
    sourceUtmRows: [],
    sourceReferrer: null,
    sourceLandingPage: null,
    sourceEmbedOriginLabel: null,
    sourcePersonRows: [],
    applicationReference: "APP-815",
    supportReferences: [],
    processorLabel: "Fiserv",
    organizationName: "Synthetic QA",
    createdLabel: "Oct 3, 2026",
    updatedLabel: "Oct 3, 2026, 10:15 AM MST",
    ownerName: "Example Administrator",
    assignee: {
      userId: "author",
      name: "Marcus Lee",
      email: "author@example.test",
    },
    waitingOn: "payline",
    responsibilityCapabilities: {
      canReassignAssignee: scenario !== "denied",
      canUpdateWaitingOn: scenario !== "denied",
    },
    canEditApplicationAnswers: !accepted,
    canEditOperationalDetails: scenario !== "archived",
    operationalDetails: {
      processor: null,
      gateway: null,
      middeskUrl: null,
      hubspotUrl: null,
    },
    eligibleAssignees: [
      { userId: "author", name: "Marcus Lee", email: "author@example.test" },
    ],
    pricingSummary: "Not selected",
    pricingRows: [],
    pricingSnapshot: null,
    fiservSetup: null,
    isFiserv: true,
    signedInputsLocked: accepted,
    canOfferSensitiveDataReveal: scenario === "reveal",
    signatureRequired: required,
    fiservFinalArtifacts:
      accepted && scenario !== "finalizing"
        ? {
            state: artifactState,
            artifactVersion: 1,
            finalizedLabel: "Sep 29, 2026",
            isSyntheticFixture: false,
            signedPdfDownloadUrl:
              artifactState === "finalized" ? "/fixture-signed.pdf" : null,
            certificateDownloadUrl:
              artifactState === "finalized" ? "/fixture-certificate.pdf" : null,
          }
        : null,
    isStandardPreApplication: false,
    showPricingTab: true,
    signatureLabel: required ? "Outstanding" : "Not required",
    recipientName: "Jordan Example",
    recipientEmail: "jordan@example.test",
    merchantId: null,
    merchantPath: null,
    merchantStatus: "Not promoted",
    promoteDetails: {
      merchantName: "Synthetic QA",
      product: "Payment Processing",
      packageSource: "Full Standard",
      partner: "Fiserv",
      reference: "APP-815",
    },
    promotionHasLegalName: true,
    canPromoteApplications: scenario !== "denied",
    promoteDisabledReason: "Not eligible",
    submittedLabel: submitted ? "Sep 29, 2026" : "Not submitted yet",
    canAddSignature: !required,
    completionLinkLabel: "https://example.test/c/10n-815",
    completionLinkTitle: "Application link",
    completionLinkHelp: "No active application link",
    completionLinkUnavailable: scenario === "archived",
    canEnsureFullStandardCompletionLink: false,
    hasApplicationDetailCompletionLink: true,
    fullStandardSetup: null,
    linkOpenedAtLabel: null,
    documents: [],
    supportingDocuments: [],
    requestedDocumentCount: 0,
    receivedRequestedDocumentCount: 0,
    activeDocumentFileCount: 0,
    downloadAllDocumentsUrl: "",
    notes: [],
    activity: [],
    admin: [],
    adminAttention: "",
    detailSections: { business: [], owners: [], processing: [], bank: [] },
    bankDetails: { rows: [], provided: false },
    showBankTab: true,
  };
  if (scenario === "promotable") {
    application.status = "approved";
    application.statusLabel = "Approved";
    application.view = "submitted";
    application.promoteDisabledReason = null;
  }
  if (scenario === "linked-merchant") {
    application.merchantId = "merchant-815";
    application.merchantPath = "/merchants/merchant-815";
  }
  if (submitted) {
    application.documents = [
      "Voided check",
      "Picture of driver's license",
      "Articles of Incorporation",
      "Last 3 months' bank statements",
      "Last 3 months' processing statements",
    ].map((name, index) => ({
      id: `document-${index}`,
      requestKey: `r${index}`,
      name,
      note: "",
      status: "received",
      requirementLevel: "requested",
      source: "package_default",
      files: [
        {
          id: `file-${index}`,
          safeDisplayFilename: name,
          uploadedAt: "Sep 26",
          sizeLabel: "1 KB",
          mimeCategory: "pdf",
          uploadedByType: "merchant",
          uploadedByLabel: "Merchant",
          downloadUrl: "/must-not-be-visible",
        },
      ],
    }));
    application.activeDocumentFileCount = 5;
  }
  application.overview = {
    signatureState: getOverviewSignatureState({
      signatureRequired: required,
      accepted,
      awaiting: scenario === "awaiting",
      artifacts: application.fiservFinalArtifacts,
    }),
    signedAtLabel: accepted ? "Sep 29, 3:58 PM" : null,
    ...getOverviewStandingTimestamps({
      statusChangedAt: application.statusChangedAt,
      updatedAt: "2026-10-03T17:15:00Z",
      responsibilityHistory: [{ responsibilityType: "waiting_on", occurredAt: "2026-10-03T16:42:00Z" }],
    }),
    canArchive: scenario !== "denied",
    activity: [
      {
        id: "note:1",
        label: "Note added",
        actor: "Marcus Lee",
        occurredAt: "2026-10-03T17:15:00Z",
        timeLabel: "Oct 3, 2026, 10:15 AM MST",
        body: "Spoke with the owner by phone. They want to start with the countertop terminal only and add online payments after the summer install season.",
      },
      {
        id: "assignment:1",
        label: "Assignee changed",
        actor: "Marcus Lee",
        occurredAt: "2026-10-03T16:58:00Z",
        timeLabel: "Oct 3, 2026, 9:58 AM MST",
      },
      {
        id: "application:1",
        label: "Application created",
        actor: "Two of Swords",
        occurredAt: "2026-10-03T16:42:00Z",
        timeLabel: "Oct 3, 2026, 9:42 AM MST",
      },
    ],
  };
  return application;
}
