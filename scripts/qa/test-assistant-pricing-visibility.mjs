#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const {
  getAssistantMerchantPublicPricingVisibility
} = await import("../../modules/assistant/pricing-visibility.ts");

const forbiddenRawPricingKeys = [
  "pricingData",
  "rateMarkup",
  "midQualifiedRate",
  "nonQualifiedRate",
  "transactionFee",
  "monthlyFee",
  "annualFee",
  "gatewayFee",
  "chargebackFee",
  "pciComplianceFee",
  "pricingNotes"
];

function assertNoRawPricingPayload(value) {
  const serialized = JSON.stringify(value);

  for (const key of forbiddenRawPricingKeys) {
    assert.equal(
      serialized.includes(key),
      false,
      `serialized assistant visibility summary included raw pricing key ${key}`
    );
  }
}

const configuredFiservVisibility = getAssistantMerchantPublicPricingVisibility({
  packageKey: "fiserv",
  pricingState: "configured"
});

assert.deepEqual(
  {
    surface: configuredFiservVisibility.surface,
    state: configuredFiservVisibility.state
  },
  {
    surface: "merchant_public_review",
    state: "hidden"
  },
  "configured Fiserv pricing should be hidden on merchant public Review"
);
assert.match(
  configuredFiservVisibility.explanation,
  /internal Two of Swords pricing may still be configured/i,
  "Fiserv visibility should coexist with internal pricing configuration"
);
assertNoRawPricingPayload(configuredFiservVisibility);

const missingFiservVisibility = getAssistantMerchantPublicPricingVisibility({
  packageKey: "fiserv",
  pricingState: "missing"
});

assert.equal(
  missingFiservVisibility.state,
  "hidden",
  "missing Fiserv pricing should still report the current public Review visibility as hidden"
);

const unknownPackageVisibility = getAssistantMerchantPublicPricingVisibility({
  packageKey: "custom_future_package",
  pricingState: "configured"
});

assert.equal(
  unknownPackageVisibility.state,
  "unknown",
  "configured pricing must not automatically imply merchant public visibility for unaudited packages"
);
assert.match(
  unknownPackageVisibility.explanation,
  /Do not infer merchant visibility from internal pricing configuration/i
);
assertNoRawPricingPayload(unknownPackageVisibility);

const notRequiredVisibility = getAssistantMerchantPublicPricingVisibility({
  packageKey: "pre_application",
  pricingState: "not_required"
});

assert.equal(
  notRequiredVisibility.state,
  "not_applicable",
  "not_required pricing can be represented as not applicable"
);

const applicationReadModel = await readFile(
  new URL("../../modules/assistant/application-read-model.ts", import.meta.url),
  "utf8"
);
const onlineFormReadModel = await readFile(
  new URL("../../modules/assistant/online-form-read-model.ts", import.meta.url),
  "utf8"
);
const assistantTools = await readFile(
  new URL("../../modules/assistant/tools.ts", import.meta.url),
  "utf8"
);

assert.match(
  applicationReadModel,
  /pricingMerchantPublicVisibilityState/,
  "Application read model should expose merchant public pricing visibility state"
);
assert.match(
  applicationReadModel,
  /merchantPublicVisibility/,
  "Application pricing summary should expose a visibility summary"
);
assert.match(
  onlineFormReadModel,
  /pricingMerchantPublicVisibilityState/,
  "Online Form read model should expose merchant public pricing visibility state"
);
assert.match(
  onlineFormReadModel,
  /merchantPublicVisibility/,
  "Online Form pricing summary should expose a visibility summary"
);
assert.match(
  assistantTools,
  /merchant public Review pricing visibility summary/,
  "Application pricing tool description should expose the separate visibility contract"
);

console.log("Assistant pricing visibility deterministic checks passed.");
