import assert from "node:assert/strict";

import {
  ensureFullStandardCompletionLinkActionCore,
  type FullStandardCompletionLinkSource,
} from "@/modules/applications/full-standard-completion-link-action-core";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";

const pricing = getFullStandardDraftDefaultPricing("fiserv_v3");
const source: FullStandardCompletionLinkSource = {
  archivedAt: null,
  status: "draft",
  merchantId: null,
  draftData: {
    fiservApplicationFieldContractVersion: 3,
    business: { legalName: "Example Merchant LLC" },
  },
  packetSetupId: "setup",
  packetPackage: "fiserv",
  signatureRequired: false,
  primarySignerRecipientId: "recipient",
  signerIsOwner: true,
  configuredOwnerCount: 1,
  ownerOneInitializedAt: new Date(),
  primarySigner: { firstName: "Avery", lastName: "Signer", email: "avery@example.test" },
  primarySignerScopeInvalid: false,
  pricing,
  owner: { name: "Application Owner", email: "owner@example.test", membershipActive: true },
  hasPublicSubmissionSession: false,
  hasSigningCeremony: false,
  hasSigningInputSnapshot: false,
  completionLink: null,
};
const appContext = {
  user: { id: "actor", name: "Actor", email: "actor@example.test" },
  organization: { id: "organization", name: "Organization" },
  membership: { id: "membership", role: "admin" as const, status: "active" as const },
};

async function main() {
let calls = 0;
const success = await ensureFullStandardCompletionLinkActionCore(
  { applicationId: "application" },
  {
    getCurrentAppContext: async () => appContext,
    assertActiveApplicationForMutation: async () => ({ ok: true as const, application: {} as never }),
    getSource: async () => source,
    ensureLink: async (input) => {
      calls += 1;
      assert.equal(input.actorUserId, "actor");
      assert.equal(input.actorIsAdmin, true);
      assert.equal(input.pricingData.fiservPricingMode, "ic_plus");
      assert.match(input.tokenHash, /^[a-f0-9]{64}$/);
      assert.match(input.publicPath, /^\/forms\/packet\//);
      return { ok: true, publicPath: "/forms/packet/persisted-token" };
    },
  },
);
assert.deepEqual(success, { error: null, publicPath: "/forms/packet/persisted-token" });
assert.equal(calls, 1);

const reusedAfterPublicOpen = await ensureFullStandardCompletionLinkActionCore(
  { applicationId: "application" },
  {
    getCurrentAppContext: async () => appContext,
    assertActiveApplicationForMutation: async () => ({ ok: true as const, application: {} as never }),
    getSource: async () => ({
      ...source,
      status: "in_progress",
      hasPublicSubmissionSession: true,
      completionLink: {
        status: "active",
        revokedAt: null,
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
        publicPath: "/forms/packet/persisted-token",
        setupSnapshot: {
          fiservApplicationFieldContractVersion: 3,
          sourceType: "individual_packet",
          sourceLabel: "Full Standard Application packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          sourceMetadata: {
            createdFrom: "applications_detail",
            mode: "individual_packet",
          },
        },
      },
    }),
    ensureLink: async () => {
      calls += 1;
      return { ok: true, publicPath: "/forms/packet/persisted-token" };
    },
  },
);
assert.deepEqual(reusedAfterPublicOpen, {
  error: null,
  publicPath: "/forms/packet/persisted-token",
});
assert.equal(calls, 2);

const rejected = await ensureFullStandardCompletionLinkActionCore(
  { applicationId: "application" },
  {
    getCurrentAppContext: async () => appContext,
    assertActiveApplicationForMutation: async () => ({ ok: false as const, error: "not exposed" }),
    getSource: async () => source,
    ensureLink: async () => {
      throw new Error("must not write");
    },
  },
);
assert.deepEqual(rejected, {
  error: "Merchant completion link is not available for this application.",
  publicPath: null,
});

for (const draftData of [{}, { fiservApplicationFieldContractVersion: 2 }, { fiservApplicationFieldContractVersion: 4 },
  { fiservApplicationFieldContractVersion: 3, documentRequestOwnershipVersion: 2 }]) {
  const retired = await ensureFullStandardCompletionLinkActionCore({ applicationId: "application" }, {
    getCurrentAppContext: async () => appContext,
    assertActiveApplicationForMutation: async () => ({ ok: true as const, application: {} as never }),
    getSource: async () => ({ ...source, draftData }),
    ensureLink: async () => { throw new Error("retired contract must never activate a link"); },
  });
  assert.equal(retired.publicPath, null);
  assert.equal(retired.error, "Merchant completion link is not available for this application.");
}

console.log("Full Standard completion-link action checks passed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Action checks failed.");
  process.exitCode = 1;
});
