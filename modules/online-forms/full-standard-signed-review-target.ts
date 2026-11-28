import "server-only";
import { getFullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";
import { getPacketCompletionContextKey } from "@/modules/online-forms/public-paths";
import { getActivePublicSubmissionSessionForSlug } from "@/modules/online-forms/queries";

/**
 * Derives the internal freeze target from the route token and HTTP-only public
 * session cookie. UUIDs supplied by a browser are never accepted here. Freeze
 * itself rechecks the complete signed-Review lifecycle under the shared locks.
 */
export async function resolveTrustedFullStandardSignedReviewTarget(routeToken: string) {
  const session = await getActivePublicSubmissionSessionForSlug(
    getPacketCompletionContextKey(routeToken),
  );

  return session ? getFullStandardPublicApplicationEligibilityTarget(session) : null;
}
