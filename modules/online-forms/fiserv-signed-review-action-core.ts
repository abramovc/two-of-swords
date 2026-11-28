import type {
  FiservSigningInputSnapshotReference,
  FreezeFiservSigningInputResult,
  SignedReviewProvenance,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";

export type ContinueFiservSignedReviewResult =
  | { ok: true }
  | {
      ok: false;
      code: "UNAVAILABLE" | "STALE_PRESENTATION" | "RETRY";
      message: string;
    };

type Dependencies = {
  resolveTarget: (
    routeToken: string,
  ) => Promise<FullStandardPublicApplicationEligibilityTarget | null>;
  getCurrentPresentationState: (
    target: FullStandardPublicApplicationEligibilityTarget,
  ) => Promise<{
    presentationFingerprint: string;
    applicationRevision: number;
  } | null>;
  hasRequiredDocuments: (
    target: FullStandardPublicApplicationEligibilityTarget,
  ) => Promise<boolean>;
  freeze: (
    target: FullStandardPublicApplicationEligibilityTarget,
    signedReviewProvenance: SignedReviewProvenance,
    expectedApplicationRevision: number,
  ) => Promise<FreezeFiservSigningInputResult>;
  getStrictCurrent: (
    target: FullStandardPublicApplicationEligibilityTarget,
  ) => Promise<FiservSigningInputSnapshotReference | null>;
};

export async function continueFiservSignedReviewToSignCore({
  routeToken,
  presentedFingerprint,
  signedReviewProvenance,
  dependencies,
}: {
  routeToken: string;
  presentedFingerprint: string;
  signedReviewProvenance: SignedReviewProvenance;
  dependencies: Dependencies;
}): Promise<ContinueFiservSignedReviewResult> {
  const target = await dependencies.resolveTarget(routeToken);

  if (!target) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "The reviewed application is no longer ready to sign.",
    };
  }

  const currentPresentation =
    await dependencies.getCurrentPresentationState(target);

  if (!currentPresentation) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "The reviewed application is no longer ready to sign.",
    };
  }

  if (
    presentedFingerprint !== currentPresentation.presentationFingerprint
  ) {
    return {
      ok: false,
      code: "STALE_PRESENTATION",
      message: "Pricing and terms changed. Refresh and review them again.",
    };
  }

  if (!(await dependencies.hasRequiredDocuments(target))) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "Required documents are no longer complete.",
    };
  }

  const frozen = await dependencies.freeze(
    target,
    signedReviewProvenance,
    currentPresentation.applicationRevision,
  );

  if (!frozen.ok) {
    return {
      ok: false,
      code: frozen.code === "INCOMPLETE" ? "UNAVAILABLE" : "RETRY",
      message:
        frozen.code === "INCOMPLETE"
          ? "The reviewed application is no longer ready to sign."
          : "The signing packet could not be confirmed yet. Please try again.",
    };
  }

  if (!(await dependencies.hasRequiredDocuments(target))) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "Required documents changed while the signing packet was prepared.",
    };
  }

  const current = await dependencies.getStrictCurrent(target);

  if (
    !current ||
    current.id !== frozen.snapshot.id ||
    current.revision !== frozen.snapshot.revision
  ) {
    return {
      ok: false,
      code: "RETRY",
      message: "The signing packet could not be confirmed yet. Please try again.",
    };
  }

  return { ok: true };
}
