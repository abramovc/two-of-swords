import assert from "node:assert/strict";

import { FISERV_SIGNED_JOURNEY_STEPS } from "@/modules/online-forms/fiserv-signed-journey-steps";
import { getPublicFormPacketSteps } from "@/modules/online-forms/public-form-packet-steps";

const baseInput = {
  activeStep: "business" as const,
  hasBusiness: false,
  hasOwners: false,
  hasProcessing: false,
  hasBank: false,
  requiresBank: true,
  hasDocumentsStep: true,
  documentsStepComplete: false,
  showPricing: true,
  signatureRequired: true,
  isApplicationDetailFullStandard: true,
  packetPackage: "fiserv",
};

const signedInitial = getPublicFormPacketSteps(baseInput);
assert.deepEqual(
  signedInitial.map(({ id, label }) => ({ id, label })),
  FISERV_SIGNED_JOURNEY_STEPS,
);
assert.deepEqual(
  signedInitial.map(({ status }) => status),
  [
    "current",
    "incomplete",
    "incomplete",
    "incomplete",
    "incomplete",
    "incomplete",
    "incomplete",
    "incomplete",
  ],
  "The initial Business page must use the full eight-step denominator.",
);

const signedReview = getPublicFormPacketSteps({
  ...baseInput,
  activeStep: "review",
  hasBusiness: true,
  hasOwners: true,
  hasProcessing: true,
  hasBank: true,
  documentsStepComplete: true,
});
assert.deepEqual(
  signedReview.map(({ status }) => status),
  [
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "current",
    "incomplete",
    "incomplete",
  ],
  "Review must remain stage 6 of the same eight-step journey.",
);

const unsignedFullStandard = getPublicFormPacketSteps({
  ...baseInput,
  signatureRequired: false,
});
assert.deepEqual(
  unsignedFullStandard.map(({ label }) => label),
  [
    "Business details",
    "Owner information",
    "Processing information",
    "Bank account",
    "Documents",
    "Review and submit",
    "Submit",
  ],
);

const reusable = getPublicFormPacketSteps({
  ...baseInput,
  isApplicationDetailFullStandard: false,
});
assert.deepEqual(reusable, unsignedFullStandard);

const legacyApplicationNew = getPublicFormPacketSteps({
  ...baseInput,
  isApplicationDetailFullStandard: false,
  signatureRequired: false,
});
assert.deepEqual(legacyApplicationNew, unsignedFullStandard);

const legacyPreApplication = getPublicFormPacketSteps({
  ...baseInput,
  isApplicationDetailFullStandard: false,
  packetPackage: "pre_application",
  requiresBank: false,
  signatureRequired: false,
});
assert.deepEqual(
  legacyPreApplication.map(({ label }) => label),
  [
    "Business details",
    "Owner information",
    "Processing information",
    "Documents",
    "Review application",
    "Submit",
  ],
);

const nonFiserv = getPublicFormPacketSteps({
  ...baseInput,
  packetPackage: "legacy_processor",
});
assert.deepEqual(
  nonFiserv.map(({ label }) => label),
  [
    "Business details",
    "Owner information",
    "Processing information",
    "Bank account",
    "Documents",
    "Review pricing & terms",
    "Submit",
  ],
);

for (const neighboringRail of [
  unsignedFullStandard,
  reusable,
  legacyApplicationNew,
  legacyPreApplication,
  nonFiserv,
]) {
  assert.equal(
    neighboringRail.some(({ id }) => id === "pricing" || id === "signing"),
    false,
  );
}

console.log(
  "Initial signed eight-step journey and neighboring public-rail regressions passed.",
);

// Completion and viewing are independent: every completed unsigned revisit
// must identify exactly the screen being viewed, including ordinary tabs.
for (const isApplicationDetailFullStandard of [true, false]) {
  for (const activeStep of ["business", "owners", "processing", "bank", "documents", "review"] as const) {
    const input = {
      ...baseInput,
      isApplicationDetailFullStandard,
      activeStep,
      signatureRequired: false,
      hasBusiness: true,
      hasOwners: true,
      hasProcessing: true,
      hasBank: true,
      documentsStepComplete: true,
    };
    const steps = getPublicFormPacketSteps(input);
    assert.deepEqual(steps.filter(step => step.status === "current").map(step => step.id), [activeStep]);
    for (const step of steps) {
      if (step.id !== activeStep && ["business", "owners", "processing", "bank", "documents"].includes(step.id)) {
        assert.equal(step.status, "complete", `Revisiting ${activeStep} must retain ${step.id} completion`);
      }
    }
    // Both canonical and compatibility signed rails retain their prior behavior.
    const signed = getPublicFormPacketSteps({ ...input, signatureRequired: true });
    if (activeStep !== "review") {
      assert.equal(signed.find(step => step.id === activeStep)?.status, "complete");
      assert.equal(signed.some(step => step.status === "current"), false);
    }
  }
}
const missingDocuments = getPublicFormPacketSteps({
  ...baseInput, signatureRequired: false, activeStep: "bank",
  hasBusiness: true, hasOwners: true, hasProcessing: true, hasBank: true,
});
assert.equal(missingDocuments.find(step => step.id === "bank")?.status, "current");
assert.equal(missingDocuments.find(step => step.id === "documents")?.status, "incomplete");
console.log("Unsigned revisits identify the viewed step; signed rails and incomplete requirements retain their status.");
