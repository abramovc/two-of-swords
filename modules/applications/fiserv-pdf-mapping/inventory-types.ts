export type FiservPdfInventoryAlgorithmVersion = "algorithm:v1";

export type FiservPdfRectangle = readonly [number, number, number, number];

export type FiservPdfInventoryFieldKind =
  | "text"
  | "checkbox"
  | "radio"
  | "push_button"
  | "signature"
  | "choice"
  | "nonterminal"
  | "unknown";

export type FiservPdfInventoryTemplateIdentity = {
  templateId: string;
  templateVersion: string;
  sourceFilename: string;
  recommendedCanonicalFilename: string;
  pdfSha256: string;
  previousReviewDerivedFingerprint?: string;
  previousFingerprintSuperseded?: boolean;
};

export type FiservPdfInventoryPageRecord = {
  pageNumber: number;
  mediaBox: FiservPdfRectangle;
  cropBox: FiservPdfRectangle;
  rotation: number;
  width: number;
  height: number;
};

export type FiservPdfInventoryFieldRecord = {
  fullName: string;
  partialName: string;
  parentPath: string | null;
  fieldType: string | null;
  fieldKind: FiservPdfInventoryFieldKind;
  fieldFlags: number;
  kidCount: number;
  widgetCount: number;
  isRepeatedName: boolean;
  appearanceStates: readonly string[];
  exportValues: readonly string[];
};

export type FiservPdfInventoryWidgetRecord = {
  fieldName: string;
  partialName: string;
  parentPath: string | null;
  fieldType: string | null;
  fieldKind: FiservPdfInventoryFieldKind;
  pageNumber: number;
  pageWidgetIndex: number;
  globalWidgetIndex: number;
  rawRect: readonly number[];
  normalizedRect: FiservPdfRectangle | null;
  bottomLeftRect: FiservPdfRectangle | null;
  topLeftRect: FiservPdfRectangle | null;
  width: number | null;
  height: number | null;
  annotationFlags: number;
  fieldFlags: number;
  appearanceStates: readonly string[];
  exportValues: readonly string[];
  isRepeatedName: boolean;
  repeatedIndex: number;
  errors: readonly string[];
};

export type FiservPdfInventoryContractTargetRecord = {
  canonicalKey: string;
  status: string | null;
  confidence: string | null;
  fieldName: string;
  expectedFieldType: string | null;
  actualFieldKind: FiservPdfInventoryFieldKind | null;
  widgetCount: number;
};

export type FiservPdfInventoryContractValidationSummary = {
  contractEntryCount: number;
  eligibleNamedTargetsChecked: number;
  eligibleNamedTargets: readonly FiservPdfInventoryContractTargetRecord[];
  missingNamedTargets: readonly FiservPdfInventoryContractTargetRecord[];
  incompatibleTargetTypes: readonly FiservPdfInventoryContractTargetRecord[];
  duplicateDestinationOwners: readonly {
    fieldName: string;
    canonicalKeys: readonly string[];
  }[];
  repeatedTargetFindings: readonly FiservPdfInventoryContractTargetRecord[];
  lowConfidenceTargetsPresent: readonly FiservPdfInventoryContractTargetRecord[];
  unresolvedNamedTargetsPresent: readonly FiservPdfInventoryContractTargetRecord[];
  excludedEntriesByReason: Readonly<Record<string, number>>;
};

export type FiservPdfInventorySummary = {
  fieldKindCounts: Readonly<Record<string, number>>;
  widgetKindCounts: Readonly<Record<string, number>>;
  fieldTypeCounts: Readonly<Record<string, number>>;
  widgetTypeCounts: Readonly<Record<string, number>>;
  repeatedFieldNames: readonly {
    fieldName: string;
    widgetCount: number;
    pages: readonly number[];
  }[];
  malformedWidgetCount: number;
  radioGroupCount: number;
};

export type FiservPdfInventoryExtractionError = {
  fieldName: string;
  pageNumber: number;
  globalWidgetIndex: number;
  error: string;
};

export type FiservPdfInventory = {
  schemaVersion: "fiserv-pdf-inventory.v1";
  templateIdentity: FiservPdfInventoryTemplateIdentity;
  inventoryAlgorithmVersion: FiservPdfInventoryAlgorithmVersion;
  canonicalInventoryFingerprint: string;
  pageCount: number;
  uniqueFieldCount: number;
  widgetCount: number;
  pages: readonly FiservPdfInventoryPageRecord[];
  fields: readonly FiservPdfInventoryFieldRecord[];
  widgets: readonly FiservPdfInventoryWidgetRecord[];
  summary: FiservPdfInventorySummary;
  contractValidation: FiservPdfInventoryContractValidationSummary;
  extractionErrors: readonly FiservPdfInventoryExtractionError[];
};
