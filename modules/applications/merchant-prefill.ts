import "server-only";
import { FISERV_V3_FIELD_DEFINITIONS } from "./fiserv-v2-field-contract";
import { normalizeFiservFieldValue, validateFiservPublicField } from "./fiserv-v2-field-validation";
import { updateApplicationCurrentAnswerRows } from "./fiserv-current-answers";
import { normalizeOwnerIdentityFieldValue } from "@/modules/online-forms/owner-identity-records";

const BANK_FIELDS = ["bank_name", "bank_account_type", "bank_routing_number", "bank_account_number"] as const;
export class MerchantPrefillValidationError extends Error {
  constructor(readonly fields: Array<{ path: string; code: "invalid_value" | "unknown_field" | "required" }>) {
    super("Merchant prefill is invalid.");
  }
}

/** Canonical merchant input only. Never apply pricing's empty-to-zero semantics. */
export function prepareMerchantPrefill(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new MerchantPrefillValidationError([{ path: "merchantData", code: "invalid_value" }]);
  }
  const source = input as Record<string, unknown>;
  const errors: MerchantPrefillValidationError["fields"] = [];
  const values: Record<string, string> = {};
  const presentBank = BANK_FIELDS.some(key => Object.hasOwn(source, key));
  for (const key of Object.keys(source)) {
    if (!FISERV_V3_FIELD_DEFINITIONS.some(field => field.id === key)) {
      errors.push({ path: key, code: "unknown_field" });
    }
  }
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    const raw = source[field.id];
    if (raw == null || (typeof raw === "string" && !raw.trim())) {
      if (field.id === "business_legal_name" || (presentBank && field.storageBoundary === "bank")) {
        errors.push({ path: field.id, code: "required" });
      }
      continue;
    }
    if (field.valueType === "boolean" ? typeof raw !== "boolean" : typeof raw !== "string") {
      errors.push({ path: field.id, code: "invalid_value" }); continue;
    }
    const text = String(raw).trim();
    // Validate the wire representation before lossy legacy normalization.
    if (((field.valueType === "currency" || field.valueType === "percent") && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) ||
        (field.normalization === "digitsOnly" && !/^[\d\s()+.-]+$/.test(text)) ||
        (field.valueType === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(text))) {
      errors.push({ path: field.id, code: "invalid_value" }); continue;
    }
    if (field.storageBoundary === "owner_identity") {
      try {
        values[field.id] = normalizeOwnerIdentityFieldValue(field.id === "owner_ssn" ? "ssn" : "date_of_birth", text);
      } catch { errors.push({ path: field.id, code: "invalid_value" }); }
    } else {
      values[field.id] = normalizeFiservFieldValue({ value: text, normalization: field.normalization });
      if (!values[field.id]) errors.push({ path: field.id, code: "invalid_value" });
    }
  }
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    if (field.storageBoundary === "owner_identity" || values[field.id] === undefined) continue;
    const sectionValues = Object.fromEntries(FISERV_V3_FIELD_DEFINITIONS
      .filter(other => other.publicSection === field.publicSection)
      .map(other => [other.publicFormFieldName!, values[other.id] ?? ""]));
    if (validateFiservPublicField({ section: field.publicSection, fieldName: field.publicFormFieldName!,
      value: values[field.id], values: sectionValues, contractVersion: 3, phase: "partial_save", includeLegalAddress: true })) {
      errors.push({ path: field.id, code: "invalid_value" });
    }
  }
  if (values.currently_processing_credit_cards === "true" && !values.current_processor) {
    errors.push({ path: "current_processor", code: "required" });
  }
  if (errors.length) throw new MerchantPrefillValidationError(errors);
  return {
    // Transient canonical input for the API's protected receipt comparison.
    // Contains secrets: never persist this object as ordinary JSON or telemetry.
    normalizedValues: values,
    ordinaryDraft(current: Record<string, unknown>) {
      let draft = current;
      for (const section of ["business", "owner", "processing"]) {
        draft = updateApplicationCurrentAnswerRows(draft, section, FISERV_V3_FIELD_DEFINITIONS
          .filter(field => field.internalSection === section && field.storageBoundary === "normal_packet_data" && values[field.id] !== undefined)
          .map(field => ({ fieldKey: field.fieldKey, value: values[field.id] })));
      }
      return draft;
    },
    ownerIdentity: ([ ["owner_date_of_birth", "date_of_birth"], ["owner_ssn", "ssn"] ] as const)
      .flatMap(([id, fieldKey]) => values[id] === undefined ? [] : [{ fieldKey, value: values[id] }]),
    bank: presentBank ? { bankName: values.bank_name, accountType: values.bank_account_type as "checking" | "savings",
      routingNumber: values.bank_routing_number, accountNumber: values.bank_account_number,
      accountHolderName: values.business_legal_name } : null,
  };
}
