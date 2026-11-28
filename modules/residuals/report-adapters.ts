import "server-only";
import { createHash } from "node:crypto";
import { OTHER_POLICY, processorKey, processorNamespace, type OtherProcessorEvidence } from "./other-processors";
import headers from "./report-headers.json";
import { validateSourcePeriods } from "./report-periods";
import { CATALOG, validMonth, type FileFormat } from "./intake-contracts";
import { STANDARD_ADAPTER, STANDARD_FORMATS, STANDARD_REVENUE_HEADERS, STANDARD_COLUMNS, STANDARD_DETAIL_COLUMNS, STANDARD_FIELD, STANDARD_SOURCES } from "./standard-upload";
import type { SourcePayoutValue } from "./source-payout";
import type { ReportColumns } from "./upload-preview-contracts";
import {
  readReport,
  cell,
  unsupported,
  ReportError,
  type Cell,
  type Sheet,
  type ReportBook,
} from "./report-reader";

export const ADAPTER_VERSION = "residual-953-v1";
export const EXPLICIT_ADAPTER = "residual-explicit-v1";
export const EXPLICIT_PIN = "10d6e3a8ea61fb8b4294d4b55def55a99092a0f5";
export const SOURCE_PIN = "14c0c781d90c4d03132ba74fba86e0bf870f77b9";
export type Identity = {
  namespace: string;
  value: string;
  eligible: boolean;
  kind: Cell["kind"];
  binary?: string;
};
export type NormalizedLine = {
  otherProcessor?: OtherProcessorEvidence;
  sourcePayout?: SourcePayoutValue;
  coordinate: string;
  identifiers: Identity[];
  sourcePeriod: Record<string, string>;
  rawAmount: string;
  amount: string | null;
  amountKind: Cell["kind"];
  amountBinary?: string;
};
export type NormalizedReport = {
  adapterVersion: string;
  family: string;
  variant: string;
  section: string;
  lines: NormalizedLine[];
  notices: string[];
};
const headerVariants: Record<string, string[][]> = headers;
export const headerSignature = (values: string[]) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
export function reportHeaders(sheet: Sheet): string[] {
  const row = sheet.get(1);
  if (!row?.size) unsupported();
  const h = Array.from(
    { length: Math.max(...row.keys()) + 1 },
    (_, i) => cell(sheet, 1, i).text,
  );
  while (h.at(-1) === "") h.pop();
  return h;
}
function checkHeaders(family: string, name: string, sheet: Sheet) {
  const h = sheet.get(1)?.size ? reportHeaders(sheet) : [];
  const variants = headerVariants[`${family}:${name}`] ?? [];
  if (!variants.some((v) => headerSignature(v) === headerSignature(h))) {
    // Diagnose only; never infer a usable mapping from a partial match. Report
    // trusted schema names/column numbers, never echo uploaded cell contents.
    const required = (variants[0] ?? []).filter(
      (v) => v !== "" && variants.every((other) => other.includes(v)),
    );
    const known = new Set(variants.flat());
    const missing = [...new Set(required.filter((v) => !h.includes(v)))];
    const unknown = h.flatMap((v, i) => (known.has(v) ? [] : [String(i + 1)]));
    const bounded = (items: string[]) =>
      items.slice(0, 6).join(", ") +
      (items.length > 6 ? ` (${items.length - 6} more)` : "");
    throw new ReportError(
      [
        `Unsupported headers in ${name}.`,
        ...(missing.length
          ? [`Missing required fields: ${bounded(missing)}.`]
          : []),
        ...(unknown.length
          ? [`Unrecognized headers at column(s): ${bounded(unknown)}.`]
          : []),
        ...(!missing.length && !unknown.length
          ? [
              "Column order or report variant differs from the supported schema.",
            ]
          : []),
        "No revenue added.",
      ].join(" "),
    );
  }
  return h;
}
const hasData = (sheet: Sheet, after = 1) =>
  [...sheet].some(
    ([n, row]) => n > after && [...row.values()].some((c) => c.text !== ""),
  );

/** Expand only financial exponents, never identifiers. No binary floating math. */
export function exactAmount(raw: string): string | null {
  if (raw === "") return null;
  const m = /^(-?)(\d{1,80})(?:\.(\d{1,40}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(
    raw,
  );
  if (!m)
    throw new ReportError(
      "An amount is not an exact supported decimal. No revenue added.",
    );
  const digits = m[2] + (m[3] ?? ""),
    point = m[2].length + Number(m[4] ?? 0);
  if (point > 80 || digits.length - point > 40) unsupported();
  const value =
    point <= 0
      ? `0.${"0".repeat(-point)}${digits}`
      : point >= digits.length
        ? digits + "0".repeat(point - digits.length)
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return m[1] + value;
}
function identity(namespace: string, c: Cell): Identity {
  // The original lexeme is retained even when it cannot safely identify an account.
  const eligible =
    c.text.trim() !== "" &&
    c.text.length <= 500 &&
    (c.kind === "text" ||
      (/^\d+$/.test(c.text) &&
        BigInt(c.text) <= BigInt(Number.MAX_SAFE_INTEGER)));
  return {
    namespace,
    value: c.text,
    eligible,
    kind: c.kind,
    ...(c.binary ? { binary: c.binary } : {}),
  };
}
const specs: Record<string, { sheet: string; id: string; period?: string }> = {
  "other-processors": { sheet: "Sheet1", id: "MID", period: "Activity_Month" },
  cardconnect: { sheet: "Sheet0", id: "MID", period: "Period" },
  tsys: { sheet: "Sheet1", id: "merchant_id", period: "year_month" },
  ems: { sheet: "Sheet 1", id: "MID" },
  nexio: { sheet: "Sheet1", id: "Merchant ID", period: "Residual Date" },
  choice: { sheet: "Report", id: "Merchant MID", period: "Date" },
  nuvei: { sheet: "PPI", id: "MID" },
  maverick: { sheet: "CSV", id: "MID", period: "Date" },
  nmi: { sheet: "Worksheet", id: "Gateway ID" },
  authnet: { sheet: "CSV", id: "Payment Gateway ID" },
};

// Recognize the native layout independently of the selected amount. A column
// may be renamed, moved or added; identity, period and control columns remain
// mandatory. The former amount's name/position is not an authority decision.
export function explicitNativeRevenue(family: string, name: string, h: string[]) {
  const revenue = h.filter(v => (STANDARD_REVENUE_HEADERS as readonly string[]).includes(v));
  if (revenue.length !== 1 || new Set(h.filter(Boolean)).size !== h.filter(Boolean).length)
    throw new ReportError("Include exactly one Payline Residual or Payline Residuals column, with no duplicate headers. No revenue added.");
  const spec = specs[family];
  const required = family === "nmi"
    ? [name === "Merchant Payment" ? "Merchant ID" : "Gateway ID", name === "Merchant Payment" ? "Merchant External ID" : "External Identifier", "Currency"]
    : [family === "maverick" && h.includes("ACH ID") ? "ACH ID" : spec.id, ...(spec.period ? [spec.period] : []),
      ...(family === "authnet" ? ["Reference ID", "Collection Month", "Collection Year"] : []),
      ...(family === "other-processors" ? ["Processor", "DBA", "Volume", "Transactions"] : []),
      ...(family === "nuvei" ? ["DBA Name"] : [])];
  const variants = headerVariants[`${family}:${name}`] ?? [];
  if (required.some(v => !h.includes(v)) || !variants.some(v => {
    const missing = v.filter(x => x && !h.includes(x));
    return missing.length <= 1;
  }))
    throw new ReportError("Unrecognized native layout. Keep the report's identity, period and control columns; rename only the intended revenue column to Payline Residual. No revenue added.");
  return revenue[0];
}

function normalizeStandard(
  family: string,
  format: FileFormat,
  book: ReportBook,
  reportingMonth?: string,
  onColumns?: (columns: ReportColumns) => void,
): NormalizedReport {
  const spec = STANDARD_SOURCES[family];
  if (!spec || book.size !== 1 || !(STANDARD_FORMATS as readonly string[]).includes(format))
    throw new ReportError(
      "Prepared revenue uploads require one supported table. No revenue added.",
    );
  const [name, sheet] = [...book][0],
    h = reportHeaders(sheet);
  const revenueHeaders = STANDARD_REVENUE_HEADERS.filter((field) => h.includes(field));
  if (revenueHeaders.length !== 1)
    throw new ReportError("Include exactly one Payline Residual or Payline Residuals column. No revenue added.");
  const revenueField = revenueHeaders[0];
  const required = [...STANDARD_COLUMNS.filter((field) => field !== STANDARD_FIELD), revenueField, ...spec.periods];
  const allowed = new Set<string>([...required, ...STANDARD_DETAIL_COLUMNS]);
  if (
    new Set(h).size !== h.length ||
    required.some((v) => !h.includes(v)) ||
    h.some((v) => !allowed.has(v))
  )
    throw new ReportError(
      "Unsupported prepared revenue headers. Include one Payline Residual or Payline Residuals column and the required identity, source and period fields; omit payout and percentage columns. No revenue added.",
    );
  onColumns?.({
    revenue: revenueField,
    identifiers: ["Account ID", ...(["nmi", "authnet"].includes(family) ? ["External Identifier"] : [])],
  });
  const lines: NormalizedLine[] = [],
    origins = new Set<string>(),
    months = new Set<string>();
  for (const [rowNumber, row] of sheet) {
    if (rowNumber === 1 || ![...row.values()].some((c) => c.text !== ""))
      continue;
    if (
      [...row].some(([i, c]) => i >= h.length && c.text !== "") ||
      (format === "csv" && row.size !== h.length)
    )
      unsupported();
    const at = (header: string) => cell(sheet, rowNumber, h.indexOf(header));
    const month = at("Reporting Month").text;
    if (
      at("Provider").text !== family ||
      !validMonth(month) ||
      (reportingMonth && month !== reportingMonth)
    )
      throw new ReportError(
        "Prepared revenue provider or reporting month does not match the selected source. No revenue added.",
      );
    months.add(month);
    const origin = [
      at("Source File").text,
      at("Source Sheet").text,
      at("Source Row").text,
    ];
    if (
      !origin[0].trim() ||
      !origin[1].trim() ||
      !/^[1-9]\d{0,5}$/.test(origin[2]) ||
      !spec.fields.includes(at("Source Revenue Field").text)
    )
      throw new ReportError(
        "Missing or unsupported prepared revenue source evidence. No revenue added.",
      );
    const key = JSON.stringify(origin);
    if (origins.has(key))
      throw new ReportError(
        "Duplicate source row in prepared revenue upload. No revenue added.",
      );
    origins.add(key);
    if (
      family === "nmi" &&
      (![
        "Merchant Payment",
        "Affiliate Payment",
        "Merchant Payment Return",
        "Affiliate Payment Return",
        "Third Party Commissions",
        "Adjustment",
      ].includes(origin[1]) ||
        at("Source Revenue Field").text !==
          (origin[1] === "Adjustment" ? "Amount" : "Accrued Amount"))
    )
      throw new ReportError(
        "Prepared NMI revenue must reference commission detail, returns or adjustments, not statement controls. No revenue added.",
      );
    if (h.includes("Currency") && at("Currency").text !== "USD")
      throw new ReportError(
        "Unsupported or missing prepared revenue currency. No revenue added.",
      );
    const primary = at("Account ID");
    if ([primary, at("External Identifier")].some((value) => value.text !== "" && (value.kind !== "text" || !identity("", value).eligible)))
      throw new ReportError("Prepared identifiers must be exact text values. No revenue added.");
    if (/^(?:grand\s+)?totals?$/i.test(primary.text.trim())) unsupported();
    const identifiers = [
      identity(
        ["nmi", "authnet"].includes(family) ? "gateway_id" : "mid",
        primary,
      ),
    ];
    if (family === "nmi" || family === "authnet")
      identifiers.push(
        identity(
          family === "nmi" ? "nmi:external_id" : "authnet:reference_id",
          at("External Identifier"),
        ),
      );
    else if (at("External Identifier").text !== "") unsupported();
    let sourcePeriod: Record<string, string> = { basis: "not_supplied" };
    if (family === "nmi")
      sourcePeriod = {
        basis: "statement",
        start: at("Period Start").text,
        end: at("Period End").text,
      };
    else if (family === "authnet")
      sourcePeriod = {
        basis: "collection",
        collectionMonth: at("Collection Month").text,
        collectionYear: at("Collection Year").text,
      };
    else if (specs[family].period)
      sourcePeriod = {
        basis: "source",
        field: specs[family].period!,
        raw: at("Source Period").text,
      };
    validateSourcePeriods(family, [sourcePeriod], month);
    let otherProcessor: OtherProcessorEvidence | undefined;
    if (family === "other-processors") {
      const reportedProcessor = at("Processor").text;
      if (!reportedProcessor.trim() || reportedProcessor.length > 120)
        throw new ReportError("Prepared Other processors detail requires Processor evidence. No revenue added.");
      otherProcessor = { version: 1, reportedProcessor, processorKey: processorKey(reportedProcessor), policy: OTHER_POLICY, dba: at("Merchant Name").text, volume: at("Volume").text, transactions: at("Transactions").text };
      identifiers.push({ ...identifiers[0], namespace: processorNamespace(otherProcessor.processorKey) });
    }
    const amount = at(revenueField);
    lines.push({
      ...(otherProcessor ? { otherProcessor } : {}),
      coordinate: `${name}!${rowNumber}:${revenueField}`,
      identifiers,
      sourcePeriod: {
        ...sourcePeriod,
        reportingMonth: month,
        sourceFile: origin[0],
        sourceSheet: origin[1],
        sourceRow: origin[2],
        sourceRevenueField: at("Source Revenue Field").text,
      },
      rawAmount: amount.text,
      amount: exactAmount(amount.text),
      amountKind: amount.kind,
      ...(amount.binary ? { amountBinary: amount.binary } : {}),
    });
  }
  if (!lines.length || months.size !== 1)
    throw new ReportError(
      "Prepared revenue must contain detail for one reporting month. No revenue added.",
    );
  return {
    adapterVersion: STANDARD_ADAPTER,
    family,
    variant: `${format}:${name}:${headerSignature(h)}`,
    section: ["nmi", "authnet"].includes(family)
      ? "gateway-fees"
      : "residual-detail",
    lines,
    notices: [],
  };
}

export function normalizeReport(
  family: string,
  format: FileFormat,
  bytes: Buffer,
  reportingMonth?: string,
  onColumns?: (columns: ReportColumns) => void,
): NormalizedReport {
  const catalog = CATALOG.find((c) => c.id === family);
  if (!catalog) unsupported();
  const book = readReport(bytes, format),
    spec = specs[family];
  const explicit = [...book.values()].some(sheet => [...(sheet.get(1)?.values() ?? [])].some(c => (STANDARD_REVENUE_HEADERS as readonly string[]).includes(c.text)));
  // Prepared tables identify themselves by their provenance/identity contract,
  // never by the revenue label alone.
  if ([...book.values()].some(sheet => sheet.get(1)?.size && ["Provider", "Reporting Month", "Account ID", "Source Revenue Field"].every(v => reportHeaders(sheet).includes(v))))
    return normalizeStandard(family,format,book,reportingMonth,onColumns);
  if (!(catalog.formats as readonly string[]).includes(format)) unsupported();
  const statement = family === "nmi" && book.has("Merchant Payment");
  const name = statement ? "Merchant Payment" : spec.sheet;
  const sheet = book.get(name);
  if (!sheet)
    throw new ReportError(
      `Missing required worksheet: ${family === "nmi" ? "Worksheet or Merchant Payment" : name}. No revenue added.`,
    );
  const h = explicit ? reportHeaders(sheet) : checkHeaders(family, name, sheet);
  const explicitField = explicit ? explicitNativeRevenue(family, name, h) : null;
  const names = [...book.keys()].sort();
  const expected = statement
    ? [
        "Summary",
        "Affiliate Payment",
        "Merchant Payment",
        "Merchant Payment Return",
        "Affiliate Payment Return",
        "Third Party Commissions",
        "Adjustment",
        "Starting Balance",
        "Payment",
        "All Lines",
      ]
    : family === "nuvei" && book.has("Reject Recoveries")
      ? ["PPI", "Reject Recoveries"]
      : [name];
  if (JSON.stringify(names) !== JSON.stringify(expected.sort())) {
    const missing = expected.filter((n) => !book.has(n));
    const extra = names.filter((n) => !expected.includes(n));
    throw new ReportError(
      [
        ...(missing.length
          ? [`Missing required worksheet(s): ${missing.join(", ")}.`]
          : []),
        ...(extra.length ? [`${extra.length} unrecognized worksheet(s).`] : []),
        "No revenue added.",
      ].join(" "),
    );
  }
  const notices: string[] = [];
  let statementPeriod: Record<string, string> | null = null;
  for (const [other, data] of book) {
    if (other === name) continue;
    if (other === "Summary") {
      if (
        cell(data, 5, 0).text !== "Period Start" ||
        cell(data, 6, 0).text !== "Period End"
      )
        throw new ReportError(
          "Missing required Summary fields: Period Start and Period End. No revenue added.",
        );
      const start = cell(data, 5, 1).text,
        end = cell(data, 6, 1).text;
      statementPeriod = { start, end, basis: "statement" };
    } else {
      checkHeaders(family, other, data);
      if (
        family === "nmi" &&
        !["Starting Balance", "Payment", "All Lines"].includes(other) &&
        hasData(data)
      )
        throw new ReportError(
          "This NMI report contains an unsupported populated section. No revenue added.",
        );
      if (other === "Reject Recoveries" && hasData(data))
        notices.push(
          "Reject Recoveries retained in the original; not included in PPI income.",
        );
    }
  }
  const idHeader = statement
    ? "Merchant ID"
    : family === "maverick" && h.includes("ACH ID")
      ? "ACH ID"
      : spec.id;
  const idNamespace =
    family === "maverick" && idHeader === "ACH ID"
      ? "maverick:ach_id"
      : ["nmi", "authnet"].includes(family)
        ? "gateway_id"
        : "mid";
  const amountHeader =
    explicitField ?? (family === "nmi" && !statement ? "Total Commission" : catalog.field);
  const idColumn = h.indexOf(idHeader),
    amountColumn = h.indexOf(amountHeader);
  if (idColumn < 0 || amountColumn < 0) unsupported();
  onColumns?.({
    revenue: amountHeader,
    identifiers: [idHeader, ...(family === "nmi" ? [statement ? "Merchant External ID" : "External Identifier"] : family === "authnet" ? ["Reference ID"] : [])],
  });
  const lines: NormalizedLine[] = [];
  let summarySeen = false;
  for (const [rowNumber, row] of [...sheet].sort(([a], [b]) => a - b)) {
    if (rowNumber === 1 || ![...row.values()].some((c) => c.text !== ""))
      continue;
    if ([...row].some(([i, c]) => i >= h.length && c.text !== ""))
      unsupported();
    if (format === "csv" && row.size !== h.length) unsupported();
    const at = (header: string) => cell(sheet, rowNumber, h.indexOf(header));
    const primary = cell(sheet, rowNumber, idColumn);
    if (family === "nuvei" && primary.text === "Total") {
      if (summarySeen || at("DBA Name").text !== "") unsupported();
      summarySeen = true;
      continue;
    }
    if (summarySeen) unsupported();
    if (/^(?:grand\s+)?totals?$/i.test(primary.text.trim())) unsupported();
    if (family === "nmi" && at("Currency").text !== "USD")
      throw new ReportError(
        "Unsupported or missing NMI currency. No revenue added.",
      );
    const identifiers = [identity(idNamespace, primary)];
    if (family === "nmi")
      identifiers.push(
        identity(
          "nmi:external_id",
          at(statement ? "Merchant External ID" : "External Identifier"),
        ),
      );
    if (family === "authnet")
      identifiers.push(identity("authnet:reference_id", at("Reference ID")));
    let sourcePeriod: Record<string, string> = statementPeriod ?? {
      basis: "not_supplied",
    };
    if (spec.period)
      sourcePeriod = {
        field: spec.period,
        raw: at(spec.period).text,
        basis: "source",
      };
    if (family === "authnet")
      sourcePeriod = {
        collectionMonth: at("Collection Month").text,
        collectionYear: at("Collection Year").text,
        basis: "collection",
      };
    let otherProcessor: OtherProcessorEvidence | undefined;
    if (family === "other-processors") {
      const reportedProcessor=at("Processor").text;
      if (!reportedProcessor.trim() || reportedProcessor.length>120) unsupported();
      otherProcessor={version:1,reportedProcessor,processorKey:processorKey(reportedProcessor),policy:OTHER_POLICY,dba:at("DBA").text,volume:at("Volume").text,transactions:at("Transactions").text};
      identifiers.push({...identifiers[0],namespace:processorNamespace(otherProcessor.processorKey)});
    }
    const amountCell = cell(sheet, rowNumber, amountColumn);
    let amount: string | null;
    try {
      amount = exactAmount(amountCell.text);
    } catch (e) {
      if (!(e instanceof ReportError)) throw e;
      throw new ReportError(`Invalid ${amountHeader} at row ${rowNumber}. Use an exact decimal or leave an unknown amount blank. No revenue added.`);
    }
    lines.push({
      ...(otherProcessor ? {otherProcessor}:{}),
      coordinate: `${name}!${rowNumber}:${amountHeader}`,
      identifiers,
      sourcePeriod,
      rawAmount: amountCell.text,
      amount,
      amountKind: amountCell.kind,
      ...(family === "cardconnect" && h.indexOf("Payouts") >= 0
        ? { sourcePayout: {
            rawAmount: at("Payouts").text,
            amount: exactAmount(at("Payouts").text),
            coordinate: `${name}!${String.fromCharCode(65 + h.indexOf("Payouts"))}${rowNumber}`,
          } }
        : {}),
      ...(amountCell.binary ? { amountBinary: amountCell.binary } : {}),
    });
  }
  if (!lines.length || (family === "nuvei" && !summarySeen)) unsupported();
  validateSourcePeriods(
    family,
    lines.map((l) => l.sourcePeriod),
    reportingMonth,
  );
  return {
    adapterVersion: explicitField ? EXPLICIT_ADAPTER : ADAPTER_VERSION,
    family,
    variant: `${format}:${name}:${headerSignature(h)}`,
    section: family === "nmi" ? "gateway-fees" : "residual-detail",
    lines,
    notices,
  };
}
