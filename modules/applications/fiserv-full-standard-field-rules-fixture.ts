import {
  FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS,
  FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS,
  getFiservFieldById,
  type FiservCanonicalFieldDefinition,
  type FiservFullStandardFoundationFieldId,
  type FiservMerchantField,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES,
  type FiservFullStandardDesktopLayout,
  type FiservFullStandardPackageFieldRule,
} from "./fiserv-full-standard-field-rules";

type Assert<Value extends true> = Value;
type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() =>
    Value extends Right ? 1 : 2
    ? true
    : false;

type CompatibilityFinding = {
  fieldId: string;
  property: string;
  expected: unknown;
  actual: unknown;
};

function formatValue(value: unknown) {
  return value === undefined ? "undefined" : JSON.stringify(value);
}

function collectDeepEqualityFindings({
  fieldId,
  property,
  expected,
  actual,
}: CompatibilityFinding): CompatibilityFinding[] {
  if (Object.is(expected, actual)) {
    return [];
  }

  if (Array.isArray(expected) && Array.isArray(actual)) {
    const findings: CompatibilityFinding[] = [];
    const length = Math.max(expected.length, actual.length);

    for (let index = 0; index < length; index += 1) {
      findings.push(
        ...collectDeepEqualityFindings({
          fieldId,
          property: `${property}[${index}]`,
          expected: expected[index],
          actual: actual[index],
        }),
      );
    }

    return findings;
  }

  if (
    typeof expected === "object" &&
    expected !== null &&
    typeof actual === "object" &&
    actual !== null &&
    !Array.isArray(expected) &&
    !Array.isArray(actual)
  ) {
    const expectedRecord = expected as Record<string, unknown>;
    const actualRecord = actual as Record<string, unknown>;
    const keys = new Set([
      ...Object.keys(expectedRecord),
      ...Object.keys(actualRecord),
    ]);

    return [...keys].flatMap((key) =>
      collectDeepEqualityFindings({
        fieldId,
        property: `${property}.${key}`,
        expected: expectedRecord[key],
        actual: actualRecord[key],
      }),
    );
  }

  return [{ fieldId, property, expected, actual }];
}

function assertNoCompatibilityFindings(
  findings: readonly CompatibilityFinding[],
) {
  if (findings.length === 0) {
    return;
  }

  const [finding] = findings;
  throw new Error(
    `Full Standard compatibility mismatch for ${finding.fieldId}.${finding.property}: expected ${formatValue(finding.expected)}, received ${formatValue(finding.actual)}.`,
  );
}

function assertFinding(
  findings: readonly CompatibilityFinding[],
  property: string,
) {
  if (findings.some((finding) => finding.property === property)) {
    return;
  }

  throw new Error(
    `Expected Full Standard compatibility finding for ${property}.`,
  );
}

/**
 * Compares only field meaning duplicated in the canonical and legacy layers.
 * Runtime bindings such as draft paths and public form names deliberately stay
 * out of this fixture because they are not canonical field semantics.
 */
export function collectCanonicalCompatibilityFindings({
  canonical,
  legacy,
}: {
  canonical: FiservCanonicalFieldDefinition;
  legacy: FiservMerchantField;
}): CompatibilityFinding[] {
  const fieldId = canonical.id;

  return [
    { property: "id", expected: canonical.id, actual: legacy.id },
    { property: "label", expected: canonical.label, actual: legacy.label },
    {
      property: "inputKind",
      expected: canonical.inputKind,
      actual: legacy.inputKind,
    },
    {
      property: "valueType",
      expected: canonical.valueType,
      actual: legacy.valueType,
    },
    { property: "options", expected: canonical.options, actual: legacy.options },
    {
      property: "normalization",
      expected: canonical.normalization,
      actual: legacy.normalization,
    },
    {
      property: "validationGroup",
      expected: canonical.validationGroup,
      actual: legacy.validationGroup,
    },
    {
      property: "validationRules",
      expected: canonical.validationRules,
      actual: legacy.validationRules,
    },
    {
      property: "sensitivity",
      expected: canonical.sensitivity,
      actual: legacy.sensitivity,
    },
    { property: "masking", expected: canonical.masking, actual: legacy.masking },
    {
      property: "safeOutput",
      expected: canonical.safeOutput,
      actual: legacy.fullStandardContract?.safeOutput,
    },
  ].flatMap(({ property, expected, actual }) =>
    collectDeepEqualityFindings({ fieldId, property, expected, actual }),
  );
}

function collectPackageRuleCompatibilityFindings({
  fieldId,
  expected,
  actual,
}: {
  fieldId: FiservFullStandardFoundationFieldId;
  expected: FiservFullStandardPackageFieldRule;
  actual: FiservFullStandardPackageFieldRule;
}) {
  return collectDeepEqualityFindings({
    fieldId,
    property: "packageRule",
    expected,
    actual,
  });
}

const REQUIRED = { kind: "required" } as const;
const OPTIONAL = { kind: "optional" } as const;
const LEGAL_ADDRESS_REQUIRED = {
  kind: "conditional",
  condition: { kind: "legal_address_differs_from_business" },
} as const;
const PUBLIC_HALF = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "half" },
} as const;
const INTERNAL_HALF = {
  kind: "visible",
  editable: false,
  output: "safe_output",
  layout: { desktopSpan: "half" },
} as const;
const PUBLIC_THIRD = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "third" },
} as const;
const INTERNAL_THIRD = {
  kind: "visible",
  editable: false,
  output: "safe_output",
  layout: { desktopSpan: "third" },
} as const;
const PUBLIC_FULL = {
  kind: "visible",
  editable: true,
  output: "safe_output",
  layout: { desktopSpan: "full" },
} as const;
const INTERNAL_FULL = {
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
 * Fixture-only approval boundary for the first Full Standard proof slice.
 * This list is intentionally independent from production exports, maps, and
 * legacy definitions so scope expansion cannot redefine the approved slice.
 */
const APPROVED_PROOF_SLICE_IDS = [
  "business_legal_name",
  "business_dba",
  "business_tax_id",
  "business_start_date",
  "business_industry",
  "business_email",
  "business_phone",
  "business_website",
  "company_structure",
  "state_filed",
  "products_services_sold",
  "business_address",
  "business_city",
  "business_state",
  "business_zip",
  "legal_address_same_as_business",
  "legal_address",
  "legal_city",
  "legal_state",
  "legal_zip",
  "owner_ssn",
] as const;

/**
 * Fixture-only evidence of the current proof-slice package behavior. This
 * does not make the legacy hybrid contract permanent architectural authority.
 * It records the expected staged-adoption behavior until consumers move in a
 * later scoped story.
 */
const FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS = {
  business_legal_name: {
    canonicalFieldId: "business_legal_name",
    included: true,
    section: "business",
    order: 10,
    requirement: REQUIRED,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_dba: {
    canonicalFieldId: "business_dba",
    included: true,
    section: "business",
    order: 20,
    requirement: REQUIRED,
    public: PUBLIC_HALF,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_tax_id: {
    canonicalFieldId: "business_tax_id",
    included: true,
    section: "business",
    order: 30,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_start_date: {
    canonicalFieldId: "business_start_date",
    included: true,
    section: "business",
    order: 40,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_industry: {
    canonicalFieldId: "business_industry",
    included: true,
    section: "business",
    order: 50,
    requirement: REQUIRED,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_email: {
    canonicalFieldId: "business_email",
    included: true,
    section: "business",
    order: 60,
    requirement: REQUIRED,
    public: PUBLIC_HALF,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_phone: {
    canonicalFieldId: "business_phone",
    included: true,
    section: "business",
    order: 70,
    requirement: REQUIRED,
    public: PUBLIC_HALF,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_website: {
    canonicalFieldId: "business_website",
    included: true,
    section: "business",
    order: 80,
    requirement: REQUIRED,
    public: PUBLIC_HALF,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  company_structure: {
    canonicalFieldId: "company_structure",
    included: true,
    section: "business",
    order: 90,
    requirement: REQUIRED,
    public: PUBLIC_HALF,
    internal: INTERNAL_HALF,
    review: SAFE_REVIEW,
    artifactIntent: "deferred",
  },
  state_filed: {
    canonicalFieldId: "state_filed",
    included: true,
    section: "business",
    order: 100,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: SAFE_REVIEW,
    artifactIntent: "deferred",
  },
  products_services_sold: {
    canonicalFieldId: "products_services_sold",
    included: true,
    section: "business",
    order: 110,
    requirement: REQUIRED,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: SAFE_REVIEW,
    artifactIntent: "eligible",
  },
  business_address: {
    canonicalFieldId: "business_address",
    included: true,
    section: "business",
    order: 130,
    requirement: REQUIRED,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_city: {
    canonicalFieldId: "business_city",
    included: true,
    section: "business",
    order: 140,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_state: {
    canonicalFieldId: "business_state",
    included: true,
    section: "business",
    order: 150,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  business_zip: {
    canonicalFieldId: "business_zip",
    included: true,
    section: "business",
    order: 160,
    requirement: REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: BUSINESS_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_address_same_as_business: {
    canonicalFieldId: "legal_address_same_as_business",
    included: true,
    section: "business",
    order: 170,
    requirement: OPTIONAL,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: PRESENTATION_CONTROL_REVIEW,
    artifactIntent: "not_applicable",
  },
  legal_address: {
    canonicalFieldId: "legal_address",
    included: true,
    section: "business",
    order: 180,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: PUBLIC_FULL,
    internal: INTERNAL_FULL,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_city: {
    canonicalFieldId: "legal_city",
    included: true,
    section: "business",
    order: 190,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_state: {
    canonicalFieldId: "legal_state",
    included: true,
    section: "business",
    order: 200,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  legal_zip: {
    canonicalFieldId: "legal_zip",
    included: true,
    section: "business",
    order: 210,
    requirement: LEGAL_ADDRESS_REQUIRED,
    public: PUBLIC_THIRD,
    internal: INTERNAL_THIRD,
    review: LEGAL_ADDRESS_AGGREGATE_REVIEW,
    artifactIntent: "eligible",
  },
  /**
   * Legacy public/review booleans intentionally do not govern protected SSN.
   * The package rule records the approved protected collection and safe
   * summary posture without authorizing generic raw access.
   */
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
  FiservFullStandardFoundationFieldId,
  FiservFullStandardPackageFieldRule
>;

type ProofSliceIdFinding = {
  label: string;
  missingIds: string[];
  unexpectedIds: string[];
  duplicateIds: string[];
};

function collectProofSliceIdFinding({
  label,
  ids,
}: {
  label: string;
  ids: readonly string[];
}): ProofSliceIdFinding | null {
  const approvedIds = new Set<string>(APPROVED_PROOF_SLICE_IDS);
  const idCounts = new Map<string, number>();

  for (const id of ids) {
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }

  const missingIds = APPROVED_PROOF_SLICE_IDS.filter(
    (id) => !idCounts.has(id),
  );
  const unexpectedIds = [...idCounts.keys()]
    .filter((id) => !approvedIds.has(id))
    .sort();
  const duplicateIds = [...idCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .sort();

  if (
    missingIds.length === 0 &&
    unexpectedIds.length === 0 &&
    duplicateIds.length === 0
  ) {
    return null;
  }

  return { label, missingIds, unexpectedIds, duplicateIds };
}

function assertExactProofSliceIds({
  label,
  ids,
}: {
  label: string;
  ids: readonly string[];
}) {
  const finding = collectProofSliceIdFinding({ label, ids });
  if (!finding) {
    return;
  }

  throw new Error(
    `Full Standard proof-slice ID mismatch for ${finding.label}: missing IDs [${finding.missingIds.join(", ") || "none"}]; unexpected IDs [${finding.unexpectedIds.join(", ") || "none"}]; duplicate IDs [${finding.duplicateIds.join(", ") || "none"}].`,
  );
}

function assertPositiveCompatibility() {
  assertExactProofSliceIds({
    label: "production foundation IDs",
    ids: FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS,
  });
  assertExactProofSliceIds({
    label: "canonical definition keys",
    ids: Object.keys(FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS),
  });
  assertExactProofSliceIds({
    label: "Full Standard package-rule keys",
    ids: Object.keys(FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES),
  });
  assertExactProofSliceIds({
    label: "fixture package-expectation keys",
    ids: Object.keys(FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS),
  });

  for (const id of FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS) {
    const legacy = getFiservFieldById(id);
    if (!legacy) {
      throw new Error(`Missing legacy FiservMerchantField for ${id}.`);
    }

    assertNoCompatibilityFindings(
      collectCanonicalCompatibilityFindings({
        canonical: FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS[id],
        legacy,
      }),
    );
    assertNoCompatibilityFindings(
      collectPackageRuleCompatibilityFindings({
        fieldId: id,
        expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS[id],
        actual: FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES[id],
      }),
    );
  }
}

assertPositiveCompatibility();

const proofSliceUnexpectedIdFinding = collectProofSliceIdFinding({
  label: "synthetic production-like scope expansion",
  ids: [...FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS, "synthetic_field"],
});
if (
  !proofSliceUnexpectedIdFinding ||
  !proofSliceUnexpectedIdFinding.unexpectedIds.includes("synthetic_field")
) {
  throw new Error(
    "Expected the independent proof-slice boundary to reject synthetic_field.",
  );
}

const legacyCompanyStructure = getFiservFieldById("company_structure");
const legacyTaxId = getFiservFieldById("business_tax_id");
if (!legacyCompanyStructure || !legacyTaxId) {
  throw new Error("Missing legacy Fiserv field used by the compatibility fixture.");
}

/**
 * Synthetic negative cases prove the fixture rejects representative canonical
 * and package-rule drift without mutating production definitions.
 */
export const FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES = {
  canonicalOptionsDrift: collectCanonicalCompatibilityFindings({
    canonical: {
      ...FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.company_structure,
      options: [],
    },
    legacy: legacyCompanyStructure,
  }),
  canonicalValidationRulesDrift: collectCanonicalCompatibilityFindings({
    canonical: {
      ...FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.business_tax_id,
      validationRules: { message: "Incorrect Tax ID validation." },
    },
    legacy: legacyTaxId,
  }),
  packageOrderDrift: collectPackageRuleCompatibilityFindings({
    fieldId: "business_tax_id",
    expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS.business_tax_id,
    actual: {
      ...FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.business_tax_id,
      order: 999,
    },
  }),
  packageRequirementDrift: collectPackageRuleCompatibilityFindings({
    fieldId: "business_legal_name",
    expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS.business_legal_name,
    actual: {
      ...FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.business_legal_name,
      requirement: OPTIONAL,
    },
  }),
  legalAddressConditionDrift: collectPackageRuleCompatibilityFindings({
    fieldId: "legal_address",
    expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS.legal_address,
    actual: {
      ...FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.legal_address,
      requirement: REQUIRED,
    },
  }),
  ownerSsnInternalEditabilityDrift: collectPackageRuleCompatibilityFindings({
    fieldId: "owner_ssn",
    expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS.owner_ssn,
    actual: {
      ...FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.owner_ssn,
      internal: { kind: "visible", editable: true, output: "safe_output" },
    },
  }),
  ownerSsnReviewOutputDrift: collectPackageRuleCompatibilityFindings({
    fieldId: "owner_ssn",
    expected: FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS.owner_ssn,
    actual: {
      ...FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.owner_ssn,
      review: PRESENTATION_CONTROL_REVIEW,
    },
  }),
} as const;

assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.canonicalOptionsDrift,
  "options[0]",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.canonicalValidationRulesDrift,
  "validationRules.message",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.packageOrderDrift,
  "packageRule.order",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.packageRequirementDrift,
  "packageRule.requirement.kind",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.legalAddressConditionDrift,
  "packageRule.requirement.kind",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.ownerSsnInternalEditabilityDrift,
  "packageRule.internal.editable",
);
assertFinding(
  FISERV_FULL_STANDARD_FIELD_RULE_NEGATIVE_FIXTURES.ownerSsnReviewOutputDrift,
  "packageRule.review.summary",
);

/**
 * Compile-time proof of slice completeness, protected posture, and the
 * desktop-only layout vocabulary. Runtime checks above cover compatibility
 * with the legacy surface and fixture-only package expectations.
 */
export type FiservFullStandardFieldRulesFixtureAssertions = [
  Assert<
    Equal<
      (typeof FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS)[number],
      (typeof APPROVED_PROOF_SLICE_IDS)[number]
    >
  >,
  Assert<
    Equal<
      keyof typeof FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS,
      (typeof APPROVED_PROOF_SLICE_IDS)[number]
    >
  >,
  Assert<
    Equal<
      keyof typeof FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES,
      (typeof APPROVED_PROOF_SLICE_IDS)[number]
    >
  >,
  Assert<
    Equal<
      keyof typeof FISERV_FULL_STANDARD_PACKAGE_RULE_EXPECTATIONS,
      (typeof APPROVED_PROOF_SLICE_IDS)[number]
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.business_tax_id.sensitivity,
      "business_sensitive"
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.owner_ssn.storageBoundary,
      { readonly kind: "protected"; readonly boundary: "owner_identity" }
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.owner_ssn.safeOutput.kind,
      "last_four_summary"
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.owner_ssn.public,
      { readonly kind: "protected_boundary" }
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.owner_ssn.internal,
      {
        readonly kind: "visible";
        readonly editable: false;
        readonly output: "safe_output";
      }
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.owner_ssn.review,
      {
        readonly visible: true;
        readonly summary: "safe_output";
        readonly presentation: { readonly kind: "independent_row" };
      }
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.legal_address.requirement,
      {
        readonly kind: "conditional";
        readonly condition: { readonly kind: "legal_address_differs_from_business" };
      }
    >
  >,
  Assert<Equal<keyof FiservFullStandardDesktopLayout, "desktopSpan">>,
];
