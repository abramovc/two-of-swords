import assert from "node:assert/strict";

import {
  canCreateFullStandardDraftPilot,
  getFullStandardDraftDefaultPricing,
} from "@/modules/applications/full-standard-draft-pilot";
import { FISERV_V3_PRICING_CONTRACT } from "@/modules/pricing/fiserv-v2-pricing-contract";

const allowedUserId = "a3fbaaa1-9635-4f86-920f-a66d1125cf3c";
const otherUserId = "88b27fb6-e859-45b5-8259-5a1a9b85db99";

assert.equal(
  canCreateFullStandardDraftPilot(otherUserId, {
    NODE_ENV: "development",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(otherUserId, {
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(otherUserId, {
    NODE_ENV: "production",
    VERCEL_ENV: "development",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(allowedUserId, {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(allowedUserId, {
    NODE_ENV: "production",
    FULL_STANDARD_DRAFT_PILOT_ENABLED: "0",
    FULL_STANDARD_DRAFT_PILOT_USER_IDS: allowedUserId,
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(allowedUserId, {
    NODE_ENV: "production",
    FULL_STANDARD_DRAFT_PILOT_ENABLED: "1",
    FULL_STANDARD_DRAFT_PILOT_USER_IDS: "",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(allowedUserId, {
    NODE_ENV: "production",
    FULL_STANDARD_DRAFT_PILOT_ENABLED: "1",
    FULL_STANDARD_DRAFT_PILOT_USER_IDS: "not-a-user-id",
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(allowedUserId, {
    NODE_ENV: "production",
    FULL_STANDARD_DRAFT_PILOT_ENABLED: "1",
    FULL_STANDARD_DRAFT_PILOT_USER_IDS: `${allowedUserId}, ${otherUserId}`,
  }),
  true,
);
assert.equal(
  canCreateFullStandardDraftPilot(otherUserId, {
    NODE_ENV: "production",
    FULL_STANDARD_DRAFT_PILOT_ENABLED: "1",
    FULL_STANDARD_DRAFT_PILOT_USER_IDS: allowedUserId,
  }),
  true,
);

const pricing = getFullStandardDraftDefaultPricing();

assert.equal(pricing.pricingMode, "custom");
assert.equal(pricing.selectedPricingTemplateKey, null);
assert.equal(pricing.modifiedFromTemplate, false);
assert.equal(pricing.pricingData.fiservPricingMode, "ic_plus");
assert.equal(pricing.pricingData.pricingContract, "fiserv_v2");
assert.equal(pricing.pricingData.authorization_fee, "0.10");
assert.equal(pricing.pricingData.visa_qualified, "0.50");

const currentPricing = getFullStandardDraftDefaultPricing(
  FISERV_V3_PRICING_CONTRACT,
);
assert.equal(currentPricing.pricingData.pricingContract, "fiserv_v3");
assert.equal(currentPricing.pricingData.chargeback_retrieval_fee, "25.00");
assert.equal("chargeback_fee" in currentPricing.pricingData, false);
assert.equal("retrieval" in currentPricing.pricingData, false);

assert.equal(canCreateFullStandardDraftPilot("invalid", { VERCEL_ENV: "production" }), false);
console.log("Canonical creator access and default pricing checks passed.");
