import assert from "node:assert/strict";

import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { buildFiservCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/application-draft";
import {
  allocateFiservAnnualNetworkVolumes,
  annualizeFiservCurrency,
  formatFiservCurrency,
  formatFiservPercentage,
} from "@/modules/applications/fiserv-pdf-generation/transforms";
import {
  FISERV_V2_PRICING_CONTRACT,
  FISERV_V3_PRICING_CONTRACT,
  getFiservPricingPayload,
  getInitialFiservPricingValues,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

const bank = {
  bankName: "Upstream-only QA Bank",
  accountType: "checking" as const,
  routingNumber: "122105155",
  accountNumber: "000123456789",
};

function v3Draft(companyStructure = "Public Corporation", taxId = "12-3456789") {
  return getFiservDraftData({
    fiservApplicationFieldContractVersion: 3,
    business: {
      legalName: "Canonical Legal LLC",
      dba: "",
      taxId,
      companyStructure,
      legalAddressSameAsBusiness: false,
      billingAddressSource: "legal",
      businessAddress: { street: "1 Business Way", city: "Mesa", state: "AZ", zip: "85201" },
      legalAddress: { street: "2 Legal Way", city: "Phoenix", state: "AZ", zip: "85001" },
      phone: "6025550100",
      email: "business@example.test",
      businessStartDate: "2020-01-02",
      industry: "0742",
      productsServicesSold: "Synthetic diagnostics",
      stateFiled: "AZ",
    },
    owners: [{
      firstName: "Avery",
      lastName: "Signer",
      email: "owner@example.test",
      phone: "6025550101",
      homeAddress: { street: "3 Owner Way", city: "Tempe", state: "AZ", zip: "85281" },
      title: "President",
      ownershipPct: "100",
      role: "signer",
    }],
    ownersMeta: { hasAdditionalOwners25Pct: "yes" },
    processing: {
      grossMonthlySalesVolume: "100.005",
      averageTicket: "12.345",
      highestTicketAmount: "987.655",
      currentlyProcessesCreditCards: true,
      currentProcessor: "Prior Processor",
      cardAcceptanceMethod: "in_person_and_phone_or_manually_keyed",
      averageTransactionToDeliveryTimeframe: "31+ days",
      refundPolicyType: "Store credit",
    },
  });
}

const pricingValues = getInitialFiservPricingValues("ic_plus", FISERV_V3_PRICING_CONTRACT);
pricingValues.chargeback_retrieval_fee = "29.005";
pricingValues.transaction_fee = "0.105";
const v3Pricing = getFiservPricingPayload("ic_plus", pricingValues, FISERV_V3_PRICING_CONTRACT);

const canonical = buildFiservCanonicalValues({
  draft: v3Draft(),
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "123456789",
  primarySignerEmail: "signer@example.test",
  pricingData: v3Pricing.pricingData,
});
assert.equal(canonical["business.merchantName"], "Canonical Legal LLC");
assert.equal(canonical["business.billingAddress.source"], "legal");
assert.equal(canonical["business.billingAddress.street"], "2 Legal Way");
assert.equal(canonical["business.companyStructure.publicCorporation"], true);
assert.equal(canonical["business.companyStructure.privateCorporation"], false);
assert.equal(canonical["business.industry"], "0742");
assert.equal(canonical["contact.email"], "signer@example.test");
assert.equal(canonical["business.taxIdType.ein"], true);
assert.equal(canonical["business.taxIdType.ssn"], false);
assert.equal(canonical["processing.annualSales"], "1200.12");
assert.equal(canonical["processing.networkAnnualVolume.mcVisa"], "1020.10");
assert.equal(canonical["processing.networkAnnualVolume.discover"], "60.01");
assert.equal(canonical["processing.networkAnnualVolume.amex"], "120.01");
assert.deepEqual(
  ["swiped", "keyed", "pos", "mail", "phone", "internet"].map(
    (key) => canonical[`processing.transactionMethod.${key}`],
  ),
  ["50", "50", "50", "0", "50", "0"],
);
assert.equal(canonical["processing.fulfillment.thirtyOneToNinety"], "100");
assert.equal(canonical["processing.refund.exchange"], true);
assert.equal(canonical["pricing.chargebackRetrievalFee"], "29.005");
assert.equal(canonical["pricing.chargebackFee"], undefined);
assert.equal(canonical["pricing.retrievalFee"], undefined);

const sole = buildFiservCanonicalValues({
  draft: v3Draft("Sole Proprietor", "900-12-3456"),
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "900123456",
  pricingData: v3Pricing.pricingData,
});
assert.equal(sole["business.taxIdType.ein"], false);
assert.equal(sole["business.taxIdType.ssn"], true);

const surchargePricing = getFiservPricingPayload(
  "surcharge",
  getInitialFiservPricingValues("surcharge", FISERV_V3_PRICING_CONTRACT),
  FISERV_V3_PRICING_CONTRACT,
);
const surchargeCanonical = buildFiservCanonicalValues({
  draft: v3Draft(),
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "123456789",
  pricingData: surchargePricing.pricingData,
});
assert.equal(surchargeCanonical["pricing.mode"], "surcharge");
assert.equal(surchargeCanonical["pricing.icPlus.visaRate"], undefined);
assert.equal(surchargeCanonical["pricing.flatRate.visaRate"], undefined);

const additionalOwnerDraft = v3Draft();
additionalOwnerDraft.owners.push({
  ...additionalOwnerDraft.owners[0],
  firstName: "Second",
  lastName: "Deferred Owner",
  role: "signer",
});
const additionalOwnerCanonical = buildFiservCanonicalValues({
  draft: additionalOwnerDraft,
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "123456789",
  pricingData: v3Pricing.pricingData,
});
assert.equal(additionalOwnerCanonical["owner[].fullName"], "Avery Signer");
assert.equal(Object.keys(additionalOwnerCanonical).some((key) => key.includes("Guarantor")), false);

assert.equal(formatFiservCurrency("0.105"), "0.11");
assert.equal(formatFiservCurrency("12.344"), "12.34");
assert.equal(annualizeFiservCurrency("100.005"), "1200.12");
assert.equal(formatFiservPercentage("02.5000"), "2.5");
assert.deepEqual(allocateFiservAnnualNetworkVolumes("0.01"), {
  annual: "0.12",
  mcVisa: "0.10",
  discover: "0.01",
  amex: "0.01",
});

const v2Pricing = getFiservPricingPayload(
  "ic_plus",
  getInitialFiservPricingValues("ic_plus", FISERV_V2_PRICING_CONTRACT),
  FISERV_V2_PRICING_CONTRACT,
);
assert.throws(() => buildFiservCanonicalValues({
  draft: v3Draft(),
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "123456789",
  pricingData: v2Pricing.pricingData,
}));
assert.throws(() => buildFiservCanonicalValues({
  draft: getFiservDraftData({ fiservApplicationFieldContractVersion: 2 }),
  bank,
  ownerDateOfBirth: "1990-01-01",
  ownerSsn: "123456789",
  pricingData: v3Pricing.pricingData,
}));

console.log("Fiserv v3 canonical projection, exact arithmetic, TIN, and v3-only execution QA passed.");
