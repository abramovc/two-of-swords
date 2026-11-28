export const FISERV_PDF_MAPPING_STATUSES = [
  "mapped",
  "mapped_low_confidence",
  "source_missing",
  "target_missing",
  "product_decision_required",
  "future_implementation_required",
  "intentionally_unmapped",
  "unsupported",
] as const;

export type FiservPdfMappingStatus =
  (typeof FISERV_PDF_MAPPING_STATUSES)[number];

export const FISERV_PDF_MAPPING_CONFIDENCE_LEVELS = [
  "high",
  "medium",
  "low",
  "unresolved",
] as const;

export type FiservPdfMappingConfidence =
  (typeof FISERV_PDF_MAPPING_CONFIDENCE_LEVELS)[number];

export type FiservPdfTemplateIdentity = {
  templateId: string;
  templateVersion: string;
  sourceFilename: string;
  recommendedCanonicalFilename: string;
  sha256: string;
  pageCount: number;
  uniqueFieldCount: number;
  widgetCount: number;
  fieldInventoryFingerprint: string;
  fingerprintProvenance: "review-derived" | "algorithm:v1";
  fingerprintAlgorithmOwnerIssue: "10N-331";
  notes?: readonly string[];
};

export type FiservPdfCanonicalSection =
  | "business"
  | "owner"
  | "processing"
  | "bank"
  | "pricing"
  | "signature"
  | "artifact";

export type FiservPdfFieldSensitivity =
  | "non_sensitive"
  | "business_sensitive"
  | "protected"
  | "signature_evidence"
  | "artifact_metadata";

export type FiservPdfRuntimeSource =
  | "fiserv_v2_field_contract"
  | "fiserv_draft"
  | "application_pricing"
  | "public_submission_bank_accounts"
  | "public_submission_owner_identity_records"
  | "application_recipients"
  | "signing_ceremony"
  | "artifact_pipeline"
  | "not_currently_collected";

export type FiservPdfSourceAccessor =
  | "direct_draft_or_autosave"
  | "masked_summary_only"
  | "authorized_artifact_only"
  | "current_signing_ceremony"
  | "current_artifact_metadata"
  | "future_signing_ceremony"
  | "future_artifact_metadata"
  | "not_available";

export type FiservPdfRuntimeSourceMetadata = {
  source: FiservPdfRuntimeSource;
  /**
   * Existing Fiserv field-contract identifier when this register row projects
   * a currently defined field. This is a downstream link, not a second field
   * definition.
   */
  canonicalFieldId?: string;
  compositeChildId?: string;
  draftPath?: string;
  publicFormFieldName?: string;
  runtimeFieldKey?: string;
  pricingFieldId?: string;
  storageBoundary?: string;
  accessor: FiservPdfSourceAccessor;
  notes?: string;
};

export type FiservPdfTargetBehavior =
  | "named_acroform_field"
  | "agreement_text"
  | "graphical_or_coordinate_destination"
  | "metadata_only";

export type FiservPdfTargetFieldType = "text" | "checkbox" | "radio" | "signature";

export type FiservPdfTarget = {
  fieldName: string;
  fieldType?: FiservPdfTargetFieldType;
  behavior: FiservPdfTargetBehavior;
  exportValue?: string;
  literalValue?: string;
  notes?: string;
};

export type FiservPdfRequirement =
  | "required"
  | "optional"
  | "conditional"
  | "future_required"
  | "not_applicable";

export type FiservPdfRepeatedFieldBehavior = {
  mode:
    | "not_repeated"
    | "single_current_owner"
    | "owner_indexed"
    | "future_owner_indexed"
    | "repeated_destination";
  currentRuntimeLimit?: string;
  pdfMaximum?: number;
  notes?: string;
};

export type FiservPdfGapMetadata = {
  issue: "10N-478";
  category:
    | "source_gap"
    | "target_gap"
    | "product_decision"
    | "future_implementation"
    | "pricing"
    | "sensitive_data";
  summary: string;
};

export type FiservPdfProtectedFieldMetadata = {
  storageBoundary:
    | "public_submission_bank_accounts"
    | "public_submission_owner_identity_records";
  genericSafeOutput:
    | "last_four_summary"
    | "masked_summary"
    | "presence_only_summary"
    | "protected_unavailable";
  genericAccess: "summary_only" | "unavailable";
  artifactAccess: "server_only_raw_prerequisite";
};

/**
 * Packet-wide audit classifications. Existing mapping states are reused rather
 * than restated under new labels; the added values describe cross-cutting
 * audit findings that are not themselves PDF mapping states.
 */
export type FiservPdfAuditClassification =
  | FiservPdfMappingStatus
  | "partial"
  | "consumer_drift"
  | "sensitive_boundary_conflict"
  | "validation_conflict"
  | "legacy"
  | "evidence_insufficient";

export type FiservPdfAuditPriority = "A" | "B" | "C" | "D";

export type FiservPdfAuditArea =
  | "business_identity_and_profile"
  | "owners_and_principals"
  | "processing"
  | "bank"
  | "pricing"
  | "documents"
  | "review_and_legal"
  | "signing_and_page_9"
  | "derived_pdf_and_artifact_outputs"
  | "setup_and_readiness"
  | "legacy_reference_inputs";

/**
 * Grouped packet audit output. These rows are register projections, not
 * canonical field definitions and not new packet runtime behavior.
 */
export type FiservPdfAuditGroup = {
  area: FiservPdfAuditArea;
  label: string;
  classification: FiservPdfAuditClassification;
  priority: FiservPdfAuditPriority;
  summary: string;
  downstreamOwners?: readonly FiservPdfDownstreamOwner[];
};

export type FiservPdfPricingTargetBehavior =
  | "named_pdf_field"
  | "low_confidence_named_pdf_field"
  | "agreement_text"
  | "target_missing"
  | "product_decision_required"
  | "intentionally_unmapped";

export type FiservPdfDownstreamOwner =
  | "10N-569"
  | "10N-331"
  | "10N-468"
  | "10N-332"
  | "10N-73"
  | "10N-333"
  | "10N-334"
  | "10N-478";

export type FiservPdfMappingEntry<TransformId extends string = string> = {
  canonicalKey: string;
  label: string;
  section: FiservPdfCanonicalSection;
  source: FiservPdfRuntimeSourceMetadata;
  sensitivity: FiservPdfFieldSensitivity;
  requirement: FiservPdfRequirement;
  status: FiservPdfMappingStatus;
  confidence: FiservPdfMappingConfidence;
  transform: TransformId;
  targets?: readonly FiservPdfTarget[];
  repeated?: FiservPdfRepeatedFieldBehavior;
  protectedField?: FiservPdfProtectedFieldMetadata;
  gap?: FiservPdfGapMetadata;
  downstreamOwner?: FiservPdfDownstreamOwner;
  pricingBehavior?: FiservPdfPricingTargetBehavior;
  notes?: string;
};

export type FiservPdfMappingCoverageSummary = {
  totalEntries: number;
  byStatus: Record<FiservPdfMappingStatus, number>;
  pricingEntries: number;
  protectedEntries: number;
  unresolvedEntries: number;
  sourceMissingEntries: number;
  targetMissingEntries: number;
};
