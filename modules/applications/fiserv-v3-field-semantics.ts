import type {
  FiservFieldNormalization,
  FiservFieldOption,
  FiservFieldSensitivity,
  FiservMerchantField,
  FiservValueType,
} from "./fiserv-v2-field-contract";
import type {
  FiservBusinessDraft,
  FiservCardAcceptanceMethod,
  FiservSaleTransactionMethodDraft,
} from "./fiserv-draft";

export type FiservV3ValidationPhase =
  "partial_save" | "completion" | "signed_readiness";

export type FiservV3Requirement =
  "required" | "optional" | "legal_address_differs" | "currently_processing";

export type FiservV3StorageBoundary =
  "normal_packet_data" | "owner_identity" | "bank";

type ConsumerUse =
  | {
      kind: "applicable";
      via:
        | "normal"
        | "safe_summary"
        | "protected_boundary"
        | "specialized_adapter";
    }
  | { kind: "excluded"; reason: string };

/** Resolved v3 meaning. Runtime paths identify values, never grant storage access. */
export type FiservV3FieldDefinition = FiservMerchantField & {
  contractVersion: 3;
  package: "full_standard";
  valueType: FiservValueType;
  normalization: FiservFieldNormalization;
  sensitivity: FiservFieldSensitivity;
  unit: "currency" | "percent" | null;
  requirement: FiservV3Requirement;
  partialSave: "allow_blank" | "require_when_applicable" | "protected_writer";
  storageBoundary: FiservV3StorageBoundary;
  valueSemanticsOwner: "field_contract" | "owner_identity" | "bank";
  safeOutput:
    | "safe_value"
    | "presence_only_summary"
    | "last_four_summary"
    | "bank_summary";
  consumers: Record<
    "merchant" | "internal" | "review" | "pdf" | "signing",
    ConsumerUse
  >;
};

const OWNER_IDENTITY_IDS = new Set(["owner_date_of_birth", "owner_ssn"]);
const BANK_IDS = new Set([
  "bank_name",
  "bank_account_type",
  "bank_routing_number",
  "bank_account_number",
]);
const LEGAL_ADDRESS_IDS = new Set([
  "legal_address",
  "legal_city",
  "legal_state",
  "legal_zip",
]);
const RAW_PROTECTED_IDS = new Set([
  "owner_date_of_birth",
  "owner_ssn",
  "bank_routing_number",
  "bank_account_number",
]);

function semanticError(fieldId: string, reason: string): never {
  throw new Error(`Full Standard v3 field ${fieldId}: ${reason}`);
}

/** Bounded definition checks, not a consumer scanner or a persistence API. */
export function assertFiservV3FieldDefinition(field: FiservV3FieldDefinition) {
  const expectedBoundary = OWNER_IDENTITY_IDS.has(field.id)
    ? "owner_identity"
    : BANK_IDS.has(field.id)
      ? "bank"
      : "normal_packet_data";
  if (
    field.storageBoundary !== expectedBoundary ||
    (field.sensitivity === "protected" &&
      field.storageBoundary === "normal_packet_data") ||
    (RAW_PROTECTED_IDS.has(field.id) && field.sensitivity !== "protected")
  ) {
    semanticError(field.id, "incompatible protected storage boundary");
  }
  if (
    field.valueSemanticsOwner !==
    (expectedBoundary === "normal_packet_data"
      ? "field_contract"
      : expectedBoundary)
  ) {
    semanticError(field.id, "incompatible validation owner");
  }
  const expectedUnit =
    field.valueType === "currency" || field.valueType === "percent"
      ? field.valueType
      : null;
  if (field.unit !== expectedUnit)
    semanticError(field.id, "unit contradicts value type");
  const normalizationByType: Partial<
    Record<FiservValueType, FiservFieldNormalization>
  > = {
    currency: "currencyString",
    percent: "percentString",
    state: "stateCode",
    ein: "digitsOnly",
    routingNumber: "digitsOnly",
    bankAccountNumber: "digitsOnly",
    date: "dateString",
  };
  const expectedNormalization = normalizationByType[field.valueType];
  if (expectedNormalization && field.normalization !== expectedNormalization) {
    semanticError(field.id, "normalization contradicts value type");
  }
  if (
    (field.valueType === "select" || field.valueType === "state") &&
    !field.options?.length
  ) {
    semanticError(field.id, "selection requires explicit options");
  }
  if (
    field.options &&
    new Set(field.options.map((option) => option.value)).size !==
      field.options.length
  ) {
    semanticError(field.id, "duplicate option value");
  }
  if (
    field.storageBoundary !== "normal_packet_data" &&
    (field.safeOutput === "safe_value" ||
      field.partialSave !== "protected_writer")
  ) {
    semanticError(
      field.id,
      "protected boundary requires safe summary and specialized writer",
    );
  }
  return field;
}

/**
 * Reuse the existing catalogue for shared meaning and historical compatibility.
 * Resolve v3 differences once here, rather than in getters or consumers. The
 * old 21-field foundation remains a historical compatibility/projection seam.
 */
export function defineFiservV3Fields(
  catalogue: readonly FiservMerchantField[],
  companyStructureOptions: readonly FiservFieldOption[],
): readonly FiservV3FieldDefinition[] {
  const ids = new Set<string>();
  return catalogue
    .filter(
      (field) =>
        !field.collectionContractVersions ||
        field.collectionContractVersions.includes(3),
    )
    .map((field) => {
      if (ids.has(field.id))
        semanticError(field.id, "duplicate field identity");
      ids.add(field.id);
      const storageBoundary = OWNER_IDENTITY_IDS.has(field.id)
        ? "owner_identity"
        : BANK_IDS.has(field.id)
          ? "bank"
          : "normal_packet_data";
      const normal = storageBoundary === "normal_packet_data";
      const valueType = field.valueType ?? "text";
      const requirement: FiservV3Requirement =
        LEGAL_ADDRESS_IDS.has(field.id) || field.id === "billing_address_source"
          ? "legal_address_differs"
          : field.id === "current_processor"
            ? "currently_processing"
            : field.required
              ? "required"
              : "optional";
      return assertFiservV3FieldDefinition({
        ...field,
        options:
          field.id === "company_structure"
            ? companyStructureOptions
            : field.options,
        contractVersion: 3,
        package: "full_standard",
        valueType,
        normalization: field.normalization ?? "trim",
        sensitivity: field.sensitivity ?? "non_sensitive",
        unit:
          valueType === "currency" || valueType === "percent"
            ? valueType
            : null,
        requirement,
        partialSave: !normal
          ? "protected_writer"
          : field.id === "current_processor"
            ? "require_when_applicable"
            : "allow_blank",
        storageBoundary,
        valueSemanticsOwner: normal ? "field_contract" : storageBoundary,
        safeOutput: normal
          ? "safe_value"
          : storageBoundary === "bank"
            ? "bank_summary"
            : field.id === "owner_date_of_birth"
              ? "presence_only_summary"
              : "last_four_summary",
        consumers: {
          merchant: {
            kind: "applicable",
            via: normal ? "normal" : "protected_boundary",
          },
          internal: {
            kind: "applicable",
            via: normal ? "normal" : "safe_summary",
          },
          review: {
            kind: "applicable",
            via: normal ? "specialized_adapter" : "safe_summary",
          },
          pdf:
            field.id === "has_additional_owners_25_pct"
              ? {
                  kind: "excluded",
                  reason:
                    "Additional-owner placement is deferred; no guarantor output.",
                }
              : { kind: "applicable", via: "specialized_adapter" },
          // Includes derived inputs and invalidation, not just direct PDF targets.
          signing: { kind: "applicable", via: "specialized_adapter" },
        },
      });
    });
}

export function isFiservV3FieldRequired(
  field: FiservV3FieldDefinition,
  values: Record<string, string>,
  phase: FiservV3ValidationPhase = "completion",
) {
  // A supplied malformed value must still fail, even if normalization erases
  // its characters (for example an alphabetic Tax ID). Only actual blanks are
  // omitted by the existing internal partial-edit contract.
  if (
    phase === "partial_save" &&
    field.partialSave === "allow_blank" &&
    !values[field.publicFormFieldName ?? ""]?.trim()
  )
    return false;
  switch (field.requirement) {
    case "optional":
      return false;
    case "required":
      return true;
    case "legal_address_differs":
      return values.legalAddressSameAsBusiness !== "true";
    case "currently_processing":
      return values.currentlyProcessesCreditCards === "true";
  }
}

export function assertFiservV3NormalStorage(field: FiservV3FieldDefinition) {
  assertFiservV3FieldDefinition(field);
  if (field.storageBoundary !== "normal_packet_data") {
    semanticError(
      field.id,
      "use the specialized protected writer, not normal packet data",
    );
  }
}

/** Existing finite dependent-value rules; shared by current and compatible adapters. */
export function normalizeFiservCurrentProcessor(
  currentlyProcessesCreditCards: boolean | null,
  value: string,
) {
  return currentlyProcessesCreditCards === true ? value.trim() : "";
}

export function normalizeFiservBusinessLegalAddress(
  business: FiservBusinessDraft,
): FiservBusinessDraft {
  return business.legalAddressSameAsBusiness
    ? {
        ...business,
        legalAddress: { ...business.businessAddress },
        billingAddressSource: undefined,
      }
    : business;
}

export function deriveFiservSaleTransactionMethod(
  method: FiservCardAcceptanceMethod,
): FiservSaleTransactionMethodDraft {
  switch (method) {
    case "in_person_only":
      return {
        cardPresentSwipedInPerson: "100",
        keyed: "0",
        mailTelephoneOrder: "0",
        internetEcommerce: "0",
      };
    case "phone_or_manually_keyed_only":
      return {
        cardPresentSwipedInPerson: "0",
        keyed: "100",
        mailTelephoneOrder: "0",
        internetEcommerce: "0",
      };
    case "online_ecommerce_only":
      return {
        cardPresentSwipedInPerson: "0",
        keyed: "0",
        mailTelephoneOrder: "0",
        internetEcommerce: "100",
      };
    case "in_person_and_phone_or_manually_keyed":
      return {
        cardPresentSwipedInPerson: "50",
        keyed: "50",
        mailTelephoneOrder: "0",
        internetEcommerce: "0",
      };
  }
}
