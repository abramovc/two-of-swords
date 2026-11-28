import "server-only";

import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";

import { getAcceptedFiservSignedExecutionState } from "./fiserv-signed-execution";
import { getCurrentFiservSignedReviewRoutingSnapshot } from "./fiserv-signed-review-snapshot";
import { resolveTrustedFullStandardSignedReviewTarget } from "./full-standard-signed-review-target";

type BaseRouteDependencies = {
  resolveTarget: (
    routeToken: string,
  ) => Promise<FullStandardPublicApplicationEligibilityTarget | null>;
  getCurrentRoutingSnapshot: typeof getCurrentFiservSignedReviewRoutingSnapshot;
  getAcceptedExecution: typeof getAcceptedFiservSignedExecutionState;
};

const defaultDependencies: BaseRouteDependencies = {
  resolveTarget: resolveTrustedFullStandardSignedReviewTarget,
  getCurrentRoutingSnapshot: getCurrentFiservSignedReviewRoutingSnapshot,
  getAcceptedExecution: getAcceptedFiservSignedExecutionState,
};

export async function resolveFiservSignedReviewBaseRoute<T>({
  routeToken,
  continueEditableIntake,
  dependencies,
}: {
  routeToken: string;
  continueEditableIntake: () => Promise<T>;
  dependencies?: Partial<BaseRouteDependencies>;
}) {
  const resolvedDependencies = { ...defaultDependencies, ...dependencies };
  const target = await resolvedDependencies.resolveTarget(routeToken);

  if (target) {
    const accepted = await resolvedDependencies.getAcceptedExecution({ target });
    const activeSnapshot = accepted
      ? null
      : await resolvedDependencies.getCurrentRoutingSnapshot(target);

    if (!accepted && !activeSnapshot) {
      return {
        kind: "editable" as const,
        value: await continueEditableIntake(),
      };
    }

    return {
      kind: "redirect" as const,
      location: `/forms/packet/${encodeURIComponent(routeToken)}/review`,
    };
  }

  return {
    kind: "editable" as const,
    value: await continueEditableIntake(),
  };
}
