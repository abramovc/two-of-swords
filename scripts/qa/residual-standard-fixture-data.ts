import { zipSync, strToU8 } from "fflate";
import {
  STANDARD_COLUMNS,
  STANDARD_SOURCES,
} from "@/modules/residuals/standard-upload";

export function standardRows(
  family: string,
  month = "2026-10-01",
  amounts = ["10"],
) {
  const spec = STANDARD_SOURCES[family];
  const headers = [...STANDARD_COLUMNS, ...spec.periods];
  const d = new Date(`${month}T00:00:00Z`),
    next = new Date(d),
    prior = new Date(d);
  next.setUTCMonth(next.getUTCMonth() + 1);
  prior.setUTCMonth(prior.getUTCMonth() - 1);
  const period: Record<string, string> = {
    choice: `${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`,
    "other-processors": month,
    maverick: d.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    cardconnect: `${d.getUTCFullYear()} ${d.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })}`,
    tsys: month.slice(0, 7).replace("-", ""),
    nexio: `${month.slice(5, 7)}/01/${month.slice(0, 4)} 12:00 AM`,
  };
  return [
    headers,
    ...amounts.map((amount, i) => {
      const values: Record<string, string> = {
        Provider: family,
        Processor: "989 Synthetic Processor",
        "Reporting Month": month,
        "Merchant Name": "983 Synthetic Merchant",
        "Account ID": "000983",
        "External Identifier": "",
        "Payline Residuals": amount,
        "Source File": "synthetic-original.xlsx",
        "Source Sheet": family === "nmi" ? "Merchant Payment" : "Sheet1",
        "Source Row": String(i + 2),
        "Source Revenue Field": spec.fields[0],
        "Source Period": period[family],
        "Period Start": month.slice(0, 7) + "-15",
        "Period End": next.toISOString().slice(0, 7) + "-15",
        "Collection Month": String(prior.getUTCMonth() + 1),
        "Collection Year": String(prior.getUTCFullYear()),
        Currency: "USD",
      };
      return headers.map((h) => values[h] ?? "");
    }),
  ];
}
export const standardCsv = (rows: string[][]) =>
  Buffer.from(
    rows
      .map((r) => r.map((v) => '"' + v.replaceAll('"', '""') + '"').join(","))
      .join("\r\n") + "\r\n",
  );
const xml = (v: string) =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const col = (n: number): string =>
  n < 26
    ? String.fromCharCode(65 + n)
    : col(Math.floor(n / 26) - 1) + col(n % 26);
export const standardXlsx = (rows: string[][]) =>
  Buffer.from(
    zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Residuals" r:id="r1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        "<worksheet><sheetData>" +
          rows
            .map(
              (r, i) =>
                `<row r="${i + 1}">` +
                r
                  .map(
                    (v, j) =>
                      `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`,
                  )
                  .join("") +
                "</row>",
            )
            .join("") +
          "</sheetData></worksheet>",
      ),
    }),
  );
