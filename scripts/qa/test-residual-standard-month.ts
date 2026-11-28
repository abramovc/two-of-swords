import type { ResidualResult } from "../../modules/residuals/results-contracts";
import {
  projectStandardMonth,
  standardMerchantRows,
  previousCalendarMonth,
} from "../../modules/residuals/standard-month";
import { monthChange } from "../../modules/residuals/overview-format";
import assert from "node:assert/strict";
import {
  calculateResiduals,
  type CalculationInput,
} from "../../modules/residuals/calculator";
import {
  emptyTerms,
  type EconomicsTerm,
  type EconomicsScope,
} from "../../modules/residuals/economics-contracts";
import { decimal, roundCents } from "../../modules/residuals/decimal";
const term = (schedule: string, rate: string): EconomicsTerm => ({
  ...emptyTerms("no_residual"),
  id: "t" + schedule,
  schedule_id: schedule,
  generation: 1,
  effective_month: "2026-01-01",
  cancelled: false,
  actor: "Synthetic",
  reason: "Test",
  mode: "percent",
  basis: "payline_top_line",
  rate,
});
const scope = (
  id: string,
  payee: string,
  account: string | null = null,
): EconomicsScope => ({
  id,
  payee_id: payee,
  name: payee,
  component: "primary",
  merchant_id: "business",
  account_id: account,
  agreement_schedule_id: null,
  generation: 1,
});
const input: CalculationInput = {
  month: "2026-10-01",
  lines: [
    {
      id: "line1",
      source_id: "source",
      coordinate: "1",
      adapter_version: "v1",
      merchant_id: "business",
      account_id: "account1",
      amount: "0.008",
      disposition: "ready",
    },
    {
      id: "line2",
      source_id: "source",
      coordinate: "2",
      adapter_version: "v1",
      merchant_id: "business",
      account_id: "account2",
      amount: "0.008",
      disposition: "ready",
    },
  ],
  accounts: [
    { id: "account1", merchant_id: "business" },
    { id: "account2", merchant_id: "business" },
  ],
  scopes: [scope("s", "agent")],
  terms: [term("s", "0.5")],
  risk: [],
  changes: [],
  adjustments: [],
  decisions: [],
};

function result(i: CalculationInput): ResidualResult {
  const calc = calculateResiduals(i);
  return {
    approval: {
      requestId: "approval",
      userId: "approver",
      name: "Synthetic",
      at: "2026-11-01T12:00:00Z",
    },
    version: 1,
    revisionId: "published",
    revision: 1,
    month: i.month,
    status: "approved",
    generation: 1,
    asOf: "2026-11-01",
    dependencyDigest: "d",
    calculationVersion: "v1",
    calculationRequestId: "request",
    current: true,
    summary: calc.summary,
    recipients: calc.recipients.map((p) => ({
      ...p,
      name: p.payeeId,
      roundedCents:
        p.preciseAmount === null ? null : roundCents(decimal(p.preciseAmount)),
    })),
    inputs: i,
    evidence: i.lines.map((l) => ({
      id: l.id,
      sourceId: l.source_id,
      coordinate: l.coordinate,
      rawAmount: l.amount,
      rawIdentifiers: {},
      sourcePeriod: null,
      provider: "Gateway",
      catalogId: "authnet",
      accountKind: "gateway",
      identifier: l.account_id!,
      merchantId: l.merchant_id,
      accountId: l.account_id,
      originalMerchantId: l.merchant_id,
      originalAccountId: l.account_id,
    })),
    sources: [],
    merchants: [],
    accounts: [],
    partners: [],
    decisions: [],
    history: [],
    termConflicts: [],
    termBaselines: [],
    readiness: {
      ready: true,
      blockers: [],
      partial: calc.summary.partial,
      received: 1,
      expected: 1,
      excludedSources: 0,
    },
    package: null,
  };
}

const r = result({
  ...input,
  scopes: [
    ...input.scopes,
    { ...scope("ref", "agent"), component: "merchant_referral" },
    scope("other", "other"),
  ],
  terms: [...input.terms, term("ref", "0.1"), term("other", "0.8")],
  adjustments: [
    {
      id: "adjust",
      payee_id: "agent",
      merchant_id: "adjustment-only",
      cents: "-1",
      reason: "Synthetic",
    },
  ],
});
r.merchants = [
  { id: "business", name: "Business", revision: 1 },
  { id: "adjustment-only", name: "Adjustment", revision: 1 },
];
const own = projectStandardMonth(input.month, r, "agent", new Set());
assert.equal(own.totals.earnings, "0"); // .0096 minus .01 -> recipient rounds to zero once
assert.equal(own.totals.accounts, 2);
assert.equal(own.totals.merchants, 2);
assert.equal(own.merchants[0].accounts, 2);
assert.equal(own.merchants[0].lines.length, 4);
assert.equal(own.merchants[0].earnings, "0.0096");
assert.equal(own.merchants[0].canOpenMerchant, false);
assert.ok(own.merchants[0].lines.some((l) => l.earningType === "Referral"));
assert.equal(own.merchants[1].accounts, 0);
assert.equal(own.merchants[1].earnings, "-0.01");
assert.ok(!JSON.stringify(own).includes('"other"'));
assert.equal(
  projectStandardMonth(input.month, r, "agent", new Set(["business"]))
    .merchants[0].canOpenMerchant,
  true,
);
assert.equal(
  projectStandardMonth(input.month, r, "absent", new Set()).totals.hasRecipient,
  false,
);
assert.equal(
  projectStandardMonth(input.month, null, "agent", new Set()).publication,
  null,
);
const missingMeta = structuredClone(r);
delete missingMeta.approval;
assert.throws(
  () => projectStandardMonth(input.month, missingMeta, "agent", new Set()),
  /metadata unavailable/,
);
const unknown = result({
  ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
});
const unknownView = projectStandardMonth(
  input.month,
  unknown,
  "agent",
  new Set(),
);
assert.equal(unknownView.totals.earnings, null);
assert.equal(unknownView.merchants[0].earnings, null);
assert.equal(unknownView.merchants[0].unknown, 2);
const trueZero = projectStandardMonth(
  input.month,
  result({ ...input, lines: input.lines.map((l) => ({ ...l, amount: "0" })) }),
  "agent",
  new Set(),
);
assert.equal(trueZero.totals.earnings, "0");
assert.equal(trueZero.merchants[0].unknown, 0);
const fixed = result({
  ...input,
  lines: [],
  merchantIds: ["business"],
  terms: [
    {
      ...term("s", "0.5"),
      mode: "fixed",
      rate: null,
      basis: "business_month",
      monthly_cents: "1000",
    },
  ],
});
const fixedView = projectStandardMonth(input.month, fixed, "agent", new Set());
assert.equal(fixedView.totals.hasRecipient, true);
assert.equal(fixedView.totals.accounts, 0);
assert.equal(fixedView.merchants[0].lines[0].kind, "fixed");
assert.equal(fixedView.totals.earnings, "10");
const payout = structuredClone(r);
const pl = payout.recipients.find((p) => p.payeeId === "agent")!.detail
  .lines[0];
pl.basis = "source_payout";
pl.rate = null;
pl.amount = "12.345";
pl.changeId = "override";
const payoutView = projectStandardMonth(
  input.month,
  payout,
  "agent",
  new Set(),
);
assert.equal(payoutView.merchants[0].lines[0].kind, "supplied");
assert.equal(payoutView.merchants[0].lines[0].amount, "12.345");
assert.equal(payoutView.merchants[0].lines[0].rate, null);
assert.match(payoutView.merchants[0].lines[0].earningType, /Override/);
// Exercise real calculator output: excluded allocations retain source facts.
const payoutInput: CalculationInput = {
  ...input,
  lines: [
    {
      ...input.lines[0],
      amount: "100",
      source_payout: {
        version: "cardconnect-payouts-v1",
        field: "Payouts",
        amount: "12.345",
        rawAmount: "12.345",
        coordinate: "Sheet0!N2",
        artifactId: "synthetic",
        sha256: "a".repeat(64),
      },
    },
  ],
  changes: [
    {
      ...emptyTerms("no_residual"),
      id: "source-replacement",
      schedule_id: "s",
      intent: "month_only",
      mode: "source_payout",
    },
  ],
};
const knownPayout = projectStandardMonth(
  input.month,
  result(payoutInput),
  "agent",
  new Set(),
);
assert.equal(knownPayout.totals.earnings, "12.35");
assert.equal(knownPayout.merchants[0].lines[0].sourcePayout, "12.345");
for (const exclusionScope of ["allocation", "revenue"] as const) {
  const excludedInput: CalculationInput = {
    ...payoutInput,
    decisions: [
      {
        id: "exclude",
        contribution_id: "line1",
        source_id: null,
        kind: "exclude",
        reason: "Synthetic",
        evidence: { scope: exclusionScope },
      },
    ],
  };
  for (const changes of [payoutInput.changes, []]) {
    const excludedResult = result({ ...excludedInput, changes });
    const projected = projectStandardMonth(
      input.month,
      excludedResult,
      "agent",
      new Set(),
    );
    const line = projected.merchants[0].lines[0];
    assert.equal(line.basis, "100");
    assert.equal(line.amount, null);
    assert.equal(line.excluded, true);
    assert.equal(
      line.sourcePayout,
      changes === payoutInput.changes ? "12.345" : null,
    );
    assert.equal(projected.totals.earnings, null);
    assert.equal(projected.merchants[0].earnings, null);
    assert.equal(projected.totals.accounts, 1);
    assert.ok(!JSON.stringify(projected).includes("Sheet0!N2"));
    assert.ok(!JSON.stringify(projected).includes('"rawAmount"'));
  }
}
const resolvedExcluded = projectStandardMonth(
  input.month,
  result({
    ...payoutInput,
    decisions: [
      {
        id: "resolve",
        contribution_id: "line1",
        source_id: null,
        kind: "amount",
        reason: "Synthetic",
        evidence: { amount: "75" },
      },
      {
        id: "exclude",
        contribution_id: "line1",
        source_id: null,
        kind: "exclude",
        reason: "Synthetic",
        evidence: { scope: "revenue" },
      },
    ],
  }),
  "agent",
  new Set(),
);
assert.equal(resolvedExcluded.merchants[0].lines[0].basis, "75");
assert.equal(resolvedExcluded.totals.earnings, null);
for (const amount of [null, "0"] as const) {
  const view = projectStandardMonth(
    input.month,
    result({
      ...payoutInput,
      lines: [
        {
          ...payoutInput.lines[0],
          amount,
          source_payout: { ...payoutInput.lines[0].source_payout!, amount },
        },
      ],
    }),
    "agent",
    new Set(),
  );
  assert.equal(view.merchants[0].lines[0].basis, amount);
  assert.equal(view.merchants[0].lines[0].sourcePayout, amount);
  assert.equal(view.totals.earnings, amount);
}
const rows: typeof own.merchants = Array.from({ length: 304 }, (_, i) => ({
  ...own.merchants[0],
  id: String(i),
  name: `Merchant ${String(i).padStart(3, "0")}`,
  earnings: String(i),
  accounts: i,
}));
rows.push({ ...unknownView.merchants[0], id: "unknown", name: "Unknown" });
for (const dir of ["asc", "desc"] as const)
  assert.equal(
    standardMerchantRows(rows, "", { key: "earnings", dir }).at(-1)!.id,
    "unknown",
  );
assert.equal(
  standardMerchantRows(rows, "", { key: "earnings", dir: "desc" })[0].earnings,
  "303",
);
assert.equal(
  standardMerchantRows(rows, "Merchant 303", { key: "name", dir: "asc" })
    .length,
  1,
);
assert.equal(
  standardMerchantRows(own.merchants, "account2", {
    key: "accounts",
    dir: "desc",
  }).length,
  1,
);
assert.equal(previousCalendarMonth("2026-01-01"), "2025-12-01");
assert.equal(monthChange("1", null), null);
assert.equal(monthChange("1", "0"), null);
assert.equal(monthChange("-1", "-2")!.text, "+50.0% MoM");
console.log(
  "PASS 975: recipient scope, all components, exact cents/counts, fixed and adjustment-only, unknown/zero, payout, Merchant access and full-population sort/search",
);
