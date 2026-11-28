import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  getEffectiveFiservBillingAddress,
  getEffectiveFiservBillingAddressSource,
  getFiservDraftData,
  normalizeFiservBusinessLegalAddress,
  projectFiservCompanyStructure,
} from "@/modules/applications/fiserv-draft";
import {
  InvalidFiservApplicationFieldContractError,
  getFiservApplicationFieldContractVersion,
  withCurrentFiservApplicationFieldContract,
  withFiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  assertSupportedFiservContractPair,
  isSupportedFiservContractPair,
} from "@/modules/applications/fiserv-contract-pair";
import {
  FISERV_V3_FIELD_DEFINITIONS,
  getFiservFieldsBySection,
  getFiservFieldById,
  getFiservV3FieldDefinition,
  getFiservFieldOptionValues,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  normalizeFiservNormalFieldValue,
  validateFiservPublicField,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";
import { assertFiservV3FieldDefinition } from "@/modules/applications/fiserv-v3-field-semantics";
import { projectFiservMerchantReviewBusiness } from "@/modules/applications/fiserv-merchant-review-business";

assert.equal(getFiservApplicationFieldContractVersion({}), "legacy");
assert.equal(
  getFiservApplicationFieldContractVersion({
    fiservApplicationFieldContractVersion: 2,
  }),
  2,
);
assert.equal(
  getFiservApplicationFieldContractVersion({
    fiservApplicationFieldContractVersion: 3,
  }),
  3,
);
assert.throws(
  () =>
    getFiservApplicationFieldContractVersion({
      fiservApplicationFieldContractVersion: 4,
    }),
  InvalidFiservApplicationFieldContractError,
);
assert.equal(
  getFiservApplicationFieldContractVersion(
    withFiservApplicationFieldContractVersion({}, 2),
  ),
  2,
);
assert.equal(
  getFiservApplicationFieldContractVersion(
    withFiservApplicationFieldContractVersion({}, 3),
  ),
  3,
);
assert.equal(
  getFiservApplicationFieldContractVersion(
    withCurrentFiservApplicationFieldContract({}),
  ),
  3,
);

for (const pair of [
  { fieldContractVersion: "legacy" as const, pricingContract: "fiserv_v2" as const },
  { fieldContractVersion: 2 as const, pricingContract: "fiserv_v2" as const },
  { fieldContractVersion: 3 as const, pricingContract: "fiserv_v3" as const },
]) {
  assert.equal(isSupportedFiservContractPair(pair), true);
  assert.deepEqual(assertSupportedFiservContractPair(pair), pair);
}
for (const pair of [
  { fieldContractVersion: 3 as const, pricingContract: "fiserv_v2" as const },
  { fieldContractVersion: 2 as const, pricingContract: "fiserv_v3" as const },
]) {
  assert.equal(isSupportedFiservContractPair(pair), false);
  assert.throws(() => assertSupportedFiservContractPair(pair));
}

assert.equal(
  getFiservFieldOptionValues("company_structure", 2).includes("Corporation"),
  true,
);
assert.equal(
  getFiservFieldOptionValues("company_structure", 3).includes("Corporation"),
  false,
);
assert.equal(
  getFiservFieldOptionValues("company_structure", 3).includes(
    "Private Corporation",
  ),
  true,
);
assert.equal(
  getFiservFieldOptionValues("company_structure", 3).includes(
    "Public Corporation",
  ),
  true,
);
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "companyStructure",
    value: "Corporation",
    contractVersion: 2,
  }),
  null,
);
assert.ok(
  validateFiservPublicField({
    section: "business",
    fieldName: "companyStructure",
    value: "Private Corporation",
    contractVersion: 2,
  }),
);
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "companyStructure",
    value: "Private Corporation",
    contractVersion: 3,
  }),
  null,
);
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "companyStructure",
    value: "Public Corporation",
    contractVersion: 3,
  }),
  null,
);
assert.ok(
  validateFiservPublicField({
    section: "business",
    fieldName: "companyStructure",
    value: "Corporation",
    contractVersion: 3,
  }),
);
assert.equal(projectFiservCompanyStructure("Corporation", 2), "Private Corporation");
assert.equal(projectFiservCompanyStructure("Corporation", "legacy"), "Private Corporation");
assert.equal(projectFiservCompanyStructure("Public Corporation", 3), "Public Corporation");

const differingV3 = getFiservDraftData({
  fiservApplicationFieldContractVersion: 3,
  business: {
    legalAddressSameAsBusiness: false,
    billingAddressSource: "legal",
    businessAddress: { street: "1 Business Way", city: "Mesa", state: "AZ", zip: "85201" },
    legalAddress: { street: "2 Legal Way", city: "Phoenix", state: "AZ", zip: "85001" },
  },
});
assert.equal(getEffectiveFiservBillingAddressSource(differingV3), "legal");
assert.equal(getEffectiveFiservBillingAddress(differingV3)?.street, "2 Legal Way");
assert.deepEqual(
  projectFiservMerchantReviewBusiness({
    autosaveData: differingV3,
  }).rows.find((row) => row.canonicalFieldId === "billing_address_source"),
  {
    canonicalFieldId: "billing_address_source",
    label: "Billing address",
    value: "Legal address",
  },
);
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "billingAddressSource",
    value: "",
    values: { legalAddressSameAsBusiness: "false" },
    contractVersion: 3,
  }),
  "Choose a billing address.",
);
for (const value of ["business", "legal"]) {
  assert.equal(
    validateFiservPublicField({
      section: "business",
      fieldName: "billingAddressSource",
      value,
      values: { legalAddressSameAsBusiness: "false" },
      contractVersion: 3,
    }),
    null,
  );
}
assert.ok(
  validateFiservPublicField({
    section: "business",
    fieldName: "billingAddressSource",
    value: "third_address",
    values: { legalAddressSameAsBusiness: "false" },
    contractVersion: 3,
  }),
);
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "billingAddressSource",
    value: "",
    values: { legalAddressSameAsBusiness: "false" },
    contractVersion: 2,
  }),
  null,
);
const historicalDifferent = getFiservDraftData({
  fiservApplicationFieldContractVersion: 2,
  business: {
    legalAddressSameAsBusiness: false,
    businessAddress: { street: "1 Business Way" },
    legalAddress: { street: "2 Legal Way" },
  },
});
assert.equal(getEffectiveFiservBillingAddressSource(historicalDifferent), null);
assert.equal(getEffectiveFiservBillingAddress(historicalDifferent), null);
assert.equal(
  projectFiservMerchantReviewBusiness({
    autosaveData: historicalDifferent,
  }).rows.some((row) => row.canonicalFieldId === "billing_address_source"),
  false,
);

const normalizedSame = normalizeFiservBusinessLegalAddress({
  ...differingV3.business,
  legalAddressSameAsBusiness: true,
  billingAddressSource: "legal",
});
assert.equal(normalizedSame.billingAddressSource, undefined);
assert.deepEqual(normalizedSame.legalAddress, normalizedSame.businessAddress);
assert.equal(
  projectFiservMerchantReviewBusiness({
    autosaveData: {
      fiservApplicationFieldContractVersion: 3,
      business: normalizedSame,
    },
  }).rows.find((row) => row.canonicalFieldId === "billing_address_source")
    ?.value,
  "Same as business address",
);

// Historical getter outputs captured from base a1298690, before semantic adoption.
// These include actual legacy collection/options, not v3 fields with an older marker.
for (const [version, expected] of [
  [
    "legacy",
    "a69888fc2c941f88fda3d82cf197398b7e1af937758727eb1d9e33d01aa22ce5",
  ],
  [2, "146affd145d2be4bfa64e06473a30151ad65a9f75c5270d347412341cd54df90"],
] as const) {
  const fields = (["business", "owner", "processing", "bank"] as const).flatMap(
    (section) => getFiservFieldsBySection(section, version),
  );
  assert.equal(
    createHash("sha256").update(JSON.stringify(fields)).digest("hex"),
    expected,
  );
}

assert.equal(FISERV_V3_FIELD_DEFINITIONS.length, 46);
assert.equal(
  new Set(FISERV_V3_FIELD_DEFINITIONS.map((field) => field.id)).size,
  46,
);
assert.equal(getFiservFieldById("sale_transaction_method", 3), null);
for (const field of FISERV_V3_FIELD_DEFINITIONS) {
  assert.equal(
    getFiservFieldById(field.id, 3),
    field,
    `${field.id}: runtime getter must use semantic authority`,
  );
  assert.ok(field.valueType);
  assert.ok(field.normalization);
  assert.ok(field.sensitivity);
  assert.equal(field.contractVersion, 3);
  assert.deepEqual(Object.keys(field.consumers), [
    "merchant",
    "internal",
    "review",
    "pdf",
    "signing",
  ]);
}

const amountDefinition = getFiservV3FieldDefinition(
  "processing_average_ticket",
);
assert.throws(
  () => assertFiservV3FieldDefinition({ ...amountDefinition, unit: "percent" }),
  /processing_average_ticket: unit contradicts value type/,
);
assert.throws(
  () =>
    assertFiservV3FieldDefinition({
      ...amountDefinition,
      normalization: "digitsOnly",
    }),
  /processing_average_ticket: normalization contradicts value type/,
);
assert.throws(
  () =>
    assertFiservV3FieldDefinition({
      ...getFiservV3FieldDefinition("owner_ssn"),
      storageBoundary: "normal_packet_data",
    }),
  /owner_ssn: incompatible protected storage boundary/,
);
for (const fieldId of [
  "owner_date_of_birth",
  "owner_ssn",
  "bank_name",
  "bank_account_type",
  "bank_routing_number",
  "bank_account_number",
]) {
  assert.throws(
    () =>
      normalizeFiservNormalFieldValue({
        fieldId,
        value: "synthetic",
        contractVersion: 3,
      }),
    new RegExp(`${fieldId}: use the specialized protected writer`),
  );
}
assert.equal(
  normalizeFiservNormalFieldValue({
    fieldId: "processing_average_ticket",
    value: "$1,234.50",
    contractVersion: 3,
  }),
  "1234.50",
);
assert.equal(
  normalizeFiservNormalFieldValue({
    fieldId: "business_state",
    value: " az ",
    contractVersion: 3,
  }),
  "AZ",
);

for (const section of ["business", "owner", "processing"] as const) {
  assert.deepEqual(
    validateFiservPublicSection({
      section,
      values: {},
      contractVersion: 3,
      phase: "partial_save",
    }).fieldErrors,
    {},
  );
  assert.ok(
    Object.keys(
      validateFiservPublicSection({
        section,
        values: {},
        contractVersion: 3,
        phase: "completion",
      }).fieldErrors,
    ).length,
  );
}
assert.ok(
  validateFiservPublicSection({
    section: "business",
    values: { taxId: "invalid" },
    contractVersion: 3,
    phase: "partial_save",
  }).fieldErrors.taxId,
);
for (const phase of [
  "partial_save",
  "completion",
  "signed_readiness",
] as const) {
  assert.ok(
    validateFiservPublicSection({
      section: "processing",
      values: { currentlyProcessesCreditCards: "true", currentProcessor: "" },
      contractVersion: 3,
      phase,
    }).fieldErrors.currentProcessor,
  );
}
assert.equal(
  validateFiservPublicField({
    section: "business",
    fieldName: "billingAddressSource",
    value: "",
    values: { legalAddressSameAsBusiness: "false" },
    contractVersion: 3,
    phase: "partial_save",
  }),
  null,
);

console.log(
  "Fiserv v3 semantic authority, negative definitions, save phases, protected boundaries, and historical compatibility passed.",
);
