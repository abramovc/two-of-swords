import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { organizationMemberships } from "@/db/schema";

type PublicSubmissionCreatorDb = Pick<ReturnType<typeof getDb>, "select">;

/**
 * A reusable public form retains its internal creator as Application provenance.
 * A merchant and the legacy packet agent are never substitutes when that source
 * creator no longer has an active membership in the form organization.
 */
export async function resolveActivePublicSubmissionSourceCreatorId(
  db: PublicSubmissionCreatorDb,
  {
    organizationId,
    sourceCreatedByUserId
  }: {
    organizationId: string;
    sourceCreatedByUserId: string | null;
  }
) {
  if (!sourceCreatedByUserId) {
    return null;
  }

  const [membership] = await db
    .select({ userId: organizationMemberships.userId })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.userId, sourceCreatedByUserId),
        eq(organizationMemberships.status, "active")
      )
    )
    .limit(1);

  return membership ? sourceCreatedByUserId : null;
}
