import assert from "node:assert/strict";
import reportSchemas from "@/modules/residuals/report-headers.json";
import { utils, write } from "xlsx";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { buildStatement } from "@/modules/residuals/statement-package";
import { normalizeReport } from "@/modules/residuals/report-adapters";
import { readReport } from "@/modules/residuals/report-reader";
import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { decimal, roundCents } from "@/modules/residuals/decimal";
import type { ResidualResult } from "@/modules/residuals/results-contracts";

const sourceHeaders = [
  "Provider",
  "Reporting Month",
  "Merchant Name",
  "Account ID",
  "External Identifier",
  "Payline Residual",
  "Source File",
  "Source Sheet",
  "Source Row",
  "Source Revenue Field",
  "Period Start",
  "Period End",
  "Currency",
  "Description",
  "Your Cost",
  "Resale Price",
];
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const values = [
  "nmi",
  "2026-09-01",
  ' \t=HYPERLINK("x")\nmerchant',
  "0000000000000000000123E4",
  "00042",
  "123.4567890123456789",
  "upstream.xlsx",
  "Merchant Payment",
  "2",
  "Accrued Amount",
  "2026-09-15",
  "2026-10-15",
  "USD",
  "'@formula,\ntext",
  "PRIVATE_COST",
  "PRIVATE_PRICE",
];
const bytes = Buffer.from(
  [
    sourceHeaders,
    values,
    values.map((v, i) => (i === 8 ? "3" : i === 5 ? "" : v)),
    values.map((v, i) => (i === 3 ? "OTHER_RECIPIENT" : i === 8 ? "4" : v)),
  ]
    .map((row) => row.map(quote).join(","))
    .join("\r\n") + "\r\n",
);
const normalized = normalizeReport("nmi", "csv", bytes, "2026-09-01");
const input: CalculationInput = {
  month: "2026-09-01",
  lines: normalized.lines.slice(0, 2).map((l, i) => ({
    id: "c" + i,
    source_id: "source",
    coordinate: l.coordinate,
    adapter_version: normalized.adapterVersion,
    merchant_id: "m",
    account_id: "a",
    amount: l.amount,
    disposition: "ready",
  })),
  accounts: [{ id: "a", merchant_id: "m" }],
  scopes: [
    {
      id: "s",
      payee_id: "p",
      name: "Own",
      component: "merchant_referral",
      merchant_id: "m",
      account_id: null,
      agreement_schedule_id: null,
      generation: 1,
    },
  ],
  terms: [
    {
      ...emptyTerms("no_residual"),
      id: "term",
      schedule_id: "s",
      generation: 1,
      effective_month: "2026-01-01",
      cancelled: false,
      actor: "Synthetic",
      reason: "Private internal",
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.5",
    },
  ],
  risk: [],
  changes: [],
  decisions: [],
  adjustments: [
    {
      id: "adj",
      payee_id: "p",
      merchant_id: "m",
      cents: "-125",
      reason: "PRIVATE_REASON",
    },
  ],
};
const calc = calculateResiduals(input),
  checksum = createHash("sha256").update(bytes).digest("hex");
const r: ResidualResult = {
  version: 1,
  revisionId: "publication",
  revision: 1,
  month: input.month,
  status: "approved",
  approval: {
    requestId: "req",
    userId: "PRIVATE_ADMIN",
    name: "PRIVATE_ADMIN",
    at: "2026-10-01T12:00:00Z",
  },
  generation: 1,
  asOf: "2026-10-01",
  dependencyDigest: "private",
  calculationVersion: "v1",
  calculationRequestId: "req",
  current: true,
  summary: calc.summary,
  recipients: calc.recipients.map((p) => ({
    ...p,
    name: "Own",
    roundedCents:
      p.preciseAmount === null ? null : roundCents(decimal(p.preciseAmount)),
  })),
  inputs: input,
  evidence: input.lines.map((l, i) => ({
    id: l.id,
    sourceId: l.source_id,
    coordinate: l.coordinate,
    rawAmount: normalized.lines[i].rawAmount,
    rawIdentifiers: { identifiers: normalized.lines[i].identifiers },
    sourcePeriod: normalized.lines[i].sourcePeriod,
    provider: "NMI",
    catalogId: "nmi",
    accountKind: "gateway",
    identifier: values[3],
    merchantId: "m",
    accountId: "a",
    originalMerchantId: "m",
    originalAccountId: "a",
  })),
  sources: [
    {
      id: "source",
      provider: "NMI",
      reportScope: "gateway",
      role: "revenue",
      disposition: "ready",
      reason: null,
      filename: "synthetic.csv",
      artifactId: "artifact",
      checksum,
    },
  ],
  merchants: [{ id: "m", name: "Own business", revision: 1 }],
  accounts: [],
  partners: [],
  decisions: [],
  history: [],
  termConflicts: [],
  termBaselines: [],
  readiness: {
    ready: true,
    blockers: [],
    partial: true,
    received: 1,
    expected: 1,
    excludedSources: 0,
  },
  package: null,
};
const original = {
  id: "artifact",
  checksum,
  filename: "synthetic.csv",
  bytes,
  format: "csv" as const,
};
// Duplicate own component authorizes one physical row, not another source row.
r.recipients[0].detail.lines.push({
  ...r.recipients[0].detail.lines[0],
  scheduleId: "additional-component",
});
const extracted = unzipSync(buildStatement(r, "p", [original]));
const sourceName = Object.keys(extracted).find((n) =>
  n.startsWith("sources/"),
)!;
const book = readReport(Buffer.from(extracted[sourceName]), "csv").get("CSV")!;
const decode = (s: string) =>
  s === "" ? "" : (assert(s.startsWith("'")), s.slice(1));
const header = [...book.get(1)!.values()].map((c) => c.text);
assert(!header.includes("Your Cost"));
assert(!header.includes("Resale Price"));
assert.equal(book.size, 3);
for (const [row, raw] of [
  [2, values],
  [3, values.map((v, i) => (i === 8 ? "3" : i === 5 ? "" : v))],
] as const)
  for (const [index, h] of header.entries())
    assert.equal(
      decode(book.get(row)!.get(index)!.text),
      raw[sourceHeaders.indexOf(h)],
    );
const text = Object.values(extracted)
  .map((v) => strFromU8(v))
  .join("\n");
for (const denied of [
  "OTHER_RECIPIENT",
  "PRIVATE_COST",
  "PRIVATE_PRICE",
  "PRIVATE_REASON",
  "PRIVATE_ADMIN",
])
  assert(!text.includes(denied), denied);
const summary = readReport(
  Buffer.from(extracted["earnings-summary.csv"]),
  "csv",
).get("CSV")!;
const sh = [...summary.get(1)!.values()].map((c) => c.text),
  rows = [...summary]
    .slice(1)
    .map(([, v]) =>
      Object.fromEntries(sh.map((h, i) => [h, decode(v.get(i)?.text ?? "")])),
    );
assert.equal(rows.filter((x) => x.row_type === "earning").length, 3);
assert.equal(rows.find((x) => x.availability === "unknown")?.amount, "");
assert.equal(rows.find((x) => x.row_type === "adjustment")?.amount, "-1.25");
assert.equal(rows.at(-1)?.rounded_cents, r.recipients[0].roundedCents);
assert.equal(rows.at(-1)?.precise_subtotal, r.recipients[0].preciseAmount);
assert.throws(() => buildStatement(r, "other", [original]));
assert.throws(() => buildStatement({ ...r, status: "draft" }, "p", [original]));
assert.throws(() =>
  buildStatement(r, "p", [{ ...original, bytes: Buffer.from("corrupt") }]),
);
assert.throws(() =>
  buildStatement(
    {
      ...r,
      evidence: r.evidence.map((e) => ({
        ...e,
        coordinate: "CSV!999:Payline Residual",
      })),
    },
    "p",
    [original],
  ),
);
console.log(
  "PASS extracted statement: exact tokens/formulas/blanks, scoped columns/rows, multi-component dedup, unknown, signed adjustment and persisted total; fail-closed recipient/draft/hash/coordinate.",
);

// Independent review regressions: processor-specific MID is not a gateway
// external reference; XML scalar text with xml:space keeps its exact spelling.
function exportOther(originalBytes: Buffer, format: "csv" | "xlsx", family = "other-processors") {
  const report = normalizeReport(
    family,
    format,
    originalBytes,
    input.month,
  );
  const originalHash = createHash("sha256").update(originalBytes).digest("hex");
  const nextInput: CalculationInput = {
    ...input,
    adjustments: [],
    lines: report.lines.map((line, i) => ({
      ...input.lines[0],
      id: `other${i}`,
      coordinate: line.coordinate,
      adapter_version: report.adapterVersion,
      amount: line.amount,
    })),
  };
  const next = calculateResiduals(nextInput);
  const frozen: ResidualResult = {
    ...r,
    inputs: nextInput,
    summary: next.summary,
    recipients: next.recipients.map((p) => ({
      ...p,
      name: "Own",
      roundedCents:
        p.preciseAmount === null ? null : roundCents(decimal(p.preciseAmount)),
    })),
    sources: r.sources.map((s) => ({
      ...s,
      checksum: originalHash,
      filename: `other.${format}`,
    })),
    evidence: report.lines.map((line, i) => ({
      ...r.evidence[0],
      id: `other${i}`,
      coordinate: line.coordinate,
      rawAmount: line.rawAmount,
      rawIdentifiers: {
        identifiers: line.identifiers,
        otherProcessor: line.otherProcessor,
      },
      sourcePeriod: line.sourcePeriod,
      catalogId: family,
      provider: line.otherProcessor?.reportedProcessor ?? family,
      accountKind: "processor",
      identifier: line.identifiers[0].value,
    })),
  };
  return unzipSync(
    buildStatement(frozen, "p", [
      {
        ...original,
        checksum: originalHash,
        bytes: originalBytes,
        format,
        filename: `other.${format}`,
      },
    ]),
  );
}
function exactExportedRow(
  files: ReturnType<typeof unzipSync>,
  expected: Record<string, string>,
) {
  const name = Object.keys(files).find((n) => n.startsWith("sources/"))!;
  const sheet = readReport(Buffer.from(files[name]), "csv").get("CSV")!;
  const headers = [...sheet.get(1)!.values()].map((c) => c.text);
  for (const [name, value] of Object.entries(expected)) {
    const index = headers.indexOf(name);
    assert(index >= 0, name);
    assert.equal(decode(sheet.get(2)!.get(index)!.text), value, name);
  }
}

const workbookBytes = (
  headers: string[],
  values: string[],
  sheetName: string,
) => {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([headers, values]),
    sheetName,
  );
  return Buffer.from(write(book, { type: "buffer", bookType: "xlsx" }));
};
const exactName = " \t=1+1,\n'keep spaces  ";
for (const residual of ["Payline Residual", "Payline Residuals"]) {
  const h = [
    "Provider",
    "Reporting Month",
    "Merchant Name",
    "Account ID",
    "External Identifier",
    residual,
    "Source File",
    "Source Sheet",
    "Source Row",
    "Source Revenue Field",
    "Source Period",
    "Processor",
  ];
  const v = [
    "other-processors",
    input.month,
    exactName,
    "000001E99",
    "",
    "123.4567890123456789",
    "upstream.xlsx",
    "Sheet1",
    "2",
    "Residual",
    input.month,
    "Synthetic Processor",
  ];
  for (const format of ["csv", "xlsx"] as const) {
    const bytes =
      format === "csv"
        ? Buffer.from(
            [h, v].map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n",
          )
        : workbookBytes(h, v, "Prepared");
    exactExportedRow(
      exportOther(bytes, format),
      Object.fromEntries(h.map((name, i) => [name, v[i]])),
    );
  }
}
const nativeHeaders = [
  "MID",
  "DBA",
  "Activity_Month",
  "Processor",
  "Volume",
  "Transactions",
  "Residual",
];
const nativeValues = [
  "000001E99",
  exactName,
  input.month,
  "Synthetic Processor",
  "",
  "0",
  "123.4567890123456789",
];
const nativeBytes = workbookBytes(nativeHeaders, nativeValues, "Sheet1");
assert(
  Object.values(unzipSync(nativeBytes)).some((v) =>
    strFromU8(v).includes('xml:space="preserve"'),
  ),
  "Regression fixture must contain XML text wrapper",
);
exactExportedRow(
  exportOther(nativeBytes, "xlsx"),
  Object.fromEntries(nativeHeaders.map((h, i) => [h, nativeValues[i]])),
);
console.log(
  "PASS actual normalizer→calculator→extracted ZIP: Other processors CSV/XLSX singular/plural and native XML-preserved text.",
);

// 992: the renamed native column is authoritative through the same frozen ZIP
// boundary. Other payout/cost/native-only columns must not join its allowlist.
for (const residual of ["Payline Residual", "Payline Residuals"]) {
  const h = reportSchemas["maverick:CSV"].find(h => h.length === 56 && h.includes("MID"))!;
  const v = h.map(name => ({
    Date: "Sep-26", MID: "00000000000000992", DBA: exactName,
    "Agent Payout": "123.4567890123456789", "Agent Net Revenue": "999.99",
    "Sub Agent Payout": "PRIVATE_SUB_PAYOUT", "Agent Name": "PRIVATE_OTHER_AGENT",
  } as Record<string,string>)[name] ?? "");
  const renamed = h.map(name => name === "Agent Payout" ? residual : name);
  const bytes = Buffer.from([renamed,v].map(row => row.map(quote).join(",")).join("\r\n"));
  const files = exportOther(bytes,"csv","maverick");
  exactExportedRow(files,{[residual]: "123.4567890123456789", MID:"00000000000000992", DBA:exactName});
  const all = Object.values(files).map(v => strFromU8(v)).join("\n");
  assert(!all.includes("PRIVATE_SUB_PAYOUT"));
  assert(!all.includes("PRIVATE_OTHER_AGENT"));
  const selectedName = Object.keys(files).find(n => n.startsWith("sources/"))!;
  const sheet = readReport(Buffer.from(files[selectedName]),"csv").get("CSV")!;
  assert.equal(sheet.size,2);
  assert(![...sheet.get(1)!.values()].some(c => c.text === "Agent Payout"));
}
// A native workbook can choose a different revenue field while unknown remains
// blank and exact XML text stays intact. Existing native/prepared cases above
// continue to use their historical adapter and disclosure contract unchanged.
const overrideHeaders = nativeHeaders.map(h=>h === "Residual" ? "Payline Residual" : h);
exactExportedRow(exportOther(workbookBytes(overrideHeaders,nativeValues,"Sheet1"),"xlsx"),{
  "Payline Residual":"123.4567890123456789",MID:"000001E99",DBA:exactName,
});
const blankOverride = nativeValues.map((v,i)=>i===6?"":v);
exactExportedRow(exportOther(workbookBytes(overrideHeaders,blankOverride,"Sheet1"),"xlsx"),{
  "Payline Residual":"",MID:"000001E99",
});
console.log("PASS explicit native Maverick aliases and Other workbook through normalizer/calculator/frozen ZIP; exact revenue, unknowns, identifiers and disclosure exclusions retained.");
