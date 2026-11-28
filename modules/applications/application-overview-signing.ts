import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getAcceptedFiservExecutionCeremoniesSql } from "./fiserv-accepted-execution-authority";

/** Safe presentation facts only. Caller must first resolve Application visibility. */
export async function getApplicationOverviewSigningEvidence(scope: {
  applicationId: string;
  organizationId: string;
}) {
  const result = await getDb().execute<{
    acceptedAt: Date | string | null;
    awaiting: boolean;
  }>(sql`
    select (
      select ceremony.completed_at from application_signing_ceremonies ceremony
      where ceremony.id in (${getAcceptedFiservExecutionCeremoniesSql(scope)})
      order by ceremony.completed_at desc limit 1
    ) as "acceptedAt",
    exists (
      select 1 from application_signing_input_snapshots snapshot
      join applications application on application.id = snapshot.application_id
        and application.organization_id = snapshot.organization_id
      join individual_packet_completion_links link
        on link.id::text = snapshot.provenance ->> 'completionLinkId'
        and link.application_id = application.id and link.organization_id = application.organization_id
      join public_submission_sessions session
        on session.id::text = snapshot.provenance ->> 'publicSubmissionSessionId'
        and session.individual_packet_completion_link_id = link.id
        and session.organization_id = application.organization_id
      where application.id = ${scope.applicationId} and application.organization_id = ${scope.organizationId}
        and application.archived_at is null
        and snapshot.status = 'active' and snapshot.revision = application.signing_input_revision
        and snapshot.activated_at is not null and snapshot.invalidated_at is null
        and link.status = 'active' and link.revoked_at is null
        and (link.token_expires_at is null or link.token_expires_at > clock_timestamp())
        and session.revoked_at is null
        and (session.token_expires_at is null or session.token_expires_at > clock_timestamp())
    ) as awaiting
  `);
  return result.rows[0] ?? { acceptedAt: null, awaiting: false };
}
