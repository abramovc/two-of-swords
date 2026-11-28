import { accountTermsLabel, needsAttention } from "../../modules/residuals/results-presentation";
import type {
  ResidualResult,
  ResultEvidence,
} from "../../modules/residuals/results-contracts";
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
let r = calculateResiduals(input);
assert.equal(r.recipients[0].preciseAmount, "0.008");
assert.equal(r.summary.earningsCents, "1");
assert.equal(r.summary.knownRevenue, "0.016");
assert.equal(roundCents(decimal("-1.005")), "-101");
assert.equal(roundCents(decimal("1.005")), "101");
r = calculateResiduals({
  ...input,
  scopes: [...input.scopes, scope("ref", "referral")],
  terms: [...input.terms, term("ref", "0.8")],
});
assert.equal(r.summary.knownRevenue, "0.016");
assert.equal(r.recipients.length, 2);
assert.equal(r.summary.earningsCents, "2");
r = calculateResiduals({
  ...input,
  scopes: [...input.scopes, scope("override", "agent", "account1")],
  terms: [...input.terms, term("override", "0.25")],
});
assert.equal(r.recipients[0].preciseAmount, "0.006");
r = calculateResiduals({
  ...input,
  terms: [
    {
      ...term("s", "0.5"),
      ...emptyTerms("no_residual"),
      mode: "fixed",
      basis: "business_month",
      monthly_cents: "25000",
    },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "250");
assert.equal(r.recipients[0].detail.lines.length, 1);
r = calculateResiduals({
  ...input,
  lines: input.lines.map((l, i) => ({ ...l, amount: i ? null : "-2.01" })),
  adjustments: [
    {
      id: "a",
      payee_id: "agent",
      merchant_id: "business",
      cents: "1",
      reason: "Explicit adjustment",
    },
  ],
});
assert.equal(r.recipients[0].availability, "partial");
assert.equal(r.recipients[0].preciseAmount, "-0.995");
assert.equal(r.summary.earningsCents, "-100");
assert.equal(r.summary.unknownRevenueCount, 1);
const root = { ...scope("root", "agent"), merchant_id: null };
const follow = { ...scope("s", "agent"), agreement_schedule_id: "root" };
r = calculateResiduals({
  ...input,
  scopes: [follow, root],
  terms: [
    { ...term("s", "0.5"), ...emptyTerms("follow") },
    {
      ...term("root", "0.8"),
      mode: "risk_rates",
      rate: null,
      low_rate: "0.8",
      moderate_rate: "0.5",
      high_rate: "0.1",
    },
  ],
});
assert.equal(r.recipients[0].availability, "unavailable");
r = calculateResiduals({
  ...input,
  scopes: [follow, root],
  terms: [
    { ...term("s", "0.5"), ...emptyTerms("follow") },
    term("root", "0.8"),
    {
      ...term("root", "0.9"),
      id: "future",
      generation: 2,
      effective_month: "2026-10-01",
      cancelled: true,
    },
    {
      ...term("root", "0.7"),
      id: "later",
      generation: 3,
      effective_month: "2026-12-01",
    },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "0.0128");
assert.equal(r.recipients[0].detail.lines[0].agreementVersionId, "troot");
r = calculateResiduals({
  ...input,
  accounts: input.accounts.map((a) => ({
    ...a,
    merchant_id: "corrected-business",
  })),
});
assert.equal(r.recipients.length, 0);
assert.equal(r.summary.issues.length, 2);
assert.equal(r.summary.knownRevenue, "0.016");
console.log(
  "PASS exact recipient-month rounding, signed/partial values, independent referrals, precedence, fixed-once, cancellation, source lineage and corrected account isolation.",
);
const monthly = {
  ...term("s", "0.5"),
  ...emptyTerms("no_residual"),
  mode: "fixed" as const,
  basis: "business_month" as const,
  monthly_cents: "25000",
};
r = calculateResiduals({
  ...input,
  lines: [],
  merchantIds: ["business"],
  terms: [monthly],
});
assert.equal(r.recipients[0].preciseAmount, "250");
assert.equal(r.summary.partial, true);
r = calculateResiduals({
  ...input,
  lines: [],
  merchantIds: [],
  terms: [monthly],
});
assert.equal(r.recipients.length, 0);
r = calculateResiduals({
  ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
  terms: [monthly],
});
assert.equal(r.recipients[0].preciseAmount, "250");
assert.equal(r.summary.unknownRevenueCount, 2);
r = calculateResiduals({
  ...input,
  scopes: [
    ...input.scopes,
    scope("a1", "agent", "account1"),
    scope("a2", "agent", "account2"),
  ],
  terms: [monthly, term("a1", "0.25"), term("a2", "0.25")],
});
assert.equal(r.recipients[0].preciseAmount, "0.004");

// An All accounts fixed command stores matching scope versions, not per-account money.
const fixedInput: CalculationInput = {
  ...input,
  scopes: [
    ...input.scopes,
    scope("a1", "agent", "account1"),
    scope("a2", "agent", "account2"),
  ],
  terms: [
    monthly,
    { ...monthly, id: "fa1", schedule_id: "a1" },
    { ...monthly, id: "fa2", schedule_id: "a2" },
  ],
};
r = calculateResiduals({
  ...fixedInput,
  lines: [
    ...input.lines,
    { ...input.lines[0], id: "duplicate-report-line", coordinate: "3" },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "250");
assert.equal(r.recipients[0].detail.lines.length, 1);
assert.equal(r.recipients[0].detail.lines[0].fixedTerms!.length, 2);
r = calculateResiduals({ ...fixedInput, lines: [], merchantIds: ["business"] });
assert.equal(r.recipients[0].preciseAmount, "250");
r = calculateResiduals({
  ...fixedInput,
  terms: [
    ...fixedInput.terms,
    {
      ...term("a2", "0.5"),
      id: "later-account",
      generation: 2,
      effective_month: "2026-10-01",
    },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "250.004");
r = calculateResiduals({
  ...fixedInput,
  terms: fixedInput.terms.map((t) =>
    t.schedule_id === "a2" ? { ...t, monthly_cents: "30000" } : t,
  ),
});
assert.equal(r.recipients[0].preciseAmount, null);
assert.equal(r.recipients[0].availability, "unavailable");
assert.equal(r.summary.partial, true);
console.log(
  "PASS all-account fixed deduplication, lineage, independent account boundary and conflicting fixed amounts.",
);

// Partial account coverage cannot erase a known business-month fixed entitlement.
r = calculateResiduals({
  ...fixedInput,
  lines: [{ ...input.lines[0], amount: "100" }],
  terms: [
    ...fixedInput.terms,
    {
      ...term("a1", "0.25"),
      id: "partial-account-override",
      generation: 2,
      effective_month: "2026-10-01",
    },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "275");
assert.equal(
  r.recipients[0].detail.lines.find((l) => l.basis === "business_month")!
    .amount,
  "250",
);
console.log(
  "PASS fixed business entitlement survives partial account financial coverage.",
);

//955 scoped dispositions: allocation does not erase source revenue or imply zero.
const disposition = (id: string, scope: string, kind = "exclude") => ({
  id: "decision-" + id,
  contribution_id: id,
  source_id: null,
  kind,
  reason: "Explicit monthly evidence",
  evidence: { scope },
});
r = calculateResiduals({
  ...input,
  decisions: [disposition("line1", "allocation")],
});
assert.equal(r.summary.knownRevenue, "0.016");
assert.equal(r.recipients[0].preciseAmount, "0.004");
assert.equal(r.recipients[0].availability, "partial");
assert.equal(r.recipients[0].detail.lines[0].amount, null);
r = calculateResiduals({
  ...input,
  decisions: input.lines.map((l) => disposition(l.id, "allocation")),
});
assert.equal(r.summary.knownRevenue, "0.016");
assert.equal(r.summary.knownEarningsCents, null);
assert.equal(r.recipients[0].availability, "excluded");
assert.equal(r.summary.issues.length, 0);
r = calculateResiduals({
  ...input,
  decisions: [disposition("line1", "revenue")],
});
assert.equal(r.summary.knownRevenue, "0.008");
assert.equal(r.recipients[0].availability, "partial");
r = calculateResiduals({
  ...input,
  scopes: [],
  terms: [],
  lines: input.lines.map((l) => ({ ...l, amount: "0" })),
});
assert.equal(r.summary.issues.length, 0);
assert.equal(r.summary.knownEarningsCents, "0");
assert.ok(r.summary.contributions.every(c => c.zeroIncomeWithoutTerms && !c.noResidual));
assert.equal(r.recipients.length, 0, "zero must not invent a financial recipient");
r = calculateResiduals({
  ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
  adjustments: [
    {
      id: "delta",
      payee_id: "agent",
      merchant_id: "business",
      cents: "-125",
      reason: "Separate additive delta",
    },
  ],
});
assert.equal(r.recipients[0].preciseAmount, "-1.25");
assert.equal(r.recipients[0].availability, "partial");
assert.equal(
  r.recipients[0].detail.lines.every((l) => l.amount === null),
  true,
);
r = calculateResiduals({
  ...fixedInput,
  decisions: input.lines.map((l) => disposition(l.id, "allocation")),
});
assert.equal(r.recipients[0].preciseAmount, null);
assert.equal(r.recipients[0].availability, "excluded");
console.log(
  "PASS955 allocation/revenue exclusion independence, zero-income allocation, unavailable earnings, additive unknown-base adjustment and fixed exclusion.",
);

// Results attention is independent of allocation availability. Fixed/no-residual
// terms cannot hide blank source revenue from the operator's attention filter.
for (const mode of ["fixed", "no_residual"] as const) {
  const cases: CalculationInput = {
    ...input,
    lines: [{ ...input.lines[0], amount: null }],
    scopes: [scope("attention", "known")],
    terms: [
      {
        ...term("attention", "0.5"),
        ...emptyTerms("no_residual"),
        mode,
        basis: mode === "fixed" ? "business_month" : "none",
        ...(mode === "fixed" ? { monthly_cents: "1000" } : {}),
      },
    ],
    changes: [],
    adjustments: [],
    decisions: [],
  };
  const calculation = calculateResiduals(cases);
  assert.equal(calculation.summary.unknownRevenueCount, 1);
  assert.equal(calculation.summary.issues.length, 0);
  const line = { id: cases.lines[0].id } as ResultEvidence;
  const result = {
    inputs: cases,
    summary: calculation.summary,
    recipients: calculation.recipients,
    termConflicts: [],
  } as unknown as ResidualResult;
  assert.equal(needsAttention(result, [line], "business"), true);
}
console.log(
  "PASS955 fixed/no-residual earnings do not hide unknown revenue from Needs attention.",
);

// 981: eligibility is exact, contribution-local, and never changes Economics.
const noTerms: CalculationInput = {
  ...input, scopes: [], terms: [],
  lines: input.lines.map(l => ({...l, amount: "-0.000"})),
};
assert.equal(calculateResiduals(noTerms).summary.knownEarningsCents, "0");
for (const amount of [null, "0.00000000000000000001", "-0.00000000000000000001", "8", "-8"]) {
  const result = calculateResiduals({...noTerms, lines: noTerms.lines.map(l => ({...l, amount}))});
  assert.equal(result.summary.issues.length, 2);
  assert.equal(result.summary.knownEarningsCents, null);
  assert.ok(result.summary.contributions.every(c => !c.zeroIncomeWithoutTerms));
}
assert.equal(calculateResiduals({...noTerms, month:"2026-11-01", lines:noTerms.lines.map((l,i)=>({...l,amount:i?"-8":"8"}))}).summary.issues.length,2,"later month and net cancellation still require terms");
assert.equal(calculateResiduals({...noTerms, accounts:[]}).summary.issues[0].reason,"Account association requires review");
assert.ok(calculateResiduals({...noTerms,accounts:[]}).summary.contributions.every(c=>!c.zeroIncomeWithoutTerms));
const adjustedZero = calculateResiduals({...noTerms,adjustments:[{id:"zero-adjustment",payee_id:"agent",merchant_id:"business",cents:"-125",reason:"Independent obligation"}]});
assert.equal(adjustedZero.summary.knownEarningsCents,"-125");
assert.equal(adjustedZero.recipients[0].preciseAmount,"-1.25");
const zeroFixed = calculateResiduals({...fixedInput,lines:fixedInput.lines.map(l=>({...l,amount:"0"}))});
assert.equal(zeroFixed.summary.knownEarningsCents,calculateResiduals(fixedInput).summary.knownEarningsCents,"zero must not suppress the existing business fixed amount");
const missingAgreement = calculateResiduals({...input,lines:noTerms.lines,terms:[{...term("s","0.5"),...emptyTerms("follow")}]});
assert.ok(missingAgreement.summary.issues.every(i=>i.reason==="Applicable agreement is Not set"));
const missingRisk = calculateResiduals({...input,lines:noTerms.lines,terms:[{...term("s","0.5"),...emptyTerms("follow"),mode:"risk_rates",basis:"payline_top_line",high_rate:"0.5"}]});
assert.ok(missingRisk.summary.issues.every(i=>i.reason==="Applicable risk or rate is unknown"));
const payout = {rawAmount:"3.50",amount:"3.5",coordinate:"N2",field:"Payouts" as const,version:"cardconnect-payouts-v1" as const,artifactId:"original",sha256:"a".repeat(64)};
for(const amount of ["3.5",null]) {
  const result=calculateResiduals({...noTerms,lines:[{...noTerms.lines[0],source_payout:{...payout,amount}}]});
  assert.equal(result.summary.issues[0].reason,"No applicable terms","unallocated supplied payout is not waived");
  assert.equal(result.summary.knownEarningsCents,null);
}
const paidZero=calculateResiduals({...input,lines:[{...noTerms.lines[0],source_payout:payout}],changes:[{...emptyTerms("follow"),mode:"source_payout",id:"supplied",schedule_id:"s",intent:"month_only"}]});
assert.equal(paidZero.recipients[0].preciseAmount,"3.5");
assert.equal(paidZero.summary.knownEarningsCents,"350");
console.log("PASS 981 exact-zero eligibility and independent obligations");

// 986: the Resolve disclosure must agree with the selected account's allocation,
// including a separate recipient, future boundaries and staged changes.
const disclosed: CalculationInput = {
  ...input,
  lines: input.lines.map((line) => ({ ...line, amount: "100" })),
  scopes: [scope("default", "agent"), scope("exception", "agent", "account1"), scope("extra", "referral", "account1")],
  terms: [term("default", "0.9"), term("exception", "0.3"), term("extra", "0.05")],
};
const disclosure = (inputs: CalculationInput, account: string | null) => accountTermsLabel({
  inputs,
  partners: [{ id: "agent", name: "Agent", kind: "agent" }, { id: "referral", name: "Additional", kind: "referral" }],
}, "business", account);
assert.equal(disclosure(disclosed, "account2"), "Agent: 90%");
assert.equal(disclosure(disclosed, "account1"), "Agent: 30% · Additional: 5%");
assert.equal(disclosure(disclosed, null), "Agent: 90%", "new accounts use defaults, not sibling exceptions");
assert.equal(calculateResiduals(disclosed).summary.unroundedKnownEarnings, "125");
const futureException = { ...disclosed, terms: disclosed.terms.map((t) => t.schedule_id === "exception" ? { ...t, effective_month: "2026-11-01" } : t) };
assert.equal(disclosure(futureException, "account1"), "Agent: 90% · Additional: 5%");
assert.equal(calculateResiduals(futureException).summary.unroundedKnownEarnings, "185");
const stagedDisclosure = { ...disclosed, changes: [{ ...emptyTerms("no_residual"), mode: "percent" as const, basis: "payline_top_line" as const, rate: "0.4", id: "staged", schedule_id: "exception", intent: "month_only" }] };
assert.equal(disclosure(stagedDisclosure, "account1"), "Agent: 40% · Additional: 5%");
assert.equal(disclosure(stagedDisclosure, "account2"), "Agent: 90%");
assert.equal(calculateResiduals(stagedDisclosure).summary.unroundedKnownEarnings, "135");
const riskDisclosure = { ...disclosed, terms: disclosed.terms.map((t) => t.schedule_id === "default" ? { ...t, mode: "risk_rates" as const, rate: null, low_rate: "0.9", moderate_rate: "0.5", high_rate: "0.5" } : t), risk: [{ merchant_id: "business", risk_tier: "low", source_kind: "intake", source_id: "business", source_version: null }] };
assert.equal(disclosure(riskDisclosure, "account2"), "Agent: 90% (Low Risk)");
assert.equal(disclosure({ ...riskDisclosure, risk: [] }, "account2"), "Agent: Risk-based rates · Risk or rate not set");
const retainedDisclosure = { ...disclosed, scopes: disclosed.scopes.filter((s) => s.account_id === "account1"), treatments: [{ id: "company", merchant_id: "business", account_id: "account2", generation: 1 }], terms: [...disclosed.terms, { ...term("company", "0"), ...emptyTerms("no_residual") }] };
assert.equal(disclosure(retainedDisclosure, "account2"), "Company retained · No downstream residual");
assert.equal(disclosure(retainedDisclosure, "account1"), "Agent: 30% · Additional: 5%");
assert.equal(calculateResiduals(retainedDisclosure).summary.unroundedKnownEarnings, "35");
console.log("PASS 986 account-scoped Resolve disclosure agrees with dated/staged allocation");
