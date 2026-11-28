import { FISERV_MCC_FIELD_OPTIONS } from "@/modules/applications/fiserv-mcc-options";
import type { FiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import type { RuntimePacketPackageKey } from "@/modules/package-policy";
import { defineFiservV3Fields } from "./fiserv-v3-field-semantics";

export type FiservMerchantSection =
  | "business"
  | "owner"
  | "processing"
  | "bank";

export type FiservSourceSection =
  | FiservMerchantSection
  | "conditional"
  | "banking";

export type FiservInputKind =
  | "address"
  | "checkbox"
  | "date"
  | "email"
  | "number"
  | "password"
  | "percentageGroup"
  | "radio"
  | "select"
  | "tel"
  | "text"
  | "url";

export type FiservValueType =
  | "bankAccountNumber"
  | "boolean"
  | "currency"
  | "date"
  | "ein"
  | "email"
  | "percent"
  | "phone"
  | "routingNumber"
  | "select"
  | "state"
  | "text"
  | "url"
  | "zip";

export type FiservFieldNormalization =
  | "currencyString"
  | "dateString"
  | "digitsOnly"
  | "percentString"
  | "stateCode"
  | "trim";

export type FiservFieldSensitivity =
  | "non_sensitive"
  | "business_sensitive"
  | "protected";

export type FiservFieldMasking = "ein" | "last4" | "bankLast4" | "none";

export type FiservFullStandardPackageContext = {
  product: "full_standard";
  runtimePackage: Extract<RuntimePacketPackageKey, "fiserv">;
};

export type FiservFieldValueSource =
  | "applications_draft_data"
  | "public_submission_autosave_data"
  | "protected_owner_identity_storage"
  | "protected_bank_storage"
  | "derived_or_output_only";

export type FiservSafeOutputState =
  | "saved"
  | "absent"
  | "masked"
  | "unavailable";

export type FiservSafeOutputPosture =
  | {
      kind: "safe_value";
      states: readonly FiservSafeOutputState[];
    }
  | {
      kind: "masked_summary";
      states: readonly FiservSafeOutputState[];
    }
  | {
      kind: "last_four_summary";
      states: readonly FiservSafeOutputState[];
    }
  | {
      kind: "presence_only_summary";
      states: readonly FiservSafeOutputState[];
    }
  | {
      kind: "protected_unavailable";
      states: readonly FiservSafeOutputState[];
    }
  | {
      kind: "output_only";
      states: readonly FiservSafeOutputState[];
    };

export type FiservFullStandardFieldContract = {
  package: FiservFullStandardPackageContext;
  approvedValueSources: readonly FiservFieldValueSource[];
  safeOutput: FiservSafeOutputPosture;
};

export type FiservFieldValidationGroup =
  | "amount"
  | "bankAccount"
  | "bankRouting"
  | "date"
  | "ein"
  | "email"
  | "legalAddress"
  | "ownershipPercentage"
  | "paymentMix"
  | "phone"
  | "selectOption"
  | "state"
  | "url"
  | "zip";

export type FiservFieldOption = {
  value: string;
  label: string;
  metadata?: Record<string, unknown>;
};

export type FiservValidationRules = {
  requiredMessage?: string;
  pattern?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  allowedValues?: readonly string[];
  message?: string;
};

export type FiservMerchantField = {
  id: string;
  sourceSection: FiservSourceSection;
  publicSection: FiservMerchantSection;
  internalSection: FiservMerchantSection;
  fieldKey: string;
  runtimeFieldKey: string;
  label: string;
  helperText?: string;
  order: number;
  required: boolean;
  publicVisible: boolean;
  internalVisible: boolean;
  reviewVisible: boolean;
  draftPath: string;
  inputKind: FiservInputKind;
  valueType?: FiservValueType;
  publicFormFieldName?: string;
  options?: readonly FiservFieldOption[];
  defaultValue?: string;
  normalization?: FiservFieldNormalization;
  sensitivity?: FiservFieldSensitivity;
  masking?: FiservFieldMasking;
  fullStandardContract?: FiservFullStandardFieldContract;
  validationGroup?: FiservFieldValidationGroup;
  validationRules?: FiservValidationRules;
  collectionContractVersions?: readonly FiservApplicationFieldContractVersion[];
  compositeChildren?: readonly {
    id: string;
    label: string;
    publicFormFieldName: string;
    draftPath: string;
    required: boolean;
    valueType?: FiservValueType;
    normalization?: FiservFieldNormalization;
    validationGroup?: FiservFieldValidationGroup;
    validationRules?: FiservValidationRules;
  }[];
};

export const FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS = [
  { value: "in_person_only", label: "In person only" },
  {
    value: "phone_or_manually_keyed_only",
    label: "By phone or manually keyed only",
  },
  { value: "online_ecommerce_only", label: "Online / eCommerce only" },
  {
    value: "in_person_and_phone_or_manually_keyed",
    label: "Both in person and by phone / manually keyed",
  },
] as const satisfies readonly FiservFieldOption[];

function toFieldOptions(values: readonly string[]): readonly FiservFieldOption[] {
  return values.map((value) => ({ value, label: value }));
}

export const FISERV_COMPANY_STRUCTURE_OPTIONS: readonly string[] = [
  "Sole Proprietor",
  "LLC",
  "Corporation",
  "Partnership",
  "Non-profit",
  "Association / Estate",
  "Medical / Legal Corporation",
] as const;

export const FISERV_V3_COMPANY_STRUCTURE_OPTIONS: readonly string[] = [
  "Sole Proprietor",
  "LLC",
  "Private Corporation",
  "Public Corporation",
  "Partnership",
  "Non-profit",
  "Association / Estate",
  "Medical / Legal Corporation",
] as const;

export const FISERV_BILLING_ADDRESS_SOURCE_OPTIONS = [
  { value: "business", label: "Business Address" },
  { value: "legal", label: "Legal Address" },
] as const satisfies readonly FiservFieldOption[];

export const FISERV_DELIVERY_TIMEFRAME_OPTIONS: readonly string[] = [
  "0-7 days",
  "8-14 days",
  "15-30 days",
  "31+ days",
] as const;

export const FISERV_REFUND_POLICY_OPTIONS: readonly string[] = [
  "No refunds",
  "Exchange only",
  "Store credit",
  "Refund within 30 days",
  "Other",
] as const;

export const FISERV_BANK_ACCOUNT_TYPE_OPTIONS: readonly string[] = [
  "checking",
  "savings",
] as const;

export const FISERV_US_STATE_OPTIONS: readonly FiservFieldOption[] = [
  { value: "AL", label: "Alabama" },
  { value: "AK", label: "Alaska" },
  { value: "AZ", label: "Arizona" },
  { value: "AR", label: "Arkansas" },
  { value: "CA", label: "California" },
  { value: "CO", label: "Colorado" },
  { value: "CT", label: "Connecticut" },
  { value: "DE", label: "Delaware" },
  { value: "FL", label: "Florida" },
  { value: "GA", label: "Georgia" },
  { value: "HI", label: "Hawaii" },
  { value: "ID", label: "Idaho" },
  { value: "IL", label: "Illinois" },
  { value: "IN", label: "Indiana" },
  { value: "IA", label: "Iowa" },
  { value: "KS", label: "Kansas" },
  { value: "KY", label: "Kentucky" },
  { value: "LA", label: "Louisiana" },
  { value: "ME", label: "Maine" },
  { value: "MD", label: "Maryland" },
  { value: "MA", label: "Massachusetts" },
  { value: "MI", label: "Michigan" },
  { value: "MN", label: "Minnesota" },
  { value: "MS", label: "Mississippi" },
  { value: "MO", label: "Missouri" },
  { value: "MT", label: "Montana" },
  { value: "NE", label: "Nebraska" },
  { value: "NV", label: "Nevada" },
  { value: "NH", label: "New Hampshire" },
  { value: "NJ", label: "New Jersey" },
  { value: "NM", label: "New Mexico" },
  { value: "NY", label: "New York" },
  { value: "NC", label: "North Carolina" },
  { value: "ND", label: "North Dakota" },
  { value: "OH", label: "Ohio" },
  { value: "OK", label: "Oklahoma" },
  { value: "OR", label: "Oregon" },
  { value: "PA", label: "Pennsylvania" },
  { value: "RI", label: "Rhode Island" },
  { value: "SC", label: "South Carolina" },
  { value: "SD", label: "South Dakota" },
  { value: "TN", label: "Tennessee" },
  { value: "TX", label: "Texas" },
  { value: "UT", label: "Utah" },
  { value: "VT", label: "Vermont" },
  { value: "VA", label: "Virginia" },
  { value: "WA", label: "Washington" },
  { value: "WV", label: "West Virginia" },
  { value: "WI", label: "Wisconsin" },
  { value: "WY", label: "Wyoming" },
  { value: "DC", label: "District of Columbia" },
] as const;

export const FISERV_US_STATE_OPTION_VALUES = FISERV_US_STATE_OPTIONS.map(
  (option) => option.value,
);

const FISERV_BANK_ACCOUNT_TYPE_FIELD_OPTIONS: readonly FiservFieldOption[] = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
] as const;

const FISERV_FULL_STANDARD_PACKAGE = {
  product: "full_standard",
  runtimePackage: "fiserv",
} as const satisfies FiservFullStandardPackageContext;

const FISERV_FULL_STANDARD_NORMAL_VALUE_SOURCES = [
  "applications_draft_data",
  "public_submission_autosave_data",
] as const satisfies readonly FiservFieldValueSource[];

const FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT = {
  package: FISERV_FULL_STANDARD_PACKAGE,
  approvedValueSources: FISERV_FULL_STANDARD_NORMAL_VALUE_SOURCES,
  safeOutput: {
    kind: "safe_value",
    states: ["saved", "absent"],
  },
} as const satisfies FiservFullStandardFieldContract;

const FISERV_FULL_STANDARD_OWNER_SSN_FIELD_CONTRACT = {
  package: FISERV_FULL_STANDARD_PACKAGE,
  approvedValueSources: ["protected_owner_identity_storage"],
  safeOutput: {
    kind: "last_four_summary",
    states: ["saved", "absent", "masked", "unavailable"],
  },
} as const satisfies FiservFullStandardFieldContract;

type FiservFullStandardContractFixtureEntry = Pick<
  FiservMerchantField,
  "sensitivity" | "fullStandardContract"
> & {
  fullStandardContract: FiservFullStandardFieldContract;
};

/**
 * Compile-time proof for the first package-aware Full Standard contract slice.
 * This is declarative metadata only; source resolution belongs to the related implementation.
 */
export const FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE = {
  business_legal_name: {
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  business_tax_id: {
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  business_start_date: {
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  products_services_sold: {
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  owner_ssn: {
    sensitivity: "protected",
    fullStandardContract: FISERV_FULL_STANDARD_OWNER_SSN_FIELD_CONTRACT,
  },
} as const satisfies Record<
  | "business_legal_name"
  | "business_tax_id"
  | "business_start_date"
  | "products_services_sold"
  | "owner_ssn",
  FiservFullStandardContractFixtureEntry
>;

type FiservContractFixtureAssert<Value extends true> = Value;
type FiservContractFixtureEqual<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() =>
    Value extends Right ? 1 : 2
    ? true
    : false;

export type FiservFullStandardContractFixtureAssertions = [
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      keyof typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE,
      | "business_legal_name"
      | "business_tax_id"
      | "business_start_date"
      | "products_services_sold"
      | "owner_ssn"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.package.product,
      "full_standard"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.package.runtimePackage,
      "fiserv"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      (typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.approvedValueSources)[number],
      "applications_draft_data" | "public_submission_autosave_data"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name.fullStandardContract.safeOutput.kind,
      "safe_value"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id.sensitivity,
      "business_sensitive"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id.fullStandardContract.package.product,
      "full_standard"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id.fullStandardContract.package.runtimePackage,
      "fiserv"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      (typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id.fullStandardContract.approvedValueSources)[number],
      "applications_draft_data" | "public_submission_autosave_data"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id.fullStandardContract.safeOutput.kind,
      "safe_value"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_start_date.sensitivity,
      "non_sensitive"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.products_services_sold.sensitivity,
      "non_sensitive"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      (typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn.fullStandardContract.approvedValueSources)[number],
      "protected_owner_identity_storage"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn.fullStandardContract.safeOutput.kind,
      "last_four_summary"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn.fullStandardContract.package.product,
      "full_standard"
    >
  >,
  FiservContractFixtureAssert<
    FiservContractFixtureEqual<
      typeof FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn.fullStandardContract.package.runtimePackage,
      "fiserv"
    >
  >,
];

/**
 * The deliberately small set of stable IDs covered by the Full Standard
 * foundation. This is not a universal field registry: other Fiserv fields
 * remain on the legacy compatibility surface until a later scoped expansion.
 */
export const FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS = [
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

export type FiservFullStandardFoundationFieldId =
  (typeof FISERV_FULL_STANDARD_FOUNDATION_FIELD_IDS)[number];

/**
 * This classifies the durable data boundary, not a runtime read path. Draft
 * paths, autosave precedence, table queries, and decryption remain owned by
 * existing runtime adapters and by the related implementation.
 */
export type FiservCanonicalStorageBoundary =
  | { kind: "normal_packet_data" }
  | { kind: "protected"; boundary: "owner_identity" };

/**
 * Stable field meaning only. Full Standard inclusion, requirement, ordering,
 * surface policy, and layout belong to the separate package-rule layer.
 */
export type FiservCanonicalFieldDefinition = {
  id: FiservFullStandardFoundationFieldId;
  label: string;
  helperText?: string;
  inputKind: FiservInputKind;
  valueType?: FiservValueType;
  options?: readonly FiservFieldOption[];
  normalization?: FiservFieldNormalization;
  validationGroup?: FiservFieldValidationGroup;
  validationRules?: FiservValidationRules;
  sensitivity: FiservFieldSensitivity;
  storageBoundary: FiservCanonicalStorageBoundary;
  safeOutput: FiservSafeOutputPosture;
  masking?: FiservFieldMasking;
};

const FISERV_CANONICAL_NORMAL_PACKET_DATA = {
  kind: "normal_packet_data",
} as const satisfies FiservCanonicalStorageBoundary;

const FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS = {
  sensitivity: "non_sensitive",
  storageBoundary: FISERV_CANONICAL_NORMAL_PACKET_DATA,
  safeOutput: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT.safeOutput,
} as const;

/**
 * Canonical definitions for the related implementation Business proof slice and its one
 * protected Owner Identity representative. The legal-address checkbox is a
 * canonical boolean control only because it has a stable ID and drives the
 * one approved package condition; it is not a general UI-control registry.
 */
export const FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS = {
  business_legal_name: {
    id: "business_legal_name",
    label: "Legal Business Name",
    inputKind: "text",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_dba: {
    id: "business_dba",
    label: "DBA Name",
    inputKind: "text",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_tax_id: {
    id: "business_tax_id",
    label: "Tax ID",
    inputKind: "text",
    valueType: "ein",
    normalization: "digitsOnly",
    validationGroup: "ein",
    validationRules: { message: "Enter a 9-digit Tax ID." },
    sensitivity: "business_sensitive",
    storageBoundary: FISERV_CANONICAL_NORMAL_PACKET_DATA,
    safeOutput: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT.safeOutput,
    masking: "ein",
  },
  business_start_date: {
    id: "business_start_date",
    label: "Date Business Started",
    inputKind: "date",
    valueType: "date",
    normalization: "dateString",
    validationGroup: "date",
    validationRules: { message: "Enter a valid date." },
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_industry: {
    id: "business_industry",
    label: "Select Your Industry",
    inputKind: "select",
    valueType: "select",
    options: FISERV_MCC_FIELD_OPTIONS,
    validationGroup: "selectOption",
    validationRules: {
      requiredMessage: "Choose your industry.",
      message: "Choose an industry from the list.",
    },
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_email: {
    id: "business_email",
    label: "Business email address",
    inputKind: "email",
    valueType: "email",
    normalization: "trim",
    validationGroup: "email",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_phone: {
    id: "business_phone",
    label: "Business phone",
    inputKind: "tel",
    valueType: "phone",
    normalization: "trim",
    validationGroup: "phone",
    validationRules: { message: "Enter a phone number with at least 10 digits." },
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_website: {
    id: "business_website",
    label: "Website",
    inputKind: "url",
    valueType: "url",
    normalization: "trim",
    validationGroup: "url",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  company_structure: {
    id: "company_structure",
    label: "Company Structure",
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(FISERV_COMPANY_STRUCTURE_OPTIONS),
    validationGroup: "selectOption",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  state_filed: {
    id: "state_filed",
    label: "State Filed",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    validationGroup: "state",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  products_services_sold: {
    id: "products_services_sold",
    label: "Explanation of Type of Merchandise, Products or Services Sold",
    inputKind: "text",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_address: {
    id: "business_address",
    label: "Business Address",
    inputKind: "address",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_city: {
    id: "business_city",
    label: "City",
    inputKind: "text",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_state: {
    id: "business_state",
    label: "State",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    validationGroup: "state",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  business_zip: {
    id: "business_zip",
    label: "Zip",
    inputKind: "text",
    valueType: "zip",
    normalization: "trim",
    validationGroup: "zip",
    validationRules: { message: "Enter a valid ZIP code." },
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  legal_address_same_as_business: {
    id: "legal_address_same_as_business",
    label: "Legal address is the same as business address",
    inputKind: "checkbox",
    valueType: "boolean",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  legal_address: {
    id: "legal_address",
    label: "Legal Address",
    inputKind: "address",
    validationGroup: "legalAddress",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  legal_city: {
    id: "legal_city",
    label: "City",
    inputKind: "text",
    validationGroup: "legalAddress",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  legal_state: {
    id: "legal_state",
    label: "State",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    validationGroup: "legalAddress",
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  legal_zip: {
    id: "legal_zip",
    label: "Zip",
    inputKind: "text",
    valueType: "zip",
    normalization: "trim",
    validationGroup: "legalAddress",
    validationRules: { message: "Enter a valid ZIP code." },
    ...FISERV_CANONICAL_BUSINESS_FIELD_DEFAULTS,
  },
  owner_ssn: {
    id: "owner_ssn",
    label: "SSN",
    inputKind: "password",
    valueType: "text",
    normalization: "digitsOnly",
    sensitivity: "protected",
    storageBoundary: { kind: "protected", boundary: "owner_identity" },
    safeOutput: FISERV_FULL_STANDARD_OWNER_SSN_FIELD_CONTRACT.safeOutput,
    masking: "last4",
  },
} as const satisfies Record<
  FiservFullStandardFoundationFieldId,
  FiservCanonicalFieldDefinition
>;

export function getFiservFullStandardCanonicalFieldDefinition(
  id: FiservFullStandardFoundationFieldId,
) {
  return FISERV_FULL_STANDARD_CANONICAL_FIELD_DEFINITIONS[id];
}

export const FISERV_MERCHANT_FIELDS: readonly FiservMerchantField[] = [
  {
    id: "business_legal_name",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_legal_name",
    runtimeFieldKey: "businessLegalName",
    label: "Legal Business Name",
    order: 10,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.legalName",
    publicFormFieldName: "legalName",
    inputKind: "text",
    ...FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_legal_name,
  },
  {
    id: "business_dba",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_dba",
    runtimeFieldKey: "businessDba",
    label: "DBA Name",
    order: 20,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.dba",
    publicFormFieldName: "dba",
    inputKind: "text",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  {
    id: "business_tax_id",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_tax_id",
    runtimeFieldKey: "businessTaxId",
    label: "Tax ID",
    order: 30,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.taxId",
    publicFormFieldName: "taxId",
    inputKind: "text",
    valueType: "ein",
    normalization: "digitsOnly",
    ...FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_tax_id,
    masking: "ein",
    validationGroup: "ein",
    validationRules: {
      message: "Enter a 9-digit Tax ID.",
    },
  },
  {
    id: "business_start_date",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_start_date",
    runtimeFieldKey: "businessStartDate",
    label: "Date Business Started",
    order: 40,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.businessStartDate",
    publicFormFieldName: "businessStartDate",
    inputKind: "date",
    valueType: "date",
    normalization: "dateString",
    ...FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.business_start_date,
    validationGroup: "date",
    validationRules: {
      message: "Enter a valid date.",
    },
  },
  {
    id: "business_industry",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_industry",
    runtimeFieldKey: "businessIndustry",
    label: "Select Your Industry",
    order: 50,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.industry",
    publicFormFieldName: "industry",
    inputKind: "select",
    valueType: "select",
    options: FISERV_MCC_FIELD_OPTIONS,
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "selectOption",
    validationRules: {
      requiredMessage: "Choose your industry.",
      message: "Choose an industry from the list.",
    },
  },
  {
    id: "business_email",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_email",
    runtimeFieldKey: "businessEmail",
    label: "Business email address",
    order: 60,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.email",
    publicFormFieldName: "businessEmail",
    inputKind: "email",
    valueType: "email",
    normalization: "trim",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "email",
  },
  {
    id: "business_phone",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_phone",
    runtimeFieldKey: "businessPhone",
    label: "Business phone",
    order: 70,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.phone",
    publicFormFieldName: "phone",
    inputKind: "tel",
    valueType: "phone",
    normalization: "trim",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "phone",
    validationRules: {
      message: "Enter a phone number with at least 10 digits.",
    },
  },
  {
    id: "business_website",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_website",
    runtimeFieldKey: "businessWebsite",
    label: "Website",
    order: 80,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.website",
    publicFormFieldName: "website",
    inputKind: "url",
    valueType: "url",
    normalization: "trim",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "url",
  },
  {
    id: "company_structure",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "company_structure",
    runtimeFieldKey: "companyStructure",
    label: "Company Structure",
    order: 90,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.companyStructure",
    publicFormFieldName: "companyStructure",
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(FISERV_COMPANY_STRUCTURE_OPTIONS),
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "selectOption",
  },
  {
    id: "state_filed",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "state_filed",
    runtimeFieldKey: "stateFiled",
    label: "State Filed",
    order: 100,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.stateFiled",
    publicFormFieldName: "stateFiled",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "state",
  },
  {
    id: "products_services_sold",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "products_services_sold",
    runtimeFieldKey: "productsServicesSold",
    label: "Explanation of Type of Merchandise, Products or Services Sold",
    order: 110,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.productsServicesSold",
    publicFormFieldName: "productsServicesSold",
    inputKind: "text",
    ...FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.products_services_sold,
  },
  {
    id: "has_additional_owners_25_pct",
    sourceSection: "owner",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "has_additional_owners_25_pct",
    runtimeFieldKey: "hasAdditionalOwners25Pct",
    label: "Do you have additional owners with 25% or more ownership?",
    order: 120,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "ownersMeta.hasAdditionalOwners25Pct",
    publicFormFieldName: "hasAdditionalOwners25Pct",
    inputKind: "radio",
    valueType: "select",
    options: toFieldOptions(["Yes", "No"]),
    defaultValue: "No",
    sensitivity: "business_sensitive",
    validationGroup: "selectOption",
  },
  {
    id: "business_address",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_address",
    runtimeFieldKey: "businessAddress",
    label: "Business Address",
    order: 130,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.businessAddress.street",
    publicFormFieldName: "businessAddressStreet",
    inputKind: "address",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  {
    id: "business_city",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_city",
    runtimeFieldKey: "businessCity",
    label: "City",
    order: 140,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.businessAddress.city",
    publicFormFieldName: "businessAddressCity",
    inputKind: "text",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  {
    id: "business_state",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_state",
    runtimeFieldKey: "businessState",
    label: "State",
    order: 150,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.businessAddress.state",
    publicFormFieldName: "businessAddressState",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "state",
  },
  {
    id: "business_zip",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "business_zip",
    runtimeFieldKey: "businessZip",
    label: "Zip",
    order: 160,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.businessAddress.zip",
    publicFormFieldName: "businessAddressZip",
    inputKind: "text",
    valueType: "zip",
    normalization: "trim",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "zip",
    validationRules: {
      message: "Enter a valid ZIP code.",
    },
  },
  {
    id: "legal_address_same_as_business",
    sourceSection: "conditional",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "legal_address_same_as_business",
    runtimeFieldKey: "legalAddressSameAsBusiness",
    label: "Legal address is the same as business address",
    order: 170,
    required: false,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.legalAddressSameAsBusiness",
    publicFormFieldName: "legalAddressSameAsBusiness",
    inputKind: "checkbox",
    valueType: "boolean",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
  },
  {
    id: "legal_address",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "legal_address",
    runtimeFieldKey: "legalAddress",
    label: "Legal Address",
    order: 180,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.legalAddress.street",
    publicFormFieldName: "legalAddressStreet",
    inputKind: "address",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "legalAddress",
  },
  {
    id: "legal_city",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "legal_city",
    runtimeFieldKey: "legalCity",
    label: "City",
    order: 190,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.legalAddress.city",
    publicFormFieldName: "legalAddressCity",
    inputKind: "text",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "legalAddress",
  },
  {
    id: "legal_state",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "legal_state",
    runtimeFieldKey: "legalState",
    label: "State",
    order: 200,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.legalAddress.state",
    publicFormFieldName: "legalAddressState",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "legalAddress",
  },
  {
    id: "legal_zip",
    sourceSection: "business",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "legal_zip",
    runtimeFieldKey: "legalZip",
    label: "Zip",
    order: 210,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "business.legalAddress.zip",
    publicFormFieldName: "legalAddressZip",
    inputKind: "text",
    valueType: "zip",
    normalization: "trim",
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "legalAddress",
    validationRules: {
      message: "Enter a valid ZIP code.",
    },
  },
  {
    id: "billing_address_source",
    sourceSection: "conditional",
    publicSection: "business",
    internalSection: "business",
    fieldKey: "billing_address_source",
    runtimeFieldKey: "billingAddressSource",
    label: "Billing address",
    order: 220,
    required: false,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "business.billingAddressSource",
    publicFormFieldName: "billingAddressSource",
    inputKind: "radio",
    valueType: "select",
    options: FISERV_BILLING_ADDRESS_SOURCE_OPTIONS,
    sensitivity: "non_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "selectOption",
    collectionContractVersions: [3],
  },
  {
    id: "owner_first_name",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_first_name",
    runtimeFieldKey: "ownerFirstName",
    label: "First Name",
    order: 10,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.firstName",
    publicFormFieldName: "firstName",
    inputKind: "text",
    sensitivity: "business_sensitive",
  },
  {
    id: "owner_last_name",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_last_name",
    runtimeFieldKey: "ownerLastName",
    label: "Last Name",
    order: 20,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.lastName",
    publicFormFieldName: "lastName",
    inputKind: "text",
    sensitivity: "business_sensitive",
  },
  {
    id: "owner_email",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_email",
    runtimeFieldKey: "ownerEmail",
    label: "Email",
    order: 30,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.email",
    publicFormFieldName: "email",
    inputKind: "email",
    valueType: "email",
    normalization: "trim",
    sensitivity: "business_sensitive",
    validationGroup: "email",
  },
  {
    id: "owner_phone",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_phone",
    runtimeFieldKey: "ownerPhone",
    label: "Phone Number",
    order: 40,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.phone",
    publicFormFieldName: "phone",
    inputKind: "tel",
    valueType: "phone",
    normalization: "trim",
    sensitivity: "business_sensitive",
    validationGroup: "phone",
    validationRules: {
      message: "Enter a phone number with at least 10 digits.",
    },
  },
  {
    id: "owner_home_address",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_home_address",
    runtimeFieldKey: "ownerHomeAddress",
    label: "Home Address",
    order: 50,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.homeAddress.street",
    publicFormFieldName: "homeAddress",
    inputKind: "address",
    sensitivity: "business_sensitive",
  },
  {
    id: "owner_home_city",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_home_city",
    runtimeFieldKey: "ownerHomeCity",
    label: "City",
    order: 60,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "owners.0.homeAddress.city",
    publicFormFieldName: "city",
    inputKind: "text",
    sensitivity: "business_sensitive",
  },
  {
    id: "owner_home_state",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_home_state",
    runtimeFieldKey: "ownerHomeState",
    label: "State",
    order: 70,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "owners.0.homeAddress.state",
    publicFormFieldName: "state",
    inputKind: "select",
    valueType: "state",
    options: FISERV_US_STATE_OPTIONS,
    normalization: "stateCode",
    sensitivity: "business_sensitive",
    validationGroup: "state",
  },
  {
    id: "owner_home_zip",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_home_zip",
    runtimeFieldKey: "ownerHomeZip",
    label: "Zip Code",
    order: 80,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "owners.0.homeAddress.zip",
    publicFormFieldName: "zip",
    inputKind: "text",
    valueType: "zip",
    normalization: "trim",
    sensitivity: "business_sensitive",
    validationGroup: "zip",
    validationRules: {
      message: "Enter a valid ZIP code.",
    },
  },
  {
    id: "owner_title",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_title",
    runtimeFieldKey: "ownerTitle",
    label: "Title",
    order: 90,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.title",
    publicFormFieldName: "title",
    inputKind: "text",
    sensitivity: "non_sensitive",
  },
  {
    id: "owner_ownership_pct",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_ownership_pct",
    runtimeFieldKey: "ownerOwnershipPct",
    label: "Ownership Pct",
    order: 100,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "owners.0.ownershipPct",
    publicFormFieldName: "ownershipPct",
    inputKind: "number",
    valueType: "percent",
    normalization: "percentString",
    sensitivity: "business_sensitive",
    validationGroup: "ownershipPercentage",
    validationRules: {
      min: 0,
      max: 100,
      message: "Enter an ownership percentage from 0 to 100.",
    },
  },
  {
    id: "owner_date_of_birth",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_date_of_birth",
    runtimeFieldKey: "ownerDateOfBirth",
    label: "Date of Birth",
    order: 110,
    required: true,
    publicVisible: false,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "owners.0.dateOfBirth",
    publicFormFieldName: "dateOfBirth",
    inputKind: "date",
    valueType: "date",
    normalization: "dateString",
    sensitivity: "protected",
    validationGroup: "date",
  },
  {
    id: "owner_ssn",
    sourceSection: "owner",
    publicSection: "owner",
    internalSection: "owner",
    fieldKey: "owner_ssn",
    runtimeFieldKey: "ownerSsn",
    label: "SSN",
    order: 120,
    required: true,
    publicVisible: false,
    internalVisible: true,
    reviewVisible: false,
    draftPath: "owners.0.ssn",
    publicFormFieldName: "ssn",
    inputKind: "password",
    valueType: "text",
    normalization: "digitsOnly",
    ...FISERV_FULL_STANDARD_FIELD_CONTRACT_FIXTURE.owner_ssn,
    masking: "last4",
  },
  {
    id: "sale_transaction_method",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "sale_transaction_method",
    runtimeFieldKey: "saleTransactionMethod",
    label: "Sale Transaction Method (total must equal 100%)",
    order: 10,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.saleTransactionMethod",
    inputKind: "percentageGroup",
    valueType: "percent",
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "paymentMix",
    collectionContractVersions: ["legacy"],
    compositeChildren: [
      {
        id: "sale_transaction_method_card_present",
        label: "Card-present / swiped / in-person",
        publicFormFieldName: "cardPresentSwipedInPerson",
        draftPath: "processing.saleTransactionMethod.cardPresentSwipedInPerson",
        required: true,
        valueType: "percent",
        normalization: "percentString",
        validationGroup: "paymentMix",
      },
      {
        id: "sale_transaction_method_keyed",
        label: "Keyed",
        publicFormFieldName: "keyed",
        draftPath: "processing.saleTransactionMethod.keyed",
        required: true,
        valueType: "percent",
        normalization: "percentString",
        validationGroup: "paymentMix",
      },
      {
        id: "sale_transaction_method_moto",
        label: "Mail / telephone order",
        publicFormFieldName: "mailTelephoneOrder",
        draftPath: "processing.saleTransactionMethod.mailTelephoneOrder",
        required: true,
        valueType: "percent",
        normalization: "percentString",
        validationGroup: "paymentMix",
      },
      {
        id: "sale_transaction_method_ecommerce",
        label: "Internet / e-commerce",
        publicFormFieldName: "internetEcommerce",
        draftPath: "processing.saleTransactionMethod.internetEcommerce",
        required: true,
        valueType: "percent",
        normalization: "percentString",
        validationGroup: "paymentMix",
      },
    ],
  },
  {
    id: "card_acceptance_method",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "card_acceptance_method",
    runtimeFieldKey: "cardAcceptanceMethod",
    label: "How do you accept card payments?",
    helperText:
      "Choose the option that best describes how you normally accept payments.",
    order: 10,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.cardAcceptanceMethod",
    publicFormFieldName: "cardAcceptanceMethod",
    inputKind: "radio",
    valueType: "select",
    options: FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS,
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "selectOption",
    collectionContractVersions: [2, 3],
  },
  {
    id: "processing_average_ticket",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "processing_average_ticket",
    runtimeFieldKey: "averageTicket",
    label: "Average ticket amount",
    order: 25,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.averageTicket",
    publicFormFieldName: "averageTicket",
    inputKind: "number",
    valueType: "currency",
    normalization: "currencyString",
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    validationGroup: "amount",
    validationRules: { message: "Enter a numeric amount." },
    collectionContractVersions: [2, 3],
  },
  {
    id: "currently_processing_credit_cards",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "currently_processing_credit_cards",
    runtimeFieldKey: "currentlyProcessesCreditCards",
    label: "Do you currently process credit card payments?",
    order: 35,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.currentlyProcessesCreditCards",
    publicFormFieldName: "currentlyProcessesCreditCards",
    inputKind: "radio",
    valueType: "boolean",
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    collectionContractVersions: [2, 3],
  },
  {
    id: "current_processor",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "current_processor",
    runtimeFieldKey: "currentProcessor",
    label: "Who is your current processor?",
    order: 36,
    required: false,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.currentProcessor",
    publicFormFieldName: "currentProcessor",
    inputKind: "text",
    valueType: "text",
    normalization: "trim",
    sensitivity: "business_sensitive",
    fullStandardContract: FISERV_FULL_STANDARD_BUSINESS_FIELD_CONTRACT,
    collectionContractVersions: [2, 3],
  },
  {
    id: "gross_monthly_sales_volume",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "gross_monthly_sales_volume",
    runtimeFieldKey: "grossMonthlySalesVolume",
    label: "Gross Monthly Sales Volume",
    order: 20,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.grossMonthlySalesVolume",
    publicFormFieldName: "grossMonthlySalesVolume",
    inputKind: "number",
    valueType: "currency",
    normalization: "currencyString",
    sensitivity: "business_sensitive",
    validationGroup: "amount",
    validationRules: {
      message: "Enter a numeric amount.",
    },
  },
  {
    id: "highest_ticket_amount",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "highest_ticket_amount",
    runtimeFieldKey: "highestTicketAmount",
    label: "Highest Ticket Amount",
    order: 30,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.highestTicketAmount",
    publicFormFieldName: "highestTicketAmount",
    inputKind: "number",
    valueType: "currency",
    normalization: "currencyString",
    sensitivity: "business_sensitive",
    validationGroup: "amount",
    validationRules: {
      message: "Enter a numeric amount.",
    },
  },
  {
    id: "transaction_to_delivery_timeframe",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "transaction_to_delivery_timeframe",
    runtimeFieldKey: "transactionToDeliveryTimeframe",
    label: "What is the time frame from transaction to delivery?",
    order: 40,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.averageTransactionToDeliveryTimeframe",
    publicFormFieldName: "averageTransactionToDeliveryTimeframe",
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(FISERV_DELIVERY_TIMEFRAME_OPTIONS),
    sensitivity: "business_sensitive",
    validationGroup: "selectOption",
  },
  {
    id: "refund_policy_type",
    sourceSection: "processing",
    publicSection: "processing",
    internalSection: "processing",
    fieldKey: "refund_policy_type",
    runtimeFieldKey: "refundPolicyType",
    label: "What type of refund policy?",
    order: 50,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "processing.refundPolicyType",
    publicFormFieldName: "refundPolicyType",
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(FISERV_REFUND_POLICY_OPTIONS),
    sensitivity: "business_sensitive",
    validationGroup: "selectOption",
  },
  {
    id: "bank_name",
    sourceSection: "banking",
    publicSection: "bank",
    internalSection: "bank",
    fieldKey: "bank_name",
    runtimeFieldKey: "bankName",
    label: "Name of your bank",
    order: 10,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "banking.bankName",
    publicFormFieldName: "bankName",
    inputKind: "text",
    sensitivity: "business_sensitive",
  },
  {
    id: "bank_account_type",
    sourceSection: "banking",
    publicSection: "bank",
    internalSection: "bank",
    fieldKey: "bank_account_type",
    runtimeFieldKey: "bankAccountType",
    label: "Account Type",
    order: 20,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "banking.accountType",
    publicFormFieldName: "accountType",
    inputKind: "radio",
    valueType: "select",
    options: FISERV_BANK_ACCOUNT_TYPE_FIELD_OPTIONS,
    defaultValue: "checking",
    sensitivity: "business_sensitive",
    validationGroup: "selectOption",
  },
  {
    id: "bank_routing_number",
    sourceSection: "banking",
    publicSection: "bank",
    internalSection: "bank",
    fieldKey: "bank_routing_number",
    runtimeFieldKey: "bankRoutingNumber",
    label: "Routing Number",
    order: 30,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "banking.routingNumber",
    publicFormFieldName: "routingNumber",
    inputKind: "text",
    valueType: "routingNumber",
    normalization: "digitsOnly",
    sensitivity: "protected",
    masking: "bankLast4",
    validationGroup: "bankRouting",
  },
  {
    id: "bank_account_number",
    sourceSection: "banking",
    publicSection: "bank",
    internalSection: "bank",
    fieldKey: "bank_account_number",
    runtimeFieldKey: "bankAccountNumber",
    label: "Account Number",
    order: 40,
    required: true,
    publicVisible: true,
    internalVisible: true,
    reviewVisible: true,
    draftPath: "banking.accountNumber",
    publicFormFieldName: "accountNumber",
    inputKind: "password",
    valueType: "bankAccountNumber",
    normalization: "digitsOnly",
    sensitivity: "protected",
    masking: "bankLast4",
    validationGroup: "bankAccount",
  },
];

export const FISERV_V3_FIELD_DEFINITIONS = defineFiservV3Fields(
  FISERV_MERCHANT_FIELDS,
  toFieldOptions(FISERV_V3_COMPANY_STRUCTURE_OPTIONS),
);

export function getFiservV3FieldDefinition(id: string) {
  const field = FISERV_V3_FIELD_DEFINITIONS.find((candidate) => candidate.id === id);
  if (!field) throw new Error(`Unknown Full Standard v3 field: ${id}`);
  return field;
}

function appliesToContractVersion(
  field: FiservMerchantField,
  contractVersion: FiservApplicationFieldContractVersion,
) {
  return (
    !field.collectionContractVersions ||
    field.collectionContractVersions.includes(contractVersion)
  );
}

export function getFiservFieldsBySection(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  const fields =
    contractVersion === 3 ? FISERV_V3_FIELD_DEFINITIONS : FISERV_MERCHANT_FIELDS;
  return fields
    .filter(
      (field) =>
        (field.publicSection === section || field.internalSection === section) &&
        appliesToContractVersion(field, contractVersion),
    )
    .sort((first, second) => first.order - second.order);
}

export function getFiservPublicFields(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldsBySection(section, contractVersion).filter(
    (field) => field.publicSection === section && field.publicVisible,
  );
}

export function getFiservReviewFields(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldsBySection(section, contractVersion).filter(
    (field) => field.publicSection === section && field.reviewVisible,
  );
}

export function getFiservInternalFields(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldsBySection(section, contractVersion).filter(
    (field) => field.internalSection === section && field.internalVisible,
  );
}

export function getFiservFieldById(
  id: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  const fields =
    contractVersion === 3 ? FISERV_V3_FIELD_DEFINITIONS : FISERV_MERCHANT_FIELDS;
  const field = fields.find((candidate) => candidate.id === id);

  if (!field || !appliesToContractVersion(field, contractVersion)) return null;
  return field;
}

export function getFiservFieldLabel(
  id: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldById(id, contractVersion)?.label ?? id;
}

export function getFiservFieldOptions(
  id: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldById(id, contractVersion)?.options ?? [];
}

export function getFiservFieldOptionValues(
  id: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservFieldOptions(id, contractVersion).map((option) => option.value);
}

export function getFiservFieldOptionLabel(
  id: string,
  value: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return (
    getFiservFieldOptions(id, contractVersion).find(
      (option) => option.value === value,
    )?.label ??
    value
  );
}

export function getFiservCompositeFieldLabel(
  parentId: string,
  childPublicFormFieldName: string,
) {
  const parent = getFiservFieldById(parentId);
  const child = parent?.compositeChildren?.find(
    (candidate) => candidate.publicFormFieldName === childPublicFormFieldName,
  );

  return child?.label ?? childPublicFormFieldName;
}

export function getFiservRequiredPublicFormFieldNames(
  section: FiservMerchantSection,
  options: {
    includeLegalAddress?: boolean;
    contractVersion?: FiservApplicationFieldContractVersion;
  } = {},
) {
  const includeLegalAddress = options.includeLegalAddress ?? true;

  return getFiservPublicFields(
    section,
    options.contractVersion ?? "legacy",
  ).flatMap((field) => {
    if (!field.required) {
      return [];
    }

    if (!includeLegalAddress && field.validationGroup === "legalAddress") {
      return [];
    }

    if (field.compositeChildren) {
      return field.compositeChildren
        .filter((child) => child.required)
        .map((child) => child.publicFormFieldName);
    }

    return field.publicFormFieldName ? [field.publicFormFieldName] : [];
  });
}

export function getFiservPublicFormFieldNamesByValidationGroup(
  section: FiservMerchantSection,
  validationGroup: FiservFieldValidationGroup,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservPublicFields(section, contractVersion).flatMap((field) => {
    const names: string[] = [];

    if (
      field.validationGroup === validationGroup &&
      field.publicFormFieldName
    ) {
      names.push(field.publicFormFieldName);
    }

    field.compositeChildren?.forEach((child) => {
      if (child.validationGroup === validationGroup) {
        names.push(child.publicFormFieldName);
      }
    });

    return names;
  });
}

export function getFiservPublicFormFieldNames(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservPublicFields(section, contractVersion).flatMap((field) => {
    if (field.compositeChildren) {
      return field.compositeChildren.map((child) => child.publicFormFieldName);
    }

    return field.publicFormFieldName ? [field.publicFormFieldName] : [];
  });
}

export function getFiservDraftPathValue(
  source: unknown,
  draftPath: string,
): unknown {
  return draftPath.split(".").reduce<unknown>((currentValue, pathPart) => {
    if (currentValue === null || currentValue === undefined) {
      return undefined;
    }

    if (Array.isArray(currentValue)) {
      const index = Number(pathPart);
      return Number.isInteger(index) ? currentValue[index] : undefined;
    }

    if (typeof currentValue !== "object") {
      return undefined;
    }

    return (currentValue as Record<string, unknown>)[pathPart];
  }, source);
}

export function getFiservDraftPathStringValue(
  source: unknown,
  draftPath: string,
) {
  const value = getFiservDraftPathValue(source, draftPath);

  if (typeof value === "boolean") {
    return String(value);
  }

  return typeof value === "string" ? value.trim() : "";
}

export function getFiservRequiredDraftStringValues({
  source,
  section,
  includeLegalAddress = true,
  contractVersion = "legacy",
}: {
  source: unknown;
  section: FiservMerchantSection;
  includeLegalAddress?: boolean;
  contractVersion?: FiservApplicationFieldContractVersion;
}) {
  return getFiservPublicFields(section, contractVersion).flatMap((field) => {
    if (!field.required) {
      return [];
    }

    if (!includeLegalAddress && field.validationGroup === "legalAddress") {
      return [];
    }

    if (field.compositeChildren) {
      return field.compositeChildren
        .filter((child) => child.required)
        .map((child) => getFiservDraftPathStringValue(source, child.draftPath));
    }

    return [getFiservDraftPathStringValue(source, field.draftPath)];
  });
}
