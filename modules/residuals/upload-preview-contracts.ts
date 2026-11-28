/** Display-only facts from the existing parser; never calculation or upload authority. */
export type ReportColumns = { revenue: string; identifiers: string[] };
export type UploadPreview = {
  columns: ReportColumns | null;
  rows: number | null;
  missingAmounts: number | null;
  unresolvedIdentifiers: number | null;
  error: string | null;
  referenceOnly: boolean;
};
export type UploadPreviewResult =
  | { ok: true; value: UploadPreview }
  | { ok: false; error: "invalid" | "denied" | "unconfirmed" };
