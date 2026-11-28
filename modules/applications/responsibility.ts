import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";

export type ApplicationResponsibilityDb = Pick<ReturnType<typeof getDb>, "execute">;

export type ResponsibilityActor = {
  organizationId: string;
  userId: string;
};

export type ResponsibilityMutationResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: "not_authorized_or_invalid" };

export type EligibleApplicationAssignee = {
  userId: string;
  name: string | null;
  email: string;
};

export type ApplicationResponsibilityCapabilities = {
  canReassignAssignee: boolean;
  canUpdateWaitingOn: boolean;
};

export function getApplicationResponsibilityCapabilities({
  actor,
  application
}: {
  actor: { userId: string; role: "admin" | "standard" };
  application: { ownerUserId: string | null; assigneeUserId: string | null };
}): ApplicationResponsibilityCapabilities {
  const isAdministrator = actor.role === "admin";

  return {
    canReassignAssignee: isAdministrator,
    canUpdateWaitingOn:
      isAdministrator ||
      application.ownerUserId === actor.userId ||
      application.assigneeUserId === actor.userId
  };
}

/**
 * Returns the narrow Assignee directory only to an active Admin in the actor's
 * organization. This is a display-data boundary; the guarded writer remains
 * authoritative for every reassignment.
 */
export async function listEligibleApplicationAssignees(
  db: ApplicationResponsibilityDb,
  actor: ResponsibilityActor
): Promise<EligibleApplicationAssignee[]> {
  const rows = await db.execute<EligibleApplicationAssignee>(sql`
    select
      member_user.id as "userId",
      member_user.name as "name",
      member_user.email as "email"
    from organization_memberships as target_membership
    join users as member_user
      on member_user.id = target_membership.user_id
    where target_membership.organization_id = ${actor.organizationId}
      and target_membership.status = 'active'
      and exists (
        select 1
        from organization_memberships as actor_membership
        where actor_membership.organization_id = ${actor.organizationId}
          and actor_membership.user_id = ${actor.userId}
          and actor_membership.status = 'active'
          and actor_membership.role = 'admin'
      )
    order by
      coalesce(nullif(lower(trim(member_user.name)), ''), lower(member_user.email)),
      lower(member_user.email),
      member_user.id
  `);

  return rows.rows;
}

/** Every new Application starts with canonical responsibility at its internal creator. */
export function getApplicationResponsibilityDefaults(createdByUserId: string) {
  return {
    ownerUserId: createdByUserId,
    assigneeUserId: createdByUserId,
    waitingOn: "payline" as const
  };
}

/**
 * Reassigns an Application only when the actor is an active Admin and the
 * target is an active member of the same organization. The guarded CTE locks
 * the membership and Application rows, so the update and its history record
 * are one Neon HTTP-compatible statement. An effective no-op is authorized
 * but deliberately does not create a misleading history event.
 */
export async function reassignApplicationAssignee(
  db: ApplicationResponsibilityDb,
  {
    actor,
    applicationId,
    assigneeUserId
  }: {
    actor: ResponsibilityActor;
    applicationId: string;
    assigneeUserId: string | null;
  }
): Promise<ResponsibilityMutationResult> {
  const now = new Date();
  const rows = await db.execute<{
    authorized: boolean;
    changed: boolean;
  }>(sql`
    with actor_membership as materialized (
      select membership.role
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
      for update
    ),
    target_membership as materialized (
      select membership.user_id
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${assigneeUserId}
        and membership.status = 'active'
      for update
    ),
    eligible_application as materialized (
      select application.id, application.assignee_user_id as previous_assignee_user_id
      from applications as application
      cross join actor_membership as actor_membership
      cross join target_membership as target_membership
      where application.id = ${applicationId}
        and application.organization_id = ${actor.organizationId}
        and application.archived_at is null
        and actor_membership.role = 'admin'
      for update of application
    ),
    changed_application as (
      update applications as application
      set assignee_user_id = ${assigneeUserId}, updated_at = ${now}
      from eligible_application
      where application.id = eligible_application.id
        and application.assignee_user_id is distinct from ${assigneeUserId}
      returning
        application.id,
        application.organization_id,
        eligible_application.previous_assignee_user_id,
        application.assignee_user_id as next_assignee_user_id
    ),
    inserted_history as (
      insert into application_responsibility_history (
        organization_id,
        application_id,
        responsibility_type,
        actor_user_id,
        previous_user_id,
        next_user_id,
        occurred_at
      )
      select
        changed_application.organization_id,
        changed_application.id,
        'assignee'::application_responsibility_type,
        ${actor.userId},
        changed_application.previous_assignee_user_id,
        changed_application.next_assignee_user_id,
        ${now}
      from changed_application
      returning id
    )
    select
      exists (select 1 from eligible_application) as "authorized",
      exists (select 1 from changed_application) as "changed"
  `);
  const [row] = rows.rows;

  if (!row?.authorized) {
    return { ok: false, error: "not_authorized_or_invalid" };
  }

  return { ok: true, changed: row.changed };
}

/**
 * Waiting On is deliberately manual. This statement enforces the current
 * Admin/Owner/Assignee rule against the locked Application row and records an
 * effective change in the same database operation. No-op writes are accepted
 * without an update or history row.
 */
export async function updateApplicationWaitingOn(
  db: ApplicationResponsibilityDb,
  {
    actor,
    applicationId,
    waitingOn
  }: {
    actor: ResponsibilityActor;
    applicationId: string;
    waitingOn: "payline" | "merchant" | null;
  }
): Promise<ResponsibilityMutationResult> {
  const now = new Date();
  const rows = await db.execute<{
    authorized: boolean;
    changed: boolean;
  }>(sql`
    with actor_membership as materialized (
      select membership.role
      from organization_memberships as membership
      where membership.organization_id = ${actor.organizationId}
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
      for update
    ),
    eligible_application as materialized (
      select
        application.id,
        application.waiting_on as previous_waiting_on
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
    changed_application as (
      update applications as application
      set waiting_on = ${waitingOn}::application_waiting_on, updated_at = ${now}
      from eligible_application
      where application.id = eligible_application.id
        and application.waiting_on is distinct from ${waitingOn}::application_waiting_on
      returning
        application.id,
        application.organization_id,
        eligible_application.previous_waiting_on,
        application.waiting_on as next_waiting_on
    ),
    inserted_history as (
      insert into application_responsibility_history (
        organization_id,
        application_id,
        responsibility_type,
        actor_user_id,
        previous_waiting_on,
        next_waiting_on,
        occurred_at
      )
      select
        changed_application.organization_id,
        changed_application.id,
        'waiting_on'::application_responsibility_type,
        ${actor.userId},
        changed_application.previous_waiting_on,
        changed_application.next_waiting_on,
        ${now}
      from changed_application
      returning id
    )
    select
      exists (select 1 from eligible_application) as "authorized",
      exists (select 1 from changed_application) as "changed"
  `);
  const [row] = rows.rows;

  if (!row?.authorized) {
    return { ok: false, error: "not_authorized_or_invalid" };
  }

  return { ok: true, changed: row.changed };
}
