import assert from "node:assert/strict";
import { prepareMerchantPrefill, MerchantPrefillValidationError } from "@/modules/applications/merchant-prefill";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";

const minimum = { business_legal_name: " Synthetic Prefill LLC " };
const bank = { bank_name: "Synthetic Bank", bank_account_type: "checking",
  bank_routing_number: "021000021", bank_account_number: "000123456789" };
const invalid = (input: unknown, path?: string) => assert.throws(() => prepareMerchantPrefill(input),
  (error: unknown) => error instanceof MerchantPrefillValidationError &&
    (!path || error.fields.some(field => field.path === path)));
const current = { fiservApplicationFieldContractVersion: 3, documentRequestOwnershipVersion: 1 };
const minimal = prepareMerchantPrefill(minimum);
assert.equal(minimal.bank, null);
assert.deepEqual(minimal.ownerIdentity, []);
assert.equal(getFiservDraftData(minimal.ordinaryDraft(current)).business.legalName, "Synthetic Prefill LLC");
for (const key of Object.keys(bank)) {
  const remaining = { ...bank } as Record<string, unknown>;
  delete remaining[key];
  invalid({ ...minimum, ...remaining }, key);
  for (const value of [null, "", " ", 123]) invalid({ ...minimum, ...bank, [key]: value }, key);
}
invalid({ ...minimum, bank_name: null });
invalid({ ...minimum, ...bank, bank_routing_number: "021000022" }, "bank_routing_number");
invalid({ ...minimum, ...bank, bank_account_number: "12garbage3456" }, "bank_account_number");
invalid({ ...minimum, status: "submitted" }, "status");
invalid({ ...minimum, currently_processing_credit_cards: "false" });
invalid({ ...minimum, currently_processing_credit_cards: true }, "current_processor");
invalid({ ...minimum, gross_monthly_sales_volume: "garbage" });
invalid({ ...minimum, business_start_date: "2026-02-31" });
invalid({ ...minimum, owner_ssn: "junk" });
const partial = prepareMerchantPrefill({ ...minimum, currently_processing_credit_cards: false,
  gross_monthly_sales_volume: "0", owner_ssn: "001234567", owner_date_of_birth: "1980-01-02", ...bank });
assert.equal(partial.bank?.accountNumber, "000123456789");
assert.equal(partial.ownerIdentity.length, 2);
const draft = partial.ordinaryDraft(current);
assert.equal(getFiservDraftData(draft).processing.currentlyProcessesCreditCards, false);
assert.equal(getFiservDraftData(draft).processing.grossMonthlySalesVolume, "0");
for (const value of ["001234567", "1980-01-02", "000123456789", "021000021"]) {
  assert.equal(JSON.stringify(draft).includes(value), false, "protected input leaked into ordinary answers");
}
assert.equal(draft.fiservApplicationFieldContractVersion, 3);
assert.equal(draft.documentRequestOwnershipVersion, 1);
assert.equal(Object.hasOwn(draft, "review"), false);
assert.deepEqual(prepareMerchantPrefill({ ...minimum, owner_ssn: "001234567" }).ownerIdentity,
  [{ fieldKey: "ssn", value: "001234567" }]);
console.log("908 canonical partial input, atomic Bank validation and protected separation passed.");
