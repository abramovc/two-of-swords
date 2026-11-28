import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

export type SignatureAcquisition = {
  id: string;
  applicationId: string;
  addedAt: Date | string;
  addedByUserId: string;
};

/** One-way setup transition. The second statement sees commits preceding the parent lock. */
export async function acquireApplicationSignature(
  database: Pick<ReturnType<typeof getDb>, "execute" | "batch">,
  input: { applicationId: string; organizationId: string; actorUserId: string; actorIsAdmin: boolean },
): Promise<SignatureAcquisition | null> {
  const lock = database.execute(sql`select id from applications
    where id = ${input.applicationId} and organization_id = ${input.organizationId} for update`);
  const write = database.execute<SignatureAcquisition>(sql`
    with eligible as materialized (
      select app.id, setup.id as setup_id, setup.signature_required,
        setup.signature_added_at, setup.signature_added_by_user_id
      from applications app
      join application_packet_setups setup on setup.application_id = app.id and setup.organization_id = app.organization_id
      join application_pricing pricing on pricing.application_id = app.id and pricing.organization_id = app.organization_id
      where app.id = ${input.applicationId} and app.organization_id = ${input.organizationId}
        and exists (select 1 from organization_memberships membership
          where membership.organization_id = app.organization_id and membership.user_id = ${input.actorUserId}
            and membership.status = 'active'
            and (membership.role = 'admin' or app.owner_user_id = membership.user_id or app.assignee_user_id = membership.user_id))
        and (setup.primary_signer_recipient_id is null or exists (
          select 1 from application_recipients recipient where recipient.id = setup.primary_signer_recipient_id
            and recipient.application_id = app.id and recipient.organization_id = app.organization_id))
        and app.archived_at is null and app.merchant_id is null
        and app.status in ('draft', 'in_progress', 'submitted')
        and app.processor_target = 'fiserv' and setup.packet_package = 'fiserv'
        and app.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and app.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
        and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
        and pricing.pricing_mode = 'custom' and pricing.selected_pricing_template_key is null
        and pricing.modified_from_template is false
        and (select count(*) from individual_packet_completion_links where application_id = app.id) <= 1
        and (select count(*) from public_submission_sessions session
          left join individual_packet_completion_links link on link.id = session.individual_packet_completion_link_id
          where session.converted_application_id = app.id or link.application_id = app.id) <= 1
        and not exists (select 1 from individual_packet_completion_links link where link.application_id = app.id and (
          link.organization_id <> app.organization_id or link.status <> 'active' or link.revoked_at is not null
          or link.token_expires_at <= clock_timestamp()
          or link.setup_snapshot ->> 'sourceType' is distinct from 'individual_packet'
          or link.setup_snapshot ->> 'packetPackage' is distinct from 'fiserv'
          or link.setup_snapshot -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
          or link.setup_snapshot -> 'sourceMetadata' ->> 'mode' is distinct from 'individual_packet'
          or (link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
            or (link.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb
              and link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'online_form')) is not true))
        and not exists (select 1 from public_submission_sessions session
          left join individual_packet_completion_links link on link.id = session.individual_packet_completion_link_id
          where (session.converted_application_id = app.id or link.application_id = app.id) and (
            session.organization_id <> app.organization_id or link.application_id is distinct from app.id
            or session.source_type <> 'individual_packet' or session.online_application_form_id is not null
            or session.revoked_at is not null or session.token_expires_at <= clock_timestamp()
            or session.form_snapshot -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
            or session.autosave_data -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
            or ((session.status in ('opened', 'email_captured', 'in_progress') and session.submitted_at is null and session.converted_application_id is null)
              or (session.status = 'submitted' and session.submitted_at is not null and session.converted_application_id = app.id)) is not true))
    ), acquisition as (
      update application_packet_setups setup
      set signature_required = true, signature_added_at = clock_timestamp(),
        signature_added_by_user_id = ${input.actorUserId}, updated_at = clock_timestamp()
      from eligible
      where setup.id = eligible.setup_id and eligible.signature_required is false
        and eligible.signature_added_at is null and eligible.signature_added_by_user_id is null
        and not exists (select 1 from application_signing_ceremonies where application_id = eligible.id)
        and not exists (select 1 from application_signing_input_snapshots where application_id = eligible.id)
        and not exists (select 1 from application_final_artifact_versions where application_id = eligible.id)
        and not exists (select 1 from individual_packet_completion_links link where link.application_id = eligible.id
          and link.setup_snapshot -> 'signatureRequired' is distinct from 'false'::jsonb)
        and not exists (select 1 from public_submission_sessions session
          join individual_packet_completion_links link on link.id = session.individual_packet_completion_link_id
          where link.application_id = eligible.id and session.form_snapshot -> 'signatureRequired' is distinct from 'false'::jsonb)
      returning setup.id, setup.application_id, setup.signature_added_at, setup.signature_added_by_user_id
    ), updated_application as (
      update applications app set status = case when app.status = 'submitted' then 'in_progress'::application_status else app.status end,
        status_changed_at = case when app.status = 'submitted' then acquisition.signature_added_at else app.status_changed_at end,
        updated_at = acquisition.signature_added_at
      from acquisition where app.id = acquisition.application_id returning app.id
    )
    select acquisition.id, acquisition.application_id as "applicationId", acquisition.signature_added_at as "addedAt",
      acquisition.signature_added_by_user_id as "addedByUserId" from acquisition join updated_application on updated_application.id = acquisition.application_id
    union all
    select setup_id, id, signature_added_at, signature_added_by_user_id from eligible
    where signature_required is true and signature_added_at is not null and signature_added_by_user_id is not null
  `);
  const [, result] = await database.batch([lock, write]);
  return result.rows[0] ?? null;
}
