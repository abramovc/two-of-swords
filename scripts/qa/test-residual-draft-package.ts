import assert from "node:assert/strict";
import { read, utils } from "xlsx";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildDraftPackage,
  packageCsvCell,
  packageFileProofs,
} from "@/modules/residuals/draft-package";
import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import { roundCents, decimal } from "@/modules/residuals/decimal";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
const inputs: CalculationInput = {
  month: "2026-10-01",
  lines: [],
  accounts: [],
  scopes: [],
  terms: [],
  risk: [],
  changes: [],
  decisions: [],
  adjustments: [
    {
      id: "adjust",
      payee_id: "p",
      merchant_id: "m",
      cents: "-125",
      reason: '=HYPERLINK("evil")',
    },
  ],
};
const calc = calculateResiduals(inputs);
const r: ResidualResult = {
  version: 1,
  revisionId: "revision",
  revision: 1,
  month: inputs.month,
  status: "draft",
  generation: 3,
  asOf: "2026-11-11T12:00:00Z",
  dependencyDigest: "a".repeat(64),
  calculationVersion: "residual-955-v1",
  calculationRequestId: "receipt",
  current: true,
  summary: calc.summary,
  recipients: calc.recipients.map((p) => ({
    ...p,
    name: "+recipient",
    roundedCents:
      p.preciseAmount === null ? null : roundCents(decimal(p.preciseAmount)),
  })),
  inputs,
  evidence: [],
  sources: [],
  merchants: [{ id: "m", name: "Merchant", revision: 1 }],
  accounts: [],
  partners: [],
  decisions: [],
  history: [],
  termConflicts: [],
  termBaselines: [],
  readiness: {
    ready: false,
    blockers: ["Input missing"],
    partial: true,
    received: 0,
    expected: 1,
    excludedSources: 0,
  },
  package: {
    version: 1,
    revisionId: "revision",
    generation: 3,
    asOf: "2026-11-11T12:00:00Z",
    dependencyDigest: "a".repeat(64),
    calculationRequestId: "receipt",
    calculationVersion: "residual-955-v1",
  },
};
const pack = buildDraftPackage(r),
  again = buildDraftPackage(structuredClone(r));
assert.deepEqual(pack.bytes, again.bytes);
assert.equal(pack.files.length, 4);
const unzipped = unzipSync(pack.bytes);
for (const f of pack.files) {
  assert.deepEqual(unzipped[f.path], f.bytes);
  assert.equal(f.checksum, createHash("sha256").update(f.bytes).digest("hex"));
  assert.equal(f.sizeBytes, String(f.bytes.length));
}
const earnings = strFromU8(pack.files[2].bytes);
assert.ok(earnings.includes('"-1.25"'));
assert.ok(earnings.includes('"-125"'));
assert.ok(earnings.includes("\"'=HYPERLINK("));
assert.equal(earnings.split('"adjustment_delta","\'p"').length, 2);
assert.ok(
  strFromU8(pack.files[0].bytes).includes(
    "authoritative recipient-month cents total: -125",
  ),
);
for (const raw of [
  "000000000000001234567890",
  "-00012",
  "+00012",
  "=1+1",
  "@SUM(1)",
  "'actual",
  "\t=1+1",
  " x",
  'quoted,"id"\n',
]) {
  const cell = packageCsvCell({ kind: "id", value: raw });
  assert.equal(cell.slice(1, -1).replaceAll('""', '"').slice(1), raw);
}
for (const raw of ["=1+1", " +1", "\t@SUM(A1)", "\n-HARM", "'literal"]) {
  assert.ok(packageCsvCell({ kind: "text", value: raw }).startsWith("\"'"));
}
assert.equal(
  packageCsvCell({ kind: "number", value: "-0.000005" }),
  '"-0.000005"',
);
assert.throws(() => packageCsvCell({ kind: "number", value: "=1+1" }));
assert.throws(() => buildDraftPackage({ ...r, current: false, package: null }));
assert.throws(() =>
  buildDraftPackage({
    ...r,
    recipients: r.recipients.map((p) => ({ ...p, roundedCents: "0" })),
  }),
);
const proofs = packageFileProofs(pack.files, {
  summary: "s",
  accountRevenue: "a",
  recipientEarnings: "r",
  unresolvedExcluded: "u",
});
assert.equal(proofs.recipientEarnings.checksum, pack.files[2].checksum);
// Two half-cent recipients must total two cents, not one cent from rounding the raw total.
const tiny = structuredClone(r);
tiny.inputs.adjustments = [];
tiny.recipients = ["one", "two"].map((payeeId) => ({
  payeeId,
  name: payeeId,
  preciseAmount: "0.005",
  roundedCents: "1",
  availability: "known",
  detail: { lines: [], adjustments: [], unknownCount: 0, excludedCount: 0 },
}));
tiny.summary.knownEarningsCents = "2";
tiny.summary.earningsCents = "2";
assert.ok(
  strFromU8(buildDraftPackage(tiny).files[0].bytes).includes(
    "Known earnings: 0.02",
  ),
);
const unknown = structuredClone(r);
unknown.recipients = unknown.recipients.map((p) => ({
  ...p,
  preciseAmount: null,
  roundedCents: null,
  availability: "excluded",
  detail: { ...p.detail, adjustments: [] },
}));
unknown.summary.knownEarningsCents = null;
assert.ok(
  strFromU8(buildDraftPackage(unknown).files[0].bytes).includes(
    "Known earnings: Unavailable",
  ),
);
console.log(
  "PASS deterministic ZIP/file proofs, signed additive deltas, authoritative recipient cents, unavailable/excluded, reversible IDs and formula-safe fields.",
);

// Independent CSV parser checks scope and nonadditive rows, not serializer internals.
const scoped = structuredClone(r);
const detail = (
  contributionId: string | null,
  merchantId: string,
  amount: string | null,
  excluded = false,
) => ({
  contributionId,
  merchantId,
  accountId: null,
  scheduleId: "scope",
  termVersionId: null,
  agreementVersionId: null,
  changeId: null,
  amount,
  issue: amount === null ? "Unknown or excluded allocation" : null,
  excluded,
  rate: null,
  basis: "payline_top_line",
  identifier: null,
});
scoped.recipients[0] = {
  ...scoped.recipients[0],
  preciseAmount: "40.168456",
  roundedCents: "4017",
  availability: "partial",
  detail: {
    lines: [
      detail("c1", "m", "40.001"),
      detail("c1", "m", null),
      detail(null, "m", "3.123456"),
      detail("c2", "m2", "-2.006"),
      detail("c3", "m3", null, true),
      detail("c4", "m4", null),
    ],
    adjustments: [
      inputs.adjustments[0],
      {
        id: "plus",
        payee_id: "p",
        merchant_id: "m2",
        cents: "10",
        reason: "Second business",
      },
      {
        id: "excluded-delta",
        payee_id: "p",
        merchant_id: "m3",
        cents: "20",
        reason: "Known delta with excluded base",
      },
    ],
    unknownCount: 2,
    excludedCount: 1,
  },
};
scoped.summary.knownEarningsCents = "4017";
scoped.summary.contributions = ["c1", "c2", "c3", "c4", "c5"].map((id, i) => ({
  id,
  sourceId: "source",
  coordinate: String(i),
  adapterVersion: "v1",
  amount: i === 3 ? null : "10",
  originalAmount: i === 3 ? null : "10",
  included: true,
  allocationExcluded: i === 2,
  noResidual: i === 4,
  decisionIds: ["decision"],
}));
scoped.decisions = [
  {
    id: "decision",
    contribution_id: null,
    source_id: "source",
    kind: "allocation",
    reason: "Known resolution",
    evidence: {},
    actor: "QA",
    at: scoped.asOf,
  },
];
scoped.summary.issues = [
  { contributionId: "c1", reason: "One recipient component unavailable" },
  { contributionId: "c4", reason: "Source unavailable" },
];
scoped.evidence = scoped.summary.contributions.map((c, i) => ({
  id: c.id,
  sourceId: "source",
  coordinate: c.coordinate,
  rawAmount: c.originalAmount,
  rawIdentifiers: {
    identifiers: [{ namespace: "mid", value: "000001", eligible: true }],
  },
  sourcePeriod: "2026-10",
  provider: "Provider",
  catalogId: "tsys",
  accountKind: i === 4 ? "gateway" : "processor",
  identifier: i === 4 ? "000GATE" : "000001",
  merchantId: "m",
  accountId: i === 4 ? "gateway" : "one-account",
  originalMerchantId: "m",
  originalAccountId: i === 4 ? "gateway" : "one-account",
}));
const scopedPack = buildDraftPackage(scoped);
assert.ok(
  strFromU8(scopedPack.files[0].bytes).includes(
    "1 distinct Merchant businesses; 1 processor MIDs; 1 gateway accounts",
  ),
);
const readCsv = (bytes: Uint8Array) => {
  const workbook = read(bytes, { type: "array", raw: true });
  return utils.sheet_to_json<Record<string, string>>(
    workbook.Sheets[workbook.SheetNames[0]],
    { raw: true, defval: "" },
  );
};
const scopedRows = readCsv(scopedPack.files[2].bytes),
  businessRows = scopedRows.filter(
    (x) => x.row_type === "recipient_business_subtotal",
  );
assert.equal(businessRows.length, 4);
assert.ok(
  businessRows.every(
    (x) => x.adds_to_total === "no" && x.authoritative_cents === "",
  ),
);
assert.deepEqual(
  businessRows.map((x) => [
    x.business_id,
    x.calculated_earnings,
    x.adjustment_delta,
    x.resulting_earnings,
    x.availability,
  ]),
  [
    ["'m", "43.124456", "-1.25", "41.874456", "partial"],
    ["'m2", "-2.006", "0.1", "-1.906", "known"],
    ["'m3", "", "0.2", "0.2", "partial"],
    ["'m4", "", "", "", "unavailable"],
  ],
);
const impactRows = readCsv(scopedPack.files[3].bytes).filter(
  (x) => x.kind === "contribution",
);
assert.deepEqual(
  impactRows.map((x) => [
    x.item_ref,
    x.known_earnings_impact,
    x.earnings_availability,
  ]),
  [
    ["'c1", "40.001", "partial"],
    ["'c2", "-2.006", "known"],
    ["'c3", "", "excluded"],
    ["'c4", "", "unavailable"],
    ["'c5", "0", "known"],
  ],
);
assert.equal(
  scopedRows.find((x) => x.row_type === "month_total")?.authoritative_cents,
  "4017",
);
console.log(
  "PASS distinct population, multi-business informational subtotals with signed/partial/excluded bases, contribution impact without fixed/adjustment leakage, explicit no-residual zero.",
);

// 981 working exports use saved calculated-zero evidence without a recipient row.
const zeroInput: CalculationInput = {...inputs,adjustments:[],
  accounts:[{id:"a",merchant_id:"m"}],
  lines:[{id:"z",source_id:"s",coordinate:"CSV!2",adapter_version:"v1",merchant_id:"m",account_id:"a",amount:"0",disposition:"ready"}],
};
const zeroPackage = buildDraftPackage({...r,inputs:zeroInput,recipients:[],summary:calculateResiduals(zeroInput).summary});
assert.ok(strFromU8(zeroPackage.files[0].bytes).includes("authoritative recipient-month cents total: 0"));
assert.ok(strFromU8(zeroPackage.files[1].bytes).includes('"known","included","calculated"'));
assert.equal(strFromU8(zeroPackage.files[2].bytes).trim().split("\n").length,2,"only header and grand total, no manufactured recipient row");
assert.equal(strFromU8(zeroPackage.files[3].bytes).trim().split("\n").length,1,"no missing-term issue for calculated zero");
console.log("PASS 981 working export zero without invented financial rows");
