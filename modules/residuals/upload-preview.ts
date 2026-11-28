import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { uuid } from "@/modules/merchants/accounts";
import { ORIGINAL_MAX_BYTES, validMonth, sourceUploadFormats, type FileFormat, type OriginalTarget } from "./intake-contracts";
import { ADAPTER_VERSION, EXPLICIT_ADAPTER, normalizeReport } from "./report-adapters";
import { ReportError } from "./report-reader";
import { STANDARD_ADAPTER } from "./standard-upload";
import type { UploadPreview, UploadPreviewResult } from "./upload-preview-contracts";

/** No original, receipt, normalization or calculation is persisted by this read path. */
export async function previewUpload(
  db: Database,
  actor: { organizationId: string; userId: string },
  month: string,
  input: OriginalTarget & { filename: string; bytes: Buffer },
): Promise<UploadPreviewResult> {
  const format = input.filename.split(".").pop()?.toLowerCase() as FileFormat;
  if (!validMonth(month) || ![input.revisionId, input.sourceId].every(uuid) ||
    !Number.isSafeInteger(input.expectedGeneration) || input.expectedGeneration < 0 ||
    !["csv", "xlsx", "xls"].includes(format) || !input.bytes.length || input.bytes.length > ORIGINAL_MAX_BYTES)
    return { ok: false, error: "invalid" };
  const source = (await db.query<{
    role: string; format: FileFormat;
    mapping: { catalogId?: string; adapterVersion?: string; formats?: string[] };
  }>(
    `select d.role,d.format,d.mapping from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id join residual_revisions r on r.id=s.revision_id and r.organization_id=s.organization_id join residual_months m on m.id=r.month_id and m.organization_id=r.organization_id where s.id=$1 and r.id=$2 and s.organization_id=$3 and m.reporting_month=$4 and r.status='draft' and r.generation=$5 and s.selected and s.disposition<>'excluded' and s.artifact_id is null and exists(select 1 from organization_memberships u where u.organization_id=s.organization_id and u.user_id=$6 and u.status='active' and u.role='admin')`,
    [input.sourceId, input.revisionId, actor.organizationId, month, input.expectedGeneration, actor.userId],
  )).rows[0];
  if (!source) return { ok: false, error: "denied" };
  const value: UploadPreview = {
    columns: null, rows: null, missingAmounts: null, unresolvedIdentifiers: null,
    error: null, referenceOnly: source.role !== "revenue",
  };
  if (!sourceUploadFormats(source).includes(format)) {
    value.error = "Unsupported file format for this source. No revenue will be added.";
    return { ok: true, value };
  }
  if (value.referenceOnly) return { ok: true, value };
  try {
    if (source.mapping.adapterVersion && ![ADAPTER_VERSION, STANDARD_ADAPTER, EXPLICIT_ADAPTER].includes(source.mapping.adapterVersion))
      throw new ReportError("Unsupported mapping version. No revenue added.");
    const report = normalizeReport(source.mapping.catalogId ?? "", format, input.bytes, month,
      (columns) => { value.columns = columns; });
    value.rows = report.lines.length;
    value.missingAmounts = report.lines.filter((line) => line.amount === null).length;
    value.unresolvedIdentifiers = report.lines.filter((line) => !line.identifiers[0]?.eligible).length;
  } catch (error) {
    if (!(error instanceof ReportError)) throw error;
    value.error = error.message;
  }
  return { ok: true, value };
}
