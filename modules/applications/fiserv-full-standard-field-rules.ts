import {
  FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS,
  type FiservFullStandardFoundationFieldId,
} from "@/modules/applications/fiserv-v2-field-contract";

export type FiservFullStandardCondition = {
  kind: "legal_address_differs_from_business";
};

export type FiservFullStandardFieldRequirement =
  | { kind: "required" }
  | { kind: "optional" }
  | { kind: "conditional"; condition: FiservFullStandardCondition };

export type FiservFullStandardDesktopSpan = "full" | "half" | "third";

/**
 * Layout is a desktop composition preference only. Mobile remains full-width
 * by default; components retain all breakpoint, grid, gap, and exception CSS.
 */
export type FiservFullStandardDesktopLayout = {
  desktopSpan: FiservFullStandardDesktopSpan;
};

export type FiservFullStandardEditableSurfaceRule =
  | {
      kind: "visible";
      editable: boolean;
      /** Generic surfaces may receive only the canonical safe output. */
      output: "safe_output";
      labelOverride?: string;
      helperTextOverride?: string;
      layout?: FiservFullStandardDesktopLayout;
    }
  | { kind: "hidden" }
  | {
      /**
       * Collection happens through a dedicated protected boundary rather than
       * generic public form state. This does not provide raw-value access.
       */
      kind: "protected_boundary";
    };

export type FiservFullStandardReviewPresentation =
  | { kind: "independent_row" }
  | {
      /**
       * Review omit means this source field has no independent row. It may
       * contribute its approved safe value to this consumer-specific aggregate.
       */
      kind: "aggregate_input";
      aggregate: "business_address" | "legal_address";
    }
  | {
      /** A value that guides Review presentation without rendering a row. */
      kind: "presentation_control";
    };

export type FiservFullStandardReviewSurfaceRule = {
  visible: boolean;
  summary: "safe_output" | "omit";
  presentation: FiservFullStandardReviewPresentation;
  labelOverride?: string;
};

/**
 * Intent is deliberately high-level. PDF targets, transforms, confidence,
 * gaps, and artifact-only protected access remain downstream mapping concerns.
 */
export type FiservFullStandardArtifactIntent =
  | "eligible"
  | "not_applicable"
  | "deferred";

export type FiservFullStandardPackageFieldRule = {
  canonicalFieldId: FiservFullStandardFoundationFieldId;
  included: true;
  section: "business" | "owner";
  order: number;
  requirement: FiservFullStandardFieldRequirement;
  public: FiservFullStandardEditableSurfaceRule;
  internal: FiservFullStandardEditableSurfaceRule;
  review: FiservFullStandardReviewSurfaceRule;
  artifactIntent: FiservFullStandardArtifactIntent;
};

const REQUIRED = { kind: "required" } as const;
const OPTIONAL = { kind: "optional" } as const;
const LEGAL_ADDRESS_REQUIRED = {
  kind: "conditional",
  condition: { kind: "legal_address_differs_from_business" },
} as const;

const BUSINESS_PUBLIC_HALF = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "half" },
} as const;
const BUSINESS_INTERNAL_HALF = {
  kind: "visible",
  editable: false,
  output: "safe_output",
  layout: { desktopSpan: "half" },
} as const;
const BUSINESS_PUBLIC_THIRD = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "third" },
} as const;
const BUSINESS_INTERNAL_THIRD = {
  kind: "visible",
  editable: false,
  output: "safe_output",
  layout: { desktopSpan: "third" },
} as const;
const BUSINESS_PUBLIC_FULL = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "full" },
} as const;
const BUSINESS_INTERNAL_FULL = {
  kind: "visible",
  editable: false,
  output: "safe_output",
  layout: { desktopSpan: "full" },
} as const;
const SAFE_REVIEW = {
  visible: true,
  summary: "safe_output",
  presentation: { kind: "independent_row" },
} as const;
const BUSINESS_ADDRESS_AGGREGATE_REVIEW = {
  visible: false,
  summary: "omit",
  presentation: { kind: "aggregate_input", aggregate: "business_address" },
} as const;
const LEGAL_ADDRESS_AGGREGATE_REVIEW = {
  visible: false,
  summary: "omit",
  presentation: { kind: "aggregate_input", aggregate: "legal_address" },
} as const;
const PRESENTATION_CONTROL_REVIEW = {
  visible: false,
  summary: "omit",
  presentation: { kind: "presentation_control" },
} as const;

/**
 * Full Standard package use for the narrowly bounded foundation slice. The
 * merchant Review Business projection consumes the Review policy; legacy
 * FiservMerchantField remains the compatibility surface for other consumers.
 */
export const FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES = {
  business_legal_name: {
    canonicalFieldId: "business_legal_name",
    included: true,
    section: "business",
    order: 10,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_dba: {
    canonicalFieldId: "business_dba",
    included: true,
    section: "business",
    order: 20,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_HALF,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_tax_id: {
    canonicalFieldId: "business_tax_id",
    included: true,
    section: "business",
    order: 30,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_start_date: {
    canonicalFieldId: "business_start_date",
    included: true,
    section: "business",
    order: 40,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_industry: {
    canonicalFieldId: "business_industry",
    included: true,
    section: "business",
    order: 50,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_email: {
    canonicalFieldId: "business_email",
    included: true,
    section: "business",
    order: 60,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_HALF,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_phone: {
    canonicalFieldId: "business_phone",
    included: true,
    section: "business",
    order: 70,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_HALF,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_website: {
    canonicalFieldId: "business_website",
    included: true,
    section: "business",
    order: 80,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_HALF,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  company_structure: {
    canonicalFieldId: "company_structure",
    included: true,
    section: "business",
    order: 90,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_HALF,
    internal: BUSINESS_INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "deferred",
  },
  state_filed: {
    canonicalFieldId: "state_filed",
    included: true,
    section: "business",
    order: 100,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: SAFE_REVIEW,
    artifactIntent: "deferred",
  },
  products_services_sold: {
    canonicalFieldId: "products_services_sold",
    included: true,
    section: "business",
    order: 110,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_address: {
    canonicalFieldId: "business_address",
    included: true,
    section: "business",
    order: 130,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_city: {
    canonicalFieldId: "business_city",
    included: true,
    section: "business",
    order: 140,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_state: {
    canonicalFieldId: "business_state",
    included: true,
    section: "business",
    order: 150,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_zip: {
    canonicalFieldId: "business_zip",
    included: true,
    section: "business",
    order: 160,
    requirement: REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_address_same_as_business: {
    canonicalFieldId: "legal_address_same_as_business",
    included: true,
    section: "business",
    order: 170,
    requirement: OPTIONAL,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: PRESENTATION_CONTROL_REVIEW,
    artifactIntent: "not_applicable",
  },
  legal_address: {
    canonicalFieldId: "legal_address",
    included: true,
    section: "business",
    order: 180,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: BUSINESS_PUBLIC_FULL,
    internal: BUSINESS_INTERNAL_FULL,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_city: {
    canonicalFieldId: "legal_city",
    included: true,
    section: "business",
    order: 190,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_state: {
    canonicalFieldId: "legal_state",
    included: true,
    section: "business",
    order: 200,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_zip: {
    canonicalFieldId: "legal_zip",
    included: true,
    section: "business",
    order: 210,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: BUSINESS_PUBLIC_THIRD,
    internal: BUSINESS_INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  owner_ssn: {
    canonicalFieldId: "owner_ssn",
    included: true,
    section: "owner",
    order: 120,
    requirement: REQUIRED,
    public: { kind: "protected_boundary" },
    internal: { kind: "visible", editable: false, output: "safe_output" },
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
} as const satisfies Record<
  keyof typeof FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS,
  FiservFullStandardPackageFieldRule
>;

export function getFiservFullStandardPackageFieldRule(
  id: FiservFullStandardFoundationFieldId,
) {
  return FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES[id];
}
