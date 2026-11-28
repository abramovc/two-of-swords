import { sourceTreatmentLabel } from "./other-processors";
import "server-only";
import { createHash } from "node:crypto";
import { strToU8, zipSync, type Zippable } from "fflate";
import type { ResidualResult } from "./results-contracts";
import type { PackageManifest } from "./foundation";
import { decimalText, fromCents } from "./decimal";
import { population, sum, totalEarnings } from "./results-presentation";

/** Text is reversibly escaped, never evaluated as a spreadsheet formula. Every
 * identifier is text-prefixed (including leading zeroes, long digits and signs).
 * Numeric columns accept only exact decimal strings; negative values stay numeric. */
type Cell = {
  value: string | null | undefined;
  kind: "text" | "id" | "number";
};
const text = (value: unknown): Cell => ({
  value: value == null ? null : String(value),
  kind: "text",
});
const id = (value: string | null | undefined): Cell => ({ value, kind: "id" });
const number = (value: string | null | undefined): Cell => ({
  value,
  kind: "number",
});
export function packageCsvCell({ value, kind }: Cell): string {
  let v = value ?? "";
  if (kind === "number" && v && !/^-?\d+(\.\d+)?$/.test(v))
    throw Error("Invalid package numeric value");
  if (
    v &&
    (kind === "id" ||
      (kind === "text" &&
        (/^[\s\u0000-\u001f\u007f]*[=+\-@']/.test(v) || /^[\t\r\n]/.test(v))))
  )
    v = "'" + v;
  return '"' + v.replaceAll('"', '""') + '"';
}
const csv = (headers: string[], rows: Cell[][]) =>
  [headers.map(text), ...rows]
    .map((row) => row.map(packageCsvCell).join(","))
    .join("\r\n") + "\r\n";
const json = (v: unknown) => (v == null ? "" : JSON.stringify(v));
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export type PackageFileRole =
  | "summary"
  | "accountRevenue"
  | "recipientEarnings"
  | "unresolvedExcluded";
export type PackageFile = {
  role: PackageFileRole;
  path: string;
  bytes: Uint8Array;
  checksum: string;
  sizeBytes: string;
};

/** Pure serializer of one authorized955 result. No queries, rounding, storage or
 * approval.945 can bind these same file proofs to its separately prepared storage
 * keys; publication inputDigest/supersessions must come from945's existing fence. */
export function packageFileProofs(
  files: PackageFile[],
  storageKeys: Record<PackageFileRole, string>,
): Pick<PackageManifest, PackageFileRole> {
  return Object.fromEntries(
    files.map((f) => [
      f.role,
      {
        storageKey: storageKeys[f.role],
        checksum: f.checksum,
        sizeBytes: f.sizeBytes,
      },
    ]),
  ) as Pick<PackageManifest, PackageFileRole>;
}
export function buildDraftPackage(r: ResidualResult) {
  if (r.status !== "draft" || !r.current || !r.package)
    throw Error("Current draft calculation required");
  return buildResidualPackage(r);
}
/** Approval uses the same reconciled contents with a frozen server-issued stamp. */
export function buildResidualPackage(r: ResidualResult) {
  if (!r.current || !r.package || (r.status === "approved" && !r.approval))
    throw Error("Reviewed package basis required");
  const cents = r.recipients
    .filter((p) => p.roundedCents !== null)
    .reduce((n, p) => n + BigInt(p.roundedCents!), BigInt(0));
  const knownCents = r.recipients.some((p) => p.roundedCents !== null)
    ? cents.toString()
    : r.summary.knownEarningsCents === "0"
      ? "0"
      : null;
  if (knownCents !== r.summary.knownEarningsCents)
    throw Error("Recipient totals do not reconcile");
  const stamp = [
    text(r.month),
    id(r.revisionId),
    number(String(r.revision)),
    number(String(r.generation)),
    text(r.asOf),
  ];
  const stampHeaders = [
    "month",
    "revision_id",
    "revision",
    "generation",
    "as_of",
  ];
  const merchant = (key: string | null) =>
    r.merchants.find((m) => m.id === key)?.name ?? "";
  const evidence = (key: string | null) => r.evidence.find((e) => e.id === key);
  const decisions = (key: string) =>
    r.decisions.filter((d) =>
      r.summary.contributions
        .find((c) => c.id === key)
        ?.decisionIds.includes(d.id),
    );
  const counts = population(r);
  const summary =
    [
      `${r.status === "approved" ? "Approved" : "Draft — not approved."} ${r.month.slice(0, 7)} · revision ${r.revision} · generation ${r.generation}`,
      ...(r.approval
        ? [
            `Approved by: ${r.approval.name} (${r.approval.userId}); at: ${r.approval.at}; request: ${r.approval.requestId}`,
          ]
        : []),
      `As of: ${r.asOf}`,
      `Revision ID: ${r.revisionId}`,
      `Calculation: ${r.calculationVersion} · ${r.calculationRequestId}`,
      `Dependency digest: ${r.dependencyDigest}`,
      `Known included revenue: ${r.summary.knownRevenueCount ? r.summary.knownRevenue : "Unavailable"}`,
      `Known earnings: ${totalEarnings(r) ?? "Unavailable"}; authoritative recipient-month cents total: ${knownCents ?? "Unavailable"}`,
      `Population: ${counts.merchants} distinct Merchant businesses; ${counts.mids} processor MIDs; ${counts.gateways} gateway accounts. Counts use selected source evidence, including unresolved and excluded accounts; repeated contributions and recipients do not multiply accounts.`,
      `Coverage: ${r.readiness.received} of ${r.readiness.expected} expected revenue sources received; ${r.readiness.excludedSources} excluded sources.`,
      `Result: ${r.readiness.partial ? "Partial — known subtotals only" : "Current"}. Readiness: ${r.status === "approved" ? "Approved; exclusions retained" : r.readiness.ready ? "Ready for the next step; not approval" : "Needs attention"}.`,
      `Unavailable revenue amounts: ${r.summary.unknownRevenueCount}. Unknown and excluded earnings are blank, never zero.`,
      "Revenue appears once per contribution. Allocation exclusions retain known revenue; revenue exclusions remove it from included revenue.",
      "Earnings: add only calculated_line and adjustment_delta rows marked adds_to_total=yes. Do not add informational subtotals, totals, comparisons or resulting amounts again.",
      "Exact signed line amounts remain unrounded. Recipient-month cents are authoritative (half-up once per recipient); the month total sums those cents. Rounded line detail is not authoritative.",
      "CSV encoding: UTF-8, quoted fields, CRLF. Every nonempty identifier has one leading apostrophe text marker. Unsafe text also has one marker; original leading apostrophes are escaped. Remove exactly one marker when decoding marked text; never evaluate it as a formula. Numeric columns have no marker.",
      "Sources (reference/comparison inputs are not revenue):",
      ...r.sources.map(
        (s) =>
          `  ${s.provider} / ${s.reportScope} [${s.role}] ${s.disposition}${s.reason ? ` — ${s.reason}` : ""}; original=${s.artifactId ?? "unavailable"}; sha256=${s.checksum ?? "unavailable"}`,
      ),
      "Original uploads remain available through authorized Files downloads; this package does not rewrite them.",
      "Checks:",
      ...r.readiness.blockers.map((b) => `  ${b}`),
    ].join("\n") + "\n";
  const accounts = csv(
    [
      ...stampHeaders,
      "contribution_id",
      "business_id",
      "business_name",
      "account_ref",
      "account_kind",
      "provider",
      "identifier",
      "reported_identifiers_json",
      "source_id",
      "source_period",
      "source_reference",
      "original_amount",
      "selected_amount",
      "amount_status",
      "revenue_inclusion",
      "allocation_disposition",
      "reason",
    ],
    r.summary.contributions.map((c) => {
      const e = evidence(c.id),
        s = r.sources.find((s) => s.id === c.sourceId);
      return [
        ...stamp,
        id(c.id),
        id(e?.merchantId),
        text(merchant(e?.merchantId ?? null)),
        id(e?.accountId),
        text(e?.accountKind),
        text(e?.provider),
        id(e?.identifier),
        text(json(e?.rawIdentifiers)),
        id(c.sourceId),
        text(json(e?.sourcePeriod)),
        text(c.coordinate),
        number(c.originalAmount),
        number(c.amount),
        text(c.amount === null ? "unavailable" : "known"),
        text(c.included ? "included" : "excluded"),
        text(
          c.allocationExcluded
            ? "excluded"
            : c.noResidual
              ? "explicit_no_residual"
              : r.summary.issues.some((i) => i.contributionId === c.id)
                ? "unresolved"
                : "calculated",
        ),
        text(
          [
            ...(c.sourceTreatment ? [sourceTreatmentLabel(c.sourceTreatment)] : []),
            ...decisions(c.id).map((d) => d.reason),
            ...(s?.disposition === "excluded" ? [s.reason] : []),
          ]
            .filter(Boolean)
            .join("; "),
        ),
      ];
    }),
  );
  const earningsRows: Cell[][] = [];
  const earningsHeaders = [
    ...stampHeaders,
    "row_type",
    "recipient_id",
    "recipient",
    "business_id",
    "business_name",
    "account_ref",
    "identifier",
    "contribution_id",
    "source_reference",
    "schedule_id",
    "term_version_id",
    "agreement_version_id",
    "change_id",
    "income_basis",
    "share_or_rate",
    "calculated_earnings",
    "adjustment_delta",
    "resulting_earnings",
    "authoritative_cents",
    "availability",
    "adds_to_total",
    "note",
  ];
  for (const p of r.recipients) {
    for (const d of p.detail.lines)
      earningsRows.push([
        ...stamp,
        text("calculated_line"),
        id(p.payeeId),
        text(p.name),
        id(d.merchantId),
        text(merchant(d.merchantId)),
        id(d.accountId),
        id(d.identifier),
        id(d.contributionId),
        text(evidence(d.contributionId)?.coordinate),
        id(d.scheduleId),
        id(d.termVersionId),
        id(d.agreementVersionId),
        id(d.changeId),
        text(d.basis),
        number(d.rate),
        number(d.amount),
        number(null),
        number(null),
        number(null),
        text(
          d.excluded ? "excluded" : d.amount === null ? "unavailable" : "known",
        ),
        text(d.amount === null ? "no" : "yes"),
        text(
          d.issue ??
            (d.basis === "source_payout" ? `Source Payouts replaces percentage, not additive; ${json(d.sourcePayout)}` : d.fixedTerms
              ? `Fixed once per business/month: ${json(d.fixedTerms)}`
              : ""),
        ),
      ]);
    for (const a of p.detail.adjustments)
      earningsRows.push([
        ...stamp,
        text("adjustment_delta"),
        id(p.payeeId),
        text(p.name),
        id(a.merchant_id),
        text(merchant(a.merchant_id)),
        id(null),
        id(null),
        id(null),
        text(null),
        id(null),
        id(null),
        id(null),
        id(a.id),
        text("month_only"),
        number(null),
        number(null),
        number(decimalText(fromCents(a.cents))),
        number(null),
        number(null),
        text("known"),
        text("yes"),
        text(a.reason),
      ]);
    const businesses = [
      ...new Set([
        ...p.detail.lines.map((d) => d.merchantId),
        ...p.detail.adjustments.map((a) => a.merchant_id),
      ]),
    ].sort();
    for (const businessId of businesses) {
      const lines = p.detail.lines.filter((d) => d.merchantId === businessId);
      const adjustments = p.detail.adjustments.filter(
        (a) => a.merchant_id === businessId,
      );
      const base = sum(lines.map((d) => d.amount));
      const deltas = adjustments.map((a) => decimalText(fromCents(a.cents)));
      const resulting = sum([base, ...deltas]);
      const unknown = lines.some((d) => d.amount === null && !d.excluded);
      const excluded = lines.some((d) => d.excluded);
      earningsRows.push([
        ...stamp,
        text("recipient_business_subtotal"),
        id(p.payeeId),
        text(p.name),
        id(businessId),
        text(merchant(businessId)),
        id(null),
        id(null),
        id(null),
        text(null),
        id(null),
        id(null),
        id(null),
        id(null),
        text(null),
        number(null),
        number(base),
        number(sum(deltas)),
        number(resulting),
        number(null),
        text(
          resulting === null
            ? excluded && !unknown
              ? "excluded"
              : "unavailable"
            : unknown || excluded
              ? "partial"
              : "known",
        ),
        text("no"),
        text(
          "Informational business subtotal: known calculated base plus signed adjustment deltas; do not add again. Blank base remains unavailable; no business-level rounding.",
        ),
      ]);
    }
    earningsRows.push([
      ...stamp,
      text("recipient_month_subtotal"),
      id(p.payeeId),
      text(p.name),
      id(null),
      text(null),
      id(null),
      id(null),
      id(null),
      text(null),
      id(null),
      id(null),
      id(null),
      id(null),
      text(null),
      number(null),
      number(null),
      number(null),
      number(p.preciseAmount),
      number(p.roundedCents),
      text(p.availability),
      text("no"),
      text(
        "Informational subtotal; authoritative cents rounded once for this recipient",
      ),
    ]);
  }
  earningsRows.push([
    ...stamp,
    text("month_total"),
    id(null),
    text(null),
    id(null),
    text(null),
    id(null),
    id(null),
    id(null),
    text(null),
    id(null),
    id(null),
    id(null),
    id(null),
    text(null),
    number(null),
    number(null),
    number(null),
    number(totalEarnings(r)),
    number(knownCents),
    text(
      knownCents === null
        ? "unavailable"
        : r.readiness.partial
          ? "partial"
          : "known",
    ),
    text("no"),
    text("Informational total: sum of authoritative recipient-month cents"),
  ]);
  const issues: Cell[][] = [];
  const issue = (
    ref: string | null,
    kind: string,
    input: string,
    identifier: string | null,
    condition: string,
    disposition: string,
    income: string | null,
    earnings: string | null,
    reason: string | null,
    source: string | null,
    actor: string | null,
    at: string | null,
    availability = earnings === null ? "unavailable" : "known",
  ) =>
    issues.push([
      ...stamp,
      id(ref),
      text(kind),
      text(input),
      id(identifier),
      text(condition),
      text(disposition),
      number(income),
      number(earnings),
      text(reason),
      text(source),
      text(actor),
      text(at),
      text(availability),
    ]);
  for (const s of r.sources)
    if (s.disposition !== "ready" || s.role !== "revenue")
      issue(
        s.id,
        "expected_input",
        `${s.provider} / ${s.reportScope}`,
        null,
        s.role === "revenue"
          ? "Expected revenue input"
          : `${s.role}: not included in revenue`,
        s.disposition,
        null,
        null,
        s.reason,
        s.artifactId,
        null,
        null,
      );
  for (const c of r.summary.contributions) {
    const e = evidence(c.id),
      ds = decisions(c.id);
    const conditions = r.summary.issues
      .filter((i) => i.contributionId === c.id)
      .map((i) => i.reason);
    if (c.amount === null) conditions.push("Source amount unavailable");
    // Only components explicitly scoped to this contribution. Business-fixed
    // earnings and month adjustments must never be allocated to a source line.
    const components = r.recipients
      .flatMap((p) => p.detail.lines)
      .filter((d) => d.contributionId === c.id);
    const impact =
      !c.included || c.allocationExcluded
        ? null
        : (sum(components.map((d) => d.amount)) ??
          (c.noResidual || (!components.length && c.zeroIncomeWithoutTerms) ? "0" : null));
    const impactAvailability =
      !c.included || c.allocationExcluded
        ? "excluded"
        : impact === null
          ? "unavailable"
          : components.some((d) => d.amount === null) ||
              r.summary.issues.some((i) => i.contributionId === c.id)
            ? "partial"
            : "known";
    if (!c.included || c.allocationExcluded || conditions.length || ds.length)
      issue(
        c.id,
        "contribution",
        e?.provider ?? "",
        e?.identifier ?? null,
        conditions.join("; ") ||
          (c.allocationExcluded
            ? "Allocation excluded"
            : !c.included
              ? "Revenue excluded"
              : "Resolved source condition"),
        !c.included
          ? "revenue_excluded"
          : c.allocationExcluded
            ? "allocation_excluded"
            : conditions.length
              ? "unresolved"
              : "resolved",
        c.amount,
        impact,
        ds.map((d) => d.reason).join("; "),
        c.coordinate,
        ds.map((d) => d.actor).join("; "),
        ds.map((d) => d.at).join("; "),
        impactAvailability,
      );
  }
  for (const p of r.recipients)
    for (const d of p.detail.lines)
      if (d.issue || d.excluded || d.amount === null)
        issue(
          p.payeeId,
          "allocation",
          p.name,
          d.identifier,
          d.issue ?? "Allocation unavailable",
          d.excluded ? "excluded" : "unresolved",
          d.contributionId
            ? (r.summary.contributions.find((c) => c.id === d.contributionId)
                ?.amount ?? null)
            : null,
          d.amount,
          null,
          d.contributionId ?? d.scheduleId,
          null,
          null,
          d.excluded ? "excluded" : d.amount === null ? "unavailable" : "known",
        );
  for (const h of r.history)
    issue(
      h.id,
      "history",
      h.operation,
      null,
      "Recorded change; informational, not additive",
      "recorded",
      null,
      null,
      h.reason,
      json(h.input),
      h.actor,
      h.at,
    );
  const contents: [PackageFileRole, string, string][] = [
    ["summary", "summary.txt", summary],
    ["accountRevenue", "account-revenue.csv", accounts],
    [
      "recipientEarnings",
      "recipient-earnings.csv",
      csv(earningsHeaders, earningsRows),
    ],
    [
      "unresolvedExcluded",
      "unresolved-excluded.csv",
      csv(
        [
          ...stampHeaders,
          "item_ref",
          "kind",
          "input",
          "identifier",
          "issue",
          "disposition",
          "known_income_impact",
          "known_earnings_impact",
          "reason",
          "source_reference",
          "by",
          "at",
          "earnings_availability",
        ],
        issues,
      ),
    ],
  ];
  const folder = `${r.month.slice(0, 7)}-${r.status}-r${r.revision}`;
  const files = contents.map(([role, name, content]): PackageFile => {
    const bytes = strToU8(content);
    return {
      role,
      path: `${folder}/${name}`,
      bytes,
      checksum: hash(bytes),
      sizeBytes: String(bytes.length),
    };
  });
  const entries: Zippable = {};
  // Local calendar epoch avoids ZIP DOS-time timezone variation; no current clock.
  for (const f of files)
    entries[f.path] = [f.bytes, { mtime: new Date(1980, 0, 1), level: 0 }];
  const bytes = zipSync(entries);
  return {
    snapshot: r.package,
    files,
    bytes,
    checksum: hash(bytes),
    sizeBytes: String(bytes.length),
    filename: `payline-residuals-${r.month.slice(0, 7)}-${r.status}-r${r.revision}.zip`,
  };
}
