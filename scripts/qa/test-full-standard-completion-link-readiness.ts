import assert from "node:assert/strict";

import {
  getFullStandardCompletionLinkReadiness,
} from "@/modules/applications/full-standard-completion-link-readiness";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";

const pricing = getFullStandardDraftDefaultPricing("fiserv_v3");
const historicalPricing = getFullStandardDraftDefaultPricing("fiserv_v2");

const readyInput = {
  draftData: { fiservApplicationFieldContractVersion: 3 },
  setup: {
    hasPacketSetup: true,
    packetPackage: "fiserv",
    signatureRequired: true,
    primarySignerRecipientId: "primary-signer",
    primarySigner: {
      firstName: "Avery",
      lastName: "Signer",
      email: "avery@example.test",
    },
    primarySignerScopeInvalid: false,
    signerIsOwner: true,
    configuredOwnerCount: 1,
    ownerOneInitializedAt: new Date("2026-08-04T00:00:00.000Z"),
  },
  legalBusinessName: "Example Merchant LLC",
  pricing,
  archivedAt: null,
  status: "draft",
  merchantId: null,
  hasPublicSubmissionSession: false,
  hasSigningCeremony: false,
  hasSigningInputSnapshot: false,
  owner: {
    name: "Application Owner",
    email: "owner@example.test",
    membershipActive: true,
  },
} as const;

function codes(input: Parameters<typeof getFullStandardCompletionLinkReadiness>[0]) {
  return getFullStandardCompletionLinkReadiness(input).blockers.map((blocker) => blocker.code);
}

assert.equal(getFullStandardCompletionLinkReadiness(readyInput).ready, true);
assert.equal(
  getFullStandardCompletionLinkReadiness({
    ...readyInput,
    setup: { ...readyInput.setup, signatureRequired: false },
  }).ready,
  true,
);
assert.equal(
  getFullStandardCompletionLinkReadiness({
    ...readyInput,
    draftData: { fiservApplicationFieldContractVersion: 2 },
    pricing: historicalPricing,
  }).ready,
  false,
);
assert.equal(
  getFullStandardCompletionLinkReadiness({
    ...readyInput,
    draftData: { fiservApplicationFieldContractVersion: 2 },
    pricing: historicalPricing,
    setup: { ...readyInput.setup, signatureRequired: false },
  }).ready,
  true,
);

assert.equal(
  getFullStandardCompletionLinkReadiness({
    ...readyInput,
    setup: {
      ...readyInput.setup,
      primarySigner: { ...readyInput.setup.primarySigner, email: "not-an-email" },
    },
  }).ready,
  true,
);

[
  { name: "title absent", input: readyInput },
  {
    name: "legal name missing",
    input: { ...readyInput, legalBusinessName: " " },
    code: "legal_business_name_missing",
  },
  {
    name: "first name missing",
    input: { ...readyInput, setup: { ...readyInput.setup, primarySigner: { ...readyInput.setup.primarySigner, firstName: "" } } },
  },
  {
    name: "last name missing",
    input: { ...readyInput, setup: { ...readyInput.setup, primarySigner: { ...readyInput.setup.primarySigner, lastName: "" } } },
  },
  {
    name: "email invalid",
    input: { ...readyInput, setup: { ...readyInput.setup, primarySigner: { ...readyInput.setup.primarySigner, email: "invalid" } } },
  },
  {
    name: "primary signer missing",
    input: { ...readyInput, setup: { ...readyInput.setup, primarySignerRecipientId: null, primarySigner: null } },
  },
  {
    name: "signer outside application",
    input: { ...readyInput, setup: { ...readyInput.setup, primarySignerScopeInvalid: true, primarySigner: null } },
    code: "primary_signer_scope_invalid",
  },
  {
    name: "signer is not owner",
    input: { ...readyInput, setup: { ...readyInput.setup, signerIsOwner: false } },
    code: "signer_is_owner_not_enabled",
  },
  {
    name: "owner count invalid",
    input: { ...readyInput, setup: { ...readyInput.setup, configuredOwnerCount: 2 } },
    code: "configured_owner_count_invalid",
  },
  {
    name: "owner one uninitialized",
    input: { ...readyInput, setup: { ...readyInput.setup, ownerOneInitializedAt: null } },
  },
  { name: "pricing missing", input: { ...readyInput, pricing: null }, code: "pricing_invalid" },
  {
    name: "pricing invalid",
    input: { ...readyInput, pricing: { ...pricing, pricingData: { fiservPricingMode: "invalid" } } },
    code: "pricing_invalid",
  },
  { name: "archived", input: { ...readyInput, archivedAt: new Date() }, code: "application_archived" },
  { name: "submitted", input: { ...readyInput, status: "submitted" }, code: "application_submitted" },
  { name: "merchant linked", input: { ...readyInput, merchantId: "merchant" }, code: "merchant_linked" },
  { name: "public session", input: { ...readyInput, hasPublicSubmissionSession: true }, code: "public_session_exists" },
  { name: "signing ceremony", input: { ...readyInput, hasSigningCeremony: true }, code: "signing_ceremony_exists" },
  { name: "signing snapshot", input: { ...readyInput, hasSigningInputSnapshot: true }, code: "signing_snapshot_exists" },
].forEach(({ name, input, code }) => {
  const result = getFullStandardCompletionLinkReadiness(input);
  if (!code) {
    assert.equal(result.ready, true, name);
    return;
  }
  assert.equal(result.ready, false, name);
  assert.ok(codes(input).includes(code as never), name);
});

assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput, setup: {
  ...readyInput.setup, primarySignerRecipientId: null, primarySigner: null,
  signerIsOwner: null, configuredOwnerCount: null, ownerOneInitializedAt: null,
} }).ready, true, "name-only canonical draft can issue intake access");

assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput,
  draftData: { fiservApplicationFieldContractVersion: 2 }, pricing: historicalPricing,
  setup: { ...readyInput.setup, signatureRequired: false, primarySignerRecipientId: null, primarySigner: null },
}).ready, false, "legacy helper callers retain their identity requirements");


// Machine provenance removes only the staff-contact prerequisite.
const noStaffOwner = { name: null, email: null, membershipActive: false };
assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput, createdByCallerId: "caller", owner: noStaffOwner }).ready, true);
assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput, owner: noStaffOwner }).ready, false);
assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput, createdByCallerId: "caller", owner: noStaffOwner, archivedAt: new Date() }).ready, false);

// A verified, active owner still needs the Clerk-synchronized display name.
// An otherwise valid default draft must not issue a nameless staff contact.
for (const name of [null, "", "   "]) {
  assert.deepEqual(codes({ ...readyInput, owner: { ...readyInput.owner, name } }),
    ["application_owner_unavailable"]);
}
assert.equal(getFullStandardCompletionLinkReadiness({ ...readyInput,
  owner: { ...readyInput.owner, name: "Avery" },
}).ready, true, "a configured nonblank first name satisfies the staff contact contract");

console.log("Full Standard completion-link readiness checks passed.");
