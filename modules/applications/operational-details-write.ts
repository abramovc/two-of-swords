import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import type { ApplicationOperationalDetails } from "@/modules/applications/operational-details";

export type ApplicationOperationalDetailsDb = Pick<
  ReturnType<typeof getDb>,
  "execute"
>;

export type ApplicationOperationalDetailsActor = {
  organizationId: string;
  userId: string;
};

export type ApplicationOperationalDetailsMutationResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: "not_authorized_or_invalid" };

/**
 * Stores one optional operational-details row under the locked Application.
 * The same statement enforces active membership, organization scope,
 * Admin/Owner/Assignee authorization, archived denial, no-op detection, and
 * insert/update/delete semantics.
 */
export async function writeApplicationOperationalDetails(
  db: ApplicationOperationalDetailsDb,
  {
    actor,
    applicationId,
    details
  }: {
    actor: ApplicationOperationalDetailsActor;
    applicationId: string;
    details: ApplicationOperationalDetails;
  }
): Promise<ApplicationOperationalDetailsMutationResult> {
  const now = new Date();
  const hasDetails = Object.values(details).some((value) => value !== null);
  const rows = await db.execute<{ authorized: boolean; changed: boolean }>(sql`
    with actor_membership as materialized (
      select membership.role
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
      for update
    ),
    eligible_application as materialized (
      select application.id, application.organization_id
      from applications as application
      cross join actor_membership as actor_membership
      where application.id = ${applicationId}
        and application.organization_id = ${actor.organizationId}
        and application.archived_at is null
        and (
          actor_membership.role = 'admin'
          or application.owner_user_id = ${actor.userId}
          or application.assignee_user_id = ${actor.userId}
        )
      for update of application
    ),
    deleted_details as (
      delete from application_operational_details as details
      using eligible_application
      where ${hasDetails} is false
        and details.application_id = eligible_application.id
        and details.organization_id = eligible_application.organization_id
      returning details.id
    ),
    upserted_details as (
      insert into application_operational_details (
        organization_id,
        application_id,
        middesk_url,
        hubspot_url,
        processor,
        gateway,
        created_at,
        updated_at
      )
      select
        eligible_application.organization_id,
        eligible_application.id,
        ${details.middeskUrl},
        ${details.hubspotUrl},
        ${details.processor},
        ${details.gateway},
        ${now},
        ${now}
      from eligible_application
      where ${hasDetails} is true
      on conflict (application_id) do update
      set
        organization_id = excluded.organization_id,
        middesk_url = excluded.middesk_url,
        hubspot_url = excluded.hubspot_url,
        processor = excluded.processor,
        gateway = excluded.gateway,
        updated_at = excluded.updated_at
      where row(
        application_operational_details.middesk_url,
        application_operational_details.hubspot_url,
        application_operational_details.processor,
        application_operational_details.gateway
      ) is distinct from row(
        excluded.middesk_url,
        excluded.hubspot_url,
        excluded.processor,
        excluded.gateway
      )
      returning id
    ),
    changed_details as (
      select id from deleted_details
      union all
      select id from upserted_details
    )
    select
      exists (select 1 from eligible_application) as "authorized",
      exists (select 1 from changed_details) as "changed"
  `);
  const [row] = rows.rows;

  if (!row?.authorized) {
    return { ok: false, error: "not_authorized_or_invalid" };
  }

  return { ok: true, changed: row.changed };
}
