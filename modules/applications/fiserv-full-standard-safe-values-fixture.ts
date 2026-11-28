import {
  FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS,
  FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS,
  type FiservCanonicalFieldDefinition,
  type FiservFullStandardFoundationFieldId,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  resolveSafeFullStandardCanonicalDefinition,
  resolveSafeFullStandardField,
  resolveSafeFullStandardFields,
  type FiservApplicationSafeValueContext,
  type FiservPublicSessionSafeValueContext,
  type FiservSafeFieldResolution,
} from "./fiserv-full-standard-safe-values";

type Assert<Value extends true> = Value;
type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() =>
    Value extends Right ? 1 : 2
    ? true
    : false;

function valuesMatch(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) {
    return true;
  }

  if (
    typeof actual !== "object" ||
    actual === null ||
    typeof expected !== "object" ||
    expected === null
  ) {
    return false;
  }

  const actualIsArray = Array.isArray(actual);
  const expectedIsArray = Array.isArray(expected);

  if (actualIsArray || expectedIsArray) {
    return (
      actualIsArray &&
      expectedIsArray &&
      actual.length === expected.length &&
      actual.every((value, index) => valuesMatch(value, expected[index]))
    );
  }

  const actualRecord = actual as Record<string, unknown>;
  const expectedRecord = expected as Record<string, unknown>;
  const actualKeys = Object.keys(actualRecord).filter(
    (key) => actualRecord[key] !== undefined,
  );
  const expectedKeys = Object.keys(expectedRecord).filter(
    (key) => expectedRecord[key] !== undefined,
  );

  return (
    actualKeys.length === expectedKeys.length &&
    actualKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(expectedRecord, key) &&
        valuesMatch(actualRecord[key], expectedRecord[key]),
    )
  );
}

function assertEqual<Actual>(actual: Actual, expected: Actual, message: string) {
  if (valuesMatch(actual, expected)) {
    return;
  }

  throw new Error(message);
}

function assertThrows(action: () => void, expectedMessage: string) {
  try {
    action();
  } catch (error) {
    if (error instanceof Error && error.message === expectedMessage) {
      return;
    }

    throw new Error("Unexpected fixture error.");
  }

  throw new Error("Expected fixture error.");
}

const APPLICATION_CONTEXT: FiservApplicationSafeValueContext = {
  kind: "application",
  applicationDraftData: {
    business: {
      legalName: "Application Legal Name",
      taxId: "987654321",
      legalAddressSameAsBusiness: false,
    },
  },
  publicSubmissionAutosaveData: {
    kind: "available",
    value: {
      business: {
        legalName: "Autosave Legal Name",
        dba: "Autosave DBA",
        taxId: "123456789",
        legalAddressSameAsBusiness: true,
      },
    },
  },
  ownerIdentitySummary: { kind: "available", value: { ssnLast4: "4321" } },
};

const PUBLIC_SESSION_CONTEXT: FiservPublicSessionSafeValueContext = {
  kind: "public_session",
  publicSubmissionAutosaveData: {
    business: {
      legalName: "Public Session Legal Name",
      taxId: "246813579",
      legalAddressSameAsBusiness: false,
    },
  },
  ownerIdentitySummary: { kind: "missing" },
};

function assertResolution(
  actual: FiservSafeFieldResolution,
  expected: FiservSafeFieldResolution,
  message: string,
) {
  assertEqual(actual, expected, message);
}

function runNormalApplicationCases() {
  assertResolution(
    resolveSafeFullStandardField({
      context: APPLICATION_CONTEXT,
      fieldId: "business_legal_name",
    }),
    {
      kind: "resolved",
      fieldId: "business_legal_name",
      output: "safe_value",
      value: "Application Legal Name",
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "present_conflicts",
      },
    },
    "Application draft must win a conflicting autosave value",
  );

  assertResolution(
    resolveSafeFullStandardField({ context: APPLICATION_CONTEXT, fieldId: "business_dba" }),
    {
      kind: "resolved",
      fieldId: "business_dba",
      output: "safe_value",
      value: "Autosave DBA",
      provenance: {
        source: "public_submission_autosave_data",
        selection: "fallback",
        fallback: "used",
      },
    },
    "Autosave must be used only when the application path is absent",
  );

  assertResolution(
    resolveSafeFullStandardField({ context: APPLICATION_CONTEXT, fieldId: "business_tax_id" }),
    {
      kind: "resolved",
      fieldId: "business_tax_id",
      output: "safe_value",
      value: "987654321",
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "present_conflicts",
      },
    },
    "Business-sensitive EIN must resolve through normal packet data without logging",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...APPLICATION_CONTEXT,
        publicSubmissionAutosaveData: {
          kind: "available",
          value: { business: { legalName: "Application Legal Name" } },
        },
      },
      fieldId: "business_legal_name",
    }),
    {
      kind: "resolved",
      fieldId: "business_legal_name",
      output: "safe_value",
      value: "Application Legal Name",
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "present_same",
      },
    },
    "Equivalent fallback must be visible in provenance",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...APPLICATION_CONTEXT,
        applicationDraftData: { business: { legalName: 42 } },
      },
      fieldId: "business_legal_name",
    }),
    {
      kind: "unavailable",
      fieldId: "business_legal_name",
      reason: "invalid_source",
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "none",
      },
    },
    "Malformed primary data must not silently fall back",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...APPLICATION_CONTEXT,
        applicationDraftData: { business: { dba: "   " } },
        publicSubmissionAutosaveData: {
          kind: "available",
          value: { business: { dba: "Autosave DBA" } },
        },
      },
      fieldId: "business_dba",
    }),
    {
      kind: "unavailable",
      fieldId: "business_dba",
      reason: "missing",
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "none",
      },
    },
    "Blank application DBA must not fall back to autosave",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: APPLICATION_CONTEXT,
      fieldId: "legal_address_same_as_business",
    }),
    {
      kind: "resolved",
      fieldId: "legal_address_same_as_business",
      output: "safe_value",
      value: false,
      provenance: {
        source: "applications_draft_data",
        selection: "primary",
        fallback: "present_conflicts",
      },
    },
    "Explicit false must remain an authoritative boolean control value",
  );
}

function runPublicSessionCases() {
  assertResolution(
    resolveSafeFullStandardField({
      context: PUBLIC_SESSION_CONTEXT,
      fieldId: "business_legal_name",
    }),
    {
      kind: "resolved",
      fieldId: "business_legal_name",
      output: "safe_value",
      value: "Public Session Legal Name",
      provenance: {
        source: "public_submission_autosave_data",
        selection: "primary",
        fallback: "none",
      },
    },
    "Public sessions must resolve from autosave only",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: PUBLIC_SESSION_CONTEXT,
      fieldId: "business_dba",
    }),
    { kind: "unavailable", fieldId: "business_dba", reason: "missing" },
    "Absent public-session values must be missing",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...PUBLIC_SESSION_CONTEXT,
        publicSubmissionAutosaveData: { business: { dba: "   " } },
      },
      fieldId: "business_dba",
    }),
    { kind: "unavailable", fieldId: "business_dba", reason: "missing" },
    "Blank public-session values must be missing",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...PUBLIC_SESSION_CONTEXT,
        publicSubmissionAutosaveData: { business: { legalName: false } },
      },
      fieldId: "business_legal_name",
    }),
    {
      kind: "unavailable",
      fieldId: "business_legal_name",
      reason: "invalid_source",
      provenance: {
        source: "public_submission_autosave_data",
        selection: "primary",
        fallback: "none",
      },
    },
    "Malformed public autosave values must be explicit",
  );
}

function runProtectedOwnerIdentityCases() {
  assertResolution(
    resolveSafeFullStandardField({ context: APPLICATION_CONTEXT, fieldId: "owner_ssn" }),
    {
      kind: "resolved",
      fieldId: "owner_ssn",
      output: "last_four_summary",
      value: { lastFour: "4321" },
      provenance: {
        source: "protected_owner_identity_storage",
        selection: "primary",
      },
    },
    "Owner SSN must resolve only as a last-four summary",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: { ...APPLICATION_CONTEXT, ownerIdentitySummary: { kind: "not_loaded" } },
      fieldId: "owner_ssn",
    }),
    { kind: "unavailable", fieldId: "owner_ssn", reason: "source_unavailable" },
    "Not-loaded protected summary sources must remain distinct",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: { ...APPLICATION_CONTEXT, ownerIdentitySummary: { kind: "missing" } },
      fieldId: "owner_ssn",
    }),
    { kind: "unavailable", fieldId: "owner_ssn", reason: "missing" },
    "Missing protected records must remain distinct",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...APPLICATION_CONTEXT,
        applicationDraftData: {
          owners: [{ ssn: "normal-source-must-not-be-used" }],
        },
        publicSubmissionAutosaveData: {
          kind: "available",
          value: {
            owners: [{ ssn: "normal-source-must-not-be-used" }],
          },
        },
        ownerIdentitySummary: { kind: "missing" },
      },
      fieldId: "owner_ssn",
    }),
    { kind: "unavailable", fieldId: "owner_ssn", reason: "missing" },
    "Normal packet sources must not resolve Owner SSN",
  );

  assertResolution(
    resolveSafeFullStandardField({
      context: {
        ...APPLICATION_CONTEXT,
        ownerIdentitySummary: { kind: "available", value: { ssnLast4: "bad" } },
      },
      fieldId: "owner_ssn",
    }),
    {
      kind: "unavailable",
      fieldId: "owner_ssn",
      reason: "protected_unavailable",
      provenance: {
        source: "protected_owner_identity_storage",
        selection: "primary",
      },
    },
    "Malformed protected summaries must not become normal values",
  );
}

function runBoundaryAndBatchCases() {
  const results = resolveSafeFullStandardFields({
    context: APPLICATION_CONTEXT,
    fieldIds: ["business_dba", "owner_ssn", "legal_address_same_as_business"],
  });

  assertEqual(
    results.map((result) => result.fieldId),
    ["business_dba", "owner_ssn", "legal_address_same_as_business"],
    "Batch resolution must preserve requested field ordering",
  );

  assertThrows(
    () =>
      resolveSafeFullStandardField({
        context: APPLICATION_CONTEXT,
        fieldId: "not_a_full_standard_field" as FiservFullStandardFoundationFieldId,
      }),
    "Unknown Full Standard foundation field ID.",
  );

  const unsupportedDefinition = {
    ...FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.owner_ssn,
    storageBoundary: { kind: "protected", boundary: "bank" },
  } as unknown as FiservCanonicalFieldDefinition;

  assertThrows(
    () =>
      resolveSafeFullStandardCanonicalDefinition({
        context: APPLICATION_CONTEXT,
        definition: unsupportedDefinition,
      }),
    "Unsupported protected Full Standard storage boundary",
  );

  assertThrows(
    () =>
      resolveSafeFullStandardCanonicalDefinition({
        context: {
          kind: "unsupported_context",
          opaqueFixtureValue: true,
        } as unknown as FiservApplicationSafeValueContext,
        definition: FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.business_legal_name,
      }),
    "Unsupported Full Standard safe-value context",
  );

  const protectedFieldThroughNormalAdapter = {
    ...FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS.owner_ssn,
    storageBoundary: { kind: "normal_packet_data" },
  } as unknown as FiservCanonicalFieldDefinition;

  assertThrows(
    () =>
      resolveSafeFullStandardCanonicalDefinition({
        context: APPLICATION_CONTEXT,
        definition: protectedFieldThroughNormalAdapter,
      }),
    "Protected fields cannot resolve through normal packet data.",
  );

  const fullSliceResults = resolveSafeFullStandardFields({
    context: APPLICATION_CONTEXT,
    fieldIds: FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS,
  });

  assertEqual(
    fullSliceResults.map((result) => result.fieldId),
    [...FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS],
    "Every safe-value resolution must support the exact foundation slice",
  );
}

function assertExactFoundationSlice() {
  const expectedIds = [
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

  assertEqual(
    FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS,
    expectedIds,
    "Safe-value support must remain the exact 10N-569 foundation slice",
  );
}

runNormalApplicationCases();
runPublicSessionCases();
runProtectedOwnerIdentityCases();
runBoundaryAndBatchCases();
assertExactFoundationSlice();

const artifactOutputRequest: FiservApplicationSafeValueContext = {
  ...APPLICATION_CONTEXT,
  // @ts-expect-error Safe contexts intentionally have no artifact output request.
  artifact: true,
};
void artifactOutputRequest;

export type FiservFullStandardSafeValuesFixtureAssertions = [
  Assert<
    Equal<
      (typeof FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS)[number],
      FiservFullStandardFoundationFieldId
    >
  >,
  Assert<
    Equal<
      Extract<
        FiservSafeFieldResolution,
        { kind: "resolved"; fieldId: "owner_ssn" }
      >["output"],
      "last_four_summary"
    >
  >,
  Assert<
    Equal<
      Extract<
        FiservSafeFieldResolution,
        { kind: "resolved"; fieldId: "legal_address_same_as_business" }
      >["value"],
      boolean
    >
  >,
  Assert<
    Equal<
      Extract<
        keyof FiservApplicationSafeValueContext,
        "artifact" | "encryptedPayload" | "rawSsn"
      >,
      never
    >
  >,
  Assert<
    Equal<
      Extract<keyof FiservPublicSessionSafeValueContext, "applicationDraftData">,
      never
    >
  >,
];
