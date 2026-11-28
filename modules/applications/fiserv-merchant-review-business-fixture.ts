import { FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES } from "./fiserv-full-standard-field-rules";
import {
  FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS,
  projectFiservMerchantReviewBusiness,
} from "./fiserv-merchant-review-business";

type Assert<Value extends true> = Value;
type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <
    Value,
  >() => Value extends Right ? 1 : 2
    ? true
    : false;

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function createSyntheticAutosaveData() {
  return {
    business: {
      legalName: "Example Merchant LLC",
      dba: "Example Shop",
      taxId: "123456789",
      businessStartDate: "2020-01-15",
      industry: "5812",
      email: "merchant@example.test",
      phone: "555-0100",
      website: "https://example.test",
      companyStructure: "LLC",
      stateFiled: "AZ",
      productsServicesSold: "Synthetic products and services",
      businessAddress: {
        street: "123 Example Street",
        city: "Phoenix",
        state: "AZ",
        zip: "85001",
      },
      legalAddressSameAsBusiness: false,
      legalAddress: {
        street: "456 Example Avenue",
        city: "Tempe",
        state: "AZ",
        zip: "85281",
      },
    },
  };
}

function getRows(autosaveData: unknown) {
  return projectFiservMerchantReviewBusiness({ autosaveData }).rows;
}

function getRowValue(autosaveData: unknown, canonicalFieldId: string) {
  return getRows(autosaveData).find(
    (row) => row.canonicalFieldId === canonicalFieldId,
  )?.value;
}

function assertRowPresent(autosaveData: unknown, canonicalFieldId: string) {
  assert(
    getRowValue(autosaveData, canonicalFieldId) !== undefined,
    "Expected approved merchant Review row to be present.",
  );
}

function assertRowAbsent(autosaveData: unknown, canonicalFieldId: string) {
  assert(
    getRowValue(autosaveData, canonicalFieldId) === undefined,
    "Expected unapproved merchant Review row to be absent.",
  );
}

const COMPLETE_AUTOSAVE_DATA = createSyntheticAutosaveData();
const COMPLETE_PROJECTION = projectFiservMerchantReviewBusiness({
  autosaveData: COMPLETE_AUTOSAVE_DATA,
});
const COMPLETE_ROWS = COMPLETE_PROJECTION.rows;

for (const fieldId of [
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
]) {
  assertRowPresent(COMPLETE_AUTOSAVE_DATA, fieldId);
}

assert(
  getRowValue(COMPLETE_AUTOSAVE_DATA, "business_tax_id") === "12-3456789",
  "Merchant Review must format a synthetic EIN without including it in diagnostics.",
);
assert(
  getRowValue(COMPLETE_AUTOSAVE_DATA, "business_industry") ===
    "Eating places and Restaurants (MCC 5812)",
  "Merchant Review must preserve the current industry display formatting.",
);
assert(
  getRowValue(COMPLETE_AUTOSAVE_DATA, "business_address_aggregate") ===
    "123 Example Street, Phoenix, AZ 85001",
  "Business address must use the approved aggregate punctuation.",
);
assert(
  getRowValue(COMPLETE_AUTOSAVE_DATA, "legal_address_aggregate") ===
    "456 Example Avenue, Tempe, AZ 85281",
  "Differing legal address must use the approved aggregate punctuation.",
);

for (const unsupportedRow of [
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
  "has_additional_owners_25_pct",
]) {
  assertRowAbsent(COMPLETE_AUTOSAVE_DATA, unsupportedRow);
}

assert(
  COMPLETE_ROWS.length === 13,
  "Complete projection must contain independent rows and only two address aggregates.",
);
assert(
  COMPLETE_PROJECTION.summary ===
    "Example Merchant LLC · Phoenix, AZ · https://example.test",
  "Business-card summary must use the projection's approved safe values.",
);

const OPTIONAL_BLANK_AUTOSAVE_DATA = createSyntheticAutosaveData();
OPTIONAL_BLANK_AUTOSAVE_DATA.business.dba = "   ";
OPTIONAL_BLANK_AUTOSAVE_DATA.business.website = "";
assertRowAbsent(OPTIONAL_BLANK_AUTOSAVE_DATA, "business_dba");
assertRowAbsent(OPTIONAL_BLANK_AUTOSAVE_DATA, "business_website");

const MISSING_OPTIONAL_AUTOSAVE_DATA = createSyntheticAutosaveData();
delete (
  MISSING_OPTIONAL_AUTOSAVE_DATA.business as Partial<
    typeof MISSING_OPTIONAL_AUTOSAVE_DATA.business
  >
).website;
assertRowAbsent(MISSING_OPTIONAL_AUTOSAVE_DATA, "business_website");

const INVALID_INDEPENDENT_AUTOSAVE_DATA = createSyntheticAutosaveData();
INVALID_INDEPENDENT_AUTOSAVE_DATA.business.email = 42 as never;
INVALID_INDEPENDENT_AUTOSAVE_DATA.business.taxId = "invalid";
assertRowAbsent(INVALID_INDEPENDENT_AUTOSAVE_DATA, "business_email");
assertRowAbsent(INVALID_INDEPENDENT_AUTOSAVE_DATA, "business_tax_id");

for (const requiredBusinessAddressMember of [
  "street",
  "city",
  "state",
  "zip",
] as const) {
  const MISSING_REQUIRED_BUSINESS_ADDRESS_MEMBER = createSyntheticAutosaveData();
  delete (
    MISSING_REQUIRED_BUSINESS_ADDRESS_MEMBER.business.businessAddress as Partial<
      typeof MISSING_REQUIRED_BUSINESS_ADDRESS_MEMBER.business.businessAddress
    >
  )[requiredBusinessAddressMember];
  assertRowAbsent(
    MISSING_REQUIRED_BUSINESS_ADDRESS_MEMBER,
    "business_address_aggregate",
  );
}

const WHITESPACE_ADDRESS_AUTOSAVE_DATA = createSyntheticAutosaveData();
WHITESPACE_ADDRESS_AUTOSAVE_DATA.business.businessAddress = {
  street: "  123 Example Street  ",
  city: "  Phoenix  ",
  state: " AZ ",
  zip: " 85001 ",
};
assert(
  getRowValue(
    WHITESPACE_ADDRESS_AUTOSAVE_DATA,
    "business_address_aggregate",
  ) === "123 Example Street, Phoenix, AZ 85001",
  "Address composition must trim source components without changing stored values.",
);

const INVALID_ADDRESS_AUTOSAVE_DATA = createSyntheticAutosaveData();
INVALID_ADDRESS_AUTOSAVE_DATA.business.businessAddress.city = 42 as never;
assertRowAbsent(INVALID_ADDRESS_AUTOSAVE_DATA, "business_address_aggregate");

const BLANK_REQUIRED_BUSINESS_ADDRESS_AUTOSAVE_DATA =
  createSyntheticAutosaveData();
BLANK_REQUIRED_BUSINESS_ADDRESS_AUTOSAVE_DATA.business.businessAddress.city =
  " ";
assertRowAbsent(
  BLANK_REQUIRED_BUSINESS_ADDRESS_AUTOSAVE_DATA,
  "business_address_aggregate",
);

for (const requiredLegalAddressMember of [
  "street",
  "city",
  "state",
  "zip",
] as const) {
  const MISSING_REQUIRED_LEGAL_ADDRESS_MEMBER = createSyntheticAutosaveData();
  delete (
    MISSING_REQUIRED_LEGAL_ADDRESS_MEMBER.business.legalAddress as Partial<
      typeof MISSING_REQUIRED_LEGAL_ADDRESS_MEMBER.business.legalAddress
    >
  )[requiredLegalAddressMember];
  assertRowAbsent(
    MISSING_REQUIRED_LEGAL_ADDRESS_MEMBER,
    "legal_address_aggregate",
  );
}

const INVALID_LEGAL_ADDRESS_AUTOSAVE_DATA = createSyntheticAutosaveData();
INVALID_LEGAL_ADDRESS_AUTOSAVE_DATA.business.legalAddress.city = 42 as never;
assertRowAbsent(INVALID_LEGAL_ADDRESS_AUTOSAVE_DATA, "legal_address_aggregate");

const BLANK_REQUIRED_LEGAL_ADDRESS_AUTOSAVE_DATA = createSyntheticAutosaveData();
BLANK_REQUIRED_LEGAL_ADDRESS_AUTOSAVE_DATA.business.legalAddress.city = " ";
assertRowAbsent(
  BLANK_REQUIRED_LEGAL_ADDRESS_AUTOSAVE_DATA,
  "legal_address_aggregate",
);

const SAME_LEGAL_ADDRESS_AUTOSAVE_DATA = createSyntheticAutosaveData();
SAME_LEGAL_ADDRESS_AUTOSAVE_DATA.business.legalAddressSameAsBusiness = true;
assert(
  getRowValue(SAME_LEGAL_ADDRESS_AUTOSAVE_DATA, "legal_address_aggregate") ===
    "Same as business address",
  "Same-address control must produce the approved legal-address wording.",
);

const INVALID_LEGAL_CONTROL_AUTOSAVE_DATA = createSyntheticAutosaveData();
INVALID_LEGAL_CONTROL_AUTOSAVE_DATA.business.legalAddressSameAsBusiness =
  "true" as never;
assertRowAbsent(INVALID_LEGAL_CONTROL_AUTOSAVE_DATA, "legal_address_aggregate");

const MISSING_LEGAL_CONTROL_AUTOSAVE_DATA = createSyntheticAutosaveData();
delete (
  MISSING_LEGAL_CONTROL_AUTOSAVE_DATA.business as Partial<
    typeof MISSING_LEGAL_CONTROL_AUTOSAVE_DATA.business
  >
).legalAddressSameAsBusiness;
assertRowAbsent(MISSING_LEGAL_CONTROL_AUTOSAVE_DATA, "legal_address_aggregate");

const BLANK_LEGAL_CONTROL_AUTOSAVE_DATA = createSyntheticAutosaveData();
BLANK_LEGAL_CONTROL_AUTOSAVE_DATA.business.legalAddressSameAsBusiness =
  "" as never;
assertRowAbsent(BLANK_LEGAL_CONTROL_AUTOSAVE_DATA, "legal_address_aggregate");

const MALFORMED_LEGAL_CONTROL_AUTOSAVE_DATA = createSyntheticAutosaveData();
MALFORMED_LEGAL_CONTROL_AUTOSAVE_DATA.business.legalAddressSameAsBusiness =
  "not-a-boolean" as never;
assertRowAbsent(
  MALFORMED_LEGAL_CONTROL_AUTOSAVE_DATA,
  "legal_address_aggregate",
);

assert(
  FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.business_address.review.presentation
    .kind === "aggregate_input" &&
    FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.business_address.review
      .presentation.aggregate === "business_address" &&
    FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.legal_address.review.presentation
      .kind === "aggregate_input" &&
    FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.legal_address.review.presentation
      .aggregate === "legal_address" &&
    FISERV_FULL_STANDARD_PACKAGE_FIELD_RULES.legal_address_same_as_business
      .review.presentation.kind === "presentation_control",
  "Package Review roles must permit only the approved address aggregates and control.",
);

assert(
  !FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS.includes("owner_ssn" as never),
  "Protected owner SSN must remain unsupported by the Business Review projection.",
);
assert(
  !FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS.includes(
    "has_additional_owners_25_pct" as never,
  ),
  "Additional-owner compatibility remains outside the canonical Business projection.",
);
assert(
  FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS.length === 20 &&
    new Set(FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS).size === 20,
  "Business projection must classify all nineteen Business fields and the legal-address control.",
);

export type FiservMerchantReviewBusinessFixtureAssertions = [
  Assert<
    Equal<
      keyof Parameters<typeof projectFiservMerchantReviewBusiness>[0],
      "autosaveData"
    >
  >,
  Assert<
    Equal<
      Exclude<
        (typeof FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS)[number],
        "owner_ssn"
      >,
      (typeof FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS)[number]
    >
  >,
];
