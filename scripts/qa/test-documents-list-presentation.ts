import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  summarizeRequiredDocumentRows,
  documentCompleteness,
} from "@/modules/documents/list-completeness";
import { isInListDateRange, type ListDateRange } from "@/lib/list-date-range";

const required = (id: string, extra = {}) => ({
  id,
  status: "active",
  source: "package_default",
  requirementLevel: "required",
  ...extra,
});
const rows = [
  required("package"),
  required("agent", { source: "agent_added" }),
  required("optional", { requirementLevel: "requested" }),
  required("supporting", { source: "supporting_other" }),
  required("removed", { status: "removed" }),
];
const summarize = (ids: string[]) =>
  summarizeRequiredDocumentRows(rows, new Set(ids));
assert.deepEqual(summarize([]), { requiredCount: 2, receivedRequiredCount: 0 });
assert.equal(documentCompleteness(summarize([])), "Missing");
assert.deepEqual(
  summarize(["agent", "agent", "optional", "supporting", "removed"]),
  { requiredCount: 2, receivedRequiredCount: 1 },
);
assert.equal(documentCompleteness(summarize(["agent"])), "Partial");
assert.equal(documentCompleteness(summarize(["package", "agent"])), "Complete");
// Uploaded files attached to removed/obsolete rows cannot satisfy the current set.
assert.equal(
  documentCompleteness(summarize(["removed", "old-package-row"])),
  "Missing",
);
for (const zeroRows of [[], rows.slice(2)]) {
  const zero = summarizeRequiredDocumentRows(
    zeroRows,
    new Set(["optional", "supporting", "removed"]),
  );
  assert.deepEqual(zero, { requiredCount: 0, receivedRequiredCount: 0 });
  assert.equal(documentCompleteness(zero), "No documents required");
}
const range = (
  preset: ListDateRange["preset"],
  from = "",
  to = "",
): ListDateRange => ({ preset, from, to });
const today = "2026-10-09";
assert.equal(
  isInListDateRange("2026-10-10T06:59:59Z", range("today"), today),
  true,
);
assert.equal(
  isInListDateRange("2026-10-10T07:00:00Z", range("today"), today),
  false,
);
assert.equal(
  isInListDateRange("2026-10-09T06:59:59Z", range("today"), today),
  false,
);
assert.equal(
  isInListDateRange("2026-09-10T07:00:00Z", range("30d"), today),
  true,
);
assert.equal(
  isInListDateRange("2026-09-10T06:59:59Z", range("30d"), today),
  false,
);
assert.equal(
  isInListDateRange("2026-08-03T12:00:00Z", range("any"), today),
  true,
);
assert.equal(
  isInListDateRange(
    "2026-08-03T12:00:00Z",
    range("custom", "2026-08-03", "2026-08-03"),
    today,
  ),
  true,
);
// Guard the list query's existing authoritative eligibility and fallback wiring.
// This is source-level protection, not a database integration assertion.
const query = readFileSync("modules/documents/queries.ts", "utf8")
  .split("export async function listDocumentCollectionRowsForAppContext")[1]
  .split("export async function getDocumentWorkspaceForAppContext")[0];
assert.match(query, /eq\(documentRequestRows.status, "active"\)/);
assert.match(query, /eq\(publicSubmissionDocuments.status, "uploaded"\)/);
assert.match(query, /isNull\(publicSubmissionDocuments.deletedAt\)/);
assert.match(query, /getApplicationVisibilityWhere\(appContext\)/);
assert.match(
  query,
  /summarizeRequiredDocumentRows\(rows, currentUploadedRowIds\)/,
);
assert.match(
  query,
  /lastActivityAt: \(latestActivity\?\.at \?\? application.createdAt\).toISOString\(\)/,
);
console.log(
  "Documents completeness, active/obsolete-row membership, Phoenix date boundaries and list query guards passed.",
);
