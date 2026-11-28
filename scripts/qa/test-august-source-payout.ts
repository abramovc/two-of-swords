import assert from "node:assert/strict";
import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import {
  emptyTerms,
  validTerms,
  validMonthOnlyTerms,
} from "@/modules/residuals/economics-contracts";

const sourceTerms = {
  ...emptyTerms("no_residual"),
  mode: "source_payout" as const,
  basis: "none" as const,
};
assert.equal(validTerms(sourceTerms), false, "Not a recurring/global term");
assert.equal(validMonthOnlyTerms(sourceTerms), true);
const base: CalculationInput = {
  month: "2026-08-01",
  lines: [
    {
      id: "line",
      source_id: "source",
      coordinate: "Sheet0!2:Net Income",
      adapter_version: "residual-953-v1",
      merchant_id: "m",
      account_id: "a",
      amount: "100",
      disposition: "included",
      source_payout: {
        amount: "95.12",
        rawAmount: "95.12",
        coordinate: "Sheet0!N2",
        field: "Payouts",
        version: "cardconnect-payouts-v1",
        artifactId: "artifact",
        sha256: "a".repeat(64),
      },
    },
  ],
  accounts: [{ id: "a", merchant_id: "m" }],
  scopes: [
    {
      id: "s",
      merchant_id: "m",
      account_id: "a",
      payee_id: "synthetic-payee",
      name: "Synthetic",
      component: "primary",
      agreement_schedule_id: null,
      generation: 1,
    },
    {
      id: "other",
      merchant_id: "m",
      account_id: "a",
      payee_id: "other",
      name: "Other",
      component: "merchant_referral",
      agreement_schedule_id: null,
      generation: 1,
    },
  ],
  terms: [
    {
      ...emptyTerms("no_residual"),
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.8",
      id: "t",
      schedule_id: "s",
      effective_month: "2026-07-01",
      generation: 1,
      cancelled: false,
      actor: "synthetic",
      reason: "baseline",
    },
    {
      ...emptyTerms("no_residual"),
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.05",
      id: "other-t",
      schedule_id: "other",
      effective_month: "2026-07-01",
      generation: 1,
      cancelled: false,
      actor: "synthetic",
      reason: "other recipient",
    },
  ],
  changes: [
    { ...sourceTerms, id: "change", schedule_id: "s", intent: "month_only" },
  ],
  risk: [],
  adjustments: [],
  decisions: [],
};
const calc = calculateResiduals(base);
assert.equal(calc.summary.knownRevenue, "100");
assert.equal(
  calc.recipients.find((r) => r.payeeId === "synthetic-payee")?.preciseAmount,
  "95.12",
);
assert.equal(
  calc.recipients.find((r) => r.payeeId === "other")?.preciseAmount,
  "5",
);
assert.equal(
  calc.recipients.find((r) => r.payeeId === "synthetic-payee")?.detail.lines.length,
  1,
);
for (const month of ["2026-07-01", "2026-09-01"])
  assert.equal(
    calculateResiduals({ ...base, month, changes: [] }).recipients.find(
      (r) => r.payeeId === "synthetic-payee",
    )?.preciseAmount,
    "80",
  );
for (const amount of [null, "0", "-2.125"]) {
  const changed = structuredClone(base);
  changed.lines[0].source_payout!.amount = amount;
  changed.lines[0].source_payout!.rawAmount = amount ?? "";
  assert.equal(
    calculateResiduals(changed).recipients.find((r) => r.payeeId === "synthetic-payee")
      ?.preciseAmount,
    amount,
  );
}
assert.equal(
  calculateResiduals({
    ...base,
    lines: [base.lines[0], { ...base.lines[0], id: "duplicate" }],
  }).recipients.find((r) => r.payeeId === "synthetic-payee")?.preciseAmount,
  null,
);
const missing = structuredClone(base);
delete missing.lines[0].source_payout;
assert.equal(
  calculateResiduals(missing).recipients.find((r) => r.payeeId === "synthetic-payee")
    ?.preciseAmount,
  null,
);
console.log("PASS source payout replacement, unrelated earnings preservation, dated fallback, zero and duplicate/missing source cases.");
