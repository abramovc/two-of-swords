import assert from "node:assert/strict";
import {
  reviewTasks,
  evidencedAccount,
} from "../../modules/residuals/review-tasks";
import { payoutReviews } from "../../modules/residuals/payout-review";
import type {
  ResidualResult,
  ResultEvidence,
} from "../../modules/residuals/results-contracts";

const line = (id: string, amount: string | null): ResultEvidence => ({
  id,
  sourceId: "file",
  coordinate: id,
  rawAmount: amount,
  rawIdentifiers: {
    identifiers: [
      { namespace: "authnet.gateway", value: "123", eligible: true },
    ],
  },
  sourcePeriod: null,
  provider: "Authorize.Net",
  catalogId: "authnet",
  accountKind: "gateway",
  identifier: "123",
  merchantId: "merchant",
  accountId: "account",
  originalMerchantId: "merchant",
  originalAccountId: "account",
});
// Two unknown fee rows are one account task; the aggregate readiness blocker is not another task.
const r = {
  month: "2026-09-01",
  current: true,
  evidence: [line("fee1", null), line("fee2", null)],
  sources: [],
  summary: {
    issues: [
      { contributionId: "fee1", reason: "Source amount is unknown" },
      { contributionId: "fee2", reason: "Source amount is unknown" },
    ],
    contributions: [
      { id: "fee1", included: true, amount: null },
      { id: "fee2", included: true, amount: null },
    ],
  },
  termConflicts: [],
  reviewRequired: [],
  readiness: {
    ready: false,
    blockers: ["Unknown revenue remains", "Source amount is unknown"],
  },
  accounts: [
    {
      id: "account",
      merchantId: "merchant",
      kind: "gateway",
      provider: "Authorize.Net",
      identifier: "123",
      namespace: "authnet.gateway",
    },
  ],
} as unknown as ResidualResult;
const tasks = reviewTasks(r);
assert.equal(tasks.amounts.length, 1);
assert.equal(tasks.amounts[0].lines.length, 2);
assert.equal(tasks.matching.length, 0);
assert.equal(tasks.setup.length, 0);
assert.match(tasks.summary, /1 account has missing amounts/);
assert.equal(evidencedAccount(r, r.evidence)?.id, "account");
assert.equal(
  evidencedAccount(
    { ...r, accounts: [...r.accounts, { ...r.accounts[0], id: "ambiguous" }] },
    r.evidence,
  ),
  null,
);
assert.equal(
  evidencedAccount(
    { ...r, accounts: [{ ...r.accounts[0], namespace: "another.namespace" }] },
    r.evidence,
  ),
  null,
);
assert.equal(
  evidencedAccount(
    { ...r, accounts: [{ ...r.accounts[0], provider: "NMI" }] },
    r.evidence,
  ),
  null,
);
const settled = {
  ...r,
  evidence: [],
  summary: { ...r.summary, issues: [], contributions: [] },
  readiness: { ...r.readiness, ready: true, blockers: [] },
};
assert.equal(reviewTasks(settled).summary, "Ready for final review");
assert.match(
  reviewTasks({ ...settled, reviewRequired: ["merchant"] }).summary,
  /1 results review/,
);
assert.match(
  reviewTasks({ ...settled, current: false }).summary,
  /calculation needs updating/,
);
assert.match(
  reviewTasks({
    ...settled,
    readiness: { ...r.readiness, blockers: ["Genuine requirement"] },
  }).summary,
  /remaining readiness/,
);

// Do not manufacture a historical before value or skip an unchanged immediately prior snapshot.
assert.equal(
  payoutReviews({ recipients: [] }, ["merchant"], [])[0].before,
  null,
);
assert.equal(
  payoutReviews(
    { recipients: [] },
    ["merchant"],
    [
      { at: "recent", recipients: [] },
      { at: "older", recipients: [] },
    ],
  )[0].beforeAt,
  "recent",
);
console.log(
  "review tasks: account grouping, scoped suggestions, real obligations and honest prior-result proof PASS",
);
