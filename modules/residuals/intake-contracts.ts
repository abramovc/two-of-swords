import { STANDARD_FORMATS, STANDARD_SOURCES } from "./standard-upload";
import { uuid } from "@/modules/merchants/accounts";

export const ORIGINAL_MAX_BYTES = 4_000_000;
export type FileRole = "revenue" | "reference" | "comparison";
export type FileFormat = "csv" | "xlsx" | "xls";
export const CATALOG = [
  { id: "other-processors", provider: "Other processors", scope: "Residual detail · Sheet1", formats: ["xlsx"], field: "Residual", period: null },
  {
    id: "cardconnect",
    provider: "CardConnect / Fiserv",
    scope: "Residual detail · Sheet0",
    formats: ["xlsx"],
    field: "Gross Commission",
    period: null,
  },
  {
    id: "tsys",
    provider: "TSYS",
    scope: "Residual detail · Sheet1",
    formats: ["xlsx"],
    field: "STW_total_residual",
    period: null,
  },
  {
    id: "maverick",
    provider: "Maverick",
    scope: "Agent detail",
    formats: ["csv"],
    field: "Agent Net Revenue",
    period: null,
  },
  {
    id: "ems",
    provider: "EMS",
    scope: "Residual detail · Sheet 1",
    formats: ["xlsx"],
    field: "Res. Earned",
    period: null,
  },
  {
    id: "nexio",
    provider: "Nexio",
    scope: "Residual detail · Sheet1",
    formats: ["xlsx"],
    field: "Agent Residual",
    period: null,
  },
  {
    id: "nuvei",
    provider: "Nuvei",
    scope: "PPI detail · summary Total excluded",
    formats: ["xls", "xlsx"],
    field: "Agent Net",
    period: null,
  },
  {
    id: "choice",
    provider: "Choice",
    scope: "Report",
    formats: ["xlsx"],
    field: "Net Residual",
    period: null,
  },
  {
    id: "nmi",
    provider: "NMI",
    scope: "Merchant Payment detail",
    formats: ["xlsx"],
    field: "Accrued Amount",
    period: "Statement runs the 15th to the 15th",
  },
  {
    id: "authnet",
    provider: "Authorize.Net",
    scope: "Gateway residuals",
    formats: ["csv"],
    field: "Residual Amount",
    period: "Collections from the prior month",
  },
] as const;
export type DraftScope = { revisionId: string; expectedGeneration: number };
export type OriginalTarget = DraftScope & { sourceId: string };
export type IntakeMutation = { requestId: string } & (
  | { operation: "startIntake"; month: string; change: boolean }
  | (DraftScope & {
      operation: "addIntakeScope";
      catalogId: string | null;
      provider: string;
      reportScope: string;
      role: FileRole;
      format: FileFormat;
    })
  | (OriginalTarget & {
      operation: "setSourceDisposition";
      excluded: boolean;
      reason: string;
    })
  | (OriginalTarget & {
      operation: "prepareOriginal";
      filename: string;
      checksum: string;
      sizeBytes: string;
      format: FileFormat;
    })
  | (OriginalTarget & { operation: "commitOriginal"; artifactId: string })
  | {
      operation: "abandonOriginal" | "confirmOriginalCleanup";
      artifactId: string;
    }
);
export const isIntakeMutation = (v: {
  operation: string;
}): v is IntakeMutation =>
  [
    "startIntake",
    "addIntakeScope",
    "setSourceDisposition",
    "prepareOriginal",
    "commitOriginal",
    "abandonOriginal",
    "confirmOriginalCleanup",
  ].includes(v.operation);
const bounded = (s: unknown, n: number) =>
  typeof s === "string" && !!s.trim() && s.length <= n;
export const validMonth = (s: unknown): s is string =>
  typeof s === "string" && /^(19|20|21)\d{2}-(0[1-9]|1[0-2])-01$/.test(s);
export function validIntake(input: IntakeMutation): boolean {
  if (!input || !uuid(input.requestId) || !isIntakeMutation(input))
    return false;
  if (input.operation === "startIntake")
    return validMonth(input.month) && typeof input.change === "boolean";
  if (
    input.operation === "abandonOriginal" ||
    input.operation === "confirmOriginalCleanup"
  )
    return uuid(input.artifactId);
  if (
    !("revisionId" in input) ||
    !uuid(input.revisionId) ||
    !Number.isSafeInteger(input.expectedGeneration) ||
    input.expectedGeneration < 0
  )
    return false;
  if (input.operation === "addIntakeScope")
    return (
      ["revenue", "reference", "comparison"].includes(input.role) &&
      ["csv", "xlsx", "xls"].includes(input.format) &&
      bounded(input.provider, 120) &&
      bounded(input.reportScope, 200) &&
      (input.role !== "revenue" ||
        CATALOG.some(
          (c) =>
            c.id === input.catalogId &&
            c.provider === input.provider &&
            sourceUploadFormats({ role: input.role, format: input.format, mapping: { catalogId: c.id } }).includes(input.format),
        ))
    );
  if (!uuid(input.sourceId)) return false;
  if (input.operation === "setSourceDisposition")
    return (
      typeof input.excluded === "boolean" &&
      typeof input.reason === "string" &&
      input.reason.length <= 2000 &&
      (!input.excluded || !!input.reason.trim())
    );
  if (input.operation === "commitOriginal") return uuid(input.artifactId);
  return (
    input.operation === "prepareOriginal" &&
    bounded(input.filename, 200) &&
    /^[a-f0-9]{64}$/.test(input.checksum) &&
    /^[1-9]\d{0,6}$/.test(input.sizeBytes) &&
    Number(input.sizeBytes) <= ORIGINAL_MAX_BYTES &&
    ["csv", "xlsx", "xls"].includes(input.format)
  );
}
export const formatMonth = (s: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${s.slice(0, 7)}-01T00:00:00Z`));
export const monthHref = (s: string) => `/residuals/${s.slice(0, 7)}`;
export type DefinitionMapping = {
  catalogId?: string;
  formats?: string[];
  field?: string;
  period?: string | null;
};
/** Upload eligibility is separate from immutable native definition mappings.
 * The byte parser still validates the standard schema or original native format. */
export function sourceUploadFormats(source: {
  role: string;
  format: string;
  mapping: DefinitionMapping;
}): readonly string[] {
  const catalog = CATALOG.find((c) => c.id === source.mapping.catalogId);
  return source.role === "revenue" && catalog && STANDARD_SOURCES[catalog.id]
    ? [...new Set<string>([...catalog.formats, ...STANDARD_FORMATS])]
    : source.mapping.formats ?? [source.format];
}

export type SourceHistory = {
  artifactId: string;
  filename: string;
  sizeBytes: string;
  receivedAt: string;
  replacedAt: string | null;
  actor: string | null;
};
export type ReplacementCandidate = {
  receivedAt: string;
  id: string;
  sourceId: string;
  artifactId: string;
  filename: string;
  reason: string | null;
};
export type SourceView = {
  replacesSourceId: string | null;
  previous: SourceHistory[];
  id: string;
  definitionId: string;
  provider: string;
  reportScope: string;
  role: FileRole;
  format: FileFormat;
  mapping: DefinitionMapping;
  disposition: "awaiting" | "attention" | "ready" | "excluded";
  reason: string | null;
  artifactId: string | null;
  filename: string | null;
  sizeBytes: string | null;
  checksum: string | null;
  receivedAt: string | null;
  knownRevenue: string | null;
  missingAmounts: number;
  sourcePeriods: unknown[];
};
export type PendingOriginal = {
  id: string;
  filename: string;
  status: "pending" | "abandoned";
  canResume: boolean;
  sourceId: string;
  revisionId: string;
  checksum: string;
  sizeBytes: string;
};
export type RevisionView = {
  id: string;
  revision: number;
  generation: number;
  status: "draft" | "approved";
  savedAt: string;
  parentApprovedRevisionId: string | null;
  sources: SourceView[];
  candidates: ReplacementCandidate[];
  calculated: boolean;
};
export type MonthSummary = {
  month: string;
  draftRevision: number | null;
  approvedRevision: number | null;
  revenue: string | null;
  earnings: string | null;
  completeness: string;
};
export type MonthView = {
  month: string;
  draft: RevisionView | null;
  published: RevisionView | null;
  pending: PendingOriginal[];
};
