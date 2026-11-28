import assert from "node:assert/strict";
import {
  getOverviewSignatureState,
  getOverviewReceivedFiles,
  getOverviewStandingTimestamps,
} from "@/modules/applications/application-overview";
import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";

const standing = {
  statusChangedAt: "2026-10-10T04:40:00Z",
  updatedAt: "2026-10-10T23:48:59Z",
  responsibilityHistory: [
    { responsibilityType: "waiting_on", occurredAt: "2026-10-09T04:40:00Z" },
    { responsibilityType: "assignee", occurredAt: "2026-10-10T22:00:00Z" },
    { responsibilityType: "waiting_on", occurredAt: "2026-10-09T23:48:00Z" },
  ],
};
const standingBefore = JSON.stringify(standing);
assert.deepEqual(getOverviewStandingTimestamps(standing), {
  statusSinceLabel: "Oct 9, 9:40 PM",
  waitingSinceLabel: "Oct 9, 4:48 PM",
  lastActivityLabel: "Oct 10, 4:48 PM",
});
assert.equal(JSON.stringify(standing), standingBefore);
for (const absent of [null, undefined, "", "invalid", new Date(NaN)]) {
  assert.deepEqual(getOverviewStandingTimestamps({
    statusChangedAt: absent, updatedAt: absent, responsibilityHistory: [],
  }), { statusSinceLabel: null, waitingSinceLabel: null, lastActivityLabel: "Not available" });
  assert.equal(getOverviewStandingTimestamps({ ...standing, statusChangedAt: absent }).statusSinceLabel, null,
    "A valid ordinary update must not stand in for a missing transition");
}
for (const occurredAt of [null, "", "invalid", new Date(NaN)]) {
  assert.equal(getOverviewStandingTimestamps({ ...standing, responsibilityHistory: [
    ...standing.responsibilityHistory, { responsibilityType: "waiting_on", occurredAt },
  ] }).waitingSinceLabel, null, "An undated event must not expose an older event as the latest transition");
}
assert.equal(getOverviewStandingTimestamps({ ...standing, responsibilityHistory: [
  { responsibilityType: "assignee", occurredAt: standing.updatedAt },
] }).waitingSinceLabel, null, "Assignment and ordinary updates do not establish Waiting on transitions");

const finalized = {
  state: "finalized",
  artifactVersion: 1,
  finalizedLabel: "Oct 9",
  isSyntheticFixture: false,
  signedPdfDownloadUrl:
    "/applications/a/fiserv-artifacts/v/signed_pdf/download",
  certificateDownloadUrl:
    "/applications/a/fiserv-artifacts/v/esignature_certificate/download",
} as const;
const base = {
  signatureRequired: false,
  accepted: false,
  awaiting: false,
  artifacts: null,
};
assert.equal(getOverviewSignatureState(base), "none");
assert.equal(
  getOverviewSignatureState({ ...base, signatureRequired: null }),
  "unspecified",
);
assert.equal(
  getOverviewSignatureState({ ...base, signatureRequired: true }),
  "added",
);
assert.equal(
  getOverviewSignatureState({
    ...base,
    signatureRequired: true,
    awaiting: true,
  }),
  "awaiting",
);
assert.equal(
  getOverviewSignatureState({ ...base, accepted: true }),
  "finalizing",
  "Acceptance without an artifact version must remain visible",
);
assert.equal(
  getOverviewSignatureState({ ...base, accepted: true, awaiting: true }),
  "finalizing",
  "Old readiness cannot override accepted execution",
);
assert.equal(
  getOverviewSignatureState({
    ...base,
    accepted: true,
    artifacts: { ...finalized, state: "preparing" },
  }),
  "finalizing",
);
assert.equal(
  getOverviewSignatureState({
    ...base,
    accepted: true,
    artifacts: { ...finalized, state: "failed" },
  }),
  "failed",
);
assert.equal(
  getOverviewSignatureState({ ...base, accepted: true, artifacts: finalized }),
  "available",
);
assert.equal(
  getOverviewSignatureState({ ...base, artifacts: finalized }),
  "none",
  "Artifacts alone do not establish production acceptance",
);
assert.equal(
  getOverviewSignatureState({
    ...base,
    accepted: true,
    artifacts: { ...finalized, certificateDownloadUrl: null },
  }),
  "finalizing",
  "A partial pair cannot expose finalized actions",
);
assert.equal(
  getOverviewSignatureState({
    ...base,
    accepted: true,
    artifacts: { ...finalized, isSyntheticFixture: true },
  }),
  "finalizing",
  "Synthetic evidence cannot claim merchant execution",
);
const file = (id: string) =>
  ({
    id,
    safeDisplayFilename: `${id}.pdf`,
    uploadedAt: "Oct 9",
    uploadedByLabel: "Merchant",
    uploadedByType: "merchant",
    sizeLabel: "1 KB",
    mimeCategory: "pdf",
    downloadUrl: `/file/${id}`,
  }) as const;
const row = (files: ReturnType<typeof file>[]) =>
  ({
    id: "r",
    requestKey: "test",
    name: "Requirement",
    note: "",
    status: "received",
    requirementLevel: "requested",
    source: "package_default",
    files,
  }) as const;
const documents = {
  documents: [row([file("a")]), row([])],
  supportingDocuments: [row([file("a"), file("b")])],
} as unknown as ApplicationDetailWorkspaceData;
assert.deepEqual(
  getOverviewReceivedFiles(documents).map((file) => file.id),
  ["a", "b"],
  "Received files deduplicate by ID, include supporting uploads and exclude missing requirements",
);
console.log(
  "Application Overview: standing timestamps and 13 signing/document projection assertions passed.",
);
