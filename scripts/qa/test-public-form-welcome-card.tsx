import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PublicFormWelcomeSections } from "@/components/online-forms/public-form-welcome-sections";
import { FISERV_SIGNED_JOURNEY_STEPS } from "@/modules/online-forms/fiserv-signed-journey-steps";

Object.assign(globalThis, { React });

const baseForm = {
  slug: "packet/test-token",
  name: "Full Standard Application",
  publicTitle: "Merchant application",
  productType: "payment_processing",
  packetPackage: "fiserv",
  signatureRequired: true,
  isApplicationDetailFullStandard: true,
};

function renderWelcome(form: typeof baseForm) {
  return renderToStaticMarkup(
    <PublicFormWelcomeSections form={form} />,
  );
}

const signedMarkup = renderWelcome(baseForm);
assert.equal(
  (signedMarkup.match(/data-welcome-section-id=/g) ?? []).length,
  FISERV_SIGNED_JOURNEY_STEPS.length,
);
let previousLabelIndex = -1;
for (const { id, label } of FISERV_SIGNED_JOURNEY_STEPS) {
  assert.match(signedMarkup, new RegExp(`data-welcome-section-id="${id}"`));
  const labelIndex = signedMarkup.indexOf(label);
  assert.ok(labelIndex > previousLabelIndex, `${label} must render in order.`);
  previousLabelIndex = labelIndex;
}
assert.doesNotMatch(signedMarkup, /Processing profile/);

const neighboringForms = [
  {
    name: "unsigned Full Standard",
    form: { ...baseForm, signatureRequired: false },
  },
  {
    name: "reusable Fiserv",
    form: {
      ...baseForm,
      slug: "reusable-fiserv",
      isApplicationDetailFullStandard: false,
    },
  },
  {
    name: "legacy applications/new",
    form: {
      ...baseForm,
      isApplicationDetailFullStandard: false,
      signatureRequired: false,
    },
  },
  {
    name: "pre-application",
    form: {
      ...baseForm,
      packetPackage: "pre_application",
      isApplicationDetailFullStandard: false,
      signatureRequired: false,
    },
  },
  {
    name: "non-Fiserv signed",
    form: { ...baseForm, packetPackage: "legacy_processor" },
  },
];

for (const { name, form } of neighboringForms) {
  const markup = renderWelcome(form);
  assert.doesNotMatch(markup, /Pricing and terms/, name);
  assert.doesNotMatch(markup, /Adopt and sign/, name);
  assert.match(markup, /Processing profile/, name);
}

const preApplicationMarkup = renderWelcome(neighboringForms[3].form);
assert.match(preApplicationMarkup, /Business profile/);
assert.match(preApplicationMarkup, /Requested documents/);
assert.doesNotMatch(preApplicationMarkup, /Bank account/);

console.log(
  "Signed first-landing welcome renders the canonical eight steps while neighboring welcome cohorts remain unchanged.",
);
