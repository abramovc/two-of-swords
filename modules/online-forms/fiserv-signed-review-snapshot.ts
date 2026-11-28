import "server-only";

import {
  getActiveFiservSigningInputSnapshot,
  resolveActiveFiservSigningInputExecutionSnapshot,
  resolveActiveFiservSigningInputPdfValues,
  type FiservSigningInputSnapshotReference,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";

import { hasRequiredFiservSignedReviewDocuments } from "./fiserv-signed-review-readiness";
import { getFiservSignedReviewProvenance } from "./fiserv-signed-review-resources";

export async function getCurrentFiservSignedReviewRoutingSnapshot(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  return getActiveFiservSigningInputSnapshot({
    ...target,
    signedReviewProvenance: getFiservSignedReviewProvenance(),
  });
}

export async function getStrictCurrentFiservSignedReviewSnapshot(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  if (!(await hasRequiredFiservSignedReviewDocuments({ target }))) {
    return null;
  }

  const snapshot = await getCurrentFiservSignedReviewRoutingSnapshot(target);

  return snapshot && (await hasRequiredFiservSignedReviewDocuments({ target }))
    ? snapshot
    : null;
}

export async function resolveStrictCurrentFiservSignedExecutionSnapshot(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  if (!(await hasRequiredFiservSignedReviewDocuments({ target }))) {
    return null;
  }

  const snapshot = await resolveActiveFiservSigningInputExecutionSnapshot({
    ...target,
    signedReviewProvenance: getFiservSignedReviewProvenance(),
  });

  return snapshot && (await hasRequiredFiservSignedReviewDocuments({ target }))
    ? snapshot
    : null;
}

export async function resolveStrictCurrentFiservSignedReviewSnapshot({
  target,
  snapshot,
  checksumSha256,
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  snapshot: FiservSigningInputSnapshotReference;
  checksumSha256: string;
}) {
  if (!(await hasRequiredFiservSignedReviewDocuments({ target }))) {
    return null;
  }

  const resolved = await resolveActiveFiservSigningInputPdfValues({
    ...target,
    snapshotId: snapshot.id,
    revision: snapshot.revision,
    checksumSha256,
    signedReviewProvenance: getFiservSignedReviewProvenance(),
  });

  return resolved && (await hasRequiredFiservSignedReviewDocuments({ target }))
    ? resolved
    : null;
}
