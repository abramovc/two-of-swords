import "server-only";
import { strToU8, zipSync, type Zippable } from "fflate";
import { createHash } from "node:crypto";
import { packageCsvCell } from "./draft-package";
import { readReport, cell } from "./report-reader";
import { reportHeaders } from "./report-adapters";
import { statementRow } from "./statement-columns";
import { decimalText, fromCents } from "./decimal";
import type { FileFormat } from "./intake-contracts";
import type { ResidualResult, ResultEvidence } from "./results-contracts";

export type StatementOriginal = {
  id: string;
  checksum: string;
  filename: string;
  bytes: Buffer;
  format: FileFormat;
};
// All nonempty data fields use the existing reversible text encoding, including
// exact decimal tokens. No spreadsheet numeric coercion or formula evaluation.
const csv = (headers: string[], rows: (string | null | undefined)[][]) =>
  [
    headers.map((value) => packageCsvCell({ value, kind: "text" })).join(","),
    ...rows.map((row) =>
      row.map((value) => packageCsvCell({ value, kind: "id" })).join(","),
    ),
  ].join("\r\n") + "\r\n";
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "-");
const exactDecimal = (value: string | null | undefined) => {
  if (value != null && !/^-?\d+(\.\d+)?$/.test(value))
    throw Error("Invalid statement decimal");
  return value;
};
export function statementEvidence(r: ResidualResult, payeeId: string) {
  const p = r.recipients.find((p) => p.payeeId === payeeId);
  if (!p || r.status !== "approved" || !r.approval?.at)
    throw Error("Statement unavailable");
  return [
    ...new Set(
      p.detail.lines.flatMap((l) =>
        l.contributionId ? [l.contributionId] : [],
      ),
    ),
  ].map((id) => {
    const e = r.evidence.find((e) => e.id === id),
      input = r.inputs.lines.find((l) => l.id === id);
    if (
      !e ||
      !input ||
      input.source_id !== e.sourceId ||
      input.coordinate !== e.coordinate
    )
      throw Error("Statement evidence unavailable");
    return e;
  });
}
export function buildStatement(
  r: ResidualResult,
  payeeId: string,
  originals: StatementOriginal[],
) {
  const evidence = statementEvidence(r, payeeId),
    p = r.recipients.find((p) => p.payeeId === payeeId)!;
  if (
    evidence.length > 20_000 ||
    originals.length > 100 ||
    originals.reduce((n, o) => n + o.bytes.length, 0) > 40_000_000
  )
    throw Error("Statement size limit");
  const files: Zippable = {},
    entries = new Map<
      string,
      { headers: Uint8Array; labels: string[]; rows: Map<number, Uint8Array> }
    >();
  let sourceBytes = 0;
  const retainSource = (bytes: Uint8Array) => {
    sourceBytes += bytes.length;
    if (sourceBytes > 40_000_000) throw Error("Statement size limit");
    return bytes;
  };
  const provenance: {
    entry: string;
    filename: string;
    checksum: string;
    sheet: string;
    row: number;
    adapter: string;
    cellKinds: string[];
  }[] = [];
  const byEvidence = new Map<
    string,
    { entry: string; e: ResultEvidence; adapter: string }
  >();
  // Group only evidence references. Keep at most one expanded workbook alive;
  // the compressed input bound must not multiply the reader's expansion limit.
  const groups = new Map<StatementOriginal, ResultEvidence[]>();
  for (const e of evidence) {
    const source = r.sources.find((s) => s.id === e.sourceId);
    const original = originals.find((o) => o.id === source?.artifactId);
    if (!source || !original || original.checksum !== source.checksum)
      throw Error("Statement original mismatch");
    const group = groups.get(original) ?? [];
    group.push(e);
    groups.set(original, group);
  }
  const payouts = new Map<
    string,
    NonNullable<
      ResidualResult["recipients"][number]["detail"]["lines"][number]["sourcePayout"]
    >[]
  >();
  for (const line of p.detail.lines) {
    if (line.basis !== "source_payout" || !line.sourcePayout) continue;
    if (!line.contributionId) throw Error("Statement payout mismatch");
    const values = payouts.get(line.contributionId) ?? [];
    values.push(line.sourcePayout);
    payouts.set(line.contributionId, values);
  }
  for (const [original, group] of groups) {
    if (
      createHash("sha256").update(original.bytes).digest("hex") !==
      original.checksum
    )
      throw Error("Statement original mismatch");
    const book = readReport(original.bytes, original.format);
    for (const e of group) {
      const coordinate = /^(.*)!([1-9]\d*):(.+)$/.exec(e.coordinate);
      if (!coordinate) throw Error("Statement coordinate unavailable");
      const [, name, rowText, field] = coordinate,
        row = Number(rowText),
        sheet = book.get(name);
      if (!sheet) throw Error("Statement sheet unavailable");
      const adapter = r.inputs.lines.find(
        (l) => l.id === e.id,
      )!.adapter_version;
      const selected = statementRow(sheet, name, row, field, e, adapter);
      for (const payout of payouts.get(e.id) ?? []) {
        const column = reportHeaders(sheet).indexOf("Payouts");
        if (
          e.catalogId !== "cardconnect" ||
          payout.artifactId !== original.id ||
          payout.sha256 !== original.checksum ||
          column < 0 ||
          payout.coordinate !==
            `${name}!${String.fromCharCode(65 + column)}${row}` ||
          cell(sheet, row, column).text !== payout.rawAmount
        )
          throw Error("Statement payout mismatch");
      }
      const entry = `sources/${safe(e.catalogId ?? e.provider)}-${r.month.slice(0, 7)}-r${r.revision}-${safe(original.id)}-${safe(name)}.csv`;
      let section = entries.get(entry);
      if (!section) {
        section = {
          labels: selected.headers.map((value) =>
            Buffer.from(value, "utf8").toString("utf8"),
          ),
          headers: retainSource(strToU8(csv(selected.headers, []))),
          rows: new Map<number, Uint8Array>(),
        };
        entries.set(entry, section);
      }
      if (JSON.stringify(section.labels) !== JSON.stringify(selected.headers))
        throw Error("Statement headers changed");
      if (!section.rows.has(row)) {
        // Encode now: retained output owns its bytes, not slices of the expanded
        // XML document. Enforce the aggregate bound before accumulating rows.
        const bytes = strToU8(
          selected.values
            .map((value) => packageCsvCell({ value, kind: "id" }))
            .join(",") + "\r\n",
        );
        section.rows.set(row, retainSource(bytes));
        provenance.push({
          entry,
          filename: original.filename,
          checksum: original.checksum,
          sheet: name,
          row,
          adapter,
          cellKinds: selected.kinds,
        });
      }
      byEvidence.set(e.id, { entry, e, adapter });
    }
  }
  for (const [entry, section] of entries) {
    files[entry] = Buffer.concat([
      section.headers,
      ...[...section.rows].sort(([a], [b]) => a - b).map(([, bytes]) => bytes),
    ]);
    section.rows.clear();
  }
  entries.clear();
  const headers = [
    "reporting_month",
    "revision_id",
    "revision",
    "published_at",
    "as_of",
    "recipient_id",
    "recipient_name",
    "row_type",
    "line_id",
    "merchant_id",
    "merchant_name",
    "account_id",
    "provider",
    "account_kind",
    "identifier_namespace",
    "identifier",
    "external_identifier",
    "component",
    "override",
    "basis",
    "source_amount",
    "rate",
    "source_payout",
    "amount",
    "availability",
    "precise_subtotal",
    "rounded_cents",
    "unknown_count",
    "excluded_count",
    "source_entry",
    "source_filename",
    "source_sha256",
    "coordinate",
    "adapter",
    "source_period",
    "source_payout_coordinate",
  ];
  const common = {
    reporting_month: r.month,
    revision_id: r.revisionId,
    revision: String(r.revision),
    published_at: r.approval!.at,
    as_of: r.asOf,
    recipient_id: payeeId,
    recipient_name: p.name,
  };
  const period = (value: unknown) => {
    if (!value || typeof value !== "object") return null;
    const allowed = [
      "basis",
      "field",
      "raw",
      "start",
      "end",
      "collectionMonth",
      "collectionYear",
      "sourceFile",
      "sourceSheet",
      "sourceRow",
      "sourceRevenueField",
      "reportingMonth",
    ];
    return JSON.stringify(
      Object.fromEntries(
        Object.entries(value).filter(
          ([k, v]) => allowed.includes(k) && typeof v === "string",
        ),
      ),
    );
  };
  const rows: Record<string, string | null | undefined>[] = [];
  const merchant = (id: string) => r.merchants.find((m) => m.id === id)?.name;
  for (const [i, l] of p.detail.lines.entries()) {
    const scoped = l.contributionId
        ? byEvidence.get(l.contributionId)
        : undefined,
      e = scoped?.e;
    const scope = r.inputs.scopes.find((s) => s.id === l.scheduleId);
    const contribution = r.summary.contributions.find(
        (c) => c.id === l.contributionId,
      ),
      source = r.sources.find((s) => s.id === e?.sourceId);
    if (
      l.contributionId &&
      (!scoped ||
        !contribution ||
        e?.merchantId !== l.merchantId ||
        e.accountId !== l.accountId)
    )
      throw Error("Statement line mismatch");
    rows.push({
      ...common,
      row_type: l.contributionId ? "earning" : "fixed",
      line_id: `${l.contributionId ?? "fixed"}:${i}`,
      merchant_id: l.merchantId,
      merchant_name: merchant(l.merchantId),
      account_id: l.accountId,
      provider: e?.provider,
      account_kind: e?.accountKind,
      identifier_namespace: e?.rawIdentifiers.identifiers?.[0]?.namespace,
      identifier: e?.identifier ?? l.identifier,
      external_identifier: e?.rawIdentifiers.identifiers?.find((id) =>
        ["nmi:external_id", "authnet:reference_id"].includes(id.namespace),
      )?.value,
      component: scope?.component,
      override: String(
        !!l.changeId ||
          (!!scope?.agreement_schedule_id && !l.agreementVersionId),
      ),
      basis: l.basis,
      source_amount: exactDecimal(contribution?.amount),
      rate: exactDecimal(l.rate),
      source_payout:
        l.basis === "source_payout" ? l.sourcePayout?.rawAmount : null,
      amount: l.excluded ? null : exactDecimal(l.amount),
      availability: l.excluded
        ? "excluded"
        : l.amount === null
          ? "unknown"
          : "known",
      source_entry: scoped?.entry,
      source_filename: source?.filename,
      source_sha256: source?.checksum,
      coordinate: e?.coordinate,
      adapter: scoped?.adapter,
      source_period: period(e?.sourcePeriod),
      source_payout_coordinate:
        l.basis === "source_payout" ? l.sourcePayout?.coordinate : null,
    });
  }
  for (const a of p.detail.adjustments)
    rows.push({
      ...common,
      row_type: "adjustment",
      line_id: a.id,
      merchant_id: a.merchant_id,
      merchant_name: merchant(a.merchant_id),
      amount: decimalText(fromCents(a.cents)),
      availability: "known",
    });
  rows.push({
    ...common,
    row_type: "total",
    availability: p.availability,
    precise_subtotal: exactDecimal(p.preciseAmount),
    rounded_cents: exactDecimal(p.roundedCents),
    unknown_count: String(p.detail.unknownCount),
    excluded_count: String(p.detail.excludedCount),
  });
  files["earnings-summary.csv"] = strToU8(
    csv(
      headers,
      rows.map((row) => headers.map((h) => row[h])),
    ),
  );
  files["provenance.json"] = strToU8(
    JSON.stringify(
      {
        version: 1,
        month: r.month,
        revisionId: r.revisionId,
        revision: r.revision,
        publishedAt: r.approval!.at,
        encoding:
          "CSV headers are literal. Every nonempty data field has one added leading apostrophe; remove exactly one to recover the exact original token. Empty fields remain empty. Decimal tokens are text to preserve precision. Total rows are informational, not additive. Cell kinds identify raw source representations; binary-number is the reader's binary XLS representation.",
        sources: provenance,
      },
      null,
      2,
    ),
  );
  if (
    Object.values(files).reduce((n, f) => n + (f as Uint8Array).length, 0) >
    40_000_000
  )
    throw Error("Statement size limit");
  return zipSync(files, { level: 6 });
}
