import assert from "node:assert/strict";

import {
  CLERK_RECENT_FIRST_FACTOR_ASSURANCE,
  CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES,
  evaluateClerkRecentFirstFactor,
  hasRecentClerkFirstFactor,
} from "../../lib/auth/recent-first-factor";

function expectEvaluation(
  factorVerificationAge: unknown,
  expected: boolean,
  isAuthenticated = true,
) {
  const input = {
    factorVerificationAge,
    isAuthenticated,
  };
  const evaluation = evaluateClerkRecentFirstFactor(input);

  assert.equal(evaluation.fresh, expected);
  assert.equal(
    evaluation.assurance,
    expected ? CLERK_RECENT_FIRST_FACTOR_ASSURANCE : null,
  );
  assert.equal(hasRecentClerkFirstFactor(input), expected);

  return evaluation;
}

assert.equal(
  CLERK_RECENT_FIRST_FACTOR_ASSURANCE,
  "clerk_recent_first_factor",
);
assert.equal(CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES, 10);

expectEvaluation(undefined, false);
expectEvaluation(null, false);
expectEvaluation("0,-1", false);
expectEvaluation([], false);
expectEvaluation([0], false);
expectEvaluation([0, -2], false);
expectEvaluation(["0", -1], false);
expectEvaluation([Number.NaN, -1], false);
expectEvaluation([0.5, -1], false);
expectEvaluation([-1, -1], false);
expectEvaluation([0, -1], true);
expectEvaluation([9, -1], true);
expectEvaluation([10, -1], false);
expectEvaluation([11, -1], false);
expectEvaluation([0, 0], true);
expectEvaluation([0, -1], false, false);

const malformedEvaluation = evaluateClerkRecentFirstFactor({
  factorVerificationAge: [0],
  isAuthenticated: true,
});
assert.equal(malformedEvaluation.firstFactorAgeMinutes, null);
assert.equal(
  malformedEvaluation.assurance,
  null,
);
assert.equal(malformedEvaluation.maxAgeMinutes, 10);

console.log("Clerk recent-first-factor contract: passed");
