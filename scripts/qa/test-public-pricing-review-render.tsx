import assert from "node:assert/strict";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FOUR_MODEL_PRICING_REVISION,
  getFiservPricingPayload,
  getFiservPublicPricingDisclosure,
  getInitialFiservPricingValues,
  type FiservPricingMode,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
require.cache[require.resolve("@/modules/online-forms/actions")] = {
  exports: {
    submitPublicSubmissionSession: async () => {
      throw new Error("Render must not submit");
    },
  },
} as NodeJS.Module;
const { PublicFormReviewStep } =
  require("@/components/online-forms/public-form-review-step") as typeof import("@/components/online-forms/public-form-review-step");
const noop = () => undefined;
for (const prospective of [false, true]) {
  for (const mode of (prospective
    ? ["ic_plus", "flat_rate", "surcharge", "cash_discount"]
    : ["ic_plus", "flat_rate", "surcharge"]) as FiservPricingMode[]) {
    const revision = prospective ? FOUR_MODEL_PRICING_REVISION : undefined;
    const values = getInitialFiservPricingValues(mode, "fiserv_v3", revision);
    if (prospective && mode === "cash_discount") {
      values.credit_card_surcharge = "4.25";
      values.debit_card_transaction_fee = "0";
      values.dns_number = "001234-private-canary";
    }
    const pricing = getFiservPricingPayload(
      mode,
      values,
      "fiserv_v3",
      revision,
    ).pricingData;
    const disclosure = getFiservPublicPricingDisclosure(pricing)!;
    const renderReview = (
      signatureRequired = false,
      advancedRows = disclosure.advancedRows,
    ) => renderToStaticMarkup(
      <PublicFormReviewStep
        form={{
          slug: "packet/synthetic",
          productType: "payment_processing",
          packetPackage: "fiserv",
          signatureRequired,
          isApplicationDetailFullStandard: true,
        }}
        currentSession={{
          autosaveData: { fiservApplicationFieldContractVersion: 3 },
        }}
        bankSummary={null}
        ownerIdentitySummaries={[]}
        documentSummaries={[]}
        showPricing
        fiservPricingDisclosure={{ ...disclosure, advancedRows }}
        reviewLinks={[]}
        showReviewLinks={false}
        requestedDocuments={[]}
        showRequestedDocuments={false}
        showBankSection
        onEditBusiness={noop}
        onEditOwners={noop}
        onEditProcessing={noop}
        onEditBank={noop}
        onEditDocuments={noop}
        onBackToDocuments={noop}
      />,
    );
    const html = renderReview();
    assert.equal(html.includes("Pricing schedule"), prospective, mode);
    if (prospective) {
      assert.ok(html.includes(disclosure.modeLabel));
      for (const row of disclosure.coreRows) {
        assert.ok(html.includes(renderToStaticMarkup(<>{row.label}</>)), row.label);
        assert.ok(html.includes(row.value), row.value);
      }
      assert.match(html, /type="button"[^>]*aria-expanded="false"[^>]*>[\s\S]*?Advanced pricing/);
      assert.ok(html.includes(`— ${disclosure.advancedRows.length} fields`));
      for (const row of disclosure.advancedRows) {
        assert.equal(html.includes(renderToStaticMarkup(<>{row.label}</>)), false, `collapsed ${row.label}`);
      }
      const emptyHtml = renderReview(false, []);
      assert.equal(emptyHtml.includes("Advanced pricing"), false, "no empty toggle");
      const signedHtml = renderReview(true);
      assert.ok(signedHtml.includes("Advanced Pricing"));
      assert.equal(signedHtml.includes("View additional pricing details"), false);
      for (const row of disclosure.advancedRows) {
        assert.ok(signedHtml.includes(renderToStaticMarkup(<>{row.label}</>)), `signed shared ${row.label}`);
        assert.ok(signedHtml.includes(row.value), `signed shared ${row.value}`);
      }
      if (mode === "cash_discount") {
        assert.ok(html.includes("4.25%"));
        assert.ok(html.includes("$0.00"));
      }
    }
    for (const forbidden of [
      "Discount method",
      "PIN debit",
      "Accept EBT",
      "DNS number",
      "Internal settings",
      "001234-private-canary",
    ])
      assert.equal(html.includes(forbidden), false, forbidden);
  }
}
console.log(
  "Actual public Review render: all prospective core values visible, unsigned Advanced collapsed/empty omitted, signed shared rows retained, historical pricing hidden, internal fields absent.",
);
