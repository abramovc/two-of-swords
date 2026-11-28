import "server-only";
import headers from "./report-headers.json";
import {
  reportHeaders,
  headerSignature,
  ADAPTER_VERSION,
  EXPLICIT_ADAPTER,
  explicitNativeRevenue,
} from "./report-adapters";
import {
  STANDARD_ADAPTER,
  STANDARD_COLUMNS,
  STANDARD_DETAIL_COLUMNS,
  STANDARD_REVENUE_HEADERS,
  STANDARD_SOURCES,
} from "./standard-upload";
import { cell, type Sheet } from "./report-reader";
import type { ResultEvidence } from "./results-contracts";

// Disclosure allowlist from the actual-original review, not the ingestion contract.
const native: Record<string, { sheet: string; id: string; columns: string[] }> =
  {
    cardconnect: {
      sheet: "Sheet0",
      id: "MID",
      columns: [
        "Period",
        "MID",
        "DBA",
        "Bankcard Volume",
        "Bankcard Count",
        "Gross Commission",
      ],
    },
    tsys: {
      sheet: "Sheet1",
      id: "merchant_id",
      columns: [
        "year_month",
        "merchant_id",
        "dba_name",
        "total_settle_tickets",
        "net_settle_volume",
        "STW_total_residual",
      ],
    },
    maverick: {
      sheet: "CSV",
      id: "MID",
      columns: [
        "Date",
        "MID",
        "ACH ID",
        "DBA",
        "Sales Count",
        "Sales Amount",
        "Agent Net Revenue",
      ],
    },
    ems: {
      sheet: "Sheet 1",
      id: "MID",
      columns: ["DBA", "MID", "BC Volume", "BC Auths", "Res. Earned"],
    },
    nexio: {
      sheet: "Sheet1",
      id: "Merchant ID",
      columns: [
        "Residual Date",
        "Merchant ID",
        "Merchant Name",
        "Auth Count",
        "Volume",
        "Agent Residual",
      ],
    },
    choice: {
      sheet: "Report",
      id: "Merchant MID",
      columns: [
        "Merchant MID",
        "Merchant Name",
        "Date",
        "Gross Vol",
        "Transaction",
        "Net Residual",
      ],
    },
    nuvei: {
      sheet: "PPI",
      id: "MID",
      columns: [
        "MID",
        "DBA Name",
        "V/MC/Discover Vol",
        "V/MC/Discover Cnt",
        "AMEX Vol",
        "AMEX Cnt",
        "Wex Voyager Volume",
        "Wex Voyager Count",
        "EBT Vol",
        "EBT Cnt",
        "PIN DEB Vol",
        "PIN DEB Cnt",
        "VISA MC REF vol",
        "VISA MC REF cnt",
        "MCP Volume",
        "MCP Count",
        "Agent Net",
      ],
    },
    nmi: {
      sheet: "Worksheet",
      id: "Gateway ID",
      columns: [
        "Gateway ID",
        "Merchant",
        "External Identifier",
        "Fees",
        "Processor Name",
        "Processing Platform",
        "Quantity",
        "Total Commission",
        "Currency",
      ],
    },
    authnet: {
      sheet: "CSV",
      id: "Payment Gateway ID",
      columns: [
        "Payment Gateway ID",
        "Reference ID",
        "Residual Amount",
        "Collection Month",
        "Collection Year",
      ],
    },
    "other-processors": {
      sheet: "Sheet1",
      id: "MID",
      columns: [
        "MID",
        "DBA",
        "Activity_Month",
        "Processor",
        "Volume",
        "Transactions",
        "Residual",
      ],
    },
  };
const nmiStatement = {
  sheet: "Merchant Payment",
  id: "Merchant ID",
  columns: [
    "Merchant ID",
    "Merchant",
    "Merchant External ID",
    "Currency",
    "Processor",
    "Description",
    "Quantity",
    "Accrued Amount",
  ],
};
const standardAllowed = new Set<string>([
  ...STANDARD_COLUMNS,
  ...STANDARD_REVENUE_HEADERS,
  "Source Period",
  "Processor",
  "Collection Month",
  "Collection Year",
  "Period Start",
  "Period End",
  "Currency",
  "Volume",
  "Transactions",
  "Description",
  "Quantity",
]);
export function statementRow(
  sheet: Sheet,
  sheetName: string,
  row: number,
  field: string,
  evidence: ResultEvidence,
  adapter: string,
) {
  const family = evidence.catalogId ?? "",
    h = reportHeaders(sheet);
  let permitted: Set<string>, primary: string, external: string | undefined;
  const standard = adapter === STANDARD_ADAPTER;
  if (standard) {
    const spec = STANDARD_SOURCES[family];
    const revenue = STANDARD_REVENUE_HEADERS.filter((v) => h.includes(v));
    if (!spec || revenue.length !== 1 || field !== revenue[0])
      throw Error("Statement schema unavailable");
    const required = [
      ...STANDARD_COLUMNS.filter((v) => v !== "Payline Residuals"),
      revenue[0],
      ...spec.periods,
    ];
    const ingress = new Set<string>([...required, ...STANDARD_DETAIL_COLUMNS]);
    if (
      new Set(h).size !== h.length ||
      required.some((v) => !h.includes(v)) ||
      h.some((v) => !ingress.has(v))
    )
      throw Error("Statement schema unavailable");
    permitted = standardAllowed;
    primary = "Account ID";
    external = ["nmi", "authnet"].includes(family)
      ? "External Identifier"
      : undefined;
  } else {
    const explicit = adapter === EXPLICIT_ADAPTER;
    const spec =
      family === "nmi" && sheetName === "Merchant Payment"
        ? nmiStatement
        : native[family];
    const variants = (headers as Record<string, string[][]>)[
      `${family}:${sheetName}`
    ];
    if (
      (!explicit && adapter !== ADAPTER_VERSION) ||
      !spec ||
      spec.sheet !== sheetName ||
      (explicit
        ? explicitNativeRevenue(family, sheetName, h) !== field
        : !variants?.some((v) => headerSignature(v) === headerSignature(h)))
    )
      throw Error("Statement schema unavailable");
    permitted = new Set(spec.columns);
    // Only the authoritative revenue label joins the existing disclosure list;
    // unrelated native columns remain private. Frozen row/amount/identity checks
    // below still gate every exported value.
    if (explicit) permitted.add(field);
    primary =
      family === "maverick" && h.includes("ACH ID") ? "ACH ID" : spec.id;
    external =
      family === "nmi"
        ? sheetName === "Merchant Payment"
          ? "Merchant External ID"
          : "External Identifier"
        : family === "authnet"
          ? "Reference ID"
          : undefined;
    if (
      !explicit &&
      (!permitted.has(field) ||
        (field !== spec.columns.at(-1) &&
          !(
            family === "nmi" &&
            ["Total Commission", "Accrued Amount"].includes(field)
          ) &&
          !(family === "authnet" && field === "Residual Amount")))
    )
      throw Error("Statement amount field unavailable");
  }
  const at = (name: string) => cell(sheet, row, h.indexOf(name)).text;
  const ids = evidence.rawIdentifiers.identifiers;
  const reference = ids?.find(
    (id) =>
      id.namespace ===
      (family === "nmi" ? "nmi:external_id" : "authnet:reference_id"),
  );
  if (
    row < 2 ||
    !sheet.has(row) ||
    !h.includes(field) ||
    at(field) !== (evidence.rawAmount ?? "") ||
    !ids?.length ||
    at(primary) !== ids[0].value ||
    (external && (!reference || at(external) !== reference.value))
  )
    throw Error("Statement evidence mismatch");
  if (/^(?:grand\s+)?totals?$/i.test(at(primary).trim()))
    throw Error("Statement summary row denied");
  const selected = h.flatMap((name, index) =>
    permitted.has(name) ? [index] : [],
  );
  return {
    headers: selected.map((i) => h[i]),
    values: selected.map((i) => cell(sheet, row, i).text),
    kinds: selected.map((i) => cell(sheet, row, i).kind),
  };
}
