import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { applicationStartReference } from "./application-start-operation";
import type { ApplicationStartIntent } from "./new-application-entry";

/** Read-only acknowledgement of this actor's original operation, never an
 * Application selector supplied by browser storage. Previously issued access
 * counts as completed issuance even if later revoked; recovery cannot renew it.
 */
export async function getApplicationEntryRecoveryForContext(
  input: Pick<ApplicationStartIntent, "operationId" | "signature">,
  context: { organizationId: string; userId: string },
  database: Pick<ReturnType<typeof getDb>, "execute"> = getDb(),
): Promise<{ applicationId: string; complete: boolean } | null> {
  if (typeof input.signature !== "boolean") return null;
  const reference = applicationStartReference(input.operationId, `internal:${context.userId}`);
  const result = await database.execute<{ applicationId: string; complete: boolean }>(sql`
    select app.id as "applicationId",
      ((not ${input.signature} or (setup.signature_required is true and setup.signature_added_at is not null
        and setup.signature_added_by_user_id is not null))
       and exists (select 1 from individual_packet_completion_links link
         where link.application_id = app.id and link.organization_id = app.organization_id
           and link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
           and link.setup_snapshot ->> 'sourceType' = 'individual_packet'
           and link.setup_snapshot ->> 'packetPackage' = 'fiserv'
           and link.setup_snapshot ->> 'processorTarget' = 'fiserv'
           and link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
           and link.setup_snapshot -> 'signatureRequired' in ('true'::jsonb, 'false'::jsonb)
           and (select count(*) from individual_packet_completion_links existing where existing.application_id = app.id) = 1
           and link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
           and link.public_path ~ '^/forms/packet/[^/[:space:]]+$')
      ) as complete
    from applications app join application_packet_setups setup
      on setup.application_id = app.id and setup.organization_id = app.organization_id
    where app.organization_id = ${context.organizationId} and app.created_by_user_id = ${context.userId}
      and app.external_reference = ${reference}
      and app.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
      and setup.packet_package = 'fiserv'
      and exists (select 1 from organization_memberships member
        where member.organization_id = app.organization_id and member.user_id = ${context.userId}
          and member.status = 'active' and (member.role = 'admin' or app.owner_user_id = member.user_id or app.assignee_user_id = member.user_id))
  `);
  return result.rows[0] ?? null;
}
