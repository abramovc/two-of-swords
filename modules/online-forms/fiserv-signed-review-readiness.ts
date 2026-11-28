import "server-only";

import { hasVerifiedFiservSignedReviewResources } from "./fiserv-signed-review-resources";

import { getDb } from "@/db/client";
import type { FullStandardPublicApplicationEligibilityTarget } from "./full-standard-public-application-eligibility";
import { hasRequiredFiservPacketDocuments } from "./fiserv-packet-documents";

export type FiservSignedReviewReadinessDb = Pick<
  ReturnType<typeof getDb>,
  "select"
>;

export async function hasRequiredFiservSignedReviewDocuments({
  target,
  db = getDb(),
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  db?: FiservSignedReviewReadinessDb;
}) {
  if (!(await hasVerifiedFiservSignedReviewResources())) return false;
  return hasRequiredFiservPacketDocuments(target, db);
}
