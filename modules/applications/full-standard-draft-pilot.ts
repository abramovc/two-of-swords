import "server-only";

import type { ReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import {
  FISERV_V2_PRICING_CONTRACT,
  getFiservPricingPayload,
  getInitialFiservPricingValues,
  validateFiservPricingPayload,
  type ValidatedFiservPricing,
  type FiservPricingContract,
  type FiservPricingRevision,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

type PilotEnvironment = Partial<Pick<
  NodeJS.ProcessEnv,
  | "FULL_STANDARD_DRAFT_PILOT_ENABLED"
  | "FULL_STANDARD_DRAFT_PILOT_USER_IDS"
  | "NODE_ENV"
  | "VERCEL_ENV"
>>;

const STABLE_LOCAL_USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isFullStandardDraftPilotProduction(
  environment: PilotEnvironment = process.env,
) {
  const vercelEnvironment = environment.VERCEL_ENV?.trim().toLowerCase();

  if (vercelEnvironment === "preview" || vercelEnvironment === "development") {
    return false;
  }

  if (vercelEnvironment === "production") {
    return true;
  }

  return environment.NODE_ENV === "production";
}

/** Compatibility name; 745 removes the pilot allowlist. Auth is the preflight's job. */
export function canCreateFullStandardDraftPilot(
  userId: string,
  environment: PilotEnvironment = process.env,
) {
  void environment;
  return STABLE_LOCAL_USER_ID_PATTERN.test(userId);
}

export async function getFullStandardDraftPilotPreflight({
  environment = process.env,
  currentAppContext,
}: {
  environment?: PilotEnvironment;
  currentAppContext?: ReadOnlyCurrentAppContext | null;
} = {}) {
  const resolvedAppContext = currentAppContext === undefined
    ? await import("@/lib/read-only-app-context").then(({ getReadOnlyCurrentAppContext }) =>
        getReadOnlyCurrentAppContext(),
      )
    : currentAppContext;

  if (!resolvedAppContext) {
    return null;
  }

  if (
    isFullStandardDraftPilotProduction(environment) &&
    !canCreateFullStandardDraftPilot(resolvedAppContext.user.id, environment)
  ) {
    return null;
  }

  return resolvedAppContext;
}

export function getFullStandardDraftDefaultPricing(
  pricingContract: FiservPricingContract = FISERV_V2_PRICING_CONTRACT,
  pricingRevision?: FiservPricingRevision,
): ValidatedFiservPricing {
  const validation = validateFiservPricingPayload(
    getFiservPricingPayload(
      "ic_plus",
      getInitialFiservPricingValues("ic_plus", pricingContract, pricingRevision),
      pricingContract,
      pricingRevision,
    ),
  );

  if (!validation.pricing) {
    throw new Error("Full Standard default pricing is unavailable.");
  }

  return validation.pricing;
}
