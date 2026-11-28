/** A display rollup only. Collection/request lifecycle remains unchanged. */
export function summarizeRequiredDocumentRows(
  rows: ReadonlyArray<{
    id: string;
    status: string;
    source: string;
    requirementLevel: string;
  }>,
  currentUploadedRowIds: ReadonlySet<string>,
) {
  const required = rows.filter(
    (row) =>
      row.status === "active" &&
      row.source !== "supporting_other" &&
      row.requirementLevel === "required",
  );
  return {
    requiredCount: required.length,
    receivedRequiredCount: required.filter((row) =>
      currentUploadedRowIds.has(row.id),
    ).length,
  };
}

export type DocumentCompleteness =
  "Missing" | "Partial" | "Complete" | "No documents required";

export function documentCompleteness(row: {
  requiredCount: number;
  receivedRequiredCount: number;
}): DocumentCompleteness {
  if (row.requiredCount === 0) return "No documents required";
  if (row.receivedRequiredCount === 0) return "Missing";
  return row.receivedRequiredCount === row.requiredCount
    ? "Complete"
    : "Partial";
}
