export type PackageId =
  | "standard-pre-application"
  | "high-risk-pre-application"
  | "cardconnect"
  | "fiserv";

export type RuntimePacketPackageKey =
  | "pre_application"
  | "high_risk"
  | "cardconnect"
  | "fiserv";

export type PackageFieldCategory =
  | "business"
  | "owner_principal"
  | "processing"
  | "banking";

export type PackageFieldType =
  | "address"
  | "checkbox_group"
  | "date"
  | "email"
  | "number"
  | "percent_total"
  | "phone"
  | "radio"
  | "select"
  | "text"
  | "url";

export type PackageFieldSensitivity =
  | "none"
  | "business_sensitive"
  | "protected";

export type PackagePricingFieldKey =
  | "qualifiedRate"
  | "midQualifiedRate"
  | "nonQualifiedRate"
  | "transactionFee"
  | "monthlyFee"
  | "annualFee"
  | "gatewayFee"
  | "chargebackFee"
  | "pciComplianceFee";

export type PackageDocumentRequirement =
  | "requested"
  | "required"
  | "conditional";

export type PackagePricingMode = "template" | "custom";

export type PackagePricingDefaultMode = "empty" | "template" | "custom";

export type PackageFieldPolicy = {
  fieldKey: string;
  label: string;
  category: PackageFieldCategory;
  type: PackageFieldType;
  required: boolean;
  visible: boolean;
  prefillableByAgent: boolean;
  collectedFromMerchant: boolean;
  sensitivity: PackageFieldSensitivity;
  onPdf: boolean;
  placeholder?: string;
  sourceCsvLabel: string;
};

export type PackagePricingFieldPolicy = {
  fieldKey: PackagePricingFieldKey;
  label: string;
  valueType: "rate" | "fee";
  unit: "percent" | "currency";
};

export type PackagePricingPolicy = {
  requirement: "not_required" | "required";
  allowEmpty: boolean;
  defaultMode: PackagePricingDefaultMode;
  allowedModes: readonly PackagePricingMode[];
  starterTemplateKeys: readonly string[];
  showOnPublicReview: "when_configured";
  supportsModifiedFromTemplate: boolean;
  fields: readonly PackagePricingFieldPolicy[];
};

export type PackageRequestedDocumentPolicy = {
  documentKey: string;
  label: string;
  requirement: PackageDocumentRequirement;
  sensitivity: PackageFieldSensitivity;
  helperText?: string;
};

export type PackageReviewLinkPolicy = {
  linkKey:
    | "terms_and_conditions"
    | "merchant_processing_agreement"
    | "ach_agreement"
    | "program_guide"
    | "privacy_policy"
    | "package_addendum";
  label: string;
  url: string | null;
  requiredForReview: boolean;
};

export type PackageVisibilityPolicy = {
  visibleSections: readonly PackageFieldCategory[];
  showPricingOnPublicReview: "when_configured";
  showRequestedDocuments: boolean;
  showReviewLinks: boolean;
};

export type PackagePrefillPolicy = {
  allowAgentPrefill: boolean;
  allowProtectedFieldPrefill: false;
  protectedFieldStorage:
    | "separate_sensitive_boundary_required"
    | "applications_draft_data_mvp";
};

export type PackageFullStandardSetupPolicy = {
  signerTitleRequirement: "required" | "not_required";
};

export type PackagePolicy = {
  id: PackageId;
  runtimePacketPackageKey: RuntimePacketPackageKey;
  displayName: string;
  description: string;
  fields: readonly PackageFieldPolicy[];
  pricing: PackagePricingPolicy;
  requestedDocuments: readonly PackageRequestedDocumentPolicy[];
  reviewLinks: readonly PackageReviewLinkPolicy[];
  visibility: PackageVisibilityPolicy;
  prefill: PackagePrefillPolicy;
  fullStandardSetup?: PackageFullStandardSetupPolicy;
  sourceCsv: {
    file: string | null;
    note: string;
  };
};
