import assert from "node:assert/strict";
import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import {
  historyLabel,
  monthComparison,
  partnerTotals,
  rowStatus,
} from "@/modules/residuals/month-workspace-presentation";
import { earningsFor, needsAttention } from "@/modules/residuals/results-presentation";
const inputs: CalculationInput = {
  month: "2026-11-01",
  merchantIds: ["m"],
  lines: [],
  accounts: [],
  scopes: [],
  terms: [],
  risk: [],
  treatments: [],
  changes: [],
  adjustments: [],
  decisions: [],
};
const calculated = calculateResiduals(inputs);
const base: ResidualResult = {
  version: 1,
  revisionId: "draft",
  revision: 2,
  month: inputs.month,
  status: "draft",
  generation: 1,
  asOf: "2026-11-21T00:00:00Z",
  dependencyDigest: "test",
  calculationVersion: "test",
  calculationRequestId: "test",
  current: true,
  summary: calculated.summary,
  inputs,
  recipients: [],
  evidence: [],
  sources: [],
  merchants: [{ id: "m", name: "Merchant", revision: 1 }],
  accounts: [],
  partners: [],
  decisions: [],
  history: [],
  termConflicts: [],
  reviewRequired: [],
  termBaselines: [],
  readiness: {
    ready: true,
    blockers: [],
    partial: false,
    received: 1,
    expected: 1,
    excludedSources: 0,
  },
  package: null,
};
const recipient = (
  id: string,
  cents: string | null,
  precise: string | null,
  availability: ResidualResult["recipients"][number]["availability"] = "known",
) =>
  ({
    payeeId: id,
    name: id,
    roundedCents: cents,
    preciseAmount: precise,
    availability,
    detail: { lines: [], adjustments: [], unknownCount: 0, excludedCount: 0 },
  }) as ResidualResult["recipients"][number];
const r = {
  ...base,
  recipients: [
    recipient("Unknown", null, null, "unavailable"),
    recipient("Referral", "900719925474099200", "9007199254740992"),
    recipient("Override", "900719925474099201", "9007199254740992.01"),
    recipient("Fixed", "1000", "10"),
    recipient("Adjustment", "-125", "-1.25"),
    recipient("Rounding", "1", "0.006"),
  ],
};
assert.deepEqual(
  partnerTotals(r).map((p) => p.id),
  ["Override", "Referral", "Fixed", "Rounding", "Adjustment", "Unknown"],
);
assert.equal(
  partnerTotals(r).find((p) => p.id === "Rounding")!.value,
  "0.01",
  "saved recipient-month cents, not individual rounded detail lines",
);
assert.equal(
  partnerTotals({ ...r, current: false }).find((p) => p.id === "Rounding")!
    .value,
  "0.006",
  "preview retains precise amount and separate current flag",
);
assert.equal(
  partnerTotals({
    ...r,
    recipients: [recipient("B", "0", "0"), recipient("A", "0", "0")],
  })[0].id,
  "A",
);
assert.equal(monthComparison(r.month, null).kind, "none");
assert.equal(
  monthComparison(r.month, { ...base, month: "2026-10-01", status: "approved" })
    .kind,
  "approved",
);
assert.equal(
  monthComparison(r.month, { ...base, month: "2026-10-01" }).kind,
  "provisional",
);
assert.equal(
  monthComparison(r.month, { ...base, month: "2026-10-01", current: false })
    .kind,
  "none",
);
assert.equal(
  monthComparison(r.month, { ...base, month: "2026-09-01", status: "approved" })
    .kind,
  "none",
  "never substitute an older month",
);
assert.equal(
  monthComparison("2027-01-01", { ...base, month: "2026-12-01" }).kind,
  "provisional",
);
assert.equal(
  rowStatus({ ...base, reviewRequired: ["m"] }, [], "m"),
  "Needs review",
);
assert.equal(needsAttention({ ...base, reviewRequired: ["m"] }, [], "m"), true);
const evidence = {
  id: "line",
  sourceId: "s",
  coordinate: "2",
  rawAmount: "0",
  rawIdentifiers: {},
  sourcePeriod: null,
  provider: "Test",
  catalogId: null,
  accountKind: "processor" as const,
  identifier: "0001",
  merchantId: "m",
  accountId: "a",
  originalMerchantId: "m",
  originalAccountId: "a",
};
const contribution = {
  id: "line",
  sourceId: "s",
  coordinate: "2",
  adapterVersion: "test",
  originalAmount: "0",
  decisionIds: [],
  amount: "0",
  included: true,
  allocationExcluded: false,
  noResidual: false,
};
const withLine = {
  ...base,
  evidence: [evidence],
  summary: { ...base.summary, contributions: [contribution] },
} as ResidualResult;
assert.equal(
  rowStatus(withLine, [evidence], "m"),
  "Calculated",
  "zero income is not explicit no residual",
);
assert.equal(
  rowStatus(
    {
      ...withLine,
      summary: {
        ...withLine.summary,
        contributions: [{ ...contribution, noResidual: true }],
      },
    },
    [evidence],
    "m",
  ),
  "No Partner earnings",
);
assert.equal(
  rowStatus(
    {
      ...withLine,
      summary: {
        ...withLine.summary,
        contributions: [{ ...contribution, amount: null }],
      },
    },
    [evidence],
    "m",
  ),
  "Amount missing",
);
const excluded = {
  ...withLine,
  summary: {
    ...withLine.summary,
    contributions: [{ ...contribution, included: false, amount: null }],
  },
};
assert.equal(
  rowStatus(excluded, [evidence], "m"),
  "Calculated",
  "a recorded revenue exclusion is neutral, not unresolved Partial work",
);
assert.equal(needsAttention(excluded, [evidence], "m"), false);
assert.equal(
  rowStatus({ ...excluded, current: false }, [evidence], "m"),
  "Needs review",
  "an exclusion must not bypass stale calculation review",
);
assert.equal(
  rowStatus({ ...excluded, reviewRequired: ["m"] }, [evidence], "m"),
  "Needs review",
  "an exclusion must not bypass explicit re-review",
);
console.log(
  "PASS 974 actual recipient scope, exact cent sorting, unknowns, provisional comparison selection, re-review attention, explicit no-residual status",
);

const receipt: ResidualResult["history"][number] = {
  id: "h",
  operation: "normalizeOriginal",
  actor: "QA",
  at: base.asOf,
  reason: null,
  input: {},
  result: { disposition: "attention" },
};
assert.equal(
  historyLabel(receipt),
  "Source validation needs attention",
  "completed mutation must not imply a successful validation",
);
assert.equal(
  historyLabel({ ...receipt, result: { disposition: "ready" } }),
  "Validated source file",
);
assert.equal(
  historyLabel({
    ...receipt,
    result: { disposition: "ready", alreadyNormalized: true },
  }),
  "Source file already normalized",
);

// New calculated evidence changes drafts, never infers zero into prior snapshots.
const zeroInputs: CalculationInput = {...inputs,
  accounts:[{id:"zero-account",merchant_id:"m"}],
  lines:[{id:"zero-line",source_id:"source",coordinate:"CSV!2",adapter_version:"v1",merchant_id:"m",account_id:"zero-account",amount:"0",disposition:"ready"}],
};
const zeroEvidence = [{id:"zero-line",sourceId:"source",coordinate:"CSV!2",rawAmount:"0",rawIdentifiers:{},sourcePeriod:null,provider:"Synthetic",catalogId:null,accountKind:"processor" as const,identifier:"synthetic-zero",merchantId:"m",accountId:"zero-account",originalMerchantId:"m",originalAccountId:"zero-account"}];
const zeroResult: ResidualResult = {...base,inputs:zeroInputs,evidence:zeroEvidence,summary:calculateResiduals(zeroInputs).summary};
assert.deepEqual(earningsFor(zeroResult,zeroEvidence,"m"),{value:"0",partial:false});
assert.equal(rowStatus(zeroResult,zeroEvidence,"m"),"Calculated");
assert.equal(needsAttention(zeroResult,zeroEvidence,"m"),false);
const legacyZero = structuredClone(zeroResult);
delete legacyZero.summary.contributions[0].zeroIncomeWithoutTerms;
legacyZero.summary.knownEarningsCents=null;
legacyZero.summary.issues=[{contributionId:"zero-line",reason:"No applicable terms"}];
legacyZero.summary.partial=true;
legacyZero.status="approved";
assert.deepEqual(earningsFor(legacyZero,zeroEvidence,"m"),{value:null,partial:true},"prior saved shape retains unavailable earnings");
assert.equal(rowStatus(legacyZero,zeroEvidence,"m"),"Needs allocation");
assert.equal(rowStatus({...zeroResult,reviewRequired:["m"]},zeroEvidence,"m"),"Needs review");
assert.equal(rowStatus({...zeroResult,termConflicts:["m"]},zeroEvidence,"m"),"Needs review");
console.log("PASS 981 saved zero presentation and prior-shape preservation");
