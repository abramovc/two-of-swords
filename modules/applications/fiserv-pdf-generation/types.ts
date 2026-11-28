import type {
  FiservPdfCanonicalSection,
  FiservPdfFieldSensitivity,
  FiservPdfMappingConfidence,
  FiservPdfMappingStatus,
  FiservPdfRequirement,
  FiservPdfTargetFieldType,
} from "@/modules/applications/fiserv-pdf-mapping";

export type FiservPdfGenerationMode =
  | "recognizable_synthetic"
  | "mapping_label_diagnostic"
  | "application_draft";

export type FiservPdfCanonicalValue =
  | string
  | number
  | boolean
  | null
  | undefined;

export type FiservPdfGenerationInput = {
  templateId: string;
  templateVersion: string;
  scenarioId: string;
  generationMode: FiservPdfGenerationMode;
  valuesByCanonicalKey: Readonly<Record<string, FiservPdfCanonicalValue>>;
};

export const FISERV_PDF_GENERATION_RESULTS = [
  "filled",
  "filled_low_confidence",
  "missing_source_value",
  "target_missing",
  "source_missing",
  "product_decision_required",
  "future_implementation_required",
  "intentionally_unmapped",
  "unsupported",
  "transform_failed",
  "target_not_found",
  "validation_failed",
  "excluded",
  "warning",
  "blocking_failure",
] as const;

export type FiservPdfGenerationResult =
  (typeof FISERV_PDF_GENERATION_RESULTS)[number];

export type FiservPdfReportRow = {
  canonicalKey: string;
  label: string;
  section: FiservPdfCanonicalSection;
  sensitivity: FiservPdfFieldSensitivity;
  requirement: FiservPdfRequirement;
  sourcePresent: boolean;
  contractStatus: FiservPdfMappingStatus;
  confidence: FiservPdfMappingConfidence;
  pdfTargetName: string | null;
  pdfTargetType: FiservPdfTargetFieldType | null;
  transform: string;
  result: FiservPdfGenerationResult;
  filled: boolean;
  safeValueSummary: string | null;
  warning: string | null;
  error: string | null;
  downstreamOwner: string | null;
  relatedGapIssue: string | null;
};

export type FiservPdfReportSummary = {
  totalEntriesConsidered: number;
  filled: number;
  filledLowConfidence: number;
  warnings: number;
  blockingFailures: number;
  missingSource: number;
  missingTarget: number;
  transformFailures: number;
  protectedEntries: number;
  pricingEntries: number;
};

export type FiservPdfGenerationReport = {
  scenarioId: string;
  generationMode: FiservPdfGenerationMode;
  success: boolean;
  partial: boolean;
  templateId: string;
  templateVersion: string;
  templateSha256: string;
  inventoryFingerprint: string;
  rows: readonly FiservPdfReportRow[];
  summary: FiservPdfReportSummary;
};

export type FiservPdfGenerationOutput = {
  report: FiservPdfGenerationReport;
  pdfBytes: Uint8Array | null;
  filename: string | null;
};
