import assert from "node:assert/strict";
import { otherWorkbook } from "./other-processors-fixture";
import { normalizeReport } from "../../modules/residuals/report-adapters";
import {
  OTHER_POLICY,
  processorKey,
  OTHER_PROCESSORS,
  sourceFingerprint,
  sourceReview,
  type SourceReview,
} from "../../modules/residuals/other-processors";
import {
  calculateResiduals,
  type CalculationInput,
} from "../../modules/residuals/calculator";
import { emptyTerms } from "../../modules/residuals/economics-contracts";

// Explicit shared lookup protocol, independent of host locale/Unicode casing.
assert.equal(processorKey("\uFEFFNU\uFEFFProvider\uFEFF"), "nu provider");
assert.equal(processorKey("\u0085NU\u0085Provider\u0085"), "\u0085nu\u0085provider\u0085");
assert.equal(processorKey("İProvider"), "İprovider");
assert.equal(processorKey("\u00a0Payment\u00a0Cloud\u00a0"), "payment cloud");
const bytes = otherWorkbook([
  ["000123", "Synthetic", "2026-07-31", "SMB", "", "", "-1.23456789"],
  ["000123", "Synthetic", "2026-07-31", "SMB", "", "", "0"],
]);
const parsed = normalizeReport(OTHER_PROCESSORS, "xlsx", bytes, "2026-07-01");
assert.equal(parsed.lines[0].amount, "-1.23456789");
assert.equal(parsed.lines[0].identifiers[0].value, "000123");
assert.equal(parsed.lines.length, 2);
assert.equal(parsed.lines[0].otherProcessor?.volume, "");
assert.equal(parsed.lines[0].otherProcessor?.policy, OTHER_POLICY);
assert.throws(
  () => normalizeReport(OTHER_PROCESSORS, "xlsx", bytes, "2026-08-01"),
  /Unexpected source period/,
);
assert.throws(
  () =>
    normalizeReport(
      OTHER_PROCESSORS,
      "xlsx",
      otherWorkbook([["1", "", "2026-13-01", "SMB", "", "", "0"]]),
      "2026-07-01",
    ),
  /Invalid/,
);
assert.throws(() =>
  normalizeReport(
    OTHER_PROCESSORS,
    "xlsx",
    otherWorkbook([["1", "", "2026-07-01", "", "", "", "0"]]),
    "2026-07-01",
  ),
);
const other: CalculationInput["lines"][number] = {
  id: "catchall",
  source_id: "catchall-file",
  coordinate: "Sheet1!2:G",
  adapter_version: "v1",
  merchant_id: "m",
  account_id: "a",
  amount: "19875.15",
  disposition: "ready",
  sourceIdentity: {
    family: OTHER_PROCESSORS,
    provider: "SMB",
    checksum: "original-hash",
    arrival: "2026-07-02 00:00:00.000000",
    identifiers: [{ namespace: "mid", value: "001", eligible: true }],
    other: {
      version: 1,
      reportedProcessor: "SMB",
      processorKey: "smb",
      policy: OTHER_POLICY,
      dba: "Synthetic",
      volume: "",
      transactions: "",
    },
  },
};
const mav: typeof other = {
  ...other,
  id: "maverick",
  source_id: "amendment",
  sourceIdentity: {
    family: "maverick",
    provider: "Maverick",
    checksum: "amendment-hash",
    arrival: "2026-07-01 00:00:00.000000",
    identifiers: [{ namespace: "mid", value: "001", eligible: true }],
  },
};
const input: CalculationInput = {
  month: "2026-07-01",
  lines: [other, mav],
  accounts: [{ id: "a", merchant_id: "m" }],
  scopes: [
    {
      id: "s",
      payee_id: "david-synthetic",
      name: "Synthetic",
      component: "primary",
      merchant_id: "m",
      account_id: null,
      agreement_schedule_id: null,
      generation: 1,
    },
  ],
  terms: [
    {
      ...emptyTerms("no_residual"),
      mode: "percent",
      id: "t",
      schedule_id: "s",
      generation: 1,
      effective_month: "2026-01-01",
      cancelled: false,
      actor: "QA",
      reason: "synthetic",
      rate: "0.5",
      basis: "payline_top_line",
    },
  ],
  risk: [],
  changes: [],
  adjustments: [],
  decisions: [],
};
const review = (
  action: SourceReview["action"],
  lines = input.lines,
  decisions = input.decisions,
) => ({
  id: "review-" + action,
  contribution_id: other.id,
  source_id: null,
  kind: "allocation",
  reason: "Synthetic authoritative source review",
  evidence: {
    sourceReview: {
      version: 1,
      action,
      fingerprint: sourceFingerprint(lines[0], decisions),
      counterparts: sourceReview(lines[0], lines, decisions)!.counterparts,
      ...(action === "duplicate"
        ? { authority: sourceFingerprint(lines[1], decisions) }
        : {}),
    },
  },
});
for (const lines of [
  [other, mav],
  [mav, other],
]) {
  const r = calculateResiduals({ ...input, lines });
  assert.equal(r.summary.knownRevenue, "19875.15");
  assert.equal(r.summary.earningsCents, "993758");
  assert.ok(r.summary.partial);
}
// Actual arrival is independent of array order: keep the earlier source and hold
// the newly overlapping row, even when the later file is a legacy processor.
const earlyOther = { ...other, amount: "100", sourceIdentity: { ...other.sourceIdentity!, arrival: "2026-07-01 00:00:00.000000" } };
const lateMav = { ...mav, amount: "90", sourceIdentity: { ...mav.sourceIdentity!, arrival: "2026-07-02 00:00:00.000000" } };
for (const lines of [[earlyOther, lateMav], [lateMav, earlyOther]]) {
  const initial = calculateResiduals({ ...input, lines });
  assert.equal(initial.summary.knownRevenue, "100");
  assert.equal(initial.summary.earningsCents, "0");
  assert.equal(initial.summary.contributions.find(c => c.id === earlyOther.id)!.included, true);
  assert.equal(initial.summary.contributions.find(c => c.id === lateMav.id)!.included, false);
}
const authorizedAmendment = review("duplicate", [earlyOther, lateMav]);
const once = calculateResiduals({ ...input, lines: [earlyOther, lateMav], decisions: [authorizedAmendment] });
assert.equal(once.summary.knownRevenue, "90");
assert.equal(once.summary.earningsCents, "4500");
assert.deepEqual(once.summary.issues, []);
// A non-payable Catchall row cannot hide an authoritative processor payout.
const payoutLine: typeof other = {
  ...mav,
  amount: "100",
  sourceIdentity: { ...mav.sourceIdentity!, family: "cardconnect", provider: "CardConnect / Fiserv" },
  source_payout: { field: "Payouts", version: "cardconnect-payouts-v1", amount: "40",
    rawAmount: "40", coordinate: "Sheet0!N2", artifactId: "original", sha256: "a".repeat(64) },
};
const payoutOther = { ...other, amount: "100" };
const payoutInput: CalculationInput = {
  ...input,
  scopes: input.scopes.map(s => ({ ...s, account_id: "a" })),
  changes: [{ ...emptyTerms("no_residual"), id: "source-payout", schedule_id: "s",
    intent: "month_only", mode: "source_payout", basis: "none" }],
  lines: [payoutLine],
};
const payoutReviews = (action: "duplicate" | "distinct") => [review(action, [payoutOther, payoutLine])];
for (const lines of [[payoutLine, payoutOther], [payoutOther, payoutLine]]) {
  for (const decisions of [[], payoutReviews("duplicate"), payoutReviews("distinct")]) {
    const result = calculateResiduals({ ...payoutInput, lines, decisions });
    assert.equal(result.summary.knownRevenue, decisions[0]?.evidence.sourceReview.action === "distinct" ? "200" : "100");
    assert.equal(result.summary.earningsCents, "4000");
    assert.equal(result.recipients[0].detail.lines.find(l => l.contributionId === payoutLine.id)?.amount, "40");
    assert.equal(result.summary.issues.some(i => i.reason.includes("multiple contributions")), false);
    assert.equal(result.summary.issues.some(i => i.reason === "Possible source overlap requires review"),
      decisions.length === 0, "Pending overlap still requires review");
    if (decisions.length) assert.deepEqual(result.summary.issues, []);
  }
}
assert.equal(calculateResiduals(payoutInput).summary.earningsCents, "4000");
// Do not select one payout arbitrarily when two payable processor rows remain.
const secondPayout = { ...payoutLine, id: "second-payout", coordinate: "Sheet0!3:Net Income",
  source_payout: { ...payoutLine.source_payout!, amount: "30", rawAmount: "30", coordinate: "Sheet0!N3" } };
for (const lines of [[payoutLine, secondPayout], [payoutLine, secondPayout, payoutOther]]) {
  const ambiguous = calculateResiduals({ ...payoutInput, lines });
  assert.equal(ambiguous.recipients[0].preciseAmount, null);
  assert.ok(ambiguous.summary.issues.some(i => i.reason === "Source Payouts account has multiple contributions"));
}
// A reviewed financial exception makes Catchall payable, so ambiguity must return.
const payableOther = calculateResiduals({ ...payoutInput, lines: [payoutOther, payoutLine],
  decisions: [...payoutReviews("distinct"), review("merchant_terms", [payoutOther, payoutLine])] });
assert.ok(payableOther.summary.issues.some(i => i.reason === "Source Payouts account has multiple contributions"));
const distinctLater = { ...review("distinct", [lateMav, earlyOther]), contribution_id: lateMav.id };
const additive = calculateResiduals({ ...input, lines: [earlyOther, lateMav], decisions: [distinctLater] });
assert.equal(additive.summary.knownRevenue, "190");
assert.equal(additive.summary.earningsCents, "4500");
assert.deepEqual(additive.summary.issues, []);
let decisions = [review("duplicate")];
let r = calculateResiduals({ ...input, decisions });
assert.equal(r.summary.knownRevenue, "19875.15");
assert.equal(r.summary.earningsCents, "993758");
assert.deepEqual(r.summary.issues, []);
r = calculateResiduals({ ...input, decisions, lines: [other] });
assert.equal(r.summary.knownRevenue, "0");
assert.ok(r.summary.partial, "Removed authority invalidates duplicate review");
r = calculateResiduals({
  ...input,
  decisions: [
    ...decisions,
    {
      id: "exclude",
      kind: "exclude",
      contribution_id: mav.id,
      source_id: null,
      reason: "synthetic",
      evidence: { scope: "revenue" },
    },
  ],
});
assert.equal(r.summary.knownRevenue, "0");
assert.ok(
  r.summary.partial,
  "Excluded authoritative line cannot sustain duplicate proof",
);
r = calculateResiduals({
  ...input,
  decisions,
  lines: [other, { ...mav, amount: "20000" }],
});
assert.ok(r.summary.partial, "Changed amount invalidates review");
decisions = [review("distinct")];
r = calculateResiduals({ ...input, decisions });
assert.equal(r.summary.knownRevenue, "39750.3");
assert.equal(
  r.summary.earningsCents,
  "993758",
  "Catchall never suppresses or multiplies other-source rights",
);
decisions.push(review("merchant_terms"));
r = calculateResiduals({ ...input, decisions });
assert.equal(
  r.summary.earningsCents,
  "1987515",
  "Only explicit contribution exception enables payout",
);
const invalid = {
  ...other,
  sourceIdentity: {
    ...other.sourceIdentity!,
    other: {
      ...other.sourceIdentity!.other!,
      policy: "unknown" as typeof OTHER_POLICY,
    },
  },
};
assert.ok(calculateResiduals({ ...input, lines: [invalid] }).summary.partial);
assert.ok(
  calculateResiduals({
    ...input,
    lines: [{ ...other, account_id: null, merchant_id: null }],
  }).summary.partial,
  "Retention never hides unmatched identity",
);
// Current matching evidence is part of a source review, even if stable IDs survive.
const matchedOther = { ...other, sourceIdentity: { ...other.sourceIdentity!,
  matchEvidence: [["a", "m", "SMB", "mid", "001", 1, null, null]],
} };
const identityReview = review("retained", [matchedOther]);
assert.equal(sourceReview(matchedOther, [matchedOther], [identityReview])!.invalidReview, false);
for (const matchEvidence of [
  [], // provider/kind/MID correction or removed reference makes the row unmatched
  [["a", "m", "SMB", "mid", "001", 2, null, null]], // same IDs, changed account version
  [["a", "m", "Maverick", "other-processors:smb:mid", "001", 1, "ref", 2]],
  [...matchedOther.sourceIdentity.matchEvidence, ["b", "m", "SMB", "mid", "001", 1, null, null]],
]) {
  const changed = { ...matchedOther, sourceIdentity: { ...matchedOther.sourceIdentity, matchEvidence } };
  assert.ok(sourceReview(changed, [changed], [identityReview])!.invalidReview,
    "Changed live matching evidence must invalidate a saved source review");
  const result = calculateResiduals({ ...input, lines: [changed], decisions: [identityReview] });
  assert.equal(result.summary.knownRevenue, "0");
  assert.ok(result.summary.partial);
}
// Clone remaps top-level keys, without invalidating stable byte/coordinate proof.
const cloneLines = [
  { ...other, id: "clone-other", source_id: "clone-file" },
  { ...mav, id: "clone-mav", source_id: "clone-amendment" },
];
r = calculateResiduals({
  ...input,
  lines: cloneLines,
  decisions: [{ ...review("duplicate"), contribution_id: "clone-other" }],
});
assert.deepEqual(r.summary.issues, []);
assert.equal(r.summary.knownRevenue, "19875.15");
console.log(
  "PASS Other processors exact parser, retained/exception/duplicate economics, both upload orders, stale authority, unknown policy/identity, same-month clone",
);
