import { standardPreApplicationPolicy } from "@/modules/package-policy/standard-pre-application";
import { FISERV_MCC_FIELD_OPTIONS } from "@/modules/applications/fiserv-mcc-options";

export type StandardPublicSection = "business" | "owner" | "processing";

export type StandardInputKind =
  | "date"
  | "email"
  | "number"
  | "percent"
  | "radio"
  | "select"
  | "tel"
  | "text"
  | "url";

export type StandardValueType =
  | "currency"
  | "date"
  | "ein"
  | "email"
  | "percent"
  | "phone"
  | "select"
  | "state"
  | "text"
  | "url"
  | "zip";

export type StandardFieldNormalization =
  | "currencyString"
  | "dateString"
  | "digitsOnly"
  | "percentString"
  | "trim";

export type StandardValidationGroup =
  | "amount"
  | "date"
  | "ein"
  | "email"
  | "ownershipPercentage"
  | "paymentMix"
  | "phone"
  | "selectOption"
  | "state"
  | "url"
  | "zip";

export type StandardFieldOption = {
  value: string;
  label: string;
};

export type StandardValidationRules = {
  requiredMessage?: string;
  allowedValues?: readonly string[];
  message?: string;
};

export type StandardPublicField = {
  id: string;
  policyFieldKey: string;
  section: StandardPublicSection;
  fieldName: string;
  draftPath: string;
  label: string;
  order: number;
  required: boolean;
  inputKind: StandardInputKind;
  valueType?: StandardValueType;
  options?: readonly StandardFieldOption[];
  normalization?: StandardFieldNormalization;
  validationGroup?: StandardValidationGroup;
  validationRules?: StandardValidationRules;
};

function toFieldOptions(values: readonly string[]): readonly StandardFieldOption[] {
  return values.map((value) => ({ value, label: value }));
}

export const STANDARD_COMPANY_STRUCTURE_OPTIONS = [
  "Sole Proprietor",
  "LLC",
  "Corporation",
  "Partnership",
  "Non-profit",
  "Association / Estate",
  "Medical / Legal Corporation",
] as const;

export const STANDARD_FULFILLMENT_TIMING_OPTIONS = [
  "0-7 Days",
  "8-14 Days",
  "15-30 Days",
  "31+ Days",
] as const;

export const STANDARD_YES_NO_OPTIONS = ["Yes", "No"] as const;

export const STANDARD_US_STATE_OPTIONS: readonly StandardFieldOption[] = [
  { value: "Alabama", label: "Alabama" },
  { value: "Alaska", label: "Alaska" },
  { value: "Arizona", label: "Arizona" },
  { value: "Arkansas", label: "Arkansas" },
  { value: "California", label: "California" },
  { value: "Colorado", label: "Colorado" },
  { value: "Connecticut", label: "Connecticut" },
  { value: "Delaware", label: "Delaware" },
  { value: "District of Columbia", label: "District of Columbia" },
  { value: "Florida", label: "Florida" },
  { value: "Georgia", label: "Georgia" },
  { value: "Hawaii", label: "Hawaii" },
  { value: "Idaho", label: "Idaho" },
  { value: "Illinois", label: "Illinois" },
  { value: "Indiana", label: "Indiana" },
  { value: "Iowa", label: "Iowa" },
  { value: "Kansas", label: "Kansas" },
  { value: "Kentucky", label: "Kentucky" },
  { value: "Louisiana", label: "Louisiana" },
  { value: "Maine", label: "Maine" },
  { value: "Maryland", label: "Maryland" },
  { value: "Massachusetts", label: "Massachusetts" },
  { value: "Michigan", label: "Michigan" },
  { value: "Minnesota", label: "Minnesota" },
  { value: "Mississippi", label: "Mississippi" },
  { value: "Missouri", label: "Missouri" },
  { value: "Montana", label: "Montana" },
  { value: "Nebraska", label: "Nebraska" },
  { value: "Nevada", label: "Nevada" },
  { value: "New Hampshire", label: "New Hampshire" },
  { value: "New Jersey", label: "New Jersey" },
  { value: "New Mexico", label: "New Mexico" },
  { value: "New York", label: "New York" },
  { value: "North Carolina", label: "North Carolina" },
  { value: "North Dakota", label: "North Dakota" },
  { value: "Ohio", label: "Ohio" },
  { value: "Oklahoma", label: "Oklahoma" },
  { value: "Oregon", label: "Oregon" },
  { value: "Pennsylvania", label: "Pennsylvania" },
  { value: "Rhode Island", label: "Rhode Island" },
  { value: "South Carolina", label: "South Carolina" },
  { value: "South Dakota", label: "South Dakota" },
  { value: "Tennessee", label: "Tennessee" },
  { value: "Texas", label: "Texas" },
  { value: "Utah", label: "Utah" },
  { value: "Vermont", label: "Vermont" },
  { value: "Virginia", label: "Virginia" },
  { value: "Washington", label: "Washington" },
  { value: "West Virginia", label: "West Virginia" },
  { value: "Wisconsin", label: "Wisconsin" },
  { value: "Wyoming", label: "Wyoming" },
] as const;

const STANDARD_US_STATE_ABBREVIATIONS = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
] as const;

const STANDARD_STATE_ALLOWED_VALUES = [
  ...STANDARD_US_STATE_OPTIONS.map((option) => option.value),
  ...STANDARD_US_STATE_ABBREVIATIONS,
] as const;

const standardPolicyFieldsByKey = new Map(
  standardPreApplicationPolicy.fields.map((field) => [field.fieldKey, field]),
);

function getPolicyLabel(fieldKey: string) {
  return standardPolicyFieldsByKey.get(fieldKey)?.label ?? fieldKey;
}

function createField(
  field: Omit<StandardPublicField, "label"> & { label?: string },
): StandardPublicField {
  return {
    ...field,
    label: field.label ?? getPolicyLabel(field.policyFieldKey),
  };
}

export const STANDARD_PUBLIC_FIELDS: readonly StandardPublicField[] = [
  createField({
    id: "business_legal_name",
    policyFieldKey: "businessLegalName",
    section: "business",
    fieldName: "legalName",
    draftPath: "business.legalName",
    order: 10,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "business_dba",
    policyFieldKey: "businessDbaName",
    section: "business",
    fieldName: "dba",
    draftPath: "business.dba",
    order: 20,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "business_company_structure",
    policyFieldKey: "businessCompanyStructure",
    section: "business",
    fieldName: "entityType",
    draftPath: "business.entityType",
    label: "Type of ownership",
    order: 30,
    required: true,
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(STANDARD_COMPANY_STRUCTURE_OPTIONS),
    validationGroup: "selectOption",
  }),
  createField({
    id: "business_industry",
    policyFieldKey: "businessIndustry",
    section: "business",
    fieldName: "industry",
    draftPath: "business.industry",
    label: "Industry",
    order: 40,
    required: true,
    inputKind: "select",
    valueType: "select",
    options: FISERV_MCC_FIELD_OPTIONS,
    validationGroup: "selectOption",
    validationRules: {
      requiredMessage: "Choose your industry.",
      message: "Choose an industry from the list.",
    },
  }),
  createField({
    id: "business_tax_id",
    policyFieldKey: "businessTaxId",
    section: "business",
    fieldName: "ein",
    draftPath: "business.ein",
    label: "EIN",
    order: 50,
    required: true,
    inputKind: "text",
    valueType: "ein",
    normalization: "digitsOnly",
    validationGroup: "ein",
    validationRules: {
      message: "Enter a 9-digit EIN.",
    },
  }),
  createField({
    id: "business_description",
    policyFieldKey: "businessProductDescription",
    section: "business",
    fieldName: "businessDescription",
    draftPath: "business.businessDescription",
    order: 60,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "business_start_date",
    policyFieldKey: "businessEstablishedDate",
    section: "business",
    fieldName: "businessStartDate",
    draftPath: "business.businessStartDate",
    order: 70,
    required: true,
    inputKind: "date",
    valueType: "date",
    normalization: "dateString",
    validationGroup: "date",
  }),
  createField({
    id: "business_website",
    policyFieldKey: "businessWebsite",
    section: "business",
    fieldName: "website",
    draftPath: "business.website",
    label: "Website",
    order: 80,
    required: true,
    inputKind: "url",
    valueType: "url",
    validationGroup: "url",
  }),
  createField({
    id: "business_phone",
    policyFieldKey: "businessPhone",
    section: "business",
    fieldName: "phone",
    draftPath: "business.phone",
    order: 90,
    required: true,
    inputKind: "tel",
    valueType: "phone",
    normalization: "digitsOnly",
    validationGroup: "phone",
  }),
  createField({
    id: "business_address",
    policyFieldKey: "businessAddress",
    section: "business",
    fieldName: "streetAddress",
    draftPath: "business.streetAddress",
    label: "Street address",
    order: 100,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "business_city",
    policyFieldKey: "businessCity",
    section: "business",
    fieldName: "city",
    draftPath: "business.city",
    label: "City",
    order: 110,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "business_state",
    policyFieldKey: "businessState",
    section: "business",
    fieldName: "state",
    draftPath: "business.state",
    label: "State",
    order: 120,
    required: true,
    inputKind: "select",
    valueType: "state",
    options: STANDARD_US_STATE_OPTIONS,
    validationGroup: "state",
    validationRules: {
      allowedValues: STANDARD_STATE_ALLOWED_VALUES,
    },
  }),
  createField({
    id: "business_zip",
    policyFieldKey: "businessZip",
    section: "business",
    fieldName: "zip",
    draftPath: "business.zip",
    label: "ZIP",
    order: 130,
    required: true,
    inputKind: "text",
    valueType: "zip",
    validationGroup: "zip",
  }),
  createField({
    id: "owner_first_name",
    policyFieldKey: "ownerFirstName",
    section: "owner",
    fieldName: "firstName",
    draftPath: "owners.0.firstName",
    order: 10,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_last_name",
    policyFieldKey: "ownerLastName",
    section: "owner",
    fieldName: "lastName",
    draftPath: "owners.0.lastName",
    order: 20,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_title",
    policyFieldKey: "ownerTitle",
    section: "owner",
    fieldName: "title",
    draftPath: "owners.0.title",
    order: 30,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_email",
    policyFieldKey: "ownerEmail",
    section: "owner",
    fieldName: "email",
    draftPath: "owners.0.email",
    order: 40,
    required: true,
    inputKind: "email",
    valueType: "email",
    validationGroup: "email",
  }),
  createField({
    id: "owner_phone",
    policyFieldKey: "ownerPhoneNumber",
    section: "owner",
    fieldName: "phone",
    draftPath: "owners.0.phone",
    label: "Phone",
    order: 50,
    required: true,
    inputKind: "tel",
    valueType: "phone",
    normalization: "digitsOnly",
    validationGroup: "phone",
  }),
  createField({
    id: "owner_home_address",
    policyFieldKey: "ownerHomeAddress",
    section: "owner",
    fieldName: "homeAddress",
    draftPath: "owners.0.homeAddress",
    label: "Home address",
    order: 60,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_city",
    policyFieldKey: "ownerCity",
    section: "owner",
    fieldName: "city",
    draftPath: "owners.0.city",
    order: 70,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_state",
    policyFieldKey: "ownerState",
    section: "owner",
    fieldName: "state",
    draftPath: "owners.0.state",
    order: 80,
    required: true,
    inputKind: "select",
    valueType: "state",
    options: STANDARD_US_STATE_OPTIONS,
    validationGroup: "state",
    validationRules: {
      allowedValues: STANDARD_STATE_ALLOWED_VALUES,
    },
  }),
  createField({
    id: "owner_zip",
    policyFieldKey: "ownerZip",
    section: "owner",
    fieldName: "zip",
    draftPath: "owners.0.zip",
    label: "Zip",
    order: 90,
    required: true,
    inputKind: "text",
    valueType: "zip",
    validationGroup: "zip",
  }),
  createField({
    id: "owner_country",
    policyFieldKey: "ownerCountry",
    section: "owner",
    fieldName: "country",
    draftPath: "owners.0.country",
    order: 100,
    required: true,
    inputKind: "text",
    valueType: "text",
  }),
  createField({
    id: "owner_ownership_pct",
    policyFieldKey: "ownerOwnershipPct",
    section: "owner",
    fieldName: "ownershipPct",
    draftPath: "owners.0.ownershipPct",
    label: "Ownership percentage",
    order: 110,
    required: true,
    inputKind: "percent",
    valueType: "percent",
    normalization: "percentString",
    validationGroup: "ownershipPercentage",
  }),
  createField({
    id: "processing_monthly_volume",
    policyFieldKey: "estimatedMonthlyProcessingVolume",
    section: "processing",
    fieldName: "monthlyVolume",
    draftPath: "processing.monthlyVolume",
    label: "Average Monthly Card Volume",
    order: 10,
    required: true,
    inputKind: "number",
    valueType: "currency",
    normalization: "currencyString",
    validationGroup: "amount",
  }),
  createField({
    id: "processing_average_ticket",
    policyFieldKey: "averageTransactionAmount",
    section: "processing",
    fieldName: "averageTicket",
    draftPath: "processing.averageTicket",
    label: "Average Transaction Amount",
    order: 20,
    required: true,
    inputKind: "number",
    valueType: "currency",
    normalization: "currencyString",
    validationGroup: "amount",
  }),
  createField({
    id: "processing_card_present",
    policyFieldKey: "saleTypes",
    section: "processing",
    fieldName: "cardPresent",
    draftPath: "processing.cardPresent",
    label: "Card-present",
    order: 30,
    required: true,
    inputKind: "percent",
    valueType: "percent",
    normalization: "percentString",
    validationGroup: "paymentMix",
  }),
  createField({
    id: "processing_card_not_present",
    policyFieldKey: "saleTypes",
    section: "processing",
    fieldName: "cardNotPresent",
    draftPath: "processing.cardNotPresent",
    label: "E-commerce / online",
    order: 40,
    required: true,
    inputKind: "percent",
    valueType: "percent",
    normalization: "percentString",
    validationGroup: "paymentMix",
  }),
  createField({
    id: "processing_moto_keyed",
    policyFieldKey: "saleTypes",
    section: "processing",
    fieldName: "motoKeyed",
    draftPath: "processing.motoKeyed",
    label: "MOTO / keyed",
    order: 50,
    required: true,
    inputKind: "percent",
    valueType: "percent",
    normalization: "percentString",
    validationGroup: "paymentMix",
  }),
  createField({
    id: "processing_fulfillment_timing",
    policyFieldKey: "saleTypes",
    section: "processing",
    fieldName: "fulfillmentTiming",
    draftPath: "processing.fulfillmentTiming",
    label: "On average, Products / Services are delivered in:",
    order: 60,
    required: true,
    inputKind: "select",
    valueType: "select",
    options: toFieldOptions(STANDARD_FULFILLMENT_TIMING_OPTIONS),
    validationGroup: "selectOption",
  }),
] as const;

export function getStandardPublicFields(section: StandardPublicSection) {
  return STANDARD_PUBLIC_FIELDS.filter((field) => field.section === section).sort(
    (firstField, secondField) => firstField.order - secondField.order,
  );
}

export function getStandardRequiredPublicFormFieldNames(
  section: StandardPublicSection,
) {
  return getStandardPublicFields(section)
    .filter((field) => field.required)
    .map((field) => field.fieldName);
}

export function getStandardPublicFormFieldNamesByValidationGroup(
  section: StandardPublicSection,
  validationGroup: StandardValidationGroup,
) {
  return getStandardPublicFields(section)
    .filter((field) => field.validationGroup === validationGroup)
    .map((field) => field.fieldName);
}

export function getStandardFieldOptions(fieldId: string) {
  return (
    STANDARD_PUBLIC_FIELDS.find((field) => field.id === fieldId)?.options ?? []
  );
}

export function getStandardFieldLabel(fieldId: string) {
  return (
    STANDARD_PUBLIC_FIELDS.find((field) => field.id === fieldId)?.label ??
    fieldId
  );
}

export function getStandardPublicFieldByFieldName({
  section,
  fieldName,
}: {
  section: StandardPublicSection;
  fieldName: string;
}) {
  return (
    getStandardPublicFields(section).find(
      (field) => field.fieldName === fieldName,
    ) ?? null
  );
}

export function getStandardDraftPathValue(source: unknown, draftPath: string) {
  return draftPath.split(".").reduce<unknown>((currentValue, pathPart) => {
    if (Array.isArray(currentValue) && /^\d+$/.test(pathPart)) {
      return currentValue[Number(pathPart)];
    }

    if (
      typeof currentValue === "object" &&
      currentValue !== null &&
      pathPart in currentValue
    ) {
      return (currentValue as Record<string, unknown>)[pathPart];
    }

    return undefined;
  }, source);
}

export function getStandardDraftPathStringValue(
  source: unknown,
  draftPath: string,
) {
  const value = getStandardDraftPathValue(source, draftPath);

  return typeof value === "string" ? value.trim() : "";
}
