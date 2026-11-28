import type {
  PackagePolicy,
  PackageRequestedDocumentPolicy,
} from "./types";
import {
  standardPreApplicationFields,
  standardPricingFields,
  standardRequestedDocuments,
  standardReviewLinks,
} from "./standard-pre-application";

const highRiskAdditionalRequestedDocuments = [
  {
    documentKey: "business_formation_documents",
    label: "Business formation / corporation documents",
    requirement: "required",
    sensitivity: "business_sensitive",
  },
  {
    documentKey: "processing_statements_last_3_months",
    label: "Last 3 months of processing statements",
    requirement: "required",
    sensitivity: "business_sensitive",
  },
  {
    documentKey: "business_tax_returns_last_2_years",
    label: "Last 2 years of business tax returns",
    requirement: "required",
    sensitivity: "business_sensitive",
  },
  {
    documentKey: "year_to_date_profit_and_loss_or_income_statement",
    label: "Year-to-date profit and loss or income statement",
    requirement: "required",
    sensitivity: "business_sensitive",
  },
  {
    documentKey: "current_balance_sheet",
    label: "Current balance sheet",
    requirement: "required",
    sensitivity: "business_sensitive",
  },
] satisfies readonly PackageRequestedDocumentPolicy[];

const highRiskStandardRequestedDocuments = standardRequestedDocuments.map(
  (document) => ({
    ...document,
    requirement: "required",
  }),
) satisfies readonly PackageRequestedDocumentPolicy[];

export const highRiskRequestedDocuments = [
  ...highRiskStandardRequestedDocuments,
  ...highRiskAdditionalRequestedDocuments,
] satisfies readonly PackageRequestedDocumentPolicy[];

export const highRiskPreApplicationPolicy = {
  id: "high-risk-pre-application",
  runtimePacketPackageKey: "high_risk",
  displayName: "High-Risk PreApplication",
  description:
    "Higher-touch pre-application package that starts from Standard PreApplication fields and requests additional high-risk review documents.",
  fields: standardPreApplicationFields,
  pricing: {
    requirement: "not_required",
    allowEmpty: true,
    defaultMode: "empty",
    allowedModes: ["template", "custom"],
    starterTemplateKeys: [],
    showOnPublicReview: "when_configured",
    supportsModifiedFromTemplate: true,
    fields: standardPricingFields,
  },
  requestedDocuments: highRiskRequestedDocuments,
  reviewLinks: standardReviewLinks,
  visibility: {
    visibleSections: ["business", "owner_principal", "processing", "banking"],
    showPricingOnPublicReview: "when_configured",
    showRequestedDocuments: true,
    showReviewLinks: true,
  },
  prefill: {
    allowAgentPrefill: true,
    allowProtectedFieldPrefill: false,
    protectedFieldStorage: "separate_sensitive_boundary_required",
  },
  sourceCsv: {
    file: null,
    note: "No High-Risk source CSV exists yet; this policy reuses Standard PreApplication fields and adds high-risk document requests.",
  },
} satisfies PackagePolicy;
