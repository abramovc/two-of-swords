import assert from "node:assert/strict";
import { normalizeReport } from "@/modules/residuals/report-adapters";
import {
  STANDARD_ADAPTER,
  STANDARD_SOURCES,
} from "@/modules/residuals/standard-upload";
import { decimal, decimalText, add } from "@/modules/residuals/decimal";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { CATALOG, sourceUploadFormats } from "@/modules/residuals/intake-contracts";
import { ReportError } from "@/modules/residuals/report-reader";
import {
  standardRows,
  standardCsv,
  standardXlsx,
} from "./residual-standard-fixture-data";
for (const family of Object.keys(STANDARD_SOURCES)) {
  for (const format of ["csv", "xlsx"] as const) {
  const encode = format === "csv" ? standardCsv : standardXlsx;
  const rows = standardRows(family, "2026-10-01", [
    "-0.1234567890123456789",
    "0",
    "",
  ]);
  const parse = (data = rows) =>
    normalizeReport(family, format, encode(data), "2026-10-01");
  const report = parse();
  const singular = rows.map((row, i) => i === 0 ? row.map(v => v === "Payline Residuals" ? "Payline Residual" : v) : row);
  assert.deepEqual(parse(singular).lines.map(l => [l.rawAmount, l.amount, l.identifiers]), report.lines.map(l => [l.rawAmount, l.amount, l.identifiers]));
  assert.throws(() => parse(rows.map((r,i) => [...r, i === 0 ? "Payline Residual" : "999"])), /exactly one/);
  if (family === "other-processors") {
    assert.equal(report.lines[0].otherProcessor?.reportedProcessor, "989 Synthetic Processor");
    assert.equal(report.lines[0].identifiers[1].namespace, "other-processors:989 synthetic processor:mid");
  }
  assert.equal(report.adapterVersion, STANDARD_ADAPTER);
  assert.deepEqual(
    report.lines.map((l) => l.amount),
    ["-0.1234567890123456789", "0", null],
  );
  assert.equal(report.lines[0].identifiers[0].value, "000983");
  assert.equal(report.lines[0].sourcePeriod.sourceRow, "2");
  assert(report.lines.every((l) => !l.sourcePayout));
  const changed = (field: string, value: string) =>
    rows.map((r, i) =>
      i === 1 ? r.map((v, j) => (rows[0][j] === field ? value : v)) : r,
    );
  for (const [field, value] of [
    ["Provider", "other"],
    ["Reporting Month", "2026-09-01"],
    ["Payline Residuals", "=2+3"],
    ["Source Row", ""],
    ["Source Revenue Field", "Partner Payout"],
  ])
    assert.throws(() => parse(changed(field, value)), ReportError);
  for (const forbidden of [
    "Payouts",
    "Agent Split",
    "Bank Account Number",
    "Invoice Amount",
  ])
    assert.throws(
      () =>
        parse(
          rows.map((r, i) => [...r, i === 0 ? forbidden : "private-sentinel"]),
        ),
      ReportError,
    );
  assert.throws(
    () => parse([rows[0], rows[1], rows[1]]),
    /Duplicate source row/,
  );
  if (family === "nmi") {
    for (const sheet of ["All Lines", "Payment", "Starting Balance", "Summary"])
      assert.throws(() => parse(changed("Source Sheet", sheet)), ReportError);
    assert.throws(() => parse(changed("Currency", "EUR")), ReportError);
    assert.throws(
      () => parse(changed("Period End", "2026-12-15")),
      ReportError,
    );
    const returns = changed("Source Sheet", "Merchant Payment Return");
    assert.equal(
      parse(returns).lines[0].amount,
      "-0.1234567890123456789",
      "Prepared signed returns are never negated again",
    );
  }
  if (family === "cardconnect")
    assert.throws(
      () => parse(changed("Source Period", "2026 September")),
      ReportError,
    );
}
}
console.log(
  "Standardized revenue parser: ten families × both formats, exact signed/zero/unknown, provenance, periods and denied columns PASS",
);

for (const c of CATALOG) {
  const source = {role: "revenue", format: c.formats[0], mapping: {catalogId:c.id,formats:[...c.formats]}};
  const mapping = JSON.stringify(source.mapping);
  for (const f of ["csv","xlsx"]) assert(sourceUploadFormats(source).includes(f));
  assert.equal(JSON.stringify(source.mapping),mapping,"Eligibility never edits the saved native mapping");
  assert.equal(sourceUploadFormats(source).includes("xls"),c.id==="nuvei");
  assert.deepEqual(sourceUploadFormats({...source,role:"reference"}),c.formats);
}
for (const format of ["csv","xlsx"] as const) {
  const rows = standardRows("nuvei","2026-10-01",["7800.0054",...Array(23).fill("0")]);
  rows[0][rows[0].indexOf("Payline Residuals")]="Payline Residual";
  for (const [i,row] of rows.slice(1).entries()) row[rows[0].indexOf("Account ID")]=i===17 ? "000000000017" : `000989${i}`;
  const report=normalizeReport("nuvei",format,format==="csv"?standardCsv(rows):standardXlsx(rows),"2026-10-01");
  assert.equal(report.lines.length,24);
  assert.equal(decimalText(report.lines.reduce((sum,l)=>add(sum,decimal(l.amount!)),decimal("0"))),"7800.0054");
  assert.equal(report.lines.find(l=>l.identifiers[0].value==="000000000017")!.amount,"0");
}
const exactRows=standardRows("nuvei");
const files=unzipSync(standardXlsx(exactRows));
const sheet=strFromU8(files["xl/worksheets/sheet1.xml"]);
for(const bad of [
  sheet.replace('<c r="D2" t="inlineStr"><is><t>000983</t></is></c>','<c r="D2"><v>983</v></c>'),
  sheet.replace('<c r="F2" t="inlineStr"><is><t>10</t></is></c>','<c r="F2" t="e"><v>#VALUE!</v></c>'),
  sheet.replace('<c r="F2" t="inlineStr"><is><t>10</t></is></c>','<c r="F2"><f>1+1</f><v>2</v></c>'),
]) {
  assert.notEqual(bad,sheet);
  assert.throws(()=>normalizeReport("nuvei","xlsx",Buffer.from(zipSync({...files,"xl/worksheets/sheet1.xml":strToU8(bad)})),"2026-10-01"),ReportError);
}
const multi={...files,"xl/workbook.xml":strToU8(strFromU8(files["xl/workbook.xml"]).replace('</sheets>','<sheet name="Extra" r:id="r1"/></sheets>'))};
assert.throws(()=>normalizeReport("nuvei","xlsx",Buffer.from(zipSync(multi)),"2026-10-01"),ReportError);
console.log("989 eligibility, native boundaries, exact Nuvei regression, unsafe numeric IDs, errors/formulas and extra-sheet rejection PASS");
