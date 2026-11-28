import assert from "node:assert/strict";

import {
  getFiservDraftDataWithInitializedOwnerOne,
  getInitialFiservDraftData,
} from "@/modules/applications/fiserv-draft";
import {
  getFullStandardSetupReadiness,
  isFullStandardSetupComplete,
  type FullStandardSetupBlockerCode,
} from "@/modules/applications/full-standard-setup";
import { getSafeFullStandardSetupPersistenceDiagnostic } from "@/modules/applications/full-standard-setup-diagnostics";
import { isFullStandardSetupLifecycleEligible } from "@/modules/applications/full-standard-setup-eligibility";
import { fiservPolicy } from "@/modules/package-policy";
import {
  FISERV_V3_PRICING_CONTRACT,
  getFiservPricingPayload,
  getInitialFiservPricingValues,
  validateFiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

function blockerCodes(
  input: Parameters<typeof getFullStandardSetupReadiness>[0],
) {
  return getFullStandardSetupReadiness(input).blockers.map(
    (blocker) => blocker.code,
  );
}

const readyInput = {
  hasPacketSetup: true,
  packetPackage: "fiserv",
  signatureRequired: true,
  primarySignerRecipientId: "primary-signer-not-sort-zero",
  primarySigner: {
    firstName: "Avery",
    lastName: "Signer",
    email: "avery@example.test",
  },
  primarySignerScopeInvalid: false,
  signerIsOwner: true,
  configuredOwnerCount: 1,
  ownerOneInitializedAt: new Date("2026-07-31T00:00:00.000Z"),
} as const;

assert.equal(getFullStandardSetupReadiness(readyInput).ready, true);
assert.equal(
  isFullStandardSetupComplete({
    readiness: getFullStandardSetupReadiness(readyInput),
    legalBusinessName: "Example Merchant LLC",
  }),
  true,
);
assert.equal(
  isFullStandardSetupComplete({
    readiness: getFullStandardSetupReadiness(readyInput),
    legalBusinessName: " ",
  }),
  false,
);

const diagnosticError = Object.assign(new Error("owner@example.test"), {
  cause: {
    code: "23505",
    constraint: "application_recipients_application_sort_order_idx",
    message: "sensitive setup value",
  },
});
const safeDiagnostic = getSafeFullStandardSetupPersistenceDiagnostic(diagnosticError);
assert.deepEqual(safeDiagnostic, {
  errorClass: "Error",
  databaseCode: "23505",
  databaseConstraint: "application_recipients_application_sort_order_idx",
});
assert.equal(JSON.stringify(safeDiagnostic).includes("owner@example.test"), false);
assert.equal(JSON.stringify(safeDiagnostic).includes("sensitive setup value"), false);

const validPricing = validateFiservPricingPayload(
  getFiservPricingPayload(
    "ic_plus",
    getInitialFiservPricingValues("ic_plus", FISERV_V3_PRICING_CONTRACT),
    FISERV_V3_PRICING_CONTRACT,
  ),
).pricing;
assert.ok(validPricing);
const historicalPricing = validateFiservPricingPayload(
  getFiservPricingPayload("ic_plus", getInitialFiservPricingValues("ic_plus")),
).pricing!;

const eligibleLifecycleInput = {
  draftData: { fiservApplicationFieldContractVersion: 3 },
  archivedAt: null,
  status: "draft",
  merchantId: null,
  packetPackage: "fiserv",
  signatureRequired: true,
  pricing: validPricing,
  hasIndividualPacketCompletionLink: false,
  hasPublicSubmissionSession: false,
  hasPublicPacketProgress: false,
} as const;

assert.equal(isFullStandardSetupLifecycleEligible(eligibleLifecycleInput), true);
assert.equal(
  isFullStandardSetupLifecycleEligible({
    ...eligibleLifecycleInput,
    draftData: {},
    pricing: historicalPricing,
  }),
  false,
);
assert.equal(
  isFullStandardSetupLifecycleEligible({
    ...eligibleLifecycleInput,
    draftData: {},
    pricing: historicalPricing,
    signatureRequired: false,
  }),
  true,
);
assert.equal(
  isFullStandardSetupLifecycleEligible({
    ...eligibleLifecycleInput,
    signatureRequired: false,
  }),
  true,
);
[
  { archivedAt: new Date() },
  { status: "submitted" },
  { merchantId: "merchant-in-public-lifecycle" },
  { packetPackage: "pre_application" },
  { signatureRequired: null },
  { hasIndividualPacketCompletionLink: true },
  { hasPublicSubmissionSession: true },
  { hasPublicPacketProgress: true },
  {
    pricing: {
      ...validPricing,
      pricingData: { fiservPricingMode: "ic_plus" },
    },
  },
].forEach((override) => {
  assert.equal(
    isFullStandardSetupLifecycleEligible({ ...eligibleLifecycleInput, ...override }),
    false,
  );
});
assert.deepEqual(blockerCodes({ ...readyInput, configuredOwnerCount: 2 }), [
  "configured_owner_count_invalid",
]);
assert.deepEqual(blockerCodes({ ...readyInput, configuredOwnerCount: 3 }), [
  "configured_owner_count_invalid",
]);
assert.deepEqual(blockerCodes({ ...readyInput, configuredOwnerCount: 0 }), [
  "configured_owner_count_invalid",
]);
assert.deepEqual(blockerCodes({ ...readyInput, configuredOwnerCount: null }), [
  "configured_owner_count_missing",
]);
assert.deepEqual(
  blockerCodes({
    ...readyInput,
    hasPacketSetup: false,
    packetPackage: null,
    signatureRequired: null,
    primarySignerRecipientId: null,
    primarySigner: null,
    signerIsOwner: null,
    configuredOwnerCount: null,
    ownerOneInitializedAt: null,
  }),
  [
    "packet_setup_missing",
    "full_standard_setup_unsupported",
    "signature_policy_unspecified",
    "primary_signer_not_selected",
    "signer_is_owner_unspecified",
    "configured_owner_count_missing",
  ],
);
assert.deepEqual(
  blockerCodes({
    ...readyInput,
    primarySignerScopeInvalid: true,
    primarySigner: null,
  }),
  ["primary_signer_scope_invalid"],
);
assert.deepEqual(
  blockerCodes({
    ...readyInput,
    primarySigner: {
      firstName: "",
      lastName: "Signer",
      email: "avery@example.test",
    },
  }),
  ["primary_signer_incomplete"],
);
assert.deepEqual(
  blockerCodes({
    ...readyInput,
    signerIsOwner: false,
    ownerOneInitializedAt: null,
  }),
  ["signer_is_owner_not_enabled"],
);
assert.deepEqual(
  blockerCodes({
    ...readyInput,
    signerIsOwner: true,
    ownerOneInitializedAt: null,
  }),
  ["owner_one_initialization_pending"],
);

const deterministicCodes = blockerCodes({
  ...readyInput,
  signatureRequired: false,
  primarySigner: {
    firstName: "",
    lastName: "",
    email: "",
  },
  signerIsOwner: null,
  configuredOwnerCount: 4,
});
assert.deepEqual(deterministicCodes, [
  "primary_signer_incomplete",
  "signer_is_owner_unspecified",
  "configured_owner_count_invalid",
]);
assert.equal(new Set(deterministicCodes).size, deterministicCodes.length);
assert.equal(
  deterministicCodes.includes(
    "pricing_configuration_missing" as FullStandardSetupBlockerCode,
  ),
  false,
);
assert.equal(
  JSON.stringify(getFullStandardSetupReadiness({
    ...readyInput,
    primarySigner: {
      ...readyInput.primarySigner,
      firstName: "sensitive-entered-value",
    },
  })).includes("sensitive-entered-value"),
  false,
);

assert.equal(
  fiservPolicy.fullStandardSetup?.signerTitleRequirement,
  "not_required",
);

const initialCreationModel = getInitialFiservDraftData({
  businessDba: "Example DBA",
  recipient: {
    firstName: "Avery",
    lastName: "Signer",
    email: "avery@example.test",
  },
});
assert.equal(initialCreationModel.owners[0].firstName, "Avery");
assert.equal(initialCreationModel.owners[0].lastName, "Signer");
assert.equal(initialCreationModel.owners[0].email, "avery@example.test");
assert.equal(initialCreationModel.owners[0].title, "");
assert.equal(initialCreationModel.owners[0].dateOfBirth, "");
assert.equal(initialCreationModel.owners[0].ssn, "");
assert.equal(
  initialCreationModel.fiservApplicationFieldContractVersion,
  undefined,
);

const v2InitialCreationModel = getInitialFiservDraftData({
  businessDba: "Example DBA",
  recipient: {
    firstName: "Avery",
    lastName: "Signer",
    email: "avery@example.test",
  },
  contractVersion: 2,
});
assert.equal(v2InitialCreationModel.fiservApplicationFieldContractVersion, 2);

const blankOwner = getInitialFiservDraftData({
  businessDba: "Example DBA",
  recipient: {
    firstName: "Avery",
    lastName: "Signer",
    email: "avery@example.test",
  },
  signerIsOwner: false,
  signerTitle: "Managing member",
});
assert.equal(blankOwner.owners[0].firstName, "");
assert.equal(blankOwner.owners[0].title, "");

const preservedOwner = getFiservDraftDataWithInitializedOwnerOne({
  currentDraftData: {
    owners: [
      {
        firstName: "Merchant",
        lastName: "",
        email: "",
        title: "",
        dateOfBirth: "never-copy-this",
        ssn: "never-copy-this",
      },
    ],
  },
  signer: {
    firstName: "Avery",
    lastName: "Signer",
    email: "avery@example.test",
    signerTitle: "Managing member",
  },
});
assert.equal(preservedOwner.owners[0].firstName, "Merchant");
assert.equal(preservedOwner.owners[0].lastName, "Signer");
assert.equal(preservedOwner.owners[0].email, "avery@example.test");
assert.equal(preservedOwner.owners[0].title, "Managing member");
assert.equal(preservedOwner.owners[0].dateOfBirth, "");
assert.equal(preservedOwner.owners[0].ssn, "");

console.log("Full Standard setup readiness checks passed.");
