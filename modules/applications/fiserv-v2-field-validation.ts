import {
  getFiservDraftPathValue,
  getFiservDraftPathStringValue,
  getFiservPublicFields,
  getFiservFieldById,
  getFiservV3FieldDefinition,
  type FiservFieldNormalization,
  type FiservMerchantField,
  type FiservMerchantSection,
  type FiservValueType,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  assertFiservV3NormalStorage,
  isFiservV3FieldRequired,
  type FiservV3ValidationPhase,
} from "./fiserv-v3-field-semantics";

export type FiservFieldErrorMap = Record<string, string>;

/** Machine-readable coaching owned beside canonical validation, not a consumer
 * field catalogue. Options and per-field constraints come from the v3 resolver. */
export function getFiservV3ValueContract(fieldId: string) {
  const field = getFiservV3FieldDefinition(fieldId);
  assertFiservV3NormalStorage(field);
  const formats: Partial<Record<FiservValueType, string>> = {
    boolean: 'String "true" or "false"; false is a value, not missing.',
    currency: "USD amount, not cents; nonnegative decimal string, at most two decimal places. No dollar sign or grouping separators.",
    date: "A real complete calendar date, YYYY-MM-DD. Never invent a missing month or day.",
    email: "Email address with local part, @, and a domain containing a dot; no whitespace.",
    phone: "Phone number containing at least 10 digits.",
    percent: field.validationGroup === "ownershipPercentage" ? "Percentage from 0 to 100 (not a fraction), at most two decimal places; no percent sign." : "Integer percentage from 0 to 100; no percent sign.",
    select: "Use an exact allowed option value, not its display label.",
    state: "Use an allowed uppercase two-letter state code.",
    url: "HTTP(S) website with a valid dotted hostname; no credentials or whitespace.",
    zip: "Five digits, optionally followed by a hyphen and four digits.",
    text: "Trimmed text.",
  };
  return {
    fieldId: field.id, label: field.label, ...(field.helperText ? { helperText: field.helperText } : {}),
    valueType: field.valueType, unit: field.unit, normalization: field.normalization,
    format: formats[field.valueType], options: field.options?.map(({ value, label }) => ({ value, label })),
    allowedValues: field.validationRules?.allowedValues ?? field.options?.map(({ value }) => value),
    constraints: field.validationRules,
  };
}

const REQUIRED_FIELD_MESSAGE = "This field is required.";
const PAYMENT_MIX_TOTAL_MESSAGE = "Payment mix must total 100%.";

type PublicFieldEntry = {
  field: FiservMerchantField;
  draftPath: string;
  fieldName: string;
  label: string;
  required: boolean;
  valueType?: FiservValueType;
  normalization?: FiservFieldNormalization;
};

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidCurrency(value: string) {
  const normalizedValue = value.replace(/[$,\s]/g, "");

  return /^\d+(\.\d{1,2})?$/.test(normalizedValue);
}

function isValidUrl(value: string) {
  const trimmedValue = value.trim();

  if (
    /\s/.test(trimmedValue) ||
    trimmedValue.includes("@") ||
    /^[./-]/.test(trimmedValue) ||
    trimmedValue.endsWith(".")
  ) {
    return false;
  }

  const urlCandidate = /^https?:\/\//i.test(trimmedValue)
    ? trimmedValue
    : `https://${trimmedValue}`;

  try {
    const url = new URL(urlCandidate);
    const hostname = url.hostname;

    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      hostname.includes(".") &&
      /^[a-z0-9.-]+$/i.test(hostname) &&
      hostname
        .split(".")
        .every((part) => part && !part.startsWith("-") && !part.endsWith("-"))
    );
  } catch {
    return false;
  }
}

function isValidPercent(value: string, allowDecimal: boolean) {
  const percentPattern = allowDecimal
    ? /^\d{1,3}(\.\d{1,2})?$/
    : /^\d{1,3}$/;

  if (!percentPattern.test(value)) {
    return false;
  }

  const numericValue = Number(value);

  return numericValue >= 0 && numericValue <= 100;
}

function getPaymentMixPercentValue(value: string) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return 0;
  }

  return Number(trimmedValue);
}

function normalizeDateValue(value: string) {
  const trimmedValue = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmedValue);
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmedValue);

  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const parsedDate = new Date(`${year}-${month}-${day}T00:00:00`);

    if (
      parsedDate.getFullYear() === Number(year) &&
      parsedDate.getMonth() + 1 === Number(month) &&
      parsedDate.getDate() === Number(day)
    ) {
      return `${year}-${month}-${day}`;
    }
  }

  if (slashMatch) {
    const [, month, day, year] = slashMatch;
    const paddedMonth = month.padStart(2, "0");
    const paddedDay = day.padStart(2, "0");
    const parsedDate = new Date(`${year}-${paddedMonth}-${paddedDay}T00:00:00`);

    if (
      parsedDate.getFullYear() === Number(year) &&
      parsedDate.getMonth() + 1 === Number(month) &&
      parsedDate.getDate() === Number(day)
    ) {
      return `${year}-${paddedMonth}-${paddedDay}`;
    }
  }

  return "";
}

function isValidAbaRoutingNumber(routingNumber: string) {
  if (!/^\d{9}$/.test(routingNumber)) {
    return false;
  }

  const digits = routingNumber.split("").map((digit) => Number(digit));
  const checksum =
    3 * (digits[0] + digits[3] + digits[6]) +
    7 * (digits[1] + digits[4] + digits[7]) +
    (digits[2] + digits[5] + digits[8]);

  return checksum % 10 === 0;
}

function getPublicFieldEntries(
  section: FiservMerchantSection,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return getFiservPublicFields(
    section,
    contractVersion,
  ).flatMap<PublicFieldEntry>((field) => {
    if (field.compositeChildren) {
      return field.compositeChildren.map((child) => ({
        field,
        draftPath: child.draftPath,
        fieldName: child.publicFormFieldName,
        label: child.label,
        required: child.required,
        valueType: child.valueType ?? field.valueType,
        normalization: child.normalization ?? field.normalization,
      }));
    }

    return field.publicFormFieldName
      ? [
          {
            field,
            draftPath: field.draftPath,
            fieldName: field.publicFormFieldName,
            label: field.label,
            required: field.required,
            valueType: field.valueType,
            normalization: field.normalization,
          },
        ]
      : [];
  });
}

function getPublicFieldEntry(
  section: FiservMerchantSection,
  fieldName: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  return (
    getPublicFieldEntries(section, contractVersion).find(
      (entry) => entry.fieldName === fieldName,
    ) ?? null
  );
}

function shouldValidateLegalAddress(
  entry: PublicFieldEntry,
  includeLegalAddress: boolean,
) {
  return includeLegalAddress || entry.field.validationGroup !== "legalAddress";
}

function shouldIncludeLegalAddressForValues({
  section,
  values,
  includeLegalAddress,
}: {
  section: FiservMerchantSection;
  values: Record<string, string>;
  includeLegalAddress?: boolean;
}) {
  if (includeLegalAddress !== undefined || section !== "business") {
    return includeLegalAddress ?? true;
  }

  return values.legalAddressSameAsBusiness !== "true";
}

export function normalizeFiservFieldValue({
  value,
  normalization,
}: {
  value: string;
  normalization?: FiservFieldNormalization;
}) {
  if (normalization === "digitsOnly") {
    return getDigitsOnly(value);
  }

  if (normalization === "currencyString") {
    return value.replace(/[$,\s]/g, "");
  }

  if (normalization === "percentString") {
    return value.replace(/[^\d.]/g, "");
  }

  if (normalization === "stateCode") {
    return value.trim().toUpperCase();
  }

  if (normalization === "dateString") {
    return normalizeDateValue(value) || value.trim();
  }

  return value.trim();
}

export function applyFiservFieldDefaults(
  section: FiservMerchantSection,
  values: Record<string, string>,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
) {
  const nextValues = { ...values };

  for (const entry of getPublicFieldEntries(section, contractVersion)) {
    if (!entry.field.defaultValue) {
      continue;
    }

    if (!nextValues[entry.fieldName]?.trim()) {
      nextValues[entry.fieldName] = entry.field.defaultValue;
    }
  }

  return nextValues;
}

/** Normal-field adapter only. Protected collection keeps its existing writer. */
export function normalizeFiservNormalFieldValue({
  fieldId,
  value,
  contractVersion,
}: {
  fieldId: string;
  value: string;
  contractVersion: FiservApplicationFieldContractVersion;
}) {
  const field =
    contractVersion === 3
      ? getFiservV3FieldDefinition(fieldId)
      : getFiservFieldById(fieldId, contractVersion);
  if (!field) throw new Error(`Unknown Fiserv field: ${fieldId}`);
  if (contractVersion === 3) {
    assertFiservV3NormalStorage(getFiservV3FieldDefinition(fieldId));
  }
  if (field.sensitivity === "protected" || field.publicSection === "bank") {
    throw new Error(
      `Fiserv field ${fieldId} requires its specialized protected writer.`,
    );
  }
  return normalizeFiservFieldValue({ value, normalization: field.normalization });
}

export function validateFiservPublicField({
  section,
  fieldName,
  value,
  values = {},
  includeLegalAddress = true,
  contractVersion = "legacy",
  phase = "completion",
}: {
  section: FiservMerchantSection;
  fieldName: string;
  value: string;
  values?: Record<string, string>;
  includeLegalAddress?: boolean;
  contractVersion?: FiservApplicationFieldContractVersion;
  phase?: FiservV3ValidationPhase;
}) {
  const entry = getPublicFieldEntry(section, fieldName, contractVersion);

  if (!entry || !shouldValidateLegalAddress(entry, includeLegalAddress)) {
    return null;
  }

  const normalizedValue = normalizeFiservFieldValue({
    value,
    normalization: entry.normalization,
  });

  const required =
    contractVersion === 3
      ? isFiservV3FieldRequired(
          getFiservV3FieldDefinition(entry.field.id),
          { ...values, [fieldName]: value },
          phase,
        )
      : entry.required;
  if (required && !normalizedValue) {
    if (contractVersion === 3 && fieldName === "billingAddressSource") {
      return "Choose a billing address.";
    }
    return entry.field.validationRules?.requiredMessage ?? REQUIRED_FIELD_MESSAGE;
  }

  if (!normalizedValue) {
    return null;
  }

  if (
    entry.valueType === "boolean" &&
    normalizedValue !== "true" &&
    normalizedValue !== "false"
  ) {
    return "Choose Yes or No.";
  }

  const allowedValues =
    entry.field.validationRules?.allowedValues ??
    entry.field.options?.map((option) => option.value);

  if (allowedValues?.length && !allowedValues.includes(normalizedValue)) {
    if (entry.valueType === "state") {
      return "Choose a state.";
    }

    if (fieldName === "accountType") {
      return "Choose checking or savings.";
    }

    return entry.field.validationRules?.message ?? "Choose an option from the list.";
  }

  if (entry.valueType === "email" && !isValidEmail(normalizedValue)) {
    return "Please enter a valid email address.";
  }

  if (entry.valueType === "phone" && getDigitsOnly(normalizedValue).length < 10) {
    return entry.field.validationRules?.message ?? "Enter a phone number with at least 10 digits.";
  }

  if (entry.valueType === "ein" && getDigitsOnly(normalizedValue).length !== 9) {
    return entry.field.validationRules?.message ?? "Enter a 9-digit Tax ID.";
  }

  if (entry.valueType === "zip" && !/^\d{5}(-\d{4})?$/.test(normalizedValue)) {
    return entry.field.validationRules?.message ?? "Enter a valid ZIP code.";
  }

  if (entry.valueType === "currency" && !isValidCurrency(normalizedValue)) {
    return entry.field.validationRules?.message ?? "Enter a numeric amount.";
  }

  if (entry.valueType === "percent") {
    const allowDecimal = entry.field.validationGroup === "ownershipPercentage";

    if (!isValidPercent(normalizedValue, allowDecimal)) {
      return (
        entry.field.validationRules?.message ??
        (allowDecimal
          ? "Enter an ownership percentage from 0 to 100."
          : "Enter a percentage from 0 to 100.")
      );
    }
  }

  if (entry.valueType === "date" && !normalizeDateValue(normalizedValue)) {
    return entry.field.validationRules?.message ?? "Enter a valid date.";
  }

  if (entry.valueType === "url" && !isValidUrl(normalizedValue)) {
    return entry.field.validationRules?.message ?? "Enter a valid website URL.";
  }

  if (
    entry.valueType === "routingNumber" &&
    !isValidAbaRoutingNumber(getDigitsOnly(normalizedValue))
  ) {
    return "Enter a valid 9-digit routing number.";
  }

  if (
    entry.valueType === "bankAccountNumber" &&
    !/^\d{4,17}$/.test(getDigitsOnly(normalizedValue))
  ) {
    return "Enter a 4-17 digit account number.";
  }

  if (
    section === "bank" &&
    fieldName === "confirmAccountNumber" &&
    getDigitsOnly(values.accountNumber ?? "") !== getDigitsOnly(normalizedValue)
  ) {
    return "Account numbers do not match.";
  }

  return null;
}

export function validateFiservPublicSection({
  section,
  values,
  includeLegalAddress,
  contractVersion = "legacy",
  phase = "completion",
}: {
  section: FiservMerchantSection;
  values: Record<string, string>;
  includeLegalAddress?: boolean;
  contractVersion?: FiservApplicationFieldContractVersion;
  phase?: FiservV3ValidationPhase;
}) {
  const valuesWithDefaults = applyFiservFieldDefaults(
    section,
    values,
    contractVersion,
  );
  const shouldIncludeLegalAddress = shouldIncludeLegalAddressForValues({
    section,
    values: valuesWithDefaults,
    includeLegalAddress,
  });
  const fieldErrors: FiservFieldErrorMap = {};

  for (const entry of getPublicFieldEntries(section, contractVersion)) {
    if (
      section === "processing" &&
      entry.field.validationGroup === "paymentMix" &&
      !valuesWithDefaults[entry.fieldName]?.trim()
    ) {
      continue;
    }

    const error = validateFiservPublicField({
      section,
      fieldName: entry.fieldName,
      value: valuesWithDefaults[entry.fieldName] ?? "",
      values: valuesWithDefaults,
      includeLegalAddress: shouldIncludeLegalAddress,
      contractVersion,
      phase,
    });

    if (error) {
      fieldErrors[entry.fieldName] = error;
    }
  }

  if (section === "processing") {
    const paymentMixFields = getPublicFieldEntries(
      "processing",
      contractVersion,
    )
      .filter((entry) => entry.field.validationGroup === "paymentMix")
      .map((entry) => entry.fieldName);
    const paymentMixValues = paymentMixFields.map(
      (fieldName) => valuesWithDefaults[fieldName] ?? "",
    );
    const hasOnlyBlankOrValidPercentages = paymentMixValues.every((value) => {
      const trimmedValue = value.trim();

      return !trimmedValue || isValidPercent(trimmedValue, false);
    });

    if (hasOnlyBlankOrValidPercentages) {
      const paymentMixTotal = paymentMixValues.reduce(
        (currentTotal, value) => currentTotal + getPaymentMixPercentValue(value),
        0,
      );

      if (paymentMixTotal !== 100) {
        for (const fieldName of paymentMixFields) {
          fieldErrors[fieldName] = PAYMENT_MIX_TOTAL_MESSAGE;
        }
      }
    }

    if (
      contractVersion !== 3 &&
      usesModernFiservProcessingContract(contractVersion) &&
      valuesWithDefaults.currentlyProcessesCreditCards === "true" &&
      !valuesWithDefaults.currentProcessor?.trim()
    ) {
      fieldErrors.currentProcessor = REQUIRED_FIELD_MESSAGE;
    }
  }

  return {
    values: valuesWithDefaults,
    fieldErrors,
  };
}

export function validateFiservPublicDraftSection({
  section,
  source,
  includeLegalAddress,
}: {
  section: FiservMerchantSection;
  source: unknown;
  includeLegalAddress?: boolean;
}) {
  const contractVersion = getFiservApplicationFieldContractVersion(source);
  const values = getPublicFieldEntries(section, contractVersion).reduce<
    Record<string, string>
  >(
    (currentValues, entry) => ({
      ...currentValues,
      [entry.fieldName]: getFiservDraftPathStringValue(source, entry.draftPath),
    }),
    {},
  );

  return validateFiservPublicSection({
    section,
    values,
    contractVersion,
    includeLegalAddress:
      includeLegalAddress ??
      (section === "business"
        ? getFiservDraftPathValue(
            source,
            "business.legalAddressSameAsBusiness",
          ) !== true
        : true),
  });
}
