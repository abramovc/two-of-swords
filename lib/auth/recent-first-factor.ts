export const CLERK_RECENT_FIRST_FACTOR_ASSURANCE =
  "clerk_recent_first_factor" as const;

export const CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES = 10;

export type ClerkRecentFirstFactorEvaluation =
  | {
      assurance: typeof CLERK_RECENT_FIRST_FACTOR_ASSURANCE;
      firstFactorAgeMinutes: number;
      fresh: true;
      maxAgeMinutes: typeof CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES;
    }
  | {
      assurance: null;
      firstFactorAgeMinutes: number | null;
      fresh: false;
      maxAgeMinutes: typeof CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES;
    };

function getValidFactorVerificationAge(value: unknown) {
  if (!Array.isArray(value) || value.length !== 2) {
    return null;
  }

  const [firstFactorAge, secondFactorAge] = value;
  const validFirstFactorAge =
    Number.isInteger(firstFactorAge) && firstFactorAge >= -1;
  const validSecondFactorAge =
    Number.isInteger(secondFactorAge) && secondFactorAge >= -1;

  if (!validFirstFactorAge || !validSecondFactorAge) {
    return null;
  }

  return [firstFactorAge, secondFactorAge] as const;
}

export function evaluateClerkRecentFirstFactor({
  factorVerificationAge,
  isAuthenticated,
}: {
  factorVerificationAge: unknown;
  isAuthenticated: boolean;
}): ClerkRecentFirstFactorEvaluation {
  const validFactorVerificationAge = getValidFactorVerificationAge(
    factorVerificationAge,
  );
  const firstFactorAgeMinutes = validFactorVerificationAge?.[0] ?? null;
  const fresh =
    isAuthenticated &&
    firstFactorAgeMinutes !== null &&
    firstFactorAgeMinutes >= 0 &&
    firstFactorAgeMinutes < CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES;

  if (fresh) {
    return {
      assurance: CLERK_RECENT_FIRST_FACTOR_ASSURANCE,
      firstFactorAgeMinutes,
      fresh: true,
      maxAgeMinutes: CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES,
    };
  }

  return {
    assurance: null,
    firstFactorAgeMinutes,
    fresh: false,
    maxAgeMinutes: CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES,
  };
}

export function hasRecentClerkFirstFactor(
  input: Parameters<typeof evaluateClerkRecentFirstFactor>[0],
) {
  return evaluateClerkRecentFirstFactor(input).fresh;
}
