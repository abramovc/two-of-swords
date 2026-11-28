import { withFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import {
  InvalidFiservApplicationFieldContractError,
  assertMatchingFiservApplicationFieldContractVersions,
  getFiservApplicationFieldContractVersion,
  withCurrentFiservApplicationFieldContract,
} from "@/modules/applications/fiserv-field-contract-version";
import assert from "node:assert/strict";
import {
  deriveFiservSaleTransactionMethod,
  getEffectiveFiservDraftData,
  getFiservDraftData,
  hasConsistentFiservV2ProcessingDerivation,
} from "@/modules/applications/fiserv-draft";
import {
  normalizeFiservFieldValue,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";
import { getStandardPreApplicationDraftData } from "@/modules/applications/standard-pre-application-draft";
import { resolveFiservPublicSessionFieldContractVersion } from "@/modules/online-forms/fiserv-public-session-lineage";

const expectedDerivations = {
  in_person_only: {
    cardPresentSwipedInPerson: "100",
    keyed: "0",
    mailTelephoneOrder: "0",
    internetEcommerce: "0",
  },
  phone_or_manually_keyed_only: {
    cardPresentSwipedInPerson: "0",
    keyed: "100",
    mailTelephoneOrder: "0",
    internetEcommerce: "0",
  },
  online_ecommerce_only: {
    cardPresentSwipedInPerson: "0",
    keyed: "0",
    mailTelephoneOrder: "0",
    internetEcommerce: "100",
  },
  in_person_and_phone_or_manually_keyed: {
    cardPresentSwipedInPerson: "50",
    keyed: "50",
    mailTelephoneOrder: "0",
    internetEcommerce: "0",
  },
} as const;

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
assert.equal(
  resolveFiservPublicSessionFieldContractVersion({
    formSnapshot: withCurrentFiservApplicationFieldContract({}),
    autosaveData: withCurrentFiservApplicationFieldContract({}),
  }),
  3,
);
assert.equal(
  resolveFiservPublicSessionFieldContractVersion({
    applicationId: "00000000-0000-4000-8000-000000000001",
    applicationDraftData: withCurrentFiservApplicationFieldContract({}),
    formSnapshot: withCurrentFiservApplicationFieldContract({}),
    autosaveData: withCurrentFiservApplicationFieldContract({}),
  }),
  3,
);
assert.throws(
  () =>
    resolveFiservPublicSessionFieldContractVersion({
      applicationId: "00000000-0000-4000-8000-000000000001",
      applicationDraftData: withCurrentFiservApplicationFieldContract({}),
      formSnapshot: {},
      autosaveData: {},
    }),
  InvalidFiservApplicationFieldContractError,
);
assert.throws(
  () =>
    assertMatchingFiservApplicationFieldContractVersions({
      authority: withCurrentFiservApplicationFieldContract({}),
      mirrors: [{}],
    }),
  InvalidFiservApplicationFieldContractError,
);

for (const [choice, expected] of Object.entries(expectedDerivations)) {
  assert.deepEqual(
    deriveFiservSaleTransactionMethod(
      choice as keyof typeof expectedDerivations,
    ),
    expected,
  );
}

const v2Input = withCurrentFiservApplicationFieldContract({
  processing: {
    cardAcceptanceMethod: "in_person_and_phone_or_manually_keyed",
    saleTransactionMethod: {
      cardPresentSwipedInPerson: "99",
      keyed: "1",
      mailTelephoneOrder: "0",
      internetEcommerce: "0",
    },
    grossMonthlySalesVolume: "540000.00",
    averageTicket: "85.25",
    highestTicketAmount: "500.00",
    currentlyProcessesCreditCards: true,
    currentProcessor: "  Synthetic Processor  ",
    averageTransactionToDeliveryTimeframe: "0-7 days",
    refundPolicyType: "Refund within 30 days",
  },
});
const parsedV2 = getFiservDraftData(v2Input);
assert.equal(parsedV2.fiservApplicationFieldContractVersion, 3);
assert.equal(
  parsedV2.processing.cardAcceptanceMethod,
  "in_person_and_phone_or_manually_keyed",
);
assert.deepEqual(
  parsedV2.processing.saleTransactionMethod,
  expectedDerivations.in_person_and_phone_or_manually_keyed,
);
assert.equal(parsedV2.processing.averageTicket, "85.25");
assert.equal(parsedV2.processing.currentlyProcessesCreditCards, true);
assert.equal(parsedV2.processing.currentProcessor, "Synthetic Processor");
assert.equal(hasConsistentFiservV2ProcessingDerivation(v2Input), false);
assert.equal(
  hasConsistentFiservV2ProcessingDerivation({
    ...v2Input,
    processing: {
      ...v2Input.processing,
      saleTransactionMethod:
        expectedDerivations.in_person_and_phone_or_manually_keyed,
    },
  }),
  true,
);

const validV2Values = {
  cardAcceptanceMethod: "online_ecommerce_only",
  grossMonthlySalesVolume: "540000.00",
  averageTicket: "85.25",
  highestTicketAmount: "500.00",
  currentlyProcessesCreditCards: "false",
  currentProcessor: "",
  averageTransactionToDeliveryTimeframe: "0-7 days",
  refundPolicyType: "Refund within 30 days",
};
assert.deepEqual(
  validateFiservPublicSection({
    section: "processing",
    values: validV2Values,
    contractVersion: 2,
  }).fieldErrors,
  {},
);
for (const [fieldName, expectedErrorField] of [
  ["cardAcceptanceMethod", "cardAcceptanceMethod"],
  ["averageTicket", "averageTicket"],
  ["currentlyProcessesCreditCards", "currentlyProcessesCreditCards"],
] as const) {
  const result = validateFiservPublicSection({
    section: "processing",
    values: { ...validV2Values, [fieldName]: "" },
    contractVersion: 2,
  });
  assert.ok(result.fieldErrors[expectedErrorField]);
}
assert.ok(
  validateFiservPublicSection({
    section: "processing",
    values: { ...validV2Values, cardAcceptanceMethod: "invalid" },
    contractVersion: 2,
  }).fieldErrors.cardAcceptanceMethod,
);
assert.ok(
  validateFiservPublicSection({
    section: "processing",
    values: {
      ...validV2Values,
      currentlyProcessesCreditCards: "true",
      currentProcessor: "   ",
    },
    contractVersion: 2,
  }).fieldErrors.currentProcessor,
);
assert.equal(
  normalizeFiservFieldValue({
    value: "$1,234.50",
    normalization: "currencyString",
  }),
  "1234.50",
);

const staleProcessorInput = withCurrentFiservApplicationFieldContract({
  ...parsedV2,
  processing: {
    ...parsedV2.processing,
    currentlyProcessesCreditCards: false,
    currentProcessor: "Must be cleared",
  },
});
const parsedFalse = getFiservDraftData(staleProcessorInput);
assert.equal(parsedFalse.processing.currentlyProcessesCreditCards, false);
assert.equal(parsedFalse.processing.currentProcessor, "");
const effectiveFalse = getEffectiveFiservDraftData({
  draftData: parsedFalse,
  autosaveData: {
    ...parsedV2,
    processing: {
      ...parsedV2.processing,
      currentlyProcessesCreditCards: true,
      currentProcessor: "Stale Processor",
    },
  },
});
assert.equal(effectiveFalse.processing.currentlyProcessesCreditCards, false);
assert.equal(effectiveFalse.processing.currentProcessor, "");
// 746 removes autosave writeback. The retained pure historical projection above
// still proves that an explicit false/current-processor clear is preserved.

for (const testCase of [
  { draft: false, autosave: true, expected: true },
  { draft: true, autosave: false, expected: true },
  { draft: false, autosave: false, expected: false },
] as const) {
  const effective = getEffectiveFiservDraftData({
    draftData: {
      business: { legalAddressSameAsBusiness: testCase.draft },
    },
    autosaveData: {
      business: { legalAddressSameAsBusiness: testCase.autosave },
    },
  });
  assert.equal(
    effective.business.legalAddressSameAsBusiness,
    testCase.expected,
  );
}

for (const testCase of [
  { draft: false, autosave: true, expected: false },
  { draft: true, autosave: false, expected: true },
  { draft: null, autosave: true, expected: true },
  { draft: null, autosave: false, expected: false },
] as const) {
  const effective = getEffectiveFiservDraftData({
    draftData: withFiservApplicationFieldContractVersion({
      processing: {
        currentlyProcessesCreditCards: testCase.draft,
        currentProcessor: "Draft Processor",
      },
    }, 2),
    autosaveData: withFiservApplicationFieldContractVersion({
      processing: {
        currentlyProcessesCreditCards: testCase.autosave,
        currentProcessor: "Autosave Processor",
      },
    }, 2),
  });
  assert.equal(
    effective.processing.currentlyProcessesCreditCards,
    testCase.expected,
  );
  assert.equal(
    effective.processing.currentProcessor,
    testCase.expected
      ? testCase.draft === true
        ? "Draft Processor"
        : "Autosave Processor"
      : "",
  );
}

const literalLegacy = {
  processing: {
    saleTransactionMethod: {
      cardPresentSwipedInPerson: "10",
      keyed: "20",
      mailTelephoneOrder: "30",
      internetEcommerce: "40",
    },
  },
};
const parsedLegacy = getFiservDraftData(literalLegacy);
assert.equal(getFiservApplicationFieldContractVersion(parsedLegacy), "legacy");
assert.equal(parsedLegacy.processing.cardAcceptanceMethod, "");
assert.deepEqual(parsedLegacy.processing.saleTransactionMethod, {
  cardPresentSwipedInPerson: "10",
  keyed: "20",
  mailTelephoneOrder: "30",
  internetEcommerce: "40",
});

const standardFixture = getStandardPreApplicationDraftData({
  processing: {
    monthlyVolume: "45000.00",
    averageTicket: "85.25",
    cardPresent: "70",
    cardNotPresent: "20",
    motoKeyed: "10",
    fulfillmentTiming: "Same day",
  },
});
assert.deepEqual(standardFixture.processing, {
  monthlyVolume: "45000.00",
  averageTicket: "85.25",
  fulfillmentTiming: "Same day",
  cardPresent: "70",
  cardNotPresent: "20",
  motoKeyed: "10",
});

console.log("Fiserv v2 Processing contract deterministic QA passed.");
