export type HistoricalFiservPricingMode = "ic_plus" | "surcharge" | "flat_rate";
export type FiservPricingMode = HistoricalFiservPricingMode | "cash_discount";
export const FOUR_MODEL_PRICING_REVISION = "four_model_v1" as const;
export type FiservPricingRevision = typeof FOUR_MODEL_PRICING_REVISION | undefined;

/** Absence is the original contract, never an invitation to apply new defaults. */
export function getFiservPricingRevision(data: Record<string, unknown> | null | undefined): FiservPricingRevision {
  if (data?.pricingRevision === undefined) return undefined;
  if (data.pricingContract === "fiserv_v3" && data.pricingRevision === FOUR_MODEL_PRICING_REVISION) return FOUR_MODEL_PRICING_REVISION;
  throw new InvalidFiservPricingContractError("Unsupported Fiserv pricing revision.");
}
export type FiservPricingUnit = "currency" | "percent";
export const FISERV_V2_PRICING_CONTRACT = "fiserv_v2" as const;
export const FISERV_V3_PRICING_CONTRACT = "fiserv_v3" as const;
export const CURRENT_FISERV_PRICING_CONTRACT = FISERV_V3_PRICING_CONTRACT;
export const SUPPORTED_FISERV_PRICING_CONTRACTS = [
  FISERV_V2_PRICING_CONTRACT,
  FISERV_V3_PRICING_CONTRACT,
] as const;
export type FiservPricingContract =
  (typeof SUPPORTED_FISERV_PRICING_CONTRACTS)[number];

export type FiservPricingField = {
  key: string;
  label: string;
  displayLabel?: string;
  defaultValue: string | null;
  unit: FiservPricingUnit;
  required?: boolean;
};

/** Saving unfinished pricing and disclosing signable pricing are different gates. */
export function isFiservPricingFieldRequired(
  field: FiservPricingField,
  group: "core" | "advanced",
  phase: "partial_save" | "signed_disclosure",
) {
  return group === "core" && (phase === "signed_disclosure" || field.required === true);
}

export type FiservPricingPayload = {
  pricingMode: "custom";
  selectedPricingTemplateKey: null;
  pricingData: Record<string, string | null>;
  modifiedFromTemplate: false;
};

export type ValidatedFiservPricing = {
  pricingMode: "custom";
  selectedPricingTemplateKey: null;
  pricingData: Record<string, unknown>;
  modifiedFromTemplate: false;
};

export type FiservPricingDraft = {
  pricingContract: FiservPricingContract;
  pricingRevision?: FiservPricingRevision;
  pricing: FiservPricingMode;
  values: Record<string, string>;
};

export type FiservPublicPricingDisclosureRow = {
  key: string;
  label: string;
  value: string;
};

export type FiservPublicPricingDisclosure = {
  pricingRevision?: FiservPricingRevision;
  mode: FiservPricingMode;
  modeLabel: string;
  modelLabel: string;
  coreRows: FiservPublicPricingDisclosureRow[];
  advancedRows: FiservPublicPricingDisclosureRow[];
};

const DECIMAL_NUMBER_PATTERN = /^\d+(?:\.\d+)?$/;
const LEADING_DECIMAL_NUMBER_PATTERN = /^\.\d+$/;

export const FISERV_PRICING_MODES: {
  key: FiservPricingMode;
  label: string;
  meta: string;
}[] = [
  { key: "ic_plus", label: "IC Plus", meta: "Interchange + margin" },
  { key: "surcharge", label: "Surcharge", meta: "Pass fees to customer" },
  { key: "flat_rate", label: "Flat Rate", meta: "One blended rate" },
];

export const FISERV_CORE_PRICING_FIELDS: Record<
  HistoricalFiservPricingMode,
  FiservPricingField[]
> = {
  ic_plus: [
    { key: "authorization_fee", label: "Authorization Fee", defaultValue: "0.10", unit: "currency" },
    { key: "transaction_fee", label: "Transaction Fee", defaultValue: "0.10", unit: "currency" },
    { key: "visa_qualified", label: "Visa Qualified", displayLabel: "Visa Discount", defaultValue: "0.50", unit: "percent" },
    { key: "mastercard_qualified", label: "Mastercard Qualified", displayLabel: "Mastercard Discount", defaultValue: "0.50", unit: "percent" },
    { key: "discover_qualified", label: "Discover Qualified", displayLabel: "Discover Discount", defaultValue: "0.50", unit: "percent" },
    { key: "amex_qualified", label: "Amex Qualified", displayLabel: "Amex Discount", defaultValue: "0.50", unit: "percent" },
  ],
  surcharge: [
    { key: "credit_card_surcharge", label: "Credit Card Surcharge", defaultValue: "3", unit: "percent" },
    { key: "credit_card_discount_fee", label: "Credit Card Discount Fee", defaultValue: "3", unit: "percent" },
    {
      key: "visa_credit_card_discount_fee",
      label: "Visa Credit Card Discount Fee",
      displayLabel: "Visa Discount Fee",
      defaultValue: "3",
      unit: "percent",
    },
    {
      key: "mastercard_credit_card_discount_fee",
      label: "Mastercard Credit Card Discount Fee",
      displayLabel: "Mastercard Discount Fee",
      defaultValue: "3",
      unit: "percent",
    },
    {
      key: "discover_credit_card_discount_fee",
      label: "Discover Credit Card Discount Fee",
      displayLabel: "Discover Discount Fee",
      defaultValue: "3",
      unit: "percent",
    },
    { key: "debit_card_discount_fee", label: "Debit Card Discount Fee", defaultValue: "0", unit: "percent" },
    { key: "debit_card_transaction_fee", label: "Debit Card Transaction Fee", defaultValue: "0", unit: "percent" },
  ],
  flat_rate: [
    { key: "authorization_fee", label: "Authorization Fee", defaultValue: "0.10", unit: "currency" },
    { key: "transaction_fee", label: "Transaction Fee", defaultValue: "0.10", unit: "currency" },
    { key: "visa_qualified", label: "Visa Qualified", displayLabel: "Visa Discount", defaultValue: "2.75", unit: "percent" },
    { key: "mastercard_qualified", label: "Mastercard Qualified", displayLabel: "Mastercard Discount", defaultValue: "2.75", unit: "percent" },
    { key: "discover_qualified", label: "Discover Qualified", displayLabel: "Discover Discount", defaultValue: "2.75", unit: "percent" },
    { key: "amex_qualified", label: "Amex Qualified", displayLabel: "Amex Discount", defaultValue: "3.50", unit: "percent" },
  ],
};

export const FISERV_INTERNAL_PRICING_KEYS = ["discount_method", "pin_debit", "accept_ebt", "dns_number"] as const;

export function getFiservPricingModes(revision?: FiservPricingRevision) {
  if (!revision) return FISERV_PRICING_MODES;
  return [FISERV_PRICING_MODES[0], FISERV_PRICING_MODES[2], FISERV_PRICING_MODES[1],
    { key: "cash_discount" as const, label: "Cash Discount", meta: "Discount for cash" }];
}

export function getFiservDiscountMethodDefault(mode: FiservPricingMode) {
  return mode === "ic_plus" || mode === "flat_rate" ? "monthly" : "daily";
}

export function getFiservCorePricingFields(mode: FiservPricingMode, revision?: FiservPricingRevision): FiservPricingField[] {
  if (!revision) {
    if (mode === "cash_discount") throw new InvalidFiservPricingContractError();
    return FISERV_CORE_PRICING_FIELDS[mode];
  }
  if (mode === "ic_plus") return FISERV_CORE_PRICING_FIELDS.ic_plus;
  if (mode === "flat_rate") return FISERV_CORE_PRICING_FIELDS.flat_rate.map((field) => ({ ...field, displayLabel: field.label }));
  const rate = mode === "cash_discount" ? "4" : "3";
  return [
    { key: "credit_card_surcharge", label: "Credit Card Surcharge", defaultValue: rate, unit: "percent" },
    { key: "credit_card_discount_fee", label: "Credit Card Discount Fee", defaultValue: rate, unit: "percent" },
    { key: "credit_card_per_transaction_fee", label: "Credit Card Per Transaction Fee", defaultValue: "0.10", unit: "currency" },
    { key: "debit_card_discount_fee", label: "Debit Card Discount Fee", defaultValue: "1.50", unit: "percent" },
    { key: "debit_card_transaction_fee", label: "Debit Card Transaction Fee", defaultValue: "0.10", unit: "currency" },
  ];
}

export const FISERV_ADVANCED_PRICING_FIELDS: FiservPricingField[] = [
  { key: "batch_fee", label: "Batch Fee", defaultValue: "0.30", unit: "currency" },
  { key: "avs", label: "AVS", defaultValue: "0.05", unit: "currency" },
  { key: "voice_auth", label: "Voice Auth", defaultValue: "1.00", unit: "currency" },
  { key: "application_fee", label: "Application Fee", defaultValue: "0", unit: "currency" },
  { key: "statement_fee", label: "Statement Fee", defaultValue: "5.00", unit: "currency" },
  { key: "minimum_fee", label: "Minimum Fee", defaultValue: "25.00", unit: "currency" },
  { key: "pci_program_cost", label: "PCI Program Monthly", defaultValue: "7.00", unit: "currency" },
  { key: "etf", label: "ETF", defaultValue: "375.00", unit: "currency" },
  { key: "chargeback_fee", label: "Chargeback Fee", defaultValue: "25.00", unit: "currency" },
  { key: "retrieval", label: "Retrieval", defaultValue: "25.00", unit: "currency" },
  { key: "gateway_setup", label: "Gateway Setup", defaultValue: null, unit: "currency" },
  { key: "gateway_monthly", label: "Gateway Monthly", defaultValue: "10.00", unit: "currency" },
  { key: "gateway_transaction", label: "Gateway Transaction", defaultValue: "0.10", unit: "currency" },
  { key: "wireless_activation_fee", label: "Wireless Activation Fee", defaultValue: null, unit: "currency" },
  { key: "wireless_fee_monthly", label: "Wireless Fee Monthly", defaultValue: null, unit: "currency" },
];

export const FISERV_V3_ADVANCED_PRICING_FIELDS: FiservPricingField[] = [
  ...FISERV_ADVANCED_PRICING_FIELDS.flatMap((field) => {
    if (field.key === "retrieval") return [];
    if (field.key !== "chargeback_fee") return [field];
    return [
      {
        key: "chargeback_retrieval_fee",
        label: "Chargeback & Retrieval Fee",
        defaultValue: "25.00",
        unit: "currency" as const,
      },
    ];
  }),
];

export class InvalidFiservPricingContractError extends Error {
  constructor(message = "The Fiserv pricing contract is incompatible.") {
    super(message);
    this.name = "InvalidFiservPricingContractError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiservPricingMode(value: string): value is FiservPricingMode {
  return value === "cash_discount" || FISERV_PRICING_MODES.some((pricingMode) => pricingMode.key === value);
}

export function getFiservPricingContractVersion(
  pricingData: Record<string, unknown> | null | undefined,
): FiservPricingContract {
  const contract = pricingData?.pricingContract;

  if (contract === undefined) {
    return FISERV_V2_PRICING_CONTRACT;
  }
  if (
    SUPPORTED_FISERV_PRICING_CONTRACTS.some(
      (supportedContract) => supportedContract === contract,
    )
  ) {
    return contract as FiservPricingContract;
  }

  throw new InvalidFiservPricingContractError();
}

export function getFiservAdvancedPricingFields(
  pricingContract: FiservPricingContract,
) {
  return pricingContract === FISERV_V3_PRICING_CONTRACT
    ? FISERV_V3_ADVANCED_PRICING_FIELDS
    : FISERV_ADVANCED_PRICING_FIELDS;
}

export function getInitialFiservPricingValues(
  mode: FiservPricingMode,
  pricingContract: FiservPricingContract = FISERV_V2_PRICING_CONTRACT,
  pricingRevision?: FiservPricingRevision,
) {
  return [...getFiservCorePricingFields(mode, pricingRevision), ...getFiservAdvancedPricingFields(pricingContract)].reduce<
    Record<string, string>
  >((values, field) => {
    values[field.key] = field.defaultValue ?? "";

    return values;
  }, pricingRevision ? { discount_method: getFiservDiscountMethodDefault(mode), pin_debit: "yes", accept_ebt: "no", dns_number: "" } : {});
}

export function getFiservPricingLabel(mode: FiservPricingMode) {
  return getFiservPricingModes(FOUR_MODEL_PRICING_REVISION).find((pricingMode) => pricingMode.key === mode)?.label ?? "IC Plus";
}

export function getFiservPricingFieldLabel(field: FiservPricingField) {
  return field.displayLabel ?? field.label;
}

export function normalizeFiservPricingDecimalValue(value: string) {
  const cleanValue = value.trim();

  return LEADING_DECIMAL_NUMBER_PATTERN.test(cleanValue)
    ? `0${cleanValue}`
    : cleanValue;
}

export function getFiservPricingPayload(
  pricing: FiservPricingMode,
  pricingValues: Record<string, string>,
  pricingContract: FiservPricingContract = FISERV_V2_PRICING_CONTRACT,
  pricingRevision?: FiservPricingRevision,
): FiservPricingPayload {
  const pricingData = [...getFiservCorePricingFields(pricing, pricingRevision), ...getFiservAdvancedPricingFields(pricingContract)].reduce<
    Record<string, string | null>
  >((data, field) => {
    const value = pricingValues[field.key] ?? "";
    data[field.key] = value ? normalizeFiservPricingDecimalValue(value) : null;

    return data;
  }, {});

  return {
    pricingMode: "custom",
    selectedPricingTemplateKey: null,
    pricingData: {
      pricingContract,
      fiservPricingMode: pricing,
      ...(pricingRevision ? {
        pricingRevision,
        ...Object.fromEntries(FISERV_INTERNAL_PRICING_KEYS.map((key) => [key, pricingValues[key]?.trim() || null])),
      } : {}),
      ...pricingData,
    },
    modifiedFromTemplate: false,
  };
}

export function getFiservPricingValuesFromData(
  pricingData: Record<string, unknown> | null | undefined,
) {
  const pricingContract = getFiservPricingContractVersion(pricingData);
  const pricingRevision = getFiservPricingRevision(pricingData);
  const fiservPricingMode =
    typeof pricingData?.fiservPricingMode === "string" &&
    isFiservPricingMode(pricingData.fiservPricingMode)
      ? pricingData.fiservPricingMode
      : "ic_plus";
  const values = getInitialFiservPricingValues(fiservPricingMode, pricingContract, pricingRevision);

  [...getFiservCorePricingFields(fiservPricingMode, pricingRevision), ...getFiservAdvancedPricingFields(pricingContract),
    ...(pricingRevision ? FISERV_INTERNAL_PRICING_KEYS.map((key) => ({ key })) : [])].forEach((field) => {
    const value = pricingData?.[field.key];

    if (typeof value === "string") {
      values[field.key] = field.key === "dns_number" ? value.trim() : normalizeFiservPricingDecimalValue(value);
    } else if (value === null) {
      values[field.key] = "";
    }
  });

  return {
    pricingContract,
    ...(pricingRevision ? { pricingRevision } : {}),
    fiservPricingMode,
    values,
  };
}

export function getFiservPricingDraftFromData(
  pricingData: Record<string, unknown> | null | undefined,
): FiservPricingDraft {
  const nextPricing = getFiservPricingValuesFromData(pricingData);

  return {
    pricingContract: nextPricing.pricingContract,
    ...(nextPricing.pricingRevision ? { pricingRevision: nextPricing.pricingRevision } : {}),
    pricing: nextPricing.fiservPricingMode,
    values: nextPricing.values,
  };
}

export function getFiservPricingDraftSignature({
  pricingContract,
  pricingRevision,
  pricing,
  values,
}: FiservPricingDraft) {
  return JSON.stringify(
    getFiservPricingPayload(pricing, values, pricingContract, pricingRevision),
  );
}

/** Per-model drafts are editing state only; payload construction saves the selected model. */
export function switchFiservPricingDraft(
  draft: FiservPricingDraft,
  mode: FiservPricingMode,
  modelDrafts: Partial<Record<FiservPricingMode, FiservPricingDraft>> = {},
) {
  const initial = getInitialFiservPricingValues(mode, draft.pricingContract, draft.pricingRevision);
  if (!draft.pricingRevision) return { draft: { ...draft, pricing: mode, values: initial }, modelDrafts: {} };
  if (mode === draft.pricing) return { draft, modelDrafts };
  const next = modelDrafts[mode] ?? { ...draft, pricing: mode, values: initial };
  const sharedKeys = [...getFiservAdvancedPricingFields(draft.pricingContract).map((field) => field.key), "pin_debit", "accept_ebt", "dns_number"];
  const shared = Object.fromEntries(sharedKeys.map((key) => [key, draft.values[key]]));
  return {
    draft: { ...next, values: { ...next.values, ...shared } },
    modelDrafts: { ...modelDrafts, [draft.pricing]: draft },
  };
}

function incrementDecimalDigits(value: string) {
  const digits = value.split("");

  for (let index = digits.length - 1; index >= 0; index -= 1) {
    const digit = digits[index];

    if (digit === "9") {
      digits[index] = "0";
      continue;
    }

    if (digit) {
      digits[index] = String.fromCharCode(digit.charCodeAt(0) + 1);
    }

    return digits.join("");
  }

  return `1${digits.join("")}`;
}

function formatFiservCurrencyValue(value: string) {
  if (!DECIMAL_NUMBER_PATTERN.test(value)) {
    return value.startsWith("$") ? value : `$${value}`;
  }

  const [wholePart, fractionalPart = ""] = value.split(".");
  const cents = fractionalPart.padEnd(2, "0").slice(0, 2);

  if ((fractionalPart[2] ?? "0") < "5") {
    return `$${wholePart}.${cents}`;
  }

  const roundedDigits = incrementDecimalDigits(`${wholePart}${cents}`);
  const centsIndex = roundedDigits.length - 2;

  return `$${roundedDigits.slice(0, centsIndex)}.${roundedDigits.slice(centsIndex)}`;
}

export function formatFiservPricingValue({
  value,
  unit,
  emptyLabel = "Not configured",
}: {
  value: string | null | undefined;
  unit: FiservPricingUnit;
  emptyLabel?: string;
}) {
  if (value == null || value.trim() === "") {
    return emptyLabel;
  }

  const cleanValue = normalizeFiservPricingDecimalValue(value);

  if (unit === "currency") {
    return formatFiservCurrencyValue(cleanValue);
  }

  return cleanValue.endsWith("%") ? cleanValue : `${cleanValue}%`;
}

function getFiservPublicPricingFieldValue({
  pricingData,
  field,
  required,
}: {
  pricingData: Record<string, unknown>;
  field: FiservPricingField;
  required: boolean;
}) {
  const value = pricingData[field.key];

  if (value == null) {
    return required ? null : "";
  }

  if (typeof value !== "string") {
    return null;
  }

  const cleanValue = normalizeFiservPricingDecimalValue(value);

  if (!cleanValue) {
    return required ? null : "";
  }

  return DECIMAL_NUMBER_PATTERN.test(cleanValue) ? cleanValue : null;
}

function getFiservPublicPricingDisclosureRows({
  pricingData,
  fields,
  group,
  getLabel = (field) => field.label,
}: {
  pricingData: Record<string, unknown>;
  fields: FiservPricingField[];
  group: "core" | "advanced";
  getLabel?: (field: FiservPricingField) => string;
}) {
  const rows: FiservPublicPricingDisclosureRow[] = [];

  for (const field of fields) {
    const value = getFiservPublicPricingFieldValue({
      pricingData,
      field,
      required: isFiservPricingFieldRequired(field, group, "signed_disclosure"),
    });

    if (value === null) {
      return null;
    }

    if (!value) {
      continue;
    }

    rows.push({
      key: field.key,
      label: getLabel(field),
      value: formatFiservPricingValue({
        value,
        unit: field.unit,
      }),
    });
  }

  return rows;
}

export function getFiservPublicPricingDisclosure(
  pricingData: Record<string, unknown> | null | undefined,
): FiservPublicPricingDisclosure | null {
  if (!isRecord(pricingData)) {
    return null;
  }

  let pricingContract: FiservPricingContract;
  let pricingRevision: FiservPricingRevision;
  try {
    pricingContract = getFiservPricingContractVersion(pricingData);
    pricingRevision = getFiservPricingRevision(pricingData);
  } catch {
    return null;
  }

  const rawMode = pricingData.fiservPricingMode;

  if (typeof rawMode !== "string" || !getFiservPricingModes(pricingRevision).some((mode) => mode.key === rawMode)) {
    return null;
  }

  const mode = rawMode as FiservPricingMode;
  const coreFields = getFiservCorePricingFields(mode, pricingRevision);
  const coreRows = getFiservPublicPricingDisclosureRows({
    pricingData,
    fields: coreFields,
    group: "core",
    getLabel: rawMode === "surcharge" ? undefined : getFiservPricingFieldLabel,
  });

  if (!coreRows) {
    return null;
  }

  const advancedRows = getFiservPublicPricingDisclosureRows({
    pricingData,
    fields: getFiservAdvancedPricingFields(pricingContract),
    group: "advanced",
  });

  if (!advancedRows) {
    return null;
  }

  return {
    ...(pricingRevision ? { pricingRevision } : {}),
    mode,
    modeLabel: getFiservPricingLabel(mode),
    modelLabel:
      pricingContract === FISERV_V3_PRICING_CONTRACT
        ? "Fiserv v3 pricing"
        : "Fiserv v2 pricing",
    coreRows,
    advancedRows,
  };
}

function getFiservPricingInputValue(
  pricingData: Record<string, unknown>,
  fieldKey: string
) {
  const value = pricingData[fieldKey];

  if (value === null || typeof value === "string") {
    return value;
  }

  return undefined;
}

function normalizeFiservPricingFieldValue({
  value,
  field,
  required,
  normalizeDecimal = false,
}: {
  value: string | null | undefined;
  field: FiservPricingField;
  required: boolean;
  normalizeDecimal?: boolean;
}) {
  if (value == null || value.trim() === "") {
    if (required) {
      return {
        error: `${field.label} is required for the selected Fiserv pricing mode.`,
        value: null
      };
    }

    return { error: null, value: null };
  }

  const cleanValue = normalizeDecimal ? normalizeFiservPricingDecimalValue(value) : value.trim();

  if (!DECIMAL_NUMBER_PATTERN.test(cleanValue)) {
    return {
      error: `${field.label} must be a valid number.`,
      value: null
    };
  }

  return { error: null, value: cleanValue };
}

export function validateFiservPricingPayload(
  pricing: FiservPricingPayload | null | undefined
): { error: string | null; pricing: ValidatedFiservPricing | null } {
  if (!pricing || pricing.pricingMode !== "custom") {
    return {
      error: "Choose a Fiserv pricing mode before saving.",
      pricing: null
    };
  }

  if (pricing.selectedPricingTemplateKey !== null) {
    return {
      error: "Fiserv pricing must use a supported custom pricing contract.",
      pricing: null
    };
  }

  if (pricing.modifiedFromTemplate !== false) {
    return {
      error: "Fiserv pricing could not be validated.",
      pricing: null
    };
  }

  const pricingData = isRecord(pricing.pricingData) ? pricing.pricingData : {};
  let pricingContract: FiservPricingContract;
  let pricingRevision: FiservPricingRevision;
  try {
    pricingContract = getFiservPricingContractVersion(pricingData);
    pricingRevision = getFiservPricingRevision(pricingData);
  } catch {
    return {
      error: "Fiserv pricing uses an unsupported contract.",
      pricing: null,
    };
  }
  const fiservPricingMode = pricingData.fiservPricingMode;

  if (typeof fiservPricingMode !== "string" || !isFiservPricingMode(fiservPricingMode) || !getFiservPricingModes(pricingRevision).some((mode) => mode.key === fiservPricingMode)) {
    return {
      error: "Choose a supported Fiserv pricing mode before saving.",
      pricing: null
    };
  }

  const coreFields = getFiservCorePricingFields(fiservPricingMode, pricingRevision);
  const advancedFields = getFiservAdvancedPricingFields(pricingContract);
  const allFields = [...coreFields, ...advancedFields];
  const allowedFieldKeys = new Set([
    "pricingContract",
    "fiservPricingMode",
    ...(pricingRevision ? ["pricingRevision", ...FISERV_INTERNAL_PRICING_KEYS] : []),
    ...allFields.map((field) => field.key)
  ]);

  if (pricingRevision && allFields.some((field) => pricingData[field.key] !== undefined && pricingData[field.key] !== null && typeof pricingData[field.key] !== "string")) {
    return { error: "Pricing amounts must be decimal strings.", pricing: null };
  }

  for (const fieldKey of Object.keys(pricingData)) {
    if (!allowedFieldKeys.has(fieldKey)) {
      return {
        error: "Fiserv pricing includes an unsupported field.",
        pricing: null
      };
    }
  }

  const normalizedPricingData: Record<string, unknown> = {
    pricingContract,
    fiservPricingMode,
    fiservPricingModeLabel: getFiservPricingLabel(fiservPricingMode),
    coreFieldKeys: coreFields.map((field) => field.key),
    advancedFieldKeys: advancedFields.map((field) => field.key),
    fieldUnits: allFields.reduce<Record<string, string>>((units, field) => {
      units[field.key] = field.unit;

      return units;
    }, {}),
    fieldLabels: allFields.reduce<Record<string, string>>((labels, field) => {
      labels[field.key] = field.label;

      return labels;
    }, {})
  };

  if (pricingRevision) {
    normalizedPricingData.pricingRevision = pricingRevision;
    for (const [key, allowed] of [["discount_method", ["monthly", "daily"]], ["pin_debit", ["yes", "no"]], ["accept_ebt", ["yes", "no"]]] as const) {
      const value = pricingData[key];
      if (typeof value !== "string" || !(allowed as readonly string[]).includes(value.trim())) {
        return { error: `Invalid ${key.replaceAll("_", " ")}.`, pricing: null };
      }
      normalizedPricingData[key] = value.trim();
    }
    const dns = pricingData.dns_number;
    if (dns != null && typeof dns !== "string") return { error: "DNS number must be text.", pricing: null };
    normalizedPricingData.dns_number = typeof dns === "string" ? dns.trim() || null : null;
  }

  for (const field of coreFields) {
    const normalizedValue = normalizeFiservPricingFieldValue({
      value: getFiservPricingInputValue(pricingData, field.key),
      field,
      normalizeDecimal: Boolean(pricingRevision),
      required: isFiservPricingFieldRequired(field, "core", "partial_save")
    });

    if (normalizedValue.error) {
      return { error: normalizedValue.error, pricing: null };
    }

    normalizedPricingData[field.key] = normalizedValue.value;
  }

  for (const field of advancedFields) {
    const normalizedValue = normalizeFiservPricingFieldValue({
      value: getFiservPricingInputValue(pricingData, field.key),
      field,
      normalizeDecimal: Boolean(pricingRevision),
      required: isFiservPricingFieldRequired(field, "advanced", "partial_save")
    });

    if (normalizedValue.error) {
      return { error: normalizedValue.error, pricing: null };
    }

    normalizedPricingData[field.key] = normalizedValue.value;
  }

  return {
    error: null,
    pricing: {
      pricingMode: "custom",
      selectedPricingTemplateKey: null,
      pricingData: normalizedPricingData,
      modifiedFromTemplate: false
    }
  };
}
