import {
  getStandardDraftPathStringValue,
  getStandardPublicFieldByFieldName,
  getStandardPublicFields,
  type StandardFieldNormalization,
  type StandardPublicSection,
  type StandardValueType,
} from "@/modules/applications/standard-pre-application-field-contract";

export type StandardFieldErrorMap = Record<string, string>;

const REQUIRED_FIELD_MESSAGE = "This field is required.";
const PAYMENT_MIX_TOTAL_MESSAGE = "Payment mix must total 100%.";

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

export function formatStandardDateInput(value: string) {
  const digits = getDigitsOnly(value).slice(0, 8);

  if (digits.length <= 2) {
    return digits;
  }

  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }

  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidCurrency(value: string) {
  const normalizedValue = value.replace(/[$,\s]/g, "");

  return /^\d+(\.\d{1,2})?$/.test(normalizedValue);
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

function getValueTypeMessage(valueType?: StandardValueType) {
  if (valueType === "email") {
    return "Please enter a valid email address.";
  }

  if (valueType === "phone") {
    return "Enter a phone number with at least 10 digits.";
  }

  if (valueType === "ein") {
    return "Enter a 9-digit EIN.";
  }

  if (valueType === "zip") {
    return "Enter a valid ZIP code.";
  }

  if (valueType === "currency") {
    return "Enter a numeric amount.";
  }

  if (valueType === "percent") {
    return "Enter a percentage from 0 to 100.";
  }

  if (valueType === "date") {
    return "Enter a valid date in MM/DD/YYYY format.";
  }

  if (valueType === "url") {
    return "Enter a valid website URL.";
  }

  return "Choose an option from the list.";
}

export function normalizeStandardFieldValue({
  value,
  normalization,
}: {
  value: string;
  normalization?: StandardFieldNormalization;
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

  if (normalization === "dateString") {
    return normalizeDateValue(value) || value.trim();
  }

  return value.trim();
}

export function validateStandardPublicField({
  section,
  fieldName,
  value,
}: {
  section: StandardPublicSection;
  fieldName: string;
  value: string;
}) {
  const field = getStandardPublicFieldByFieldName({ section, fieldName });

  if (!field) {
    return null;
  }

  const normalizedValue = normalizeStandardFieldValue({
    value,
    normalization: field.normalization,
  });

  if (field.required && !normalizedValue) {
    return field.validationRules?.requiredMessage ?? REQUIRED_FIELD_MESSAGE;
  }

  if (!normalizedValue) {
    return null;
  }

  const allowedValues =
    field.validationRules?.allowedValues ??
    field.options?.map((option) => option.value);

  if (allowedValues?.length && !allowedValues.includes(normalizedValue)) {
    if (field.valueType === "state") {
      return "Choose a state.";
    }

    return "Choose an option from the list.";
  }

  if (field.valueType === "email" && !isValidEmail(normalizedValue)) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "phone" && getDigitsOnly(normalizedValue).length < 10) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "ein" && getDigitsOnly(normalizedValue).length !== 9) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "zip" && !/^\d{5}(-\d{4})?$/.test(normalizedValue)) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "currency" && !isValidCurrency(normalizedValue)) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "percent") {
    const allowDecimal = field.validationGroup === "ownershipPercentage";

    if (!isValidPercent(normalizedValue, allowDecimal)) {
      return (
        field.validationRules?.message ??
        (allowDecimal
          ? "Enter an ownership percentage from 0 to 100."
          : getValueTypeMessage(field.valueType))
      );
    }
  }

  if (field.valueType === "date" && !normalizeDateValue(normalizedValue)) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  if (field.valueType === "url" && !isValidUrl(normalizedValue)) {
    return field.validationRules?.message ?? getValueTypeMessage(field.valueType);
  }

  return null;
}

export function validateStandardPublicSection({
  section,
  values,
}: {
  section: StandardPublicSection;
  values: Record<string, string>;
}) {
  const fieldErrors: StandardFieldErrorMap = {};

  for (const field of getStandardPublicFields(section)) {
    if (
      section === "processing" &&
      field.validationGroup === "paymentMix" &&
      !values[field.fieldName]?.trim()
    ) {
      continue;
    }

    const error = validateStandardPublicField({
      section,
      fieldName: field.fieldName,
      value: values[field.fieldName] ?? "",
    });

    if (error) {
      fieldErrors[field.fieldName] = error;
    }
  }

  if (section === "processing") {
    const paymentMixFields = getStandardPublicFields("processing")
      .filter((field) => field.validationGroup === "paymentMix")
      .map((field) => field.fieldName);
    const paymentMixValues = paymentMixFields.map(
      (fieldName) => values[fieldName] ?? "",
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
  }

  return { fieldErrors };
}

export function validateStandardPublicDraftSection({
  section,
  source,
}: {
  section: StandardPublicSection;
  source: unknown;
}) {
  const values = getStandardPublicFields(section).reduce<Record<string, string>>(
    (currentValues, field) => ({
      ...currentValues,
      [field.fieldName]: getStandardDraftPathStringValue(source, field.draftPath),
    }),
    {},
  );

  return validateStandardPublicSection({ section, values });
}
