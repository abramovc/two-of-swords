import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  FISERV_ADVANCED_PRICING_FIELDS,
  FISERV_CORE_PRICING_FIELDS,
  FISERV_V2_PRICING_CONTRACT,
  FISERV_V3_ADVANCED_PRICING_FIELDS,
  FISERV_V3_PRICING_CONTRACT,
  formatFiservPricingValue,
  getFiservPricingFieldLabel,
  getFiservPricingValuesFromData,
  getFiservPricingPayload,
  getFiservPublicPricingDisclosure,
  getInitialFiservPricingValues,
  validateFiservPricingPayload,
  type FiservPricingMode,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

const qualifiedFields = [
  ["visa_qualified", "Visa Qualified", "Visa Discount"],
  ["mastercard_qualified", "Mastercard Qualified", "Mastercard Discount"],
  ["discover_qualified", "Discover Qualified", "Discover Discount"],
  ["amex_qualified", "Amex Qualified", "Amex Discount"],
] as const;

const modeDefaults = {
  ic_plus: ["0.50", "0.50", "0.50", "0.50"],
  flat_rate: ["2.75", "2.75", "2.75", "3.50"],
} as const;

const advancedContract = [
  ["batch_fee", "Batch Fee", "0.30"],
  ["avs", "AVS", "0.05"],
  ["voice_auth", "Voice Auth", "1.00"],
  ["application_fee", "Application Fee", "0"],
  ["statement_fee", "Statement Fee", "5.00"],
  ["minimum_fee", "Minimum Fee", "25.00"],
  ["pci_program_cost", "PCI Program Monthly", "7.00"],
  ["etf", "ETF", "375.00"],
  ["chargeback_fee", "Chargeback Fee", "25.00"],
  ["retrieval", "Retrieval", "25.00"],
  ["gateway_setup", "Gateway Setup", null],
  ["gateway_monthly", "Gateway Monthly", "10.00"],
  ["gateway_transaction", "Gateway Transaction", "0.10"],
  ["wireless_activation_fee", "Wireless Activation Fee", null],
  ["wireless_fee_monthly", "Wireless Fee Monthly", null],
] as const;

for (const mode of ["ic_plus", "flat_rate"] as const) {
  const fields = FISERV_CORE_PRICING_FIELDS[mode];
  const qualified = fields.filter((field) => field.key.endsWith("_qualified"));

  assert.deepEqual(
    qualified.map((field) => field.key),
    qualifiedFields.map(([key]) => key),
  );
  assert.deepEqual(
    qualified.map((field) => field.label),
    qualifiedFields.map(([, label]) => label),
  );
  assert.deepEqual(
    qualified.map((field) => getFiservPricingFieldLabel(field)),
    qualifiedFields.map(([, , displayLabel]) => displayLabel),
  );
  assert.deepEqual(
    qualified.map((field) => field.unit),
    ["percent", "percent", "percent", "percent"],
  );
  assert.deepEqual(
    qualified.map((field) => field.defaultValue),
    modeDefaults[mode],
  );
}

const surchargeFields = FISERV_CORE_PRICING_FIELDS.surcharge;
assert.deepEqual(
  surchargeFields.map(({ key, label, displayLabel, defaultValue, unit }) => ({
    key,
    label,
    displayLabel,
    defaultValue,
    unit,
  })),
  [
    { key: "credit_card_surcharge", label: "Credit Card Surcharge", displayLabel: undefined, defaultValue: "3", unit: "percent" },
    { key: "credit_card_discount_fee", label: "Credit Card Discount Fee", displayLabel: undefined, defaultValue: "3", unit: "percent" },
    { key: "visa_credit_card_discount_fee", label: "Visa Credit Card Discount Fee", displayLabel: "Visa Discount Fee", defaultValue: "3", unit: "percent" },
    { key: "mastercard_credit_card_discount_fee", label: "Mastercard Credit Card Discount Fee", displayLabel: "Mastercard Discount Fee", defaultValue: "3", unit: "percent" },
    { key: "discover_credit_card_discount_fee", label: "Discover Credit Card Discount Fee", displayLabel: "Discover Discount Fee", defaultValue: "3", unit: "percent" },
    { key: "debit_card_discount_fee", label: "Debit Card Discount Fee", displayLabel: undefined, defaultValue: "0", unit: "percent" },
    { key: "debit_card_transaction_fee", label: "Debit Card Transaction Fee", displayLabel: undefined, defaultValue: "0", unit: "percent" },
  ],
);

assert.equal(
  FISERV_ADVANCED_PRICING_FIELDS.every((field) => field.unit === "currency"),
  true,
);
assert.deepEqual(
  FISERV_ADVANCED_PRICING_FIELDS.map((field) => [
    field.key,
    field.label,
    field.defaultValue,
  ]),
  advancedContract,
);

for (const [value, expected] of [
  ["0", "$0.00"],
  ["0.00", "$0.00"],
  ["5", "$5.00"],
  ["5.5", "$5.50"],
  ["5.500", "$5.50"],
  ["0.1", "$0.10"],
  ["0.10", "$0.10"],
  ["25.00", "$25.00"],
  ["1.005", "$1.01"],
  ["0.005", "$0.01"],
  ["0.0049", "$0.00"],
  ["9.999", "$10.00"],
  ["9999999999999999", "$9999999999999999.00"],
] as const) {
  assert.equal(
    formatFiservPricingValue({ value, unit: "currency" }),
    expected,
  );
}
assert.equal(
  formatFiservPricingValue({ value: "0", unit: "percent" }),
  "0%",
);
assert.equal(
  formatFiservPricingValue({ value: "0.50", unit: "percent" }),
  "0.50%",
);
assert.equal(
  formatFiservPricingValue({ value: null, unit: "currency" }),
  "Not configured",
);
assert.equal(
  formatFiservPricingValue({
    value: "",
    unit: "currency",
    emptyLabel: "Not set",
  }),
  "Not set",
);

const pricingValues = getInitialFiservPricingValues("ic_plus");
assert.equal(pricingValues.application_fee, "0");
pricingValues.authorization_fee = ".10";
pricingValues.visa_qualified = ".50";
pricingValues.application_fee = "0";
pricingValues.gateway_setup = "";

const payload = getFiservPricingPayload("ic_plus", pricingValues);
assert.equal(payload.pricingData.authorization_fee, "0.10");
assert.equal(payload.pricingData.visa_qualified, "0.50");
assert.equal(payload.pricingData.application_fee, "0");
assert.equal(payload.pricingData.gateway_setup, null);
assert.equal(
  Object.values(payload.pricingData).some(
    (value) => typeof value === "string" && /[$%]/.test(value),
  ),
  false,
);

const validation = validateFiservPricingPayload(payload);
assert.equal(validation.error, null);
assert.ok(validation.pricing);
const normalized = validation.pricing.pricingData;
assert.equal(normalized.authorization_fee, "0.10");
assert.equal(normalized.visa_qualified, "0.50");
assert.equal(normalized.application_fee, "0");
assert.equal(normalized.gateway_setup, null);
const expectedIcFieldLabels = Object.fromEntries([
  ["authorization_fee", "Authorization Fee"],
  ["transaction_fee", "Transaction Fee"],
  ...qualifiedFields.map(([key, label]) => [key, label] as const),
  ...advancedContract.map(([key, label]) => [key, label] as const),
]);
const expectedIcFieldUnits = Object.fromEntries([
  ["authorization_fee", "currency"],
  ["transaction_fee", "currency"],
  ...qualifiedFields.map(([key]) => [key, "percent"] as const),
  ...advancedContract.map(([key]) => [key, "currency"] as const),
]);
assert.deepEqual(normalized.coreFieldKeys, [
  "authorization_fee",
  "transaction_fee",
  ...qualifiedFields.map(([key]) => key),
]);
assert.deepEqual(
  normalized.advancedFieldKeys,
  advancedContract.map(([key]) => key),
);
assert.deepEqual(normalized.fieldLabels, expectedIcFieldLabels);
assert.deepEqual(normalized.fieldUnits, expectedIcFieldUnits);
assert.deepEqual(
  Object.fromEntries(
    qualifiedFields.map(([key]) => [
      key,
      (normalized.fieldLabels as Record<string, string>)[key],
    ]),
  ),
  Object.fromEntries(qualifiedFields.map(([key, label]) => [key, label])),
);
assert.deepEqual(
  Object.fromEntries(
    qualifiedFields.map(([key]) => [
      key,
      (normalized.fieldUnits as Record<string, string>)[key],
    ]),
  ),
  Object.fromEntries(qualifiedFields.map(([key]) => [key, "percent"])),
);
assert.equal(
  Object.values(normalized).some(
    (value) => typeof value === "string" && /[$%]/.test(value),
  ),
  false,
);

const precisionValues = getInitialFiservPricingValues("ic_plus");
precisionValues.authorization_fee = "1.005";
precisionValues.statement_fee = "9999999999999999";

const precisionPayload = getFiservPricingPayload("ic_plus", precisionValues);
assert.equal(precisionPayload.pricingData.authorization_fee, "1.005");
assert.equal(
  precisionPayload.pricingData.statement_fee,
  "9999999999999999",
);
assert.equal(
  Object.values(precisionPayload.pricingData).some(
    (value) => typeof value === "string" && /[$%]/.test(value),
  ),
  false,
);

const precisionValidation = validateFiservPricingPayload(precisionPayload);
assert.equal(precisionValidation.error, null);
assert.ok(precisionValidation.pricing);
const precisionNormalized = precisionValidation.pricing.pricingData;
assert.equal(precisionNormalized.authorization_fee, "1.005");
assert.equal(precisionNormalized.statement_fee, "9999999999999999");
assert.deepEqual(precisionNormalized.fieldLabels, expectedIcFieldLabels);
assert.deepEqual(precisionNormalized.fieldUnits, expectedIcFieldUnits);

const precisionDisclosure = getFiservPublicPricingDisclosure(
  precisionNormalized,
);
assert.ok(precisionDisclosure);
assert.equal(
  precisionDisclosure.coreRows.find(
    (row) => row.key === "authorization_fee",
  )?.value,
  "$1.01",
);
assert.equal(
  precisionDisclosure.advancedRows.find(
    (row) => row.key === "statement_fee",
  )?.value,
  "$9999999999999999.00",
);

function disclosureFor(mode: FiservPricingMode) {
  return getFiservPublicPricingDisclosure({
    fiservPricingMode: mode,
    ...getInitialFiservPricingValues(mode),
  });
}

for (const mode of ["ic_plus", "flat_rate"] as const) {
  const disclosure = disclosureFor(mode);
  assert.ok(disclosure);
  const qualifiedRows = disclosure.coreRows.filter((row) =>
    row.key.endsWith("_qualified"),
  );

  assert.deepEqual(
    qualifiedRows.map((row) => row.key),
    qualifiedFields.map(([key]) => key),
  );
  assert.deepEqual(
    qualifiedRows.map((row) => row.label),
    qualifiedFields.map(([, , displayLabel]) => displayLabel),
  );
  assert.equal(qualifiedRows.every((row) => row.value.endsWith("%")), true);
}

const historicalNormalizedDisclosure = getFiservPublicPricingDisclosure(
  normalized,
);
assert.ok(historicalNormalizedDisclosure);
assert.deepEqual(
  historicalNormalizedDisclosure.coreRows
    .filter((row) => row.key.endsWith("_qualified"))
    .map((row) => row.label),
  qualifiedFields.map(([, , displayLabel]) => displayLabel),
);

const surchargeDisclosure = disclosureFor("surcharge");
assert.ok(surchargeDisclosure);
assert.equal(
  surchargeDisclosure.coreRows.find(
    (row) => row.key === "visa_credit_card_discount_fee",
  )?.label,
  "Visa Credit Card Discount Fee",
);
assert.equal(
  surchargeDisclosure.coreRows.find(
    (row) => row.key === "debit_card_discount_fee",
  )?.value,
  "0%",
);
assert.equal(
  disclosureFor("ic_plus")?.advancedRows.find(
    (row) => row.key === "application_fee",
  )?.value,
  "$0.00",
);

assert.deepEqual(
  FISERV_V3_ADVANCED_PRICING_FIELDS.filter((field) =>
    field.key.includes("chargeback") || field.key === "retrieval",
  ).map((field) => [field.key, field.label, field.defaultValue]),
  [["chargeback_retrieval_fee", "Chargeback & Retrieval Fee", "25.00"]],
);
const v3Values = getInitialFiservPricingValues(
  "ic_plus",
  FISERV_V3_PRICING_CONTRACT,
);
assert.equal(v3Values.chargeback_retrieval_fee, "25.00");
assert.equal("chargeback_fee" in v3Values, false);
assert.equal("retrieval" in v3Values, false);
const v3Payload = getFiservPricingPayload(
  "ic_plus",
  v3Values,
  FISERV_V3_PRICING_CONTRACT,
);
const v3Validation = validateFiservPricingPayload(v3Payload);
assert.equal(v3Validation.error, null);
assert.equal(
  v3Validation.pricing?.pricingData.chargeback_retrieval_fee,
  "25.00",
);
assert.equal(v3Validation.pricing?.pricingData.pricingContract, "fiserv_v3");

const v3WithV2Key = structuredClone(v3Payload);
v3WithV2Key.pricingData.chargeback_fee = "25.00";
assert.ok(validateFiservPricingPayload(v3WithV2Key).error);
const v2WithV3Key = getFiservPricingPayload(
  "ic_plus",
  getInitialFiservPricingValues("ic_plus", FISERV_V2_PRICING_CONTRACT),
  FISERV_V2_PRICING_CONTRACT,
);
v2WithV3Key.pricingData.chargeback_retrieval_fee = "25.00";
assert.ok(validateFiservPricingPayload(v2WithV3Key).error);

const historicalV2 = {
  pricingContract: "fiserv_v2",
  fiservPricingMode: "ic_plus",
  chargeback_fee: "31.25",
  retrieval: "17.50",
};
const historicalV2Values = getFiservPricingValuesFromData(historicalV2);
assert.equal(historicalV2Values.values.chargeback_fee, "31.25");
assert.equal(historicalV2Values.values.retrieval, "17.50");
const historicalV2RoundTrip = getFiservPricingPayload(
  historicalV2Values.fiservPricingMode,
  historicalV2Values.values,
  historicalV2Values.pricingContract,
);
assert.equal(historicalV2RoundTrip.pricingData.chargeback_fee, "31.25");
assert.equal(historicalV2RoundTrip.pricingData.retrieval, "17.50");
assert.equal("chargeback_retrieval_fee" in historicalV2RoundTrip.pricingData, false);

// Complete normalized payloads captured from a1298690. Labels, units, nulls and
// key ordering participate here; do not reduce this to displayed prices.
const payloadDigests = {
  fiserv_v2: [
    "531de417afe452a75702378393e2249c4d089574c31f312c386cd366da11fc83",
    "5459108335b813729a475c4959bff273681a871213b0e1fe86c5784d8ece8ed8",
    "b809901d5e9e021551cbe4761ee2952d39e2bfcd7bc38793e9bd5fbe7dfab01b",
  ],
  fiserv_v3: [
    "2b7f2552cc2b60b7e771a7ea74b095c63f74351a2cda0b97b09e8a6287f60530",
    "f8de54459354ee5812cbfc170977073816893b6fe06fe740c93d3bff93f52119",
    "49b4a5e71698da93929753e1c648c3ae2e2b77dfdf0a82f3cfbe7754bb0608d5",
  ],
};
for (const contract of ["fiserv_v2", "fiserv_v3"] as const) {
  for (const [index, mode] of (
    ["ic_plus", "surcharge", "flat_rate"] as const
  ).entries()) {
    const initial = getInitialFiservPricingValues(mode, contract);
    const normalized = validateFiservPricingPayload(
      getFiservPricingPayload(mode, initial, contract),
    ).pricing;
    assert.equal(
      createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
      payloadDigests[contract][index],
    );
    const blank = getFiservPricingPayload(
      mode,
      Object.fromEntries(Object.keys(initial).map((key) => [key, ""])),
      contract,
    );
    const saved = validateFiservPricingPayload(blank);
    assert.equal(saved.error, null, "Incomplete pricing remains saveable.");
    assert.equal(
      getFiservPublicPricingDisclosure(saved.pricing?.pricingData),
      null,
      "Incomplete pricing cannot be disclosed for signing.",
    );
  }
}

console.log(
  "Fiserv pricing identity, display labels, units, normalization, historical disclosure, and symbol-isolation checks passed.",
);
