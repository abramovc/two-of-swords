import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import type { ApplicationStatus } from "@/modules/applications/status";

export type ApplicationStatusWriteDb = Pick<
  ReturnType<typeof getDb>,
  "batch" | "execute"
>;

export type UpdateApplicationStatusForContextResult =
  | {
      ok: true;
      application: {
        id: string;
        status: ApplicationStatus;
        statusChangedAt: Date;
        updatedAt: Date;
        previousStatus: ApplicationStatus;
        changed: boolean;
      };
    }
  | {
      ok: false;
      code:
        | "not_found"
        | "signed_submission_boundary"
        | "signed_pre_submission_boundary";
    };

type ApplicationStatusWriteRow = {
  id: string;
  status: ApplicationStatus;
  statusChangedAt: Date | string;
  updatedAt: Date | string;
  previousStatus: ApplicationStatus;
  changed: boolean;
  denialCode:
    "signed_submission_boundary" | "signed_pre_submission_boundary" | null;
};

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

/**
 * The production manual-status mutation boundary. The first batch statement
 * locks the Application; the second receives a fresh read-committed snapshot
 * after that lock and therefore observes any accepted ceremony/session commit
 * that won the race before deciding and updating.
 */
export async function updateApplicationStatusForContext(
  db: ApplicationStatusWriteDb,
  {
    applicationId,
    organizationId,
    actorUserId,
    actorIsAdmin,
    status,
    now = new Date(),
  }: {
    applicationId: string;
    organizationId: string;
    actorUserId: string;
    actorIsAdmin: boolean;
    status: ApplicationStatus;
    now?: Date;
  },
): Promise<UpdateApplicationStatusForContextResult> {
  const lockQuery = db.execute(sql`
    select application.id
    from applications as application
    where application.id = ${applicationId}
      and application.organization_id = ${organizationId}
      and application.archived_at is null
      and (
        ${actorIsAdmin}
        or application.owner_user_id = ${actorUserId}
        or application.assignee_user_id = ${actorUserId}
      )
    for update of application
  `);
  const mutationQuery = db.execute<ApplicationStatusWriteRow>(sql`
    with locked_application as materialized (
      select
        application.id,
        application.organization_id,
        application.status,
        application.status_changed_at,
        application.updated_at,
        application.processor_target,
        application.draft_data
      from applications as application
      where application.id = ${applicationId}
        and application.organization_id = ${organizationId}
        and application.archived_at is null
        and (
          ${actorIsAdmin}
          or application.owner_user_id = ${actorUserId}
          or application.assignee_user_id = ${actorUserId}
        )
    ), classified as materialized (
      select
        application.*,
        (
          application.processor_target = 'fiserv'
          and exists (
            select 1
            from application_packet_setups as setup
            where setup.application_id = application.id
              and setup.organization_id = application.organization_id
              and setup.packet_package = 'fiserv'
              and setup.signature_required is true
          )
          and (
            application.draft_data ? 'fiservApplicationFieldContractVersion'
            or exists (
              select 1
              from individual_packet_completion_links as completion_link
              inner join public_submission_sessions as public_session
                on public_session.individual_packet_completion_link_id = completion_link.id
               and public_session.organization_id = completion_link.organization_id
              where completion_link.application_id = application.id
                and completion_link.organization_id = application.organization_id
                and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
                and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
                and completion_link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb
                and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
                and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
                and public_session.source_type = 'individual_packet'
            )
          )
        ) as signed_applications_detail_cohort,
        exists (
          select 1
          from application_signing_ceremonies as ceremony
          inner join public_submission_sessions as public_session
            on public_session.id = ceremony.public_submission_session_id
           and public_session.organization_id = ceremony.organization_id
           and public_session.individual_packet_completion_link_id =
               ceremony.individual_packet_completion_link_id
          inner join individual_packet_completion_links as completion_link
            on completion_link.id = ceremony.individual_packet_completion_link_id
           and completion_link.application_id = ceremony.application_id
           and completion_link.organization_id = ceremony.organization_id
          inner join application_packet_setups as setup
            on setup.application_id = ceremony.application_id
           and setup.organization_id = ceremony.organization_id
           and setup.primary_signer_recipient_id = ceremony.application_recipient_id
          where ceremony.application_id = application.id
            and ceremony.organization_id = application.organization_id
            and ceremony.is_synthetic_fixture is false
            and ceremony.status in (
              'signed_pending_finalization',
              'finalization_failed',
              'finalized'
            )
            and ceremony.signing_input_snapshot_id is not null
            and ceremony.signing_input_snapshot_revision is not null
            and ceremony.evidence_snapshot ->> 'source' = 'production'
            and ceremony.evidence_snapshot -> 'fullStandard' ->> 'contractVersion' =
                'fiserv_full_standard_accepted_execution_v1'
            and public_session.source_type = 'individual_packet'
            and public_session.status = 'submitted'
            and public_session.submitted_at is not null
            and public_session.converted_application_id = application.id
            and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
            and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
            and completion_link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb
            and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
            and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
            and setup.packet_package = 'fiserv'
            and setup.signature_required is true
        ) as accepted_signed_execution
      from locked_application as application
    ), decision as materialized (
      select
        classified.*,
        case
          when classified.status = ${status}::application_status then null
          when classified.signed_applications_detail_cohort
            and ${status}::application_status = 'submitted'
            then 'signed_submission_boundary'
          when classified.signed_applications_detail_cohort
            and classified.accepted_signed_execution
            and ${status}::application_status in ('draft', 'in_progress')
            then 'signed_pre_submission_boundary'
          else null
        end as denial_code
      from classified
    ), updated_application as (
      update applications as application
         set status = ${status}::application_status,
             status_changed_at = ${now},
             updated_at = ${now}
        from decision
       where application.id = decision.id
         and application.organization_id = decision.organization_id
         and decision.denial_code is null
         and decision.status <> ${status}::application_status
      returning
        application.id,
        application.status,
        application.status_changed_at,
        application.updated_at
    )
    select
      decision.id,
      coalesce(updated_application.status, decision.status)::text as status,
      coalesce(
        updated_application.status_changed_at,
        decision.status_changed_at
      ) as "statusChangedAt",
      coalesce(updated_application.updated_at, decision.updated_at) as "updatedAt",
      decision.status::text as "previousStatus",
      updated_application.id is not null as changed,
      decision.denial_code as "denialCode"
    from decision
    left join updated_application on updated_application.id = decision.id
  `);
  const [, result] = await db.batch([lockQuery, mutationQuery]);
  const [row] = result.rows as ApplicationStatusWriteRow[];

  if (!row) return { ok: false, code: "not_found" };
  if (row.denialCode) return { ok: false, code: row.denialCode };

  return {
    ok: true,
    application: {
      id: row.id,
      status: row.status,
      statusChangedAt: asDate(row.statusChangedAt),
      updatedAt: asDate(row.updatedAt),
      previousStatus: row.previousStatus,
      changed: row.changed,
    },
  };
}
