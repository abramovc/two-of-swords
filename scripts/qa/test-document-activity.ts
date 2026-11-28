import assert from "node:assert/strict";

import { projectDocumentActivity } from "@/modules/documents/activity";

const at = (day: number) => new Date(Date.UTC(2026, 8, day, 12));
const rounds = [
  { id: "old", activatedAt: at(1), submittedAt: at(3), status: "submitted" },
  { id: "current", activatedAt: at(5), submittedAt: null, status: "active" },
  { id: "expired", activatedAt: at(2), submittedAt: null, status: "expired" },
  { id: "missing", activatedAt: null, submittedAt: null, updatedAt: at(30) }
];
const uploads = [
  { id: "internal", uploadedAt: at(4), uploadedByType: "internal_user" as const },
  { id: "merchant", uploadedAt: at(2), uploadedByType: "merchant" as const },
  { id: "unknown", uploadedAt: at(1), uploadedByType: "system" as const }
];
const projected = projectDocumentActivity({ rounds, uploads });
assert.deepEqual(projected.map((event) => event.id), [
  "request-round-current-activated",
  "upload-internal",
  "request-round-old-submitted",
  "request-round-expired-activated",
  "upload-merchant",
  "request-round-old-activated",
  "upload-unknown"
]);
assert.deepEqual(projected.map((event) => event.occurredAt), [
  at(5), at(4), at(3), at(2), at(2), at(1), at(1)
]);
assert.equal(projected[1].label, "Internal upload received");
assert.equal(projected[2].label, "Requested documents submitted by merchant");
assert.equal(projected[4].label, "Merchant upload received");
assert.equal(projected[6].label, "Upload received");
assert.deepEqual(
  projectDocumentActivity({ rounds: [...rounds].reverse(), uploads: [...uploads].reverse() }),
  projected
);

// New rounds/submissions must survive the limit even when uploads arrive first
// and their mutable update times are more recent than the business occurrence.
const manyUploads = Array.from({ length: 12 }, (_, index) => ({
  id: `file-${String(index).padStart(2, "0")}`,
  uploadedAt: at(1),
  uploadedByType: "merchant" as const,
  updatedAt: at(30),
  label: "Mutable request label",
  storageKey: "private-test-key",
  safeDisplayFilename: "private-test-filename"
}));
const limited = projectDocumentActivity({ rounds, uploads: manyUploads });
assert.deepEqual(limited.map((event) => event.id), [
  "request-round-current-activated", "request-round-old-submitted",
  "request-round-expired-activated", "request-round-old-activated",
  "upload-file-00", "upload-file-01", "upload-file-02", "upload-file-03"
]);
assert.deepEqual(
  projectDocumentActivity({ rounds: [...rounds].reverse(), uploads: [...manyUploads].reverse() }),
  limited
);
assert.ok(limited.every((event) =>
  Object.keys(event).sort().join(",") === "id,label,occurredAt,tone"
));
assert.doesNotMatch(JSON.stringify(limited), /Mutable|private-test|updatedAt/);
assert.deepEqual(projectDocumentActivity({ rounds: [], uploads: [] }), []);
assert.deepEqual(projectDocumentActivity({ rounds: [rounds[3]], uploads: [] }), []);

console.log("Document Activity: chronology, historical milestones, deterministic limit, attribution and safe output passed.");
