import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PublicFormConfirmationStep } from "@/components/online-forms/public-form-confirmation-step";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import {
  isApplicationDetailFullStandard,
  resolvePublicPacketCompletionSession,
} from "@/modules/online-forms/full-standard-public-application";
import { handleFullStandardSubmittedSiblingPreflight } from "@/modules/online-forms/full-standard-public-submission-action-core";

Object.assign(globalThis, { React });

const packetPageSource = readFileSync(
  "app/forms/packet/[token]/page.tsx",
  "utf8",
);
assert.match(
  packetPageSource,
  /resolveFiservSignedReviewBaseRoute/,
  "The base packet route must use the signed-Review routing decision before reopening editable intake.",
);
assert.match(
  packetPageSource,
  /isApplicationDetailFullStandardLink\s*&&\s*link\.setupSnapshot\.signatureRequired === true\s*&&\s*currentSession/,
  "Signed Review routing must require both applications_detail provenance and an explicit signature requirement.",
);
assert.doesNotMatch(packetPageSource, /getStrictCurrentFiservSignedReviewSnapshot/);

const submittedAt = new Date("2026-08-05T00:00:00.000Z");
const signedSnapshot = {
  sourceType: "individual_packet" as const,
  sourceLabel: "Fiserv packet",
  productType: "payment_processing",
  packetPackage: "fiserv",
  signatureRequired: true,
  sourceMetadata: {
    createdFrom: "applications_detail" as const,
    mode: "individual_packet" as const,
  },
};
const unsignedSnapshot = {
  ...signedSnapshot,
  signatureRequired: false,
};
const legacySnapshot = {
  ...signedSnapshot,
  sourceMetadata: {
    createdFrom: "applications_new" as const,
    mode: "individual_packet" as const,
  },
};
const correctedLegacySnapshot = {
  ...legacySnapshot,
  signatureRequired: false,
};
const inProgressSession = { id: "current", status: "in_progress" };
const submittedSession = {
  id: "submitted",
  status: "submitted",
  submittedAt,
};

const signedSiblingSelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: signedSnapshot,
  currentSession: inProgressSession,
  submittedSession,
});
assert.deepEqual(signedSiblingSelection, {
  unavailable: true,
  effectiveSession: null,
});

const signedNoCookieSelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: signedSnapshot,
  currentSession: null,
  submittedSession,
});
assert.deepEqual(signedNoCookieSelection, {
  unavailable: true,
  effectiveSession: null,
});

const signedCurrentSelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: signedSnapshot,
  currentSession: submittedSession,
  submittedSession: null,
});
assert.deepEqual(signedCurrentSelection, {
  unavailable: true,
  effectiveSession: null,
});

const unsignedSelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: unsignedSnapshot,
  currentSession: null,
  submittedSession,
});
assert.equal(unsignedSelection.unavailable, false);
assert.equal(unsignedSelection.effectiveSession, submittedSession);

const legacySelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: legacySnapshot,
  currentSession: inProgressSession,
  submittedSession,
});
assert.equal(legacySelection.unavailable, false);
assert.equal(legacySelection.effectiveSession, submittedSession);

assert.equal(
  isApplicationDetailFullStandard({
    sourceType: "individual_packet",
    setupSnapshot: correctedLegacySnapshot,
  }),
  false,
  "Corrected applications_new packets must remain outside the signed Review cohort.",
);
const correctedLegacySelection = resolvePublicPacketCompletionSession({
  sourceType: "individual_packet",
  setupSnapshot: correctedLegacySnapshot,
  currentSession: inProgressSession,
  submittedSession,
});
assert.equal(correctedLegacySelection.unavailable, false);
assert.equal(correctedLegacySelection.effectiveSession, submittedSession);

const unavailableState = handleFullStandardSubmittedSiblingPreflight(
  {
    slug: "packet/signed",
    signatureRequired: true,
    hasSubmittedSibling: true,
  },
  {
    unavailableMessage: "unavailable",
    redirectToSubmitted: () => {
      throw new Error("signed sibling must not redirect");
    },
  },
);
assert.deepEqual(unavailableState, {
  handled: true,
  state: { formError: "unavailable" },
});

for (const signatureRequired of [false, null]) {
  let redirectedSlug: string | null = null;

  assert.throws(
    () =>
      handleFullStandardSubmittedSiblingPreflight(
        {
          slug: "packet/submitted",
          signatureRequired,
          hasSubmittedSibling: true,
        },
        {
          unavailableMessage: "unavailable",
          redirectToSubmitted: (slug) => {
            redirectedSlug = slug;
            throw new Error("redirected");
          },
        },
      ),
    /redirected/,
  );
  assert.equal(redirectedSlug, "packet/submitted");
}

const confirmationSession = {
  email: "merchant@example.test",
  firstName: "Avery",
  lastName: "Merchant",
  autosaveData: {
    business: { legalName: "Example Merchant LLC" },
    owners: [
      {
        firstName: "Avery",
        lastName: "Merchant",
        email: "merchant@example.test",
      },
    ],
  },
  submittedAt,
};
const confirmationForm = {
  slug: "packet/confirmation",
  name: "Fiserv packet",
  publicTitle: "Full Standard Application packet",
  productType: "payment_processing",
  packetPackage: "fiserv",
  applicationReference: "QA-REFERENCE",
  isApplicationDetailFullStandard: true,
};
const unsignedMarkup = renderToStaticMarkup(
  <PublicFormConfirmationStep
    form={{ ...confirmationForm, signatureRequired: false }}
    currentSession={confirmationSession}
  />,
);
assert.match(unsignedMarkup, /submitted to Two of Swords/);
assert.match(unsignedMarkup, /Application reference/);
assert.match(unsignedMarkup, /Submitted by/);
assert.match(unsignedMarkup, /Next steps/);

const occurrence = getApplicationSubmissionOccurrence("application", {
  id: "original-session", convertedApplicationId: "application", submittedAt,
  firstName: "Original", lastName: "Participant", email: "original@example.test",
});
const canonicalMarkup = renderToStaticMarkup(
  <PublicFormConfirmationStep
    form={{ ...confirmationForm, signatureRequired: false }}
    acceptedSubmission={occurrence}
    currentSession={{ ...confirmationSession, firstName: "Later", lastName: "Editor",
      autosaveData: { owners: [{ firstName: "Later", lastName: "Editor" }] },
      submittedAt: new Date("2030-01-01T00:00:00Z") }}
  />,
);
assert.match(canonicalMarkup, /Original Participant/);
assert.doesNotMatch(canonicalMarkup, /Later Editor|2030/);
assert.equal(getApplicationSubmissionOccurrence("other", {
  id: "original-session", convertedApplicationId: "application", submittedAt,
}), null);
assert.equal(getApplicationSubmissionOccurrence("application", {
  id: "original-session", convertedApplicationId: "application", submittedAt: null,
}), null);

const signedMarkup = renderToStaticMarkup(
  <PublicFormConfirmationStep
    form={{ ...confirmationForm, signatureRequired: true }}
    currentSession={confirmationSession}
  />,
);
assert.doesNotMatch(signedMarkup, /submitted to Two of Swords/);
assert.doesNotMatch(signedMarkup, /Application reference/);
assert.doesNotMatch(signedMarkup, /Submitted by/);
assert.doesNotMatch(signedMarkup, /Next steps/);
assert.doesNotMatch(signedMarkup, /Application submitted/);
assert.match(signedMarkup, /This application link is unavailable/);

const legacyMarkup = renderToStaticMarkup(
  <PublicFormConfirmationStep
    form={{
      ...confirmationForm,
      signatureRequired: true,
      isApplicationDetailFullStandard: false,
    }}
    currentSession={confirmationSession}
  />,
);
assert.match(legacyMarkup, /Application submitted/);
assert.match(legacyMarkup, /submitted for review/);

const correctedLegacyMarkup = renderToStaticMarkup(
  <PublicFormConfirmationStep
    form={{
      ...confirmationForm,
      signatureRequired: false,
      isApplicationDetailFullStandard: false,
    }}
    currentSession={confirmationSession}
  />,
);
assert.match(correctedLegacyMarkup, /Application submitted/);
assert.match(correctedLegacyMarkup, /submitted for review/);
assert.doesNotMatch(correctedLegacyMarkup, /This application link is unavailable/);

console.log(
  "Full Standard submitted-session routing and unsigned-only confirmation checks passed.",
);
