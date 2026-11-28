import assert from "node:assert/strict";
import { compareReplacement } from "@/modules/residuals/replacement-comparison";
import type { CalculationInput } from "@/modules/residuals/calculator";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
const line = (id: string, source: string, amount: string | null) => ({
  id,
  source_id: source,
  coordinate: id,
  adapter_version: "v1",
  merchant_id: "business",
  account_id: id,
  amount,
  disposition: "ready",
});
const input: CalculationInput = {
  month: "2026-11-01",
  merchantIds: ["business"],
  lines: [line("A", "old", "0.002"), line("B", "other", "0.006")],
  accounts: [
    { id: "A", merchant_id: "business" },
    { id: "B", merchant_id: "business" },
  ],
  scopes: [
    {
      id: "percent",
      payee_id: "agent",
      name: "Agent",
      component: "primary",
      merchant_id: "business",
      account_id: null,
      agreement_schedule_id: null,
      generation: 1,
    },
    {
      id: "fixed",
      payee_id: "fixed-agent",
      name: "Fixed Agent",
      component: "primary",
      merchant_id: "business",
      account_id: null,
      agreement_schedule_id: null,
      generation: 1,
    },
  ],
  terms: [
    {
      ...emptyTerms("no_residual"),
      id: "p",
      schedule_id: "percent",
      generation: 1,
      effective_month: "2026-01-01",
      cancelled: false,
      actor: "Synthetic",
      reason: "Test",
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.5",
    },
    {
      ...emptyTerms("no_residual"),
      id: "f",
      schedule_id: "fixed",
      generation: 1,
      effective_month: "2026-01-01",
      cancelled: false,
      actor: "Synthetic",
      reason: "Test",
      mode: "fixed",
      basis: "business_month",
      monthly_cents: "1000",
    },
  ],
  risk: [],
  changes: [],
  adjustments: [],
  decisions: [],
};
const details = (amount: string | null) => [
  {
    contributionId: "A",
    coordinate: "CSV!2",
    identifiers: [{ namespace: "gateway_id", value: "000A" }],
    accountId: "A",
    merchantId: "business",
    amount,
    sourcePeriod: { basis: "collection" },
  },
];
const after = {
  ...input,
  lines: [line("A", "candidate", "0.004"), input.lines[1]],
};
const c = compareReplacement(
  input,
  after,
  details("0.002"),
  details("0.004"),
  false,
);
assert.equal(c.beforeEarningsCents, "1000");
assert.equal(c.afterEarningsCents, "1001");
assert.equal(
  c.earningsDeltaCents,
  "1",
  "Whole recipient-month rounding, not separate file rounding",
);
assert.equal(c.revenueDelta, "0.002");
assert.equal(c.changed, 1);
assert.equal(c.added, 0);
assert.equal(c.removed, 0);
assert.equal(c.unknownEarnings, false);
const unknown = compareReplacement(
  input,
  { ...after, lines: [line("A", "candidate", null), input.lines[1]] },
  details("0.002"),
  details(null),
  false,
);
assert.equal(unknown.unknownRevenue, true);
assert.equal(unknown.unknownEarnings, true);
assert.equal(unknown.revenueDelta, "-0.002");
const unresolved = {
  ...after,
  lines: after.lines.map((l) => ({
    ...l,
    merchant_id: null,
    account_id: null,
  })),
  merchantIds: [],
};
assert.equal(
  compareReplacement(unresolved, unresolved, [], [], false).earningsDeltaCents,
  null,
);
const missing = compareReplacement(
  input,
  after,
  details("0.002"),
  details("0.004"),
  true,
);
assert.equal(missing.unknownRevenue, true);
assert.equal(missing.unknownEarnings, true);
console.log(
  "PASS whole-month fixed amount once, recipient rounding boundary, exact delta, account counts and unknown impact",
);

const terms = c.rows[0].before[0].terms!;
assert.equal(terms.find((t) => t.recipientId === "agent")!.values!.rate, "0.5");
assert.equal(terms.find((t) => t.recipientId === "agent")!.termVersionId, "p");
assert.equal(
  terms.find((t) => t.recipientId === "fixed-agent")!.values!.monthly_cents,
  "1000",
);
assert.equal(
  terms.find((t) => t.recipientId === "fixed-agent")!.knownEarnings,
  "10",
);
const noTerms = compareReplacement(
  { ...input, scopes: [], terms: [] },
  { ...input, scopes: [], terms: [] },
  details("0.002"),
  details("0.002"),
  false,
);
assert.deepEqual(noTerms.rows[0].before[0].calculationIssues, [
  "No applicable terms",
]);
const rateChange = compareReplacement(
  input,
  {
    ...input,
    terms: input.terms.map((t) =>
      t.id === "p" ? { ...t, rate: "0.6", id: "p2" } : t,
    ),
  },
  details("0.002"),
  details("0.002"),
  false,
);
assert.equal(
  rateChange.changed,
  1,
  "Applicable term changes are meaningful even when revenue is identical",
);
assert.equal(
  rateChange.rows[0].after[0].terms!.find((t) => t.recipientId === "agent")!
    .values!.rate,
  "0.6",
);
const empty = { ...input, lines: [], scopes: [], terms: [], merchantIds: [] };
const a = details("10")[0],
  b = {
    ...a,
    accountId: "B",
    identifiers: [{ namespace: "gateway_id", value: "000B" }],
    coordinate: "CSV!3",
  };
const reordered = compareReplacement(
  empty,
  empty,
  [a, b],
  [
    { ...b, contributionId: "newB", coordinate: "CSV!2" },
    { ...a, contributionId: "newA", coordinate: "CSV!3" },
  ],
  false,
);
assert.equal(reordered.changed, 0);
const repeated = compareReplacement(
  empty,
  empty,
  [a, { ...a, coordinate: "CSV!3", amount: "12" }],
  [
    { ...a, coordinate: "CSV!4", amount: "12" },
    { ...a, coordinate: "CSV!5" },
  ],
  false,
);
assert.equal(repeated.changed, 0);
assert.equal(repeated.rows[0].before.length, 2);
assert.equal(
  compareReplacement(empty, empty, [a, a], [a], false).changed,
  1,
  "Dropping a repeated financial line remains a change",
);
console.log(
  "PASS account multiset ignores row movement, retains repeated lines, and discloses selected percent/fixed/unknown/changed terms",
);

const riskInput = {
  ...input,
  terms: input.terms.map((t) =>
    t.id === "p"
      ? {
          ...t,
          mode: "risk_rates" as const,
          rate: null,
          low_rate: "0.8",
          moderate_rate: "0.5",
          high_rate: "0.3",
        }
      : t,
  ),
};
const riskUnknown = compareReplacement(
  riskInput,
  riskInput,
  details("0.002"),
  details("0.002"),
  false,
).rows[0].before[0].terms!.find((t) => t.recipientId === "agent")!;
assert.equal(riskUnknown.values!.mode, "risk_rates");
assert.equal(riskUnknown.values!.low_rate, "0.8");
assert.equal(riskUnknown.appliedRate, null);
assert.equal(riskUnknown.knownEarnings, null);
assert.equal(riskUnknown.issue, "Applicable risk or rate is unknown");
console.log(
  "PASS configured risk terms remain visible while applicable share and earnings remain explicitly unknown",
);

const bDetail = {
  ...details("0.006")[0],
  contributionId: "B",
  accountId: "B",
  identifiers: [{ namespace: "gateway_id", value: "000B" }],
  coordinate: "CSV!3",
};
const realReorder = compareReplacement(
  input,
  {
    ...input,
    lines: [
      { ...input.lines[1], id: "newB", coordinate: "CSV!2" },
      { ...input.lines[0], id: "newA", coordinate: "CSV!3" },
    ],
  },
  [details("0.002")[0], bDetail],
  [
    { ...bDetail, contributionId: "newB", coordinate: "CSV!2" },
    { ...details("0.002")[0], contributionId: "newA", coordinate: "CSV!3" },
  ],
  false,
);
assert.equal(realReorder.changed, 0);
assert.equal(realReorder.earningsDeltaCents, "0");
assert.equal(realReorder.rows[0].after[0].terms!.length, 2);
console.log(
  "PASS actual calculator-selected term explanations remain stable across reordered original financial rows",
);

// Immutable normalization may be unmatched while a reviewed identity decision
// supplies the effective account. Replacement must compare that same identity,
// not invent an account removal/addition or omit its business-month fixed terms.
const unmatchedOriginal = [{...details("0.002")[0],accountId:null,merchantId:null}];
const originalEvidence = structuredClone(unmatchedOriginal);
const reviewedAssociation = compareReplacement(input,input,unmatchedOriginal,details("0.002"),false);
assert.equal(reviewedAssociation.added,0);
assert.equal(reviewedAssociation.removed,0);
assert.equal(reviewedAssociation.changed,0);
assert.equal(reviewedAssociation.rows[0].before[0].accountId,"A");
assert.equal(reviewedAssociation.rows[0].before[0].merchantId,"business");
assert.equal(reviewedAssociation.rows[0].before[0].terms!.length,2);
assert.deepEqual(unmatchedOriginal,originalEvidence,"Raw normalized input evidence remains unchanged");
const changedAssociation = compareReplacement(input,{...input,lines:input.lines.map(l=>l.id==="A"?{...l,account_id:"new-account"}:l)},unmatchedOriginal,details("0.002"),false);
assert.equal(changedAssociation.added,1);
assert.equal(changedAssociation.removed,1);
console.log("PASS replacement account comparison uses reviewed effective identity and retains genuine association changes");
const oldProvenance={...details("0.002")[0],sourcePeriod:{basis:"collection",collectionMonth:"8",collectionYear:"2026",sourceFile:"old.csv",sourceSheet:"Old",sourceRow:"2",sourceRevenueField:"Residual Amount"}};
const newProvenance={...oldProvenance,sourcePeriod:{...oldProvenance.sourcePeriod,sourceFile:"new.xlsx",sourceSheet:"Moved",sourceRow:"10"}};
const provenanceOnly=compareReplacement(input,input,[oldProvenance],[newProvenance],false);
assert.equal(provenanceOnly.changed,0);
assert.deepEqual(provenanceOnly.rows[0].after[0].sourcePeriod,newProvenance.sourcePeriod,"New original provenance remains available in row detail");
assert.equal(compareReplacement(input,input,[oldProvenance],[{...newProvenance,sourcePeriod:{...newProvenance.sourcePeriod,collectionMonth:"7"}}],false).changed,1);
console.log("PASS provenance-only replacement does not invent changed accounts; actual period change remains visible");
