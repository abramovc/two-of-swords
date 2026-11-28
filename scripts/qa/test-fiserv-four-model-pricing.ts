import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FOUR_MODEL_PRICING_REVISION as revision,
  FISERV_V3_PRICING_CONTRACT as contract,
  getFiservPricingDraftFromData,
  getFiservPricingPayload,
  getFiservPublicPricingDisclosure,
  getInitialFiservPricingValues,
  getFiservPricingRevision,
  switchFiservPricingDraft,
  validateFiservPricingPayload,
  type FiservPricingMode,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getMerchantFiservPricingData } from "@/modules/online-forms/public-fiserv-pricing";

const payload = (mode: FiservPricingMode) =>
  getFiservPricingPayload(
    mode,
    getInitialFiservPricingValues(mode, contract, revision),
    contract,
    revision,
  );
const expected: Record<FiservPricingMode, Record<string, string>> = {
  ic_plus: {
    authorization_fee: "0.10",
    transaction_fee: "0.10",
    visa_qualified: "0.50",
    mastercard_qualified: "0.50",
    discover_qualified: "0.50",
    amex_qualified: "0.50",
  },
  flat_rate: {
    authorization_fee: "0.10",
    transaction_fee: "0.10",
    visa_qualified: "2.75",
    mastercard_qualified: "2.75",
    discover_qualified: "2.75",
    amex_qualified: "3.50",
  },
  surcharge: {
    credit_card_surcharge: "3",
    credit_card_discount_fee: "3",
    credit_card_per_transaction_fee: "0.10",
    debit_card_discount_fee: "1.50",
    debit_card_transaction_fee: "0.10",
  },
  cash_discount: {
    credit_card_surcharge: "4",
    credit_card_discount_fee: "4",
    credit_card_per_transaction_fee: "0.10",
    debit_card_discount_fee: "1.50",
    debit_card_transaction_fee: "0.10",
  },
};
for (const mode of Object.keys(expected) as FiservPricingMode[]) {
  const input = payload(mode);
  const result = validateFiservPricingPayload(input);
  assert.equal(result.error, null);
  const data = result.pricing!.pricingData;
  assert.equal(data.pricingContract, contract);
  assert.equal(data.pricingRevision, revision);
  assert.deepEqual(data.coreFieldKeys, Object.keys(expected[mode]));
  for (const [key, value] of Object.entries(expected[mode]))
    assert.equal(data[key], value);
  assert.equal(
    data.discount_method,
    mode === "ic_plus" || mode === "flat_rate" ? "monthly" : "daily",
  );
  assert.equal(data.pin_debit, "yes");
  assert.equal(data.accept_ebt, "no");
  assert.equal(data.dns_number, null);
  const disclosure = getFiservPublicPricingDisclosure(data)!;
  assert.equal(disclosure.coreRows.length, Object.keys(expected[mode]).length);
  assert.equal(disclosure.advancedRows.length, 11);
  const browser = getMerchantFiservPricingData({
    ...data,
    dns_number: "001234",
    discount_method: "daily",
    extra: "private",
    fiservSetup: { adminDefaults: { discount: "private" } },
  })!;
  for (const key of [
    "discount_method",
    "pin_debit",
    "accept_ebt",
    "dns_number",
    "fiservSetup",
    "extra",
  ])
    assert.equal(key in browser, false);
  assert.deepEqual(getFiservPublicPricingDisclosure(browser), disclosure);
  if (mode === "surcharge" || mode === "cash_discount")
    assert.equal(disclosure.coreRows.at(-1)!.value, "$0.10");
  if (mode === "flat_rate")
    assert.equal(disclosure.coreRows[2].label, "Visa Qualified");
  if (mode === "ic_plus")
    assert.equal(disclosure.coreRows[2].label, "Visa Discount");
}

// Real historical shape: absence of revision, seven-field Surcharge, percent transaction fee.
for (const oldContract of [undefined, "fiserv_v2", "fiserv_v3"] as const) {
  const old = {
    ...getFiservPricingPayload(
      "surcharge",
      {
        ...getInitialFiservPricingValues("surcharge", oldContract),
        debit_card_transaction_fee: "0.37",
      },
      oldContract,
    ),
  };
  if (!oldContract) delete old.pricingData.pricingContract;
  const before = JSON.stringify(old);
  const data = validateFiservPricingPayload(old).pricing!.pricingData;
  assert.equal(getFiservPricingRevision(data), undefined);
  const rows = getFiservPublicPricingDisclosure(data)!.coreRows;
  assert.equal(rows.length, 7);
  assert.equal(rows.at(-1)!.value, "0.37%");
  const draft = getFiservPricingDraftFromData(data);
  assert.equal(
    getFiservPricingPayload(draft.pricing, draft.values, draft.pricingContract)
      .pricingData.debit_card_transaction_fee,
    "0.37",
  );
  assert.equal(JSON.stringify(old), before);
  // Surviving legacy editors reset even when reselecting the current model.
  assert.equal(
    switchFiservPricingDraft(draft, "surcharge").draft.values
      .debit_card_transaction_fee,
    getInitialFiservPricingValues("surcharge", oldContract)
      .debit_card_transaction_fee,
  );
}

let input = payload("surcharge");
Object.assign(input.pricingData, {
  credit_card_per_transaction_fee: " .1250 ",
  debit_card_discount_fee: "0",
  debit_card_transaction_fee: " ",
  dns_number: " 001234 ",
  accept_ebt: "no",
});
const result = validateFiservPricingPayload(input);
assert.equal(result.error, null);
assert.equal(
  result.pricing!.pricingData.credit_card_per_transaction_fee,
  "0.1250",
);
assert.equal(result.pricing!.pricingData.debit_card_discount_fee, "0");
assert.equal(result.pricing!.pricingData.debit_card_transaction_fee, null);
assert.equal(result.pricing!.pricingData.dns_number, "001234");
assert.equal(
  getFiservPublicPricingDisclosure(result.pricing!.pricingData),
  null,
); // Existing complete-core review requirement.
for (const invalid of [
  "-1",
  "NaN",
  "Infinity",
  "1e2",
  "$0.10",
  "3%",
  "1,000",
  1,
  {},
  [],
]) {
  input = payload("surcharge");
  Object.assign(input.pricingData, {
    credit_card_per_transaction_fee: invalid,
  });
  assert.ok(validateFiservPricingPayload(input).error, String(invalid));
}
for (const override of [
  { pricingRevision: "unknown" },
  { pricingContract: "fiserv_v2" },
  { visa_credit_card_discount_fee: "3" },
  { pin_debit: "true" },
  { discount_method: "weekly" },
  { dns_number: 123 },
]) {
  input = payload("cash_discount");
  Object.assign(input.pricingData, override);
  assert.ok(validateFiservPricingPayload(input).error);
}

// Switching returns drafts, never persists inactive-model data; shared changes survive.
const draft = getFiservPricingDraftFromData(payload("ic_plus").pricingData);
draft.values.visa_qualified = "0.75";
draft.values.discount_method = "daily";
draft.values.dns_number = "001234";
draft.values.batch_fee = "0.55";
let switched = switchFiservPricingDraft(draft, "cash_discount");
switched.draft.values.credit_card_surcharge = "4.25";
switched.draft.values.pin_debit = "no";
switched = switchFiservPricingDraft(
  switched.draft,
  "ic_plus",
  switched.modelDrafts,
);
assert.equal(switched.draft.values.visa_qualified, "0.75");
assert.equal(switched.draft.values.discount_method, "daily");
assert.equal(switched.draft.values.pin_debit, "no");
assert.equal(switched.draft.values.dns_number, "001234");
assert.equal(switched.draft.values.batch_fee, "0.55");
switched = switchFiservPricingDraft(
  switched.draft,
  "cash_discount",
  switched.modelDrafts,
);
assert.equal(switched.draft.values.credit_card_surcharge, "4.25");
const saved = getFiservPricingPayload(
  switched.draft.pricing,
  switched.draft.values,
  contract,
  revision,
);
assert.equal("visa_qualified" in saved.pricingData, false);
assert.equal("modelDrafts" in saved.pricingData, false);
assert.equal(validateFiservPricingPayload(saved).error, null);

// The server shell must project before the client boundary, rather than hide rendered rows.
const shell = readFileSync(
  "components/online-forms/public-form-shell.tsx",
  "utf8",
);
assert.match(
  shell,
  /pricingData: form.packetPackage === "fiserv" \? getMerchantFiservPricingData\(form.pricingData\)/,
);
assert.doesNotMatch(shell, /\.\.\.currentSession/);
console.log(
  "Four-model defaults, historical units, validation, draft retention, and merchant projection passed.",
);
