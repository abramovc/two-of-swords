import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getActiveApplicationVisibilityWhere, type AppContext } from "@/lib/visibility";

// Additional requests are operational evidence, not submitted Application input.
// Share the Application-first lock with public upload/completion, then inspect
// fresh authority. Archive and active membership removal commit together.
export async function writeAdditionalDocumentRequest({
  appContext, applicationId, scopeType, scopeId, rowId, change,
}: {
  appContext: AppContext;
  applicationId: string;
  scopeType: "application" | "public_submission_session";
  scopeId: string;
  rowId: string;
  change: { label: string; requirementLevel: "requested" | "required" } | { archive: true };
}) {
  const db = getDb();
  const organizationId = appContext.organization.id;
  const actorUserId = appContext.user.id;
  const archive = "archive" in change;
  const assignment = archive
    ? sql`status = 'removed'`
    : sql`label = ${change.label}, requirement_level = ${change.requirementLevel}`;
  const results = await db.batch([
    db.execute(sql`select id from applications where id = ${applicationId}
      and organization_id = ${organizationId} for update`),
    db.execute<{ id: string }>(sql`
      with changed as (
        update document_request_rows d set ${assignment}, updated_at = clock_timestamp()
        where d.id = ${rowId} and d.organization_id = ${organizationId}
          and d.source = 'agent_added' and d.status = 'active'
          and d.scope_type = ${scopeType} and d.scope_id = ${scopeId}
          and d.online_application_form_id is null
          and exists (select 1 from applications
            where applications.id = ${applicationId} and applications.organization_id = d.organization_id
              and ${getActiveApplicationVisibilityWhere(appContext)}
              and (applications.draft_data -> 'documentRequestOwnershipVersion' is null
                or (applications.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
                  and d.scope_type = 'application'))
              and ((d.scope_type = 'application' and d.scope_id = applications.id
                    and d.application_id = applications.id and d.public_submission_session_id is null)
                or (d.scope_type = 'public_submission_session'
                  and d.public_submission_session_id = d.scope_id
                  and exists (select 1 from public_submission_sessions s
                    left join individual_packet_completion_links l
                      on l.id = s.individual_packet_completion_link_id and l.organization_id = s.organization_id
                    where s.id = d.scope_id and s.organization_id = applications.organization_id
                      and (s.converted_application_id = applications.id or l.application_id = applications.id)))))
        returning d.id
      ), removed_memberships as (
        update document_request_round_items i
          set status = 'removed', removed_by_user_id = ${actorUserId},
            removed_at = clock_timestamp(), updated_at = clock_timestamp()
        from document_request_rounds r
        where ${archive} and i.document_request_row_id in (select id from changed)
          and i.organization_id = ${organizationId} and i.status = 'active'
          and r.id = i.document_request_round_id and r.organization_id = i.organization_id
          and r.application_id = ${applicationId} and r.status = 'active'
        returning i.id
      ) select id from changed
    `),
  ]);
  return results[1].rows[0] ?? null;
}
