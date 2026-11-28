import assert from "node:assert/strict";
import {
  normalizeReport,
  exactAmount,
} from "@/modules/residuals/report-adapters";
import { readReport, ReportError } from "@/modules/residuals/report-reader";
import { matchIdentities } from "@/modules/residuals/normalization-write";
import { validateSourcePeriods } from "@/modules/residuals/report-periods";
import { zipSync, strToU8 } from "fflate";

export const authnetHeader =
  "Payment Gateway ID,Reference ID,Setup Fee,Gateway Fee,CC Transaction Fee,eCheck Fees,FDS Fee,ARB Fee,AU Fee,Other Fee,Residual Adjustments,Collection Attempts,Collection Returns/Subsidized Fees,Residual Amount,Collection Month,Collection Year";
export function syntheticAuthnet(
  rows: { id: string; reference?: string; amount: string }[],
) {
  return Buffer.from(
    "\ufeff" +
      authnetHeader +
      "\r\n" +
      rows
        .map((r) =>
          [
            r.id,
            r.reference ?? "",
            ...Array(11).fill("0"),
            r.amount,
            "7",
            "2026",
          ].join(","),
        )
        .join("\r\n") +
      "\r\n",
  );
}
const body = syntheticAuthnet([
  { id: "000123", reference: "1.234E+14", amount: "-0.1234567890123456789" },
  { id: "000123", reference: "", amount: "" },
  { id: "000123", amount: "0" },
]);
const report = normalizeReport("authnet", "csv", body);
assert.equal(report.lines.length, 3, "Repeated financial lines must survive");
assert.equal(report.lines[0].identifiers[0].value, "000123");
assert.equal(report.lines[0].identifiers[1].value, "1.234E+14");
assert.equal(report.lines[0].identifiers[1].eligible, true);
assert.equal(report.lines[0].amount, "-0.1234567890123456789");
assert.equal(report.lines[1].amount, null);
assert.equal(report.lines[1].rawAmount, "");
assert.equal(report.lines[2].amount, "0");
assert.deepEqual(report.lines[0].sourcePeriod, {
  collectionMonth: "7",
  collectionYear: "2026",
  basis: "collection",
});
for (const invalid of [
  body.toString().replace("Residual Amount", "Other Amount"),
  body.toString().replace("-0.1234567890123456789", "=1+2"),
  body.toString().replace("-0.1234567890123456789", "NaN"),
  body.toString().replace("000123", '"unclosed'),
]) {
  assert.throws(
    () => normalizeReport("authnet", "csv", Buffer.from(invalid)),
    ReportError,
  );
}
assert.equal(exactAmount("-1.234e-3"), "-0.001234");
assert.equal(exactAmount("12e2"), "1200");
assert.throws(
  () =>
    readReport(
      Buffer.from(zipSync({ "oversized.xml": new Uint8Array(40_000_001) })),
      "xlsx",
    ),
  ReportError,
);
assert.throws(
  () =>
    normalizeReport(
      "cardconnect",
      "xlsx",
      Buffer.from(
        zipSync({
          "xl/workbook.xml": strToU8(
            '<workbook><sheets><sheet name="Wrong" id="r1"/></sheets></workbook>',
          ),
          "xl/_rels/workbook.xml.rels": strToU8(
            '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
          ),
          "xl/worksheets/sheet1.xml": strToU8(
            "<worksheet><sheetData/></worksheet>",
          ),
        }),
      ),
    ),
  /Missing required worksheet: Sheet0/,
);
assert.throws(
  () =>
    readReport(
      Buffer.from(
        zipSync({
          "xl/workbook.xml": strToU8(
            '<!DOCTYPE x [<!ENTITY a "xx">]><x>&a;</x>',
          ),
        }),
      ),
      "xlsx",
    ),
  ReportError,
);
const a = {
  id: "one",
  merchant_id: "merchant-one",
  namespace: "gateway_id",
  identifier: "000123",
  reference_id: null,
  evidence: null,
};
assert.equal(matchIdentities(report.lines[0].identifiers, [a]).status, "exact");
assert.equal(
  matchIdentities(report.lines[0].identifiers, [{ ...a, identifier: "123" }])
    .status,
  "unmatched",
);
assert.equal(
  matchIdentities(report.lines[0].identifiers, [
    {
      ...a,
      namespace: "authnet:reference_id",
      identifier: "1.234E+14",
      reference_id: "crosswalk",
      evidence: { source: "synthetic" },
    },
  ]).status,
  "crosswalk",
);
const spaced = normalizeReport(
  "authnet",
  "csv",
  syntheticAuthnet([{ id: " 000123 ", reference: "1.234E+14", amount: "1" }]),
);
assert.equal(spaced.lines[0].identifiers[0].value, " 000123 ");
assert.equal(
  matchIdentities(spaced.lines[0].identifiers, [
    { ...a, identifier: " 000123 " },
  ]).status,
  "exact",
);
assert.equal(
  matchIdentities(spaced.lines[0].identifiers, [a]).status,
  "unmatched",
);
assert.equal(
  normalizeReport("authnet", "csv", body, "2026-08-01").lines.length,
  3,
);
assert.throws(
  () => normalizeReport("authnet", "csv", body, "2026-09-01"),
  /Unexpected source period 2026-07/,
);
for (const period of ["99,not-a-year", ",2026", "7,", "0,2026", "13,2026"]) {
  assert.throws(
    () =>
      normalizeReport(
        "authnet",
        "csv",
        Buffer.from(body.toString().replaceAll("7,2026", period)),
      ),
    /Invalid or missing source period/,
  );
}
assert.throws(
  () =>
    normalizeReport(
      "authnet",
      "csv",
      Buffer.from(body.toString().replace("7,2026", "8,2026")),
    ),
  /Conflicting source periods/,
);
assert.throws(
  () =>
    normalizeReport(
      "authnet",
      "csv",
      Buffer.from(
        body.toString().replace("Residual Amount", "Private unexpected header"),
      ),
    ),
  /Missing required fields: Residual Amount.*Unrecognized headers at column\(s\): 14/,
);
try {
  normalizeReport(
    "authnet",
    "csv",
    Buffer.from(
      body.toString().replace("Residual Amount", "Private unexpected header"),
    ),
  );
} catch (e) {
  assert.ok(
    e instanceof ReportError &&
      !e.message.includes("Private unexpected header"),
  );
}
for (const [family, field, raw] of [
  ["cardconnect", "Period", "2026 July"],
  ["tsys", "year_month", "202607"],
  ["choice", "Date", "7/2026"],
  ["maverick", "Date", "Jul 2026"],
  ["nexio", "Residual Date", "07/01/2026 12:00 AM"],
]) {
  validateSourcePeriods(
    family,
    [{ field, raw, basis: "source" }],
    "2026-07-01",
  );
  assert.throws(
    () =>
      validateSourcePeriods(
        family,
        [{ field, raw: "", basis: "source" }],
        "2026-07-01",
      ),
    /Invalid or missing source period/,
  );
  assert.throws(
    () =>
      validateSourcePeriods(
        family,
        [{ field, raw, basis: "source" }],
        "2026-08-01",
      ),
    /Unexpected source period/,
  );
}
validateSourcePeriods(
  "authnet",
  [{ collectionMonth: "12", collectionYear: "2025", basis: "collection" }],
  "2026-01-01",
);
validateSourcePeriods(
  "nmi",
  [{ start: "2026-09-15", end: "2026-10-15", basis: "statement" }],
  "2026-09-01",
);
for (const end of ["2026-10-32", "2026-09-15", "2026-11-15", ""]) {
  assert.throws(
    () =>
      validateSourcePeriods(
        "nmi",
        [{ start: "2026-09-15", end, basis: "statement" }],
        "2026-09-01",
      ),
    /Invalid or missing source period/,
  );
}
for (const family of ["ems", "nuvei", "nmi"])
  validateSourcePeriods(family, [{ basis: "not_supplied" }], "2026-07-01");
const identity = [
  {
    namespace: "gateway_id",
    value: "000123",
    eligible: true,
    kind: "text" as const,
  },
];
assert.equal(
  matchIdentities(identity, [
    { ...a, reference_id: "ref", evidence: { source: "synthetic" } },
  ]).status,
  "crosswalk",
);
assert.equal(
  matchIdentities(identity, [
    a,
    {
      ...a,
      id: "two",
      merchant_id: "merchant-two",
      reference_id: "ref",
      evidence: { source: "synthetic" },
    },
  ]).status,
  "conflicting",
);
console.log(
  "PASS synthetic precision, blank/zero, exact identities, conflicts, strict shapes, CSV and expansion bounds",
);

// Optional historical validation is read-only. No raw business values are logged,
// copied into fixtures, uploaded or written to application state.
