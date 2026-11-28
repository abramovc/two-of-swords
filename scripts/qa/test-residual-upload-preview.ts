import assert from "node:assert/strict";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import { previewUpload } from "@/modules/residuals/upload-preview";
import { normalizeReport } from "@/modules/residuals/report-adapters";
import { STANDARD_ADAPTER } from "@/modules/residuals/standard-upload";
import { standardCsv, standardXlsx, standardRows } from "./residual-standard-fixture-data";

const actor = { organizationId: "00000000-0000-4000-8000-000000000001", userId: "00000000-0000-4000-8000-000000000002" };
const target = { revisionId: "00000000-0000-4000-8000-000000000003", sourceId: "00000000-0000-4000-8000-000000000004", expectedGeneration: 2 };
const source = { role: "revenue", format: "csv", mapping: { catalogId: "authnet", adapterVersion: STANDARD_ADAPTER, formats: ["csv"] } };
let queries = 0;
let selected: typeof source | undefined = source;
const db = { query: async (sql: string) => {
  assert.match(sql, /^select /i, "preview may only read");
  queries++;
  return { rows: selected ? [selected] : [], rowCount: selected ? 1 : 0 };
} } as ApplicationPromotionDatabase;

async function check(rows: string[][], filename = "synthetic.csv") {
  const bytes = standardCsv(rows);
  const originalBytes = Buffer.from(bytes);
  const result = await previewUpload(db, actor, "2026-09-01", { ...target, filename, bytes });
  assert.deepEqual(bytes, originalBytes, "preview does not rewrite uploaded content");
  assert(result.ok);
  return result.value;
}

async function main() {
  const rows = standardRows("authnet", "2026-09-01", ["-0.1234567890123456789", "0", ""]);
  // The same report may carry unknown, explicit zero and exact signed amounts.
  const before = normalizeReport("authnet", "csv", standardCsv(rows), "2026-09-01");
  const preview = await check(rows);
  assert.deepEqual(preview.columns, { revenue: "Payline Residuals", identifiers: ["Account ID", "External Identifier"] });
  assert.equal(preview.rows, 3);
  assert.equal(preview.missingAmounts, 1);
  assert.equal(preview.unresolvedIdentifiers, 0);
  assert.equal(preview.error, null);
  assert.deepEqual(normalizeReport("authnet", "csv", standardCsv(rows), "2026-09-01"), before);
  assert.deepEqual(before.lines.map((line) => line.amount), ["-0.1234567890123456789", "0", null]);
  assert(!JSON.stringify(preview).includes("000983"), "preview discloses columns and counts, not account values");
  const accountId = rows[0].indexOf("Account ID");
  const missingId = await check(rows.map((row, i) => row.map((value, j) => i === 1 && j === accountId ? "" : value)));
  assert.equal(missingId.unresolvedIdentifiers, 1);
  const nativeHeader = "Payment Gateway ID,Reference ID,Setup Fee,Gateway Fee,CC Transaction Fee,eCheck Fees,FDS Fee,ARB Fee,AU Fee,Other Fee,Residual Adjustments,Collection Attempts,Collection Returns/Subsidized Fees,Residual Amount,Collection Month,Collection Year".split(",");
  const native = await check([nativeHeader, ["000983", "", ...Array(11).fill("0"), "", "8", "2026"]]);
  assert.deepEqual(native.columns, { revenue: "Residual Amount", identifiers: ["Payment Gateway ID", "Reference ID"] });
  assert.equal(native.missingAmounts, 1);
  const amount = rows[0].indexOf("Payline Residuals");
  const invalid = rows.map((row, i) => row.map((value, j) => i === 1 && j === amount ? "NaN" : value));
  const rejected = await check(invalid);
  assert.match(rejected.error!, /amount/i);
  assert.deepEqual(rejected.columns, preview.columns, "recognized schema survives the parser's amount rejection");
  assert.equal(rejected.rows, null, "failed parse never claims complete counts");
  assert.equal(rejected.missingAmounts, null);
  assert.throws(() => normalizeReport("authnet", "csv", standardCsv(invalid), "2026-09-01"), /amount/i);
  const unknownSchema = await check(rows.map((row, i) => i === 0 ? [...row, "Bank Account Number"] : [...row, "private"]));
  assert(unknownSchema.error);
  assert.equal(unknownSchema.columns, null);
  const wrongFormat = await check(rows, "synthetic.xlsx");
  assert.match(wrongFormat.error!, /structure/);
  const xlsx = await previewUpload(db, actor, "2026-09-01", { ...target, filename: "synthetic.xlsx", bytes: standardXlsx(rows) });
  assert(xlsx.ok);
  assert.deepEqual(xlsx.value, preview, "Both standard formats bypass only native extension eligibility, not parsing");
  assert.equal(wrongFormat.columns, null);
  selected = { ...source, role: "reference" };
  const reference = await check([["arbitrary", "reference"]]);
  assert.equal(reference.referenceOnly, true);
  assert.equal(reference.rows, null);
  assert.equal(reference.error, null);
  selected = undefined;
  assert.deepEqual(await previewUpload(db, actor, "2026-09-01", { ...target, filename: "synthetic.csv", bytes: standardCsv(rows) }), { ok: false, error: "denied" });
  const priorQueries = queries;
  assert.deepEqual(await previewUpload(db, actor, "2026-09-01", { ...target, expectedGeneration: -1, filename: "synthetic.csv", bytes: standardCsv(rows) }), { ok: false, error: "invalid" });
  assert.equal(queries, priorQueries);
  console.log("Upload preview PASS: exact parser, native/prepared columns, unknown/zero/signed preservation, unusable identifiers, columns on invalid amount, incomplete counts on rejection, unsupported format, reference-only, no account data, read-only queries. Database authorization needs separate integration proof.");
}
void main();
