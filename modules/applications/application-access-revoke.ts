import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "@/db/schema";
import {
  getApplicationVisibilityWhere,
  type AppContext,
} from "@/lib/visibility";

/** Revoke unfinished Application completion access; never remove its history. */
export async function revokeApplicationCompletionAccessForContext(
  appContext: AppContext,
  applicationId: string,
) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction(async (db) => {
      const [application] = await db
        .select()
        .from(schema.applications)
        .where(
          and(
            eq(schema.applications.id, applicationId),
            getApplicationVisibilityWhere(appContext),
          ),
        )
        .for("update");
      if (
        !application ||
        application.draftData.fiservApplicationFieldContractVersion !== 3 ||
        !["draft", "in_progress"].includes(application.status)
      )
        return false;
      const links = await db
        .select()
        .from(schema.individualPacketCompletionLinks)
        .where(
          and(
            eq(
              schema.individualPacketCompletionLinks.applicationId,
              applicationId,
            ),
            eq(
              schema.individualPacketCompletionLinks.organizationId,
              application.organizationId,
            ),
          ),
        )
        .for("update");
      if (!links.length) return false;
      const ids = links.map((link) => link.id),
        now = new Date();
      await db
        .update(schema.individualPacketCompletionLinks)
        .set({ status: "revoked", revokedAt: now, updatedAt: now })
        .where(inArray(schema.individualPacketCompletionLinks.id, ids));
      await db
        .update(schema.publicSubmissionSessions)
        .set({ revokedAt: now, updatedAt: now })
        .where(
          and(
            eq(
              schema.publicSubmissionSessions.organizationId,
              application.organizationId,
            ),
            inArray(
              schema.publicSubmissionSessions.individualPacketCompletionLinkId,
              ids,
            ),
          ),
        );
      await db
        .update(schema.publicSubmissionContinuationLinks)
        .set({ status: "revoked", revokedAt: now, updatedAt: now })
        .where(
          and(
            eq(
              schema.publicSubmissionContinuationLinks.organizationId,
              application.organizationId,
            ),
            eq(
              schema.publicSubmissionContinuationLinks.applicationId,
              applicationId,
            ),
          ),
        );
      return true;
    });
  } finally {
    await pool.end();
  }
}
