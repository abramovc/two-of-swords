import "server-only";
import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { Pool } from "@neondatabase/serverless";
import {
  and,
  eq,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "@/db/schema";
import { FullStandardPublicApplicationUnavailableError } from "./full-standard-public-application-eligibility";
import { isUnfinishedPacketSession } from "./individual-packet-lineage";
import type { DocumentRequestDatabase } from "./document-request-rows";
import { isCanonicalPacketCompletion } from "./canonical-completion";

const {
  applications,
  individualPacketCompletionLinks,
  publicSubmissionSessions,
} = schema;

/** Only the creator gets a new cookie. Resuming never rotates A's token. */
async function withLockedIndividualPacket<T>(
  link: {
    id: string;
    applicationId: string | null;
    organizationId: string;
    tokenHash?: string;
  },
  run: (
    database: DocumentRequestDatabase & { execute: (query: SQL) => Promise<unknown> },
    session: typeof publicSubmissionSessions.$inferSelect | null,
  ) => Promise<T>,
) {
  if (!link.applicationId) throw new FullStandardPublicApplicationUnavailableError();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction(async (database) => {
      const [application] = await database
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.id, link.applicationId!),
            eq(applications.organizationId, link.organizationId),
          ),
        )
        .for("update");
      const [currentLink] = await database
        .select()
        .from(individualPacketCompletionLinks)
        .where(
          and(
            eq(individualPacketCompletionLinks.id, link.id),
            eq(individualPacketCompletionLinks.applicationId, link.applicationId!),
            eq(individualPacketCompletionLinks.organizationId, link.organizationId),
          ),
        )
        .for("update");
      const now = new Date();
      if (
        !application ||
        application.archivedAt ||
        application.status === "submitted" ||
        !currentLink ||
        !isCanonicalPacketCompletion({
          applicationDraftData: application.draftData,
          setupSnapshot: currentLink.setupSnapshot,
        }) ||
        (link.tokenHash && currentLink.tokenHash !== link.tokenHash) ||
        currentLink.status !== "active" ||
        currentLink.revokedAt ||
        (currentLink.tokenExpiresAt && currentLink.tokenExpiresAt <= now)
      ) {
        throw new FullStandardPublicApplicationUnavailableError();
      }
      // A separate statement after the Application lock sees a preceding
      // starter's commit even when this transaction originally had to wait.
      const sessions = await database
        .select({ session: publicSubmissionSessions })
        .from(publicSubmissionSessions)
        .leftJoin(
          individualPacketCompletionLinks,
          eq(
            individualPacketCompletionLinks.id,
            publicSubmissionSessions.individualPacketCompletionLinkId,
          ),
        )
        .where(
          or(
            eq(individualPacketCompletionLinks.applicationId, application.id),
            eq(publicSubmissionSessions.convertedApplicationId, application.id),
          ),
        );
      if (sessions.length) {
        const session = sessions[0].session;
        if (
          sessions.length !== 1 ||
          session.organizationId !== link.organizationId ||
          session.sourceType !== "individual_packet" ||
          session.onlineApplicationFormId ||
          session.individualPacketCompletionLinkId !== link.id ||
          !isUnfinishedPacketSession({ ...session,
            status: session.status === "initialized" && session.initializedByCallerId ? "opened" : session.status,
          }, now)
        ) {
          throw new FullStandardPublicApplicationUnavailableError();
        }
        return run(database, session);
      }
      return run(database, null);
    });
  } finally {
    await pool.end();
  }
}

export async function startIndividualPacketSession({
  link,
  initialize,
  initialContact,
  countryObservation,
}: {
  link: {
    id: string;
    applicationId: string | null;
    organizationId: string;
    tokenHash: string;
  };
  initialize: (database: DocumentRequestDatabase) => Promise<{ id: string }>;
  initialContact?: { email: string; sessionTokenHash: string; tokenExpiresAt: Date };
  countryObservation?: PublicFormCountry;
}) {
  return withLockedIndividualPacket(link, async (database, session) => {
    const recordStart = (id: string, at: Date) => database.execute(insertCountryObservation(
      { organizationId: link.organizationId, applicationId: link.applicationId!, publicSubmissionSessionId: id },
      countryObservation, "start", sql`(select 1) started`, sql`${at}::timestamptz`, sql`'start:' || ${id}`,
    ));
    if (session?.status === "initialized") {
      if (!initialContact || !session.initializedByCallerId) throw new FullStandardPublicApplicationUnavailableError();
      const now = new Date();
      await database.update(publicSubmissionSessions).set({
        email: initialContact.email, sessionTokenHash: initialContact.sessionTokenHash,
        tokenExpiresAt: initialContact.tokenExpiresAt, status: "in_progress", lastSeenAt: now, updatedAt: now,
      }).where(eq(publicSubmissionSessions.id, session.id));
      await database.update(applications).set({ status: "in_progress", statusChangedAt: now, updatedAt: now })
        .where(and(eq(applications.id, link.applicationId!), eq(applications.status, "draft")));
      await recordStart(session.id, now);
      return { id: session.id, created: true };
    }
    if (session) return { id: session.id, created: false };
    const created = await initialize(database);
    await recordStart(created.id, new Date());
    return { id: created.id, created: true };
  });
}
