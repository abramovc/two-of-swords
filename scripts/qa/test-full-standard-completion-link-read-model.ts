import assert from "node:assert/strict";

import {
  getApplicationDetailCompletionLinkState,
  getFullStandardWorkspaceLifecycleLabel,
  hasValidPacketCompletionPublicPath,
  isUsableCompletionLink,
} from "@/modules/applications/full-standard-completion-link-usability";

const now = new Date("2026-08-04T12:00:00.000Z");
const applicationsDetailSnapshot = {
  sourceType: "individual_packet" as const,
  sourceLabel: "Full Standard Application packet",
  productType: "payment_processing",
  packetPackage: "fiserv",
  fiservApplicationFieldContractVersion: 3 as const,
  sourceMetadata: {
    createdFrom: "applications_detail" as const,
    mode: "individual_packet" as const,
  },
};
const legacySnapshot = {
  ...applicationsDetailSnapshot,
  sourceMetadata: {
    createdFrom: "applications_new" as const,
    mode: "individual_packet" as const,
  },
};

const usableLink = {
  status: "active",
  revokedAt: null,
  tokenExpiresAt: new Date(now.getTime() + 86_400_000),
  publicPath: "/forms/packet/current-token",
  setupSnapshot: applicationsDetailSnapshot,
};

const applicationAccessLink = {
  ...usableLink,
  setupSnapshot: { ...legacySnapshot, applicationAccessContractVersion: 1 as const },
};

for (const currentLink of [usableLink, applicationAccessLink]) {
  assert.equal(isUsableCompletionLink(currentLink, now), true);
  assert.equal(getApplicationDetailCompletionLinkState(currentLink, now), "usable");
  assert.equal(hasValidPacketCompletionPublicPath(currentLink.publicPath), true);

  [
    { name: "expired", link: { ...currentLink, tokenExpiresAt: new Date(now.getTime() - 1) } },
    { name: "revoked", link: { ...currentLink, revokedAt: now } },
    { name: "inactive", link: { ...currentLink, status: "inactive" } },
    { name: "null path", link: { ...currentLink, publicPath: null } },
    { name: "blank path", link: { ...currentLink, publicPath: "" } },
    { name: "malformed path", link: { ...currentLink, publicPath: "/not-a-packet-path" } },
  ].forEach(({ name, link }) => {
    assert.equal(isUsableCompletionLink(link, now), false, name);
    assert.equal(getApplicationDetailCompletionLinkState(link, now), "unusable", name);
  });
  for (const version of [undefined, 2] as const) {
    const setupSnapshot = { ...currentLink.setupSnapshot, fiservApplicationFieldContractVersion: version };
    if (version === undefined) delete setupSnapshot.fiservApplicationFieldContractVersion;
    assert.equal(getApplicationDetailCompletionLinkState({ ...currentLink, setupSnapshot }, now), "legacy");
  }
}

assert.equal(
  getApplicationDetailCompletionLinkState(
    { ...usableLink, setupSnapshot: legacySnapshot },
    now,
  ),
  "legacy",
);
assert.equal(getApplicationDetailCompletionLinkState(null, now), "none");

assert.equal(
  getFullStandardWorkspaceLifecycleLabel({
    completionLinkState: "none",
    setupComplete: false,
    hasCopyableLink: false,
    hasOpenedLink: false,
  }),
  "Draft",
);
assert.equal(
  getFullStandardWorkspaceLifecycleLabel({
    completionLinkState: "none",
    setupComplete: true,
    hasCopyableLink: false,
    hasOpenedLink: false,
  }),
  "Ready",
);
assert.equal(
  getFullStandardWorkspaceLifecycleLabel({
    completionLinkState: "usable",
    setupComplete: false,
    hasCopyableLink: true,
    hasOpenedLink: false,
  }),
  "Link available",
);
assert.equal(
  getFullStandardWorkspaceLifecycleLabel({
    completionLinkState: "unusable",
    setupComplete: true,
    hasCopyableLink: false,
    hasOpenedLink: true,
  }),
  "Draft",
);

console.log("Full Standard completion-link read-model checks passed.");
