import {
  FISERV_FULL_STANDARD_AUDIT_GROUPS,
  FISERV_PDF_MAPPING_ENTRIES,
} from "./contract";
import { FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE } from "@/modules/applications/fiserv-v2-field-contract";
import { validateFiservPdfCanonicalFieldLinks } from "./inventory-validation";
import type { FiservPdfMappingEntry } from "./types";

type Assert<Value extends true> = Value;
type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() =>
    Value extends Right ? 1 : 2
    ? true
    : false;

type EntryByCanonicalKey<CanonicalKey extends string> = Extract<
  (typeof FISERV_PDF_MAPPING_ENTRIES)[number],
  { canonicalKey: CanonicalKey }
>;

type AuditGroupByArea<Area extends string> = Extract<
  (typeof FISERV_FULL_STANDARD_AUDIT_GROUPS)[number],
  { area: Area }
>;

function getFixtureEntry(canonicalKey: string): FiservPdfMappingEntry {
  const entry = FISERV_PDF_MAPPING_ENTRIES.find(
    (candidate) => candidate.canonicalKey === canonicalKey,
  );

  if (!entry) {
    throw new Error(`Missing Fiserv PDF audit fixture entry: ${canonicalKey}`);
  }

  return entry;
}

function assertValidationFinding({
  validation,
  reason,
}: {
  validation: ReturnType<typeof validateFiservPdfCanonicalFieldLinks>;
  reason: ReturnType<typeof validateFiservPdfCanonicalFieldLinks>["findings"][number]["reason"];
}) {
  if (!validation.findings.some((finding) => finding.reason === reason)) {
    throw new Error(`Expected Fiserv PDF audit fixture finding: ${reason}`);
  }
}

const ownerSsnFixtureEntry = getFixtureEntry("owner[].ssn");
if (!ownerSsnFixtureEntry.protectedField) {
  throw new Error("Owner SSN audit fixture must retain protected metadata.");
}

const businessLegalNameFixtureEntry = getFixtureEntry("business.legalName");

/**
 * Synthetic negative cases prove that the register rejects protected-posture
 * drift and missing links for direct Fiserv field-backed rows.
 */
export const FISERV_FULL_STANDARD_AUDIT_NEGATIVE_FIXTURES = {
  protectedPostureMismatch: validateFiservPdfCanonicalFieldLinks([
    {
      ...ownerSsnFixtureEntry,
      protectedField: {
        ...ownerSsnFixtureEntry.protectedField,
        genericSafeOutput: "masked_summary",
      },
    },
  ]),
  missingCanonicalLink: validateFiservPdfCanonicalFieldLinks([
    {
      ...businessLegalNameFixtureEntry,
      source: {
        ...businessLegalNameFixtureEntry.source,
        canonicalFieldId: undefined,
      },
    },
  ]),
} as const;

assertValidationFinding({
  validation:
    FISERV_FULL_STANDARD_AUDIT_NEGATIVE_FIXTURES.protectedPostureMismatch,
  reason: "protected_safe_output_mismatch",
});
assertValidationFinding({
  validation: FISERV_FULL_STANDARD_AUDIT_NEGATIVE_FIXTURES.missingCanonicalLink,
  reason: "canonical_field_link_missing",
});

/**
 * Compile-time proof for the PDF mapping register alignment. This fixture is
 * declarative only: it neither resolves values nor invokes protected storage.
 */
export type FiservFullStandardAuditFixtureAssertions = [
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.package.product,
      "full_standard"
    >
  >,
  Assert<
    Equal<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.package.runtimePackage,
      "fiserv"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"business.legalName">["source"]["canonicalFieldId"],
      "business_legal_name"
    >
  >,
  Assert<
    Equal<EntryByCanonicalKey<"business.legalName">["sensitivity"], "non_sensitive">
  >,
  Assert<
    Equal<EntryByCanonicalKey<"business.taxId">["sensitivity"], "business_sensitive">
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].ssn">["source"]["source"],
      "public_submission_owner_identity_records"
    >
  >,
  Assert<
    Equal<
      (typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn.fullStandardContract.approvedValueSources)[number],
      "protected_owner_identity_storage"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].ssn">["protectedField"]["genericSafeOutput"],
      "last_four_summary"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].ssn">["protectedField"]["artifactAccess"],
      "server_only_raw_prerequisite"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].dateOfBirth">["protectedField"]["genericSafeOutput"],
      "presence_only_summary"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"bank.routingNumber">["source"]["source"],
      "public_submission_bank_accounts"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"bank.routingNumber">["protectedField"]["genericAccess"],
      "summary_only"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].firstName">["status"],
      "intentionally_unmapped"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"business.stateFiled">["status"],
      "mapped"
    >
  >,
  Assert<
    Equal<
      EntryByCanonicalKey<"owner[].repeatedOwners">["status"],
      "intentionally_unmapped"
    >
  >,
  Assert<Equal<AuditGroupByArea<"owners_and_principals">["priority"], "A">>,
  Assert<Equal<AuditGroupByArea<"bank">["priority"], "B">>,
  Assert<Equal<AuditGroupByArea<"documents">["priority"], "C">>,
  Assert<Equal<AuditGroupByArea<"legacy_reference_inputs">["priority"], "D">>,
];
