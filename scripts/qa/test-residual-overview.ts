import { rowStatus } from "../../modules/residuals/month-workspace-presentation";
import { needsAttention } from "../../modules/residuals/results-presentation";
import type { ResidualResult } from "../../modules/residuals/results-contracts";
import {
  adminOverviewMonth,
  standardOverviewMonth,
} from "../../modules/residuals/overview-projection";
import {
  overviewWindow,
  monthChange,
  revenuePerMerchant,
  windowSources,
} from "../../modules/residuals/overview-format";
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
import { reviewTasks } from "../../modules/residuals/review-tasks";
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
const published = result({
  ...input,
  scopes: [...input.scopes, scope("ref", "other")],
  terms: [...input.terms, term("ref", "0.8")],
});
const own = standardOverviewMonth(input.month, published, "agent");
assert.equal(own.earnings, "0.01");
assert.equal(own.revenue, "0.016");
assert.equal(own.sources[0].earnings, "0.008");
assert.equal(own.accounts, 2);
assert.equal(own.merchants, 1);
const company = adminOverviewMonth(input.month, published, null);
assert.equal(company.earnings, "0.02");
assert.equal(company.revenue, "0.016");
assert.equal(company.merchants, 1);
assert.equal(company.gatewayAccounts, 2);
assert.equal(company.profit, "-0.004");
assert.ok(!JSON.stringify(own).includes("other"));
assert.ok(!("status" in own));
assert.ok(own.sources.every((s) => !("profit" in s)));
assert.ok(!("revisionId" in own));
const fixed = result({
  ...input,
  terms: [
    {
      ...term("s", "0.5"),
      ...emptyTerms("no_residual"),
      mode: "fixed",
      basis: "business_month",
      monthly_cents: "1000",
    },
  ],
  adjustments: [
    {
      id: "a",
      payee_id: "agent",
      merchant_id: "business",
      cents: "-125",
      reason: "fixture",
    },
  ],
});
const fixedOwn = standardOverviewMonth(input.month, fixed, "agent");
assert.equal(fixedOwn.hasRecipient, true);
assert.equal(fixedOwn.accounts, 0);
assert.equal(fixedOwn.earnings, "8.75");
assert.equal(fixedOwn.monthlyAmounts, "8.75");
assert.equal(fixedOwn.sources.length, 0);
const unknown = result({
  ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
});
assert.equal(
  standardOverviewMonth(input.month, unknown, "agent").earnings,
  null,
);
assert.equal(adminOverviewMonth(input.month, unknown, null).zero, 0);
assert.equal(
  adminOverviewMonth(input.month, unknown, null).unknownMerchants,
  1,
);
const partial = result({
  ...input,
  lines: input.lines.map((l, i) => ({ ...l, amount: i ? null : "0" })),
});
assert.equal(
  standardOverviewMonth(input.month, partial, "agent").earnings,
  "0",
);
assert.equal(
  standardOverviewMonth(input.month, partial, "agent").partial,
  true,
);
assert.equal(adminOverviewMonth(input.month, partial, null).zero, 0);
const draft = {
  ...fixed,
  status: "draft" as const,
  revision: 2,
  revisionId: "draft",
};
assert.deepEqual(adminOverviewMonth(input.month, published, draft), {
  ...company,
  status: "reopened",
});
assert.equal(
  adminOverviewMonth(input.month, null, { ...draft, current: false }).earnings,
  null,
);
assert.equal(
  standardOverviewMonth(input.month, null, "agent").published,
  false,
);
assert.equal(
  standardOverviewMonth(input.month, published, "unlinked").hasRecipient,
  false,
);
assert.deepEqual(overviewWindow("2026-11"), [
  "2026-05-01",
  "2026-06-01",
  "2026-07-01",
  "2026-08-01",
  "2026-09-01",
  "2026-10-01",
]);
assert.equal(overviewWindow("2026-02")[0], "2025-08-01");
assert.equal(monthChange("2", null), null);
assert.equal(monthChange("2", "0"), null);
assert.equal(monthChange("-1", "-2")?.text, "+50.0% MoM");
assert.equal(monthChange("1.2345", "1")?.text, "+23.5% MoM");
assert.equal(
  monthChange("9007199254740993", "9007199254740992")?.text,
  "0.0% MoM",
);
assert.equal(revenuePerMerchant("-0.01", 2), "-0.01");
console.log(
  "PASS 973: saved cents, precise source amounts, scope, distinct counts, fixed/adjustment-only earnings, unknown/zero, published precedence, stale suppression, calendar gaps and exact ratios",
);
const multiple = result({
  ...input,
  scopes: [
    ...input.scopes,
    { ...scope("second", "agent"), component: "merchant_referral" },
  ],
  terms: [...input.terms, term("second", "0.2")],
});
const multipleOwn = standardOverviewMonth(input.month, multiple, "agent");
assert.equal(multipleOwn.revenue, "0.016");
assert.equal(multipleOwn.accounts, 2);
assert.equal(multipleOwn.merchants, 1);
assert.equal(multipleOwn.sources[0].revenue, "0.016");
console.log(
  "PASS multiple earning components do not multiply revenue or account/business counts",
);

// 987: completeness follows each metric's inputs, independently of draft/readiness.
const cleanDraft = { ...published, status: "draft" as const,
  readiness: { ...published.readiness, partial: true },
  summary: { ...published.summary, partial: true } };
const complete = adminOverviewMonth(input.month, null, cleanDraft);
assert.equal(complete.status, "draft");
assert.ok(Object.values(complete.completeness).every((v) => !v.partial));
assert.equal(complete.revenue, company.revenue);
assert.equal(complete.earnings, company.earnings);
const payoutOnly = result({ ...input, scopes: [], terms: [] });
const payout = adminOverviewMonth(input.month, payoutOnly, null);
assert.equal(payout.completeness.revenue.partial, false);
assert.equal(payout.completeness.merchants.partial, false);
assert.equal(payout.completeness.gatewayAccounts.partial, false);
assert.equal(payout.completeness.revenuePerMerchant.partial, false);
assert.equal(payout.completeness.revenueBands.partial, false);
assert.equal(payout.completeness.earnings.partial, true);
assert.equal(payout.completeness.profit.partial, true);
assert.match(payout.completeness.earnings.reasons.join(" "), /setup review/);
assert.equal(payout.sources[0].completeness?.revenue.partial, false);
assert.equal(payout.sources[0].completeness?.earnings.partial, true);
// A known fixed payout without Merchant source rows is a revenue-coverage task.
const monthlyInput: CalculationInput = { ...input,
  merchantIds: ["business", "missingBusiness"],
  scopes: [...input.scopes, { ...scope("missing-fixed", "fixedPayee"), merchant_id: "missingBusiness" }],
  terms: [...input.terms, { ...term("missing-fixed", "0"), mode: "fixed", basis: "business_month", rate: null, monthly_cents: "10000" }],
};
const monthlyResult = result(monthlyInput);
const monthlyOverview = adminOverviewMonth(input.month, monthlyResult, null);
assert.equal(monthlyOverview.revenue, "0.016");
assert.equal(monthlyOverview.earnings, "100.01");
assert.equal(monthlyOverview.monthlyAmounts, "100");
assert.equal(monthlyOverview.completeness.earnings.partial, false);
assert.equal(monthlyOverview.completeness.monthlyAmounts.partial, false);
for (const key of ["revenue", "profit", "merchants", "accounts", "processorAccounts", "gatewayAccounts", "revenuePerMerchant", "revenueBands"] as const) {
  assert.equal(monthlyOverview.completeness[key].partial, true, key);
  assert.match(monthlyOverview.completeness[key].reasons.join(" "), /source revenue coverage review/);
}
assert.equal(monthlyOverview.sources[0].completeness?.revenue.partial, false,
  "unattributed missing Merchant coverage must not be assigned to an evidenced provider");
const monthlyTasks = reviewTasks(monthlyResult);
assert.deepEqual(monthlyTasks.sourceCoverage, ["missingBusiness"]);
assert.deepEqual(monthlyTasks.business, []);
assert.match(monthlyTasks.summary, /1 Merchant source coverage check/);
assert.doesNotMatch(monthlyTasks.summary, /monthly payout check/);
const conflictingMonthly = result({ ...monthlyInput,
  scopes: [...monthlyInput.scopes, { ...scope("missing-fixed-conflict", "fixedPayee"), merchant_id: "missingBusiness", component: "merchant_referral" }],
  terms: [...monthlyInput.terms, { ...term("missing-fixed-conflict", "0"), mode: "fixed", basis: "business_month", rate: null, monthly_cents: "20000" }],
});
assert.equal(adminOverviewMonth(input.month, conflictingMonthly, null).completeness.earnings.partial, true);
assert.ok(reviewTasks(conflictingMonthly).business.includes("Conflicting business monthly amounts"));
assert.deepEqual(reviewTasks(conflictingMonthly).sourceCoverage, ["missingBusiness"]);
const unknownOverview = adminOverviewMonth(input.month, unknown, null);
assert.equal(unknownOverview.completeness.revenue.partial, true);
assert.equal(unknownOverview.completeness.earnings.partial, true);
assert.equal(unknownOverview.completeness.merchants.partial, false);
assert.equal(unknownOverview.completeness.accounts.partial, false);
assert.equal(unknownOverview.completeness.revenueBands.partial, true);
assert.equal(unknownOverview.revenue, null);
assert.equal(unknownOverview.earnings, null);
assert.equal(unknownOverview.sources[0].revenue, null);
assert.equal(unknownOverview.sources[0].earnings, null);
const zeroWithoutTerms = adminOverviewMonth(input.month, result({ ...input, scopes: [], terms: [],
  lines: input.lines.map((l) => ({ ...l, amount: "0" })) }), null);
assert.equal(zeroWithoutTerms.earnings, "0");
assert.equal(zeroWithoutTerms.sources[0].earnings, "0");
assert.equal(zeroWithoutTerms.sources[0].profit, "0");
assert.equal(zeroWithoutTerms.completeness.earnings.partial, false);
const retainedUnknown = result({ ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
  terms: [{ ...term("s", "0.5"), ...emptyTerms("no_residual") }] });
const retainedOverview = adminOverviewMonth(input.month, retainedUnknown, null);
assert.equal(retainedOverview.completeness.revenue.partial, true);
assert.equal(retainedOverview.completeness.earnings.partial, false);
assert.equal(retainedOverview.completeness.profit.partial, true);
const excludedUnknown = result({ ...input,
  lines: input.lines.map((l, i) => ({ ...l, amount: i ? "1" : null })),
  decisions: [{ id: "exclusion", contribution_id: "line1", source_id: null,
    kind: "exclude", reason: "Recorded business decision", evidence: {} }] });
const excludedOverview = adminOverviewMonth(input.month, excludedUnknown, null);
assert.equal(excludedUnknown.summary.contributions[0].amount, null);
assert.equal(excludedOverview.unknownMerchants, 0);
assert.equal(excludedOverview.excludedMerchants, 1);
assert.equal(excludedOverview.zero, 0);
assert.match(excludedOverview.completeness.revenue.reasons.join(" "), /excluded amount remains unknown/);
assert.equal(excludedOverview.revenue, "1");
// A settled zero duplicate does not manufacture missing amounts or unresolved setup.
const duplicate = structuredClone(excludedUnknown);
duplicate.summary.contributions[0].amount = "0";
duplicate.summary.contributions[0].sourceTreatment = {
  policy: "other-processors-v1", retained: false, duplicate: true, pending: false,
};
const duplicateOverview = adminOverviewMonth(input.month, duplicate, null);
assert.equal(duplicateOverview.completeness.revenue.partial, false);
assert.equal(duplicateOverview.completeness.earnings.partial, false);
assert.equal(duplicateOverview.unknownMerchants, 0);
assert.equal(duplicateOverview.excludedMerchants, 0);
assert.equal(duplicateOverview.above, 1);
const pending = structuredClone(duplicate);
pending.summary.contributions[0].sourceTreatment!.pending = true;
const pendingOverview = adminOverviewMonth(input.month, pending, null);
assert.equal(pendingOverview.completeness.revenue.partial, true);
assert.equal(pendingOverview.completeness.earnings.partial, true);
assert.equal(pendingOverview.unknownMerchants, 1);
const coverage = structuredClone(published);
coverage.sources = [{ id: "expected", provider: "Nexio", role: "revenue", reportScope: "all",
  disposition: "awaiting", reason: null, filename: null, artifactId: null, checksum: null }];
const missingFile = adminOverviewMonth(input.month, coverage, null);
assert.equal(missingFile.completeness.revenue.partial, true);
assert.equal(missingFile.completeness.earnings.partial, true);
assert.equal(missingFile.completeness.merchants.partial, true);
assert.equal(missingFile.completeness.processorAccounts.partial, true);
assert.equal(missingFile.completeness.gatewayAccounts.partial, false);
assert.equal(missingFile.sources.find((s) => s.name === "Nexio")?.completeness?.revenue.partial, true);
assert.equal(missingFile.sources.find((s) => s.name === "Gateway")?.completeness?.revenue.partial, false);
coverage.sources[0].disposition = "excluded";
const excludedFile = adminOverviewMonth(input.month, coverage, null);
assert.equal(excludedFile.completeness.revenue.partial, false);
assert.equal(excludedFile.completeness.earnings.partial, false);
assert.deepEqual(excludedFile.completeness.revenue.reasons, []);
assert.deepEqual(excludedFile.completeness.earnings.reasons, []);
assert.equal(excludedFile.excludedSources, 1);
assert.equal(missingFile.excludedSources, 0);
// One shared order is used for every measure, including named processors outside the catalog.
const ordered = windowSources([{ ...complete, sources: [
  ...["Other processors", "Shift", "SMB", "Payment Cloud", "Nexio"].map((name) => ({
    ...company.sources[0], name, id: name, kind: "processor" as const,
  })), { ...company.sources[0], name: "NMI", id: "NMI" },
] }]).map((s) => s.name);
assert.deepEqual(ordered, ["Nexio", "Payment Cloud", "Shift", "SMB", "Other processors", "NMI"]);
assert.ok(own.sources.every((s) => !("completeness" in s)));
console.log("PASS 987: draft/coverage/metric dependency separation, unknown and exclusion preservation, settled versus pending duplicates, known zero source earnings, source-local qualifiers, named processors before Other processors and Gateways");

// 995: the page-10 contradiction must not survive in any scoped amount.
// Calculate independent inputs first, then verify projections do not mutate them.
const settledExclusion = result({ ...input,
  lines: input.lines.map((l, i) => ({ ...l, amount: i ? "100" : "20" })),
  decisions: [{ id: "known-exclusion", contribution_id: "line1", source_id: null,
    kind: "exclude", reason: "Recorded known scope", evidence: {} }],
});
const settledTotals = adminOverviewMonth(input.month, settledExclusion, null);
assert.equal(settledTotals.revenue, "100");
assert.equal(settledTotals.earnings, "50");
assert.equal(settledTotals.profit, "50");
assert.equal(settledTotals.completeness.revenue.partial, false);
assert.equal(settledTotals.completeness.earnings.partial, false);
assert.equal(standardOverviewMonth(input.month, settledExclusion, "agent").earningsIncomplete, false);
assert.equal(standardOverviewMonth(input.month, settledExclusion, "agent").revenueIncomplete, false);
for (const r of [cleanDraft, excludedUnknown, duplicate, pending, retainedUnknown, settledExclusion]) {
  const stored = JSON.stringify(r);
  const all = adminOverviewMonth(r.month, r, null);
  const own = standardOverviewMonth(r.month, r, "agent");
  assert.equal(JSON.stringify(r), stored, "display projection preserves financial results, decisions and readiness");
  const expectedEarnings = r === cleanDraft ? "0.02" : r === settledExclusion ? "50" : r === retainedUnknown ? "0" : "0.5";
  assert.equal(all.earnings, expectedEarnings);
  if (r === cleanDraft || r === duplicate) {
    assert.equal(all.completeness.earnings.partial, false);
    assert.equal(own.earningsIncomplete, false);
  }
  if (r === excludedUnknown) {
    assert.equal(all.completeness.revenue.partial, true);
    assert.equal(all.completeness.earnings.partial, true);
    assert.equal(own.earningsIncomplete, true);
  }
  if (r === retainedUnknown) assert.equal(own.earningsIncomplete, false, "no-residual decision preserves known zero payout with unknown revenue");
}
console.log("PASS 995: page-10 broad flag, not-expected sources, settled duplicates/known exclusions, retained unknowns, recipient-specific completeness; financial snapshots and historical decisions unchanged");

const historicalDuplicate = structuredClone(duplicate);
historicalDuplicate.summary.issues.push({ contributionId: "line1", reason: "Account association requires review" });
assert.equal(adminOverviewMonth(input.month, historicalDuplicate, null).completeness.earnings.partial, false,
  "retained association evidence on a settled duplicate is not an unknown payout");

const mixedMonthly = result({ ...input,
  lines: input.lines.map((l) => ({ ...l, amount: null })),
  scopes: [...input.scopes, { ...scope("monthly", "agent"), component: "merchant_referral" }],
  terms: [...input.terms, { ...term("monthly", "0"), mode: "fixed", basis: "business_month", rate: null, monthly_cents: "1000" }],
});
const mixedOwn = standardOverviewMonth(input.month, mixedMonthly, "agent");
assert.equal(mixedOwn.earningsIncomplete, true);
assert.equal(mixedOwn.monthlyAmounts, "10");
assert.equal(mixedOwn.monthlyAmountsIncomplete, false, "known fixed amounts do not inherit unknown variable earnings");

historicalDuplicate.evidence[0].merchantId = null;
assert.equal(adminOverviewMonth(input.month, historicalDuplicate, null).completeness.revenuePerMerchant.partial, false);
assert.equal(reviewTasks(historicalDuplicate).matching.length, 1, "settled money must not conceal a genuine association obligation");
const pendingDuplicate = structuredClone(historicalDuplicate);
pendingDuplicate.summary.contributions[0].sourceTreatment!.pending = true;
assert.equal(reviewTasks(pendingDuplicate).duplicates.length, 1, "unsettled source review remains actionable");

// 995 independent B regression: the real calculator can retain a known scope
// exclusion while replacement invalidates identity/allocation evidence.
for (const scope of ["identity", "allocation"] as const) {
  const renewed = result({ ...input,
    lines: input.lines.map((l) => ({ ...l, amount: "100", disposition: "excluded" })),
    decisions: [
      { id: "excluded", contribution_id: "line1", source_id: null, kind: "exclude", reason: "Recorded scope", evidence: { scope: "revenue" } },
      { id: "renewed", contribution_id: "line1", source_id: null, kind: "allocation", reason: "Replacement review", evidence: { scope, replacementReview: { version: 1, scope } } },
    ],
  });
  const before = JSON.stringify(renewed);
  const tasks = reviewTasks(renewed);
  assert.equal(renewed.summary.issues.length, 1);
  assert.equal(scope === "identity" ? tasks.matching.length : tasks.setup.length, 1);
  assert.equal(needsAttention(renewed, renewed.evidence, "business"), true);
  assert.equal(rowStatus(renewed, renewed.evidence, "business"), "Needs allocation");
  assert.equal(adminOverviewMonth(input.month, renewed, null).completeness.earnings.partial, true);
  assert.equal(JSON.stringify(renewed), before, "display preserves renewed decisions and financial output");
}
assert.equal(needsAttention(settledExclusion, settledExclusion.evidence, "business"), false);
assert.equal(rowStatus(settledExclusion, settledExclusion.evidence, "business"), "Calculated");
console.log("PASS 995 B correction: known excluded replacement identity/allocation obligations remain actionable; genuinely settled rows remain neutral");
