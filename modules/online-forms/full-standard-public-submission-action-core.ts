import type { IndividualPacketSetupSnapshot } from "@/db/schema";
import { isApplicationDetailFullStandard } from "@/modules/online-forms/full-standard-public-application";

type FullStandardPublicSubmissionActionSession = {
  status: string;
  sourceType: string | null;
  setupSnapshot: IndividualPacketSetupSnapshot | null;
  sourceApplicationId: string | null;
  convertedApplicationId: string | null;
};

type FullStandardPublicSubmissionReplayDependencies = {
  unavailableMessage: string;
  redirectToSubmitted: (slug: string) => never;
};

export type FullStandardPublicSubmissionPreflightResult =
  | {
      handled: false;
      signatureRequired: boolean | null;
    }
  | {
      handled: true;
      state: { formError: string };
    };

export function handleFullStandardPublicSubmissionPreflight(
  {
    slug,
    session,
  }: {
    slug: string;
    session: FullStandardPublicSubmissionActionSession;
  },
  dependencies: FullStandardPublicSubmissionReplayDependencies,
): FullStandardPublicSubmissionPreflightResult {
  if (
    !isApplicationDetailFullStandard({
      sourceType: session.sourceType,
      setupSnapshot: session.setupSnapshot,
    })
  ) {
    return { handled: false, signatureRequired: null };
  }

  const applicationId =
    session.sourceApplicationId ?? session.convertedApplicationId;
  const signatureRequired = session.setupSnapshot?.signatureRequired;

  if (!applicationId || typeof signatureRequired !== "boolean") {
    return {
      handled: true,
      state: { formError: dependencies.unavailableMessage },
    };
  }

  if (session.status === "submitted") {
    if (signatureRequired) {
      return {
        handled: true,
        state: { formError: dependencies.unavailableMessage },
      };
    }

    dependencies.redirectToSubmitted(slug);
  }

  return { handled: false, signatureRequired };
}

export function handleFullStandardSubmittedSiblingPreflight(
  {
    slug,
    signatureRequired,
    hasSubmittedSibling,
  }: {
    slug: string;
    signatureRequired: boolean | null;
    hasSubmittedSibling: boolean;
  },
  dependencies: FullStandardPublicSubmissionReplayDependencies,
): FullStandardPublicSubmissionPreflightResult {
  if (!hasSubmittedSibling) {
    return { handled: false, signatureRequired };
  }

  if (signatureRequired === true) {
    return {
      handled: true,
      state: { formError: dependencies.unavailableMessage },
    };
  }

  dependencies.redirectToSubmitted(slug);
}
