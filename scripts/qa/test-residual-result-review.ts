import assert from "node:assert/strict";
import {
  calculateResiduals,
  type CalculationInput,
} from "../../modules/residuals/calculator";
import { emptyTerms } from "../../modules/residuals/economics-contracts";
import { isSettledZeroCompanyResult } from "../../modules/residuals/result-review";

const base: CalculationInput = {
  month: "2026-08-01",
  merchantIds: ["merchant"],
  lines: [
    {
      id: "zero",
      source_id: "source",
      coordinate: "CSV!2",
      adapter_version: "v1",
      merchant_id: "merchant",
      account_id: "account",
      amount: "0",
      disposition: "ready",
    },
  ],
  accounts: [{ id: "account", merchant_id: "merchant" }],
  scopes: [],
  treatments: [
    {
      id: "company",
      merchant_id: "merchant",
      account_id: "account",
      generation: 1,
    },
  ],
  terms: [
    {
      ...emptyTerms("no_residual"),
      id: "company-term",
      schedule_id: "company",
      effective_month: "2026-08-01",
      generation: 1,
      cancelled: false,
      actor: "Synthetic",
      reason: "Settled company treatment",
    },
  ],
  risk: [],
  changes: [],
  adjustments: [],
  decisions: [],
};
const qualifies = (input: CalculationInput) =>
  isSettledZeroCompanyResult("merchant", input, calculateResiduals(input));
assert.equal(qualifies(base), true);
assert.equal(
  qualifies({ ...base, month: "2026-09-01" }),
  true,
  "continuing company zero remains settled next month",
);
assert.equal(
  qualifies({ ...base, lines: [{ ...base.lines[0], amount: "-0.000" }] }),
  true,
);
for (const amount of [null, "0.004", "-0.004", "1", "-1"])
  assert.equal(
    qualifies({ ...base, lines: [{ ...base.lines[0], amount }] }),
    false,
    `preserve ${amount} review`,
  );
assert.equal(
  qualifies({
    ...base,
    lines: [
      { ...base.lines[0], amount: "1" },
      { ...base.lines[0], id: "negative", amount: "-1" },
    ],
  }),
  false,
  "net cancellation is not exact-zero source evidence",
);
assert.equal(
  qualifies({ ...base, treatments: [], terms: [] }),
  false,
  "no invented company policy",
);
assert.equal(
  qualifies({ ...base, accounts: [] }),
  false,
  "unresolved identity",
);
assert.equal(
  qualifies({ ...base, lines: [{ ...base.lines[0], account_id: null }] }),
  false,
);
assert.equal(qualifies({ ...base, lines: [] }), false, "empty is not zero");
assert.equal(
  qualifies({
    ...base,
    lines: [{ ...base.lines[0], disposition: "excluded" }],
  }),
  false,
);
for (const amount of [null, "0", "1"])
  assert.equal(
    qualifies({
      ...base,
      lines: [
        {
          ...base.lines[0],
          source_payout: {
            rawAmount: amount ?? "",
            amount,
            coordinate: "CSV!2:Payouts",
            field: "Payouts",
            version: "cardconnect-payouts-v1",
            artifactId: "artifact",
            sha256: "a".repeat(64),
          },
        },
      ],
    }),
    false,
    "supplied payout remains independently reviewed",
  );
for (const cents of ["0", "100", "-100"])
  assert.equal(
    qualifies({
      ...base,
      adjustments: [
        {
          id: "adjustment",
          merchant_id: "merchant",
          payee_id: "recipient",
          cents,
          reason: "Independent obligation",
        },
      ],
    }),
    false,
  );
const scope = {
  id: "recipient",
  merchant_id: "merchant",
  account_id: null,
  payee_id: "payee",
  component: "additional",
  agreement_schedule_id: null,
  generation: 1,
  name: "Synthetic recipient",
};
for (const mode of ["fixed", "percent", "no_residual"] as const) {
  const terms = {
    ...emptyTerms("follow"),
    mode,
    monthly_cents: mode === "fixed" ? "100" : null,
    rate: mode === "percent" ? "0.5" : null,
    id: "recipient-term",
    schedule_id: scope.id,
    effective_month: "2026-08-01",
    generation: 1,
    cancelled: false,
    actor: "Synthetic",
    reason: "Recipient terms",
  };
  assert.equal(
    qualifies({ ...base, scopes: [scope], terms: [...base.terms, terms] }),
    false,
    `preserve ${mode} recipient review`,
  );
}
assert.equal(
  qualifies({ ...base, scopes: [scope] }),
  false,
  "even unresolved recipient configuration is not silently waived",
);
const calculated = calculateResiduals(base);
assert.equal(
  isSettledZeroCompanyResult("merchant", base, {
    ...calculated,
    summary: {
      ...calculated.summary,
      issues: [{ contributionId: "zero", reason: "Duplicate needs review" }],
    },
  }),
  false,
);
assert.equal(
  isSettledZeroCompanyResult("merchant", base, {
    ...calculated,
    summary: {
      ...calculated.summary,
      contributions: calculated.summary.contributions.map((c) => ({
        ...c,
        sourceTreatment: {
          policy: "source-overlap-v1",
          retained: false,
          duplicate: false,
          pending: true,
        },
      })),
    },
  }),
  false,
);
assert.equal(
  isSettledZeroCompanyResult("merchant", base, {
    ...calculated,
    summary: {
      ...calculated.summary,
      contributions: calculated.summary.contributions.map((c) => ({
        ...c,
        companyRetained: undefined,
      })),
    },
  }),
  false,
  "legacy result without company evidence stays conservative",
);
assert.equal(
  qualifies({
    ...base,
    adjustments: [
      {
        id: "other",
        merchant_id: "other",
        payee_id: "recipient",
        cents: "100",
        reason: "Another Merchant",
      },
    ],
  }),
  true,
  "independent unrelated Merchant remains separate",
);
console.log(
  "PASS settled zero-company review qualification and financial safeguards",
);
