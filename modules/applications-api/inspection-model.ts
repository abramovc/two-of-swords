import type { ApplicationQueueRow } from "@/app/dashboard/applications/applications-operational-queue";
import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";
import type { ApplicationLevel2Data } from "@/modules/applications/application-level2";
import { FISERV_V3_FIELD_DEFINITIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { formatApplicationStatus, type ApplicationStatus } from "@/modules/applications/status";
import { getOverviewSignatureState } from "@/modules/applications/application-overview";
import { formatOperationalTimestamp } from "@/lib/datetime";

export type InspectionSummary = {
  id: string; status: ApplicationStatus; statusChangedAt: string; archivedAt: string | null;
  createdAt: string; updatedAt: string; legalName: string | null; dbaName: string | null;
  email: string | null; ownerUserId: string | null; ownerName: string | null;
  assigneeUserId: string | null; assigneeName: string | null; waitingOn: "payline" | "merchant" | null;
  callerId: string; signatureAccepted: boolean;
};
export type InspectionIdentity = {
  organizationId: string; organizationName: string; clerkOrganizationId: string;
  environment: "sandbox" | "production"; issuer: string; userId: string; clerkUserId: string;
  callerId: string; mode: "partner" | "inspection";
};
export type InspectionStatus = {
  applicationId: string; status: ApplicationStatus; archivedAt: string | null;
  ownerUserId: string | null; assigneeUserId: string | null;
  signing: { accepted: boolean; acceptedAt: string | null; disposition: string | null };
  artifacts: { state: string; versionId: string | null; items: { kind: string; downloadPath: string }[] };
};
export type InspectionAnswers = InspectionStatus & {
  merchantData: Record<string, string | boolean | null>;
  fieldStates: Record<string, "available" | "absent" | "not_applicable">;
  pricing: { model: string; contract: string; revision: string | null; values: Record<string, string | null> };
};
export type InspectionDocument = { id: string; name: string; uploadedAt: string; sizeBytes: number; uploadedByType: "merchant" | "internal_user" | "system" };
const responsibilities = { canReassignAssignee: false, canUpdateWaitingOn: false };
const label = (date: string | null) => date ? formatOperationalTimestamp(date) : "Not available";

export function inspectionQueueRow(row: InspectionSummary): ApplicationQueueRow {
  return {
    id: row.id, status: row.status, statusChangedAt: new Date(row.statusChangedAt),
    createdAt: new Date(row.createdAt), updatedAt: new Date(row.updatedAt), lastActivityAt: new Date(row.updatedAt),
    merchantId: null, productType: "payment_processing", processorTarget: "fiserv",
    draftData: { fiservApplicationFieldContractVersion: 3, business: { legalName: row.legalName, dba: row.dbaName } },
    merchantLegalName: row.legalName, merchantDbaName: row.dbaName, createdByCallerId: row.callerId,
    createdByUserId: null, createdByUserName: null, createdByUserEmail: null,
    ownerUserId: row.ownerUserId, ownerUserName: row.ownerName, ownerUserEmail: null,
    assigneeUserId: row.assigneeUserId, assigneeUserName: row.assigneeName, assigneeUserEmail: null,
    waitingOn: row.waitingOn, packetPackage: "fiserv", signatureRequired: true, signatureAccepted: row.signatureAccepted,
    publicSubmissionSourceType: null, publicSubmissionStatus: null, publicSubmissionCreatedAt: null,
    publicSubmissionSubmittedAt: null, publicSubmissionRevokedAt: null, publicSubmissionTokenExpiresAt: null,
    publicSubmissionFormSnapshot: null, publicSubmissionAutosaveData: null, publicSubmissionOnlineFormStatus: null,
    uploadedDocumentCount: null, requestedDocumentCount: null, hasIndividualPacketCompletionLink: true,
    individualPacketCompletionPublicPath: null, individualPacketCompletionStatus: null,
    individualPacketCompletionTokenExpiresAt: null, individualPacketCompletionRevokedAt: null,
    email: row.email, displayEmail: row.email ?? "Not provided", promotionMerchantName: null,
    promotionHasLegalName: false, responsibilityCapabilities: responsibilities,
  };
}

/** Safe overview only. Raw retrieval answers never enter this model or SSR props. */
export function inspectionOverview(row: InspectionSummary, identity: InspectionIdentity, state: InspectionStatus,
  documents: InspectionDocument[]): ApplicationDetailWorkspaceData {
  const artifact = (kind: string) => state.artifacts.items.find(item => item.kind === kind)?.downloadPath ?? null;
  const artifacts: ApplicationDetailWorkspaceData["fiservFinalArtifacts"] = {
    state: state.artifacts.items.length === 2 ? "finalized" : state.artifacts.state === "finalization_failed" ? "failed" : "preparing",
    artifactVersion: null, finalizedLabel: null, isSyntheticFixture: false,
    signedPdfDownloadUrl: artifact("signed_pdf"), certificateDownloadUrl: artifact("esignature_certificate"),
  };
  const displayName = row.dbaName || row.legalName || "Unnamed merchant";
  return {
    inspectionStatus: { artifactState: state.artifacts.state, signingDisposition: state.signing.disposition },
    id: row.id, displayName, status: state.status, statusLabel: formatApplicationStatus(state.status),
    statusChangedAt: new Date(row.statusChangedAt), archivedAt: row.archivedAt ? new Date(row.archivedAt) : null,
    archivedByUserId: null, progressStatusLabel: formatApplicationStatus(state.status), view: state.signing.accepted ? "submitted" : "draft",
    packageName: "Full Standard", sourceLabel: "API", sourceDetailLabel: null, sourceDetail: null,
    sourceUtmRows: [], sourceReferrer: null, sourceLandingPage: null, sourceEmbedOriginLabel: null, sourcePersonRows: [],
    applicationReference: `APP-${row.id.slice(0,8)}`, supportReferences: [], processorLabel: "Fiserv",
    organizationName: identity.organizationName, createdLabel: label(row.createdAt), updatedLabel: label(row.updatedAt),
    ownerName: row.ownerUserId ? row.ownerName ?? "Assigned" : "Unassigned",
    assignee: { userId: row.assigneeUserId, name: row.assigneeName, email: null }, waitingOn: row.waitingOn,
    responsibilityCapabilities: responsibilities, canEditApplicationAnswers: false, canEditOperationalDetails: false,
    operationalDetails: { middeskUrl: null, hubspotUrl: null, processor: null, gateway: null }, eligibleAssignees: [],
    pricingSummary: "Available in details", pricingRows: [], pricingSnapshot: null, fiservSetup: null,
    isFiserv: true, signedInputsLocked: state.signing.accepted, canOfferSensitiveDataReveal: false,
    signatureRequired: true, fiservFinalArtifacts: artifacts, isStandardPreApplication: false, showPricingTab: true,
    signatureLabel: "Signature required", recipientName: "Merchant", recipientEmail: row.email ?? "Not provided",
    merchantId: null, merchantPath: null, merchantStatus: "", promoteDetails: { merchantName: displayName, product: "Merchant processing", packageSource: "Full Standard", partner: "Fiserv", reference: row.id },
    promotionHasLegalName: false, canPromoteApplications: false, promoteDisabledReason: null, submittedLabel: label(state.signing.acceptedAt),
    canAddSignature: false, completionLinkLabel: "", completionLinkTitle: "", completionLinkHelp: "", completionLinkUnavailable: true,
    canEnsureFullStandardCompletionLink: false, hasApplicationDetailCompletionLink: false, fullStandardSetup: null, linkOpenedAtLabel: null,
    documents: documents.map(file => ({ id: file.id, requestKey: null, name: file.name, note: "", status: "received", requirementLevel: "requested", source: "package_default",
      files: [{ id: file.id, safeDisplayFilename: file.name, uploadedAt: label(file.uploadedAt), sizeLabel: `${file.sizeBytes} bytes`, mimeCategory: "file", uploadedByType: file.uploadedByType, uploadedByLabel: file.uploadedByType === "merchant" ? "Merchant" : "Two of Swords", downloadUrl: "" }] })),
    supportingDocuments: [], requestedDocumentCount: documents.length, receivedRequestedDocumentCount: documents.length,
    activeDocumentFileCount: documents.length, downloadAllDocumentsUrl: "", notes: [], activity: [], admin: [], adminAttention: "",
    detailSections: { business: [], owners: [], processing: [], bank: [] }, bankDetails: { rows: [], provided: false }, showBankTab: true,
    overview: { signatureState: getOverviewSignatureState({ signatureRequired: true, accepted: state.signing.accepted, awaiting: false, artifacts }),
      signedAtLabel: state.signing.acceptedAt ? label(state.signing.acceptedAt) : null, statusSinceLabel: label(row.statusChangedAt), waitingSinceLabel: null,
      lastActivityLabel: label(row.updatedAt), canArchive: false, activity: [] },
  };
}

/** Dedicated transient client projection of the audited retrieval response. */
export function inspectionDetails(data: InspectionAnswers): ApplicationLevel2Data {
  const rows: ApplicationLevel2Data["rows"] = { business: [], owners: [], processing: [], bank: [] };
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    const section = field.internalSection === "owner" ? "owners" : field.internalSection;
    if (!(section in rows)) continue;
    const value = data.merchantData[field.id];
    rows[section as keyof typeof rows].push({ fieldKey: field.fieldKey, label: field.label,
      value: value == null ? (data.fieldStates[field.id] === "not_applicable" ? "Not applicable" : "Not provided") : String(value), displayValue: value == null ? (data.fieldStates[field.id] === "not_applicable" ? "Not applicable" : "Not provided") : undefined,
      empty: "Not provided",
      optionLabels: field.valueType === "boolean" ? { true: "Yes", false: "No" } : Object.fromEntries((field.options ?? []).map(o => [o.value,o.label])), readOnly: true });
  }
  return { id: data.applicationId, statusLabel: formatApplicationStatus(data.status), archivedAt: data.archivedAt ? new Date(data.archivedAt) : null,
    signedInputsLocked: data.signing.accepted, canEditApplicationAnswers: false, canOfferSensitiveDataReveal: false,
    pricingSnapshot: { pricingMode: "custom", selectedPricingTemplateKey: null, modifiedFromTemplate: false, updatedLabel: null,
      pricingData: { ...data.pricing.values, fiservPricingMode: data.pricing.model, pricingContract: data.pricing.contract, ...(data.pricing.revision ? { pricingRevision: data.pricing.revision } : {}) } },
    fiservSetup: null, isFiserv: true, showBankTab: true, showPricingTab: true, rows, completionLink: null, showSource: false };
}
