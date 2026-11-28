import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  buildFiservSignedReviewProgressSteps,
  FiservSignedReviewJourney,
  FiservSignedReviewPricingAndTerms,
  FiservSignedReviewCompletion,
  getFiservSignedReviewPricingHistoryState,
  getFiservSignedReviewViewerHistoryState,
  resolveFiservSignedReviewHistoryView,
} from "@/components/online-forms/fiserv-signed-review-journey";
import { FISERV_SIGNED_JOURNEY_STEPS } from "@/modules/online-forms/fiserv-signed-journey-steps";

Object.assign(globalThis, { React });

assert.deepEqual(
  FISERV_SIGNED_JOURNEY_STEPS.map(({ label }) => label),
  [
    "Business details",
    "Owner information",
    "Processing information",
    "Bank account",
    "Documents",
    "Review application",
    "Pricing and terms",
    "Adopt and sign",
  ],
);
assert.deepEqual(
  buildFiservSignedReviewProgressSteps("review").map(({ status }) => status),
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
);
assert.deepEqual(
  buildFiservSignedReviewProgressSteps("pricing").map(({ status }) => status),
  [
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "current",
    "incomplete",
  ],
);
assert.deepEqual(
  buildFiservSignedReviewProgressSteps("signing").map(({ status }) => status),
  [
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "complete",
    "current",
  ],
);

const model = {
  application: {
    businessRows: [{ canonicalFieldId: "business_legal_name" as const, label: "Legal Business Name", value: "Synthetic Merchant LLC" }],
    ownerRows: [
      { label: "First Name", value: "Avery" },
      { label: "Last Name", value: "Signer" },
      { label: "Email", value: "avery@example.test" },
      { label: "Title", value: "President" },
      { label: "Date of Birth", value: "Date of birth saved" },
      { label: "Social Security Number", value: "SSN ending in 6789" },
    ],
    processingRows: [{ label: "Highest Ticket", value: "1000" }],
    bankRows: [
      { label: "Account", value: "Checking account ending in 4321" },
      { label: "Routing", value: "Routing ending in 9876" },
    ],
    requiredDocuments: [
      {
        requirementKey: "voided_check",
        label: "Voided check",
        received: true,
        filename: "voided-check.pdf",
      },
    ],
    reviewAcknowledged: true,
  },
  pricing: {
    mode: "ic_plus" as const,
    modeLabel: "IC Plus",
    modelLabel: "Fiserv v2 pricing",
    coreRows: [
      {
        key: "authorization_fee",
        label: "Authorization Fee",
        value: "$0.10",
      },
      {
        key: "application_fee",
        label: "Application Fee",
        value: "$0.00",
      },
      {
        key: "transaction_fee",
        label: "Transaction Fee",
        value: "$1.01",
      },
      { key: "visa_qualified", label: "Visa Discount", value: "0.50%" },
      {
        key: "mastercard_qualified",
        label: "Mastercard Discount",
        value: "0.50%",
      },
      {
        key: "discover_qualified",
        label: "Discover Discount",
        value: "0.50%",
      },
      { key: "amex_qualified", label: "Amex Discount", value: "0.50%" },
    ],
    advancedRows: [{ key: "batch_fee", label: "Batch Fee", value: "$0.30" }],
  },
  resources: [
    {
      resourceId: "fiserv-citizens-mpa",
      displayName: "Merchant Processing Application",
      legalTitle: "Merchant Processing Application",
      version: "v2905-2026",
      pageCount: 10,
      checksumSha256: "a".repeat(64),
    },
    {
      resourceId: "fiserv_program_guide",
      displayName: "Program Guide",
      legalTitle: "Merchant Services Program Terms and Conditions",
      version: "GenCP-KB-2907_PG_07.01.26",
      pageCount: 38,
      checksumSha256: "b".repeat(64),
    },
  ],
  presentationFingerprint: "c".repeat(64),
};
const continueAction = async () => ({ ok: true as const });
const signing = {
  signer: {
    name: "Avery Signer",
    email: "avery@example.test",
    title: "President",
  },
  signingContext: "Full Standard Application · Synthetic Merchant LLC",
  businessName: "Synthetic Merchant LLC",
  acknowledgment:
    "I am authorized to sign for this business and agree to use the name and initials above as my electronic signature.",
  suggestedInitials: "AS",
  snapshot: {
    id: "11111111-1111-4111-8111-111111111111",
    revision: 3,
  },
};
const submitSigningAction = async () => ({
  ok: true as const,
  replayed: false,
});

const reviewMarkup = renderToStaticMarkup(
  <FiservSignedReviewJourney
    token="safe-route-token"
    model={model}
    continueAction={continueAction}
  />,
);
assert.match(reviewMarkup, /data-testid="signed-review-journey-shell"/);
assert.match(reviewMarkup, /data-testid="signed-review-progress-rail"/);
assert.match(reviewMarkup, /data-testid="signed-review-mobile-progress"/);
assert.match(reviewMarkup, /Step 6 of 8/);
assert.match(reviewMarkup, /Review your application/);
assert.match(reviewMarkup, /data-testid="signed-review-screen-card"/);
assert.match(reviewMarkup, /data-testid="signed-review-accordions"/);
assert.equal((reviewMarkup.match(/aria-expanded="false"/g) ?? []).length, 5);
assert.match(reviewMarkup, /Business details/);
assert.match(reviewMarkup, /Synthetic Merchant LLC/);
// The collapsed summary must follow canonical identity even if copy changes.
const relabeledReviewMarkup = renderToStaticMarkup(
  <FiservSignedReviewJourney
    token="safe-route-token"
    model={{ ...model, application: { ...model.application, businessRows: [
      { canonicalFieldId: "business_legal_name", label: "Changed display copy", value: "Canonical Identity LLC" },
      { canonicalFieldId: "business_dba", label: "Legal Name", value: "Wrong label match" },
    ] } }}
    continueAction={continueAction}
  />,
);
assert.match(relabeledReviewMarkup, /Canonical Identity LLC/);
assert.doesNotMatch(relabeledReviewMarkup, /Wrong label match/);
assert.match(reviewMarkup, /Owner information/);
assert.match(reviewMarkup, /Processing profile/);
assert.match(reviewMarkup, /Bank account/);
assert.match(reviewMarkup, /Documents received/);
assert.match(reviewMarkup, /Avery Signer · President · avery@example.test/);
assert.match(reviewMarkup, /data-testid="signed-review-desktop-actions"/);
assert.match(reviewMarkup, /data-testid="signed-review-mobile-actions"/);
assert.match(reviewMarkup, /Continue to pricing/);
assert.match(reviewMarkup, /© 2026 Two of Swords/);
assert.doesNotMatch(reviewMarkup, />Change</);
assert.doesNotMatch(reviewMarkup, />Privacy<\/button>/);
assert.doesNotMatch(reviewMarkup, />Terms<\/button>/);
assert.doesNotMatch(reviewMarkup, /123-45-6789/);
assert.doesNotMatch(reviewMarkup, /aria-label="Three-step progress"/);

const pricingMarkup = renderToStaticMarkup(
  <FiservSignedReviewPricingAndTerms
    token="safe-route-token"
    model={model}
    pending={false}
    actionError={null}
    onBack={() => undefined}
    onContinue={() => undefined}
    onOpenViewer={() => undefined}
  />,
);
assert.match(pricingMarkup, /Review pricing and terms/);
assert.match(pricingMarkup, /Pricing model/);
assert.match(pricingMarkup, /IC Plus/);
assert.match(pricingMarkup, /Your pricing/);
assert.match(pricingMarkup, /Authorization Fee/);
assert.match(pricingMarkup, /Application Fee/);
assert.match(pricingMarkup, /Transaction Fee/);
assert.match(pricingMarkup, /Visa Discount/);
assert.match(pricingMarkup, /Mastercard Discount/);
assert.match(pricingMarkup, /Discover Discount/);
assert.match(pricingMarkup, /Amex Discount/);
assert.equal((pricingMarkup.match(/0\.50%/g) ?? []).length, 4);
assert.match(pricingMarkup, /\$0\.10/);
assert.match(pricingMarkup, /\$0\.00/);
assert.match(pricingMarkup, /\$1\.01/);
assert.match(pricingMarkup, /Advanced pricing/);
assert.match(pricingMarkup, /— 1 fields/);
assert.match(pricingMarkup, /type="button"[^>]*aria-expanded="false"[^>]*>[\s\S]*?Advanced pricing/);
assert.doesNotMatch(pricingMarkup, /Batch Fee/);
assert.doesNotMatch(pricingMarkup, /data-testid="signed-review-advanced-pricing"/);
assert.match(pricingMarkup, /Documents and terms/);
assert.match(pricingMarkup, /data-testid="signed-review-resource-rows"/);
assert.match(pricingMarkup, /Merchant Processing Application/);
assert.match(pricingMarkup, /Program Guide/);
assert.equal((pricingMarkup.match(/>View</g) ?? []).length, 2);
assert.equal((pricingMarkup.match(/>Download</g) ?? []).length, 2);
assert.match(pricingMarkup, /data-testid="signed-review-desktop-actions"/);
assert.match(pricingMarkup, /Continue to sign/);
assert.doesNotMatch(pricingMarkup, /type="checkbox"/);

const signingMarkup = renderToStaticMarkup(
  <FiservSignedReviewJourney
    token="safe-route-token"
    model={model}
    continueAction={continueAction}
    signing={signing}
    submitSigningAction={submitSigningAction}
  />,
);
assert.match(signingMarkup, /data-testid="signed-review-journey-shell"/);
assert.match(signingMarkup, /data-testid="signed-review-progress-rail"/);
assert.match(signingMarkup, /data-testid="signed-review-mobile-progress"/);
assert.match(signingMarkup, /Step 8 of 8/);
assert.match(signingMarkup, /Adopt and sign/);
assert.match(signingMarkup, /data-testid="signed-execution-form"/);
assert.match(signingMarkup, /data-testid="signed-execution-signer"/);
assert.match(signingMarkup, /Avery Signer/);
assert.match(signingMarkup, /President/);
assert.match(signingMarkup, /Full Standard Application · Synthetic Merchant LLC/);
assert.match(signingMarkup, /type="checkbox"/);
assert.equal((signingMarkup.match(/type="checkbox"/g) ?? []).length, 1);
assert.match(signingMarkup, /type="text"/);
assert.match(signingMarkup, /value="AS"/);
assert.match(signingMarkup, /Sign and submit/);
assert.doesNotMatch(signingMarkup, /Authorized officer|Authorized representative|Other/);
assert.doesNotMatch(signingMarkup, /type="password"|Download signed copy/);

const completionMarkup = renderToStaticMarkup(
  <FiservSignedReviewCompletion
    model={{
      businessName: "Synthetic Merchant LLC",
      applicationReference: "QA-472",
      signedBy: "Avery Signer · President",
      signedAt: "August 6, 2026 at 2:14 PM MST",
    }}
    signedCopyStatus="preparing"
    downloadSignedCopyAction={async () => ({ ok: true, downloadPath: "/signed-copy" })}
  />,
);
assert.match(completionMarkup, /data-testid="signed-execution-completion"/);
assert.match(completionMarkup, /Application signed and submitted/);
assert.match(completionMarkup, /Preparing your signed copy/);
assert.match(completionMarkup, /QA-472/);
assert.doesNotMatch(completionMarkup, /Download signed copy|Sign and submit/);

const readyCompletionMarkup = renderToStaticMarkup(
  <FiservSignedReviewCompletion
    model={{
      businessName: "Synthetic Merchant LLC",
      applicationReference: "QA-557",
      signedBy: "Avery Signer · President",
      signedAt: "August 7, 2026 at 10:00 AM EDT",
    }}
    signedCopyStatus="ready"
    downloadSignedCopyAction={async () => ({ ok: true, downloadPath: "/signed-copy" })}
  />,
);
assert.match(readyCompletionMarkup, /Full Standard Application/);
assert.match(readyCompletionMarkup, /Download signed copy/);
assert.match(readyCompletionMarkup, /type="submit"/);
assert.doesNotMatch(readyCompletionMarkup, /certificate|artifact version/i);

const issueCompletionMarkup = renderToStaticMarkup(
  <FiservSignedReviewCompletion
    model={{
      businessName: "Synthetic Merchant LLC",
      applicationReference: "QA-557",
      signedBy: "Avery Signer · President",
      signedAt: "August 7, 2026 at 10:00 AM EDT",
    }}
    signedCopyStatus="issue"
    downloadSignedCopyAction={async () => ({ ok: true, downloadPath: "/signed-copy" })}
    publicContact={{
      contactName: "Synthetic Agent",
      contactEmail: "agent@example.test",
    }}
  />,
);
assert.match(
  issueCompletionMarkup,
  /Your signed copy is taking longer than expected/,
);
assert.match(issueCompletionMarkup, /still signed and submitted/);
assert.match(issueCompletionMarkup, /agent@example.test/);
assert.doesNotMatch(issueCompletionMarkup, /Download signed copy|Sign and submit/);

assert.deepEqual(resolveFiservSignedReviewHistoryView(null), {
  step: "review",
  viewerResourceId: null,
});
const pricingHistoryState = getFiservSignedReviewPricingHistoryState({
  nextInternalState: "preserved",
});
assert.deepEqual(resolveFiservSignedReviewHistoryView(pricingHistoryState), {
  step: "pricing",
  viewerResourceId: null,
});
const viewerHistoryState = getFiservSignedReviewViewerHistoryState({
  state: pricingHistoryState,
  resourceId: "fiserv_program_guide",
});
assert.deepEqual(resolveFiservSignedReviewHistoryView(viewerHistoryState), {
  step: "pricing",
  viewerResourceId: "fiserv_program_guide",
});
assert.deepEqual(resolveFiservSignedReviewHistoryView(pricingHistoryState), {
  step: "pricing",
  viewerResourceId: null,
});

const journeySource = readFileSync(
  "components/online-forms/fiserv-signed-review-journey.tsx",
  "utf8",
);
assert.equal(
  (journeySource.match(/addEventListener\("popstate"/g) ?? []).length,
  1,
);
assert.equal(
  (journeySource.match(/removeEventListener\("popstate"/g) ?? []).length,
  1,
);

console.log(
  "Fiserv signed-Review v0 structure, exact resources, signing, Completion, and single-owner history checks passed.",
);
