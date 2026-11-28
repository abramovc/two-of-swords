import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { PACKET_COMPLETION_PUBLIC_PATH_SQL_PATTERN } from "@/modules/applications/full-standard-completion-link-usability";

export type FullStandardCompletionLinkWriteDb = Pick<
  ReturnType<typeof getDb>,
  "batch" | "execute"
>;

export type EnsureFullStandardCompletionLinkInput = {
  applicationId: string;
  organizationId: string;
  actorUserId: string;
  actorIsAdmin: boolean;
  tokenHash: string;
  publicPath: string;
  tokenExpiresAt: Date;
  pricingData: Record<string, unknown>;
  now: Date;
};

export type EnsureFullStandardCompletionLinkResult =
  | { ok: true; publicPath: string }
  | { ok: false };

/**
 * One database batch owns the idempotency boundary. Its first statement locks
 * the Application and setup rows; the following statement therefore observes
 * the committed link from a concurrent caller before it can insert a token.
 */
export async function ensureFullStandardCompletionLink(
  db: FullStandardCompletionLinkWriteDb,
  input: EnsureFullStandardCompletionLinkInput,
): Promise<EnsureFullStandardCompletionLinkResult> {
  const pricingData = JSON.stringify(input.pricingData);
  const lockQuery = db.execute(sql`
      select application.id
      from applications as application
      inner join application_packet_setups as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      inner join application_pricing as pricing
        on pricing.application_id = application.id
       and pricing.organization_id = application.organization_id
      where application.id = ${input.applicationId}
        and application.organization_id = ${input.organizationId}
        and exists (select 1 from organization_memberships actor
          where actor.organization_id = application.organization_id
            and actor.user_id = ${input.actorUserId} and actor.status = 'active'
            and (actor.role = 'admin' or application.owner_user_id = actor.user_id or application.assignee_user_id = actor.user_id))
      for update of application, setup, pricing
  `);
  const mutationQuery = db.execute<{ publicPath: string }>(sql`
    with locked_application as materialized (
      select
        application.id as application_id,
        application.organization_id
      from applications as application
      where application.id = ${input.applicationId}
        and application.organization_id = ${input.organizationId}
        and exists (select 1 from organization_memberships actor
          where actor.organization_id = application.organization_id
            and actor.user_id = ${input.actorUserId} and actor.status = 'active'
            and (actor.role = 'admin' or application.owner_user_id = actor.user_id or application.assignee_user_id = actor.user_id))
        and application.archived_at is null
        and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and (not (application.draft_data ? 'documentRequestOwnershipVersion')
          or application.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb)
      for update of application
    ),
    existing_link as materialized (
      select
        completion_link.public_path,
        completion_link.status,
        completion_link.revoked_at,
        completion_link.token_expires_at,
        completion_link.setup_snapshot,
        coalesce(
          completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) as field_contract_version_matches,
        (
          (
            application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
            and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
          )
        ) as signed_execution_contract_matches
      from individual_packet_completion_links as completion_link
      inner join locked_application
        on locked_application.application_id = completion_link.application_id
       and locked_application.organization_id = completion_link.organization_id
      inner join applications as application
        on application.id = locked_application.application_id
       and application.organization_id = locked_application.organization_id
      inner join application_pricing as pricing
        on pricing.application_id = application.id
       and pricing.organization_id = application.organization_id
      order by completion_link.created_at desc
      limit 1
    ),
    creation_target as materialized (
      select
        locked_application.application_id,
        locked_application.organization_id,
        application.owner_user_id,
        setup.signature_required,
        recipient.first_name as recipient_first_name,
        recipient.last_name as recipient_last_name,
        recipient.email as recipient_email,
        owner_user.name as owner_name,
        owner_user.email as owner_email,
        pricing.pricing_mode,
        pricing.selected_pricing_template_key,
        pricing.modified_from_template,
        pricing.pricing_data,
        application.draft_data -> 'fiservApplicationFieldContractVersion' as field_contract_version,
        application.draft_data -> 'business' ->> 'legalName' as legal_business_name
      from locked_application
      inner join applications as application
        on application.id = locked_application.application_id
       and application.organization_id = locked_application.organization_id
      inner join application_packet_setups as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      inner join application_pricing as pricing
        on pricing.application_id = application.id
       and pricing.organization_id = application.organization_id
      left join application_recipients as recipient
        on recipient.id = setup.primary_signer_recipient_id
       and recipient.application_id = application.id
       and recipient.organization_id = application.organization_id
      left join users as owner_user
        on owner_user.id = application.owner_user_id
      left join organization_memberships as owner_membership
        on owner_membership.organization_id = application.organization_id
       and owner_membership.user_id = application.owner_user_id
       and owner_membership.status = 'active'
      where setup.packet_package = 'fiserv'
        and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
        and setup.signature_required is not null
        and (setup.signer_is_owner is null or setup.signer_is_owner = true)
        and (setup.configured_owner_count is null or setup.configured_owner_count = 1)
        and (recipient.id is not null or (setup.primary_signer_recipient_id is null
          and setup.owner_one_initialized_at is null
          and not exists (select 1 from application_recipients existing_recipient where existing_recipient.application_id = application.id)))
        and application.status in ('draft', 'in_progress')
        and application.merchant_id is null
        and btrim(coalesce(application.draft_data -> 'business' ->> 'legalName', '')) <> ''
        and (application.created_by_caller_id is not null or (owner_membership.status = 'active'
          and btrim(coalesce(owner_user.name, '')) <> ''
          and owner_user.email ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'))
        and pricing.pricing_mode = 'custom'
        and pricing.selected_pricing_template_key is null
        and pricing.modified_from_template = false
        and pricing.pricing_data = ${pricingData}::jsonb
        and not exists (
          select 1
          from public_submission_sessions as public_session
          left join individual_packet_completion_links as session_link
            on session_link.id = public_session.individual_packet_completion_link_id
           and session_link.organization_id = public_session.organization_id
          where public_session.organization_id = application.organization_id
            and (
              public_session.converted_application_id = application.id
              or session_link.application_id = application.id
            )
        )
        and not exists (
          select 1
          from application_signing_ceremonies as signing_ceremony
          where signing_ceremony.application_id = application.id
            and signing_ceremony.organization_id = application.organization_id
        )
        and not exists (
          select 1
          from application_signing_input_snapshots as signing_snapshot
          where signing_snapshot.application_id = application.id
            and signing_snapshot.organization_id = application.organization_id
        )
      for update of setup, pricing
    ),
    inserted_link as (
      insert into individual_packet_completion_links (
        organization_id, created_by_user_id, assigned_agent_user_id,
        application_id, token_hash, public_path, status, token_expires_at,
        setup_snapshot, created_at, updated_at
      )
      select
        creation_target.organization_id,
        ${input.actorUserId},
        creation_target.owner_user_id,
        creation_target.application_id,
        ${input.tokenHash},
        ${input.publicPath},
        'active',
        ${input.tokenExpiresAt},
        jsonb_build_object(
          'sourceType', 'individual_packet',
          'sourceLabel', 'Full Standard Application packet',
          'productType', 'payment_processing',
          'packetPackage', 'fiserv',
          'processorTarget', 'fiserv',
          'signatureRequired', creation_target.signature_required,
          'assignedAgent', jsonb_build_object(
            'name', creation_target.owner_name,
            'email', creation_target.owner_email
          ),
          'pricing', jsonb_build_object(
            'pricingMode', creation_target.pricing_mode,
            'selectedPricingTemplateKey', creation_target.selected_pricing_template_key,
            'modifiedFromTemplate', creation_target.modified_from_template,
            'pricingData', creation_target.pricing_data
          ),
          'business', jsonb_build_object(
            'businessLegalName', creation_target.legal_business_name
          ),
          'sourceMetadata', jsonb_build_object(
            'createdFrom', 'applications_detail',
            'mode', 'individual_packet'
          )
        ) || case when creation_target.recipient_email is not null then
          jsonb_build_object('recipientSigner', jsonb_build_object(
            'firstName', creation_target.recipient_first_name,
            'lastName', creation_target.recipient_last_name,
            'email', creation_target.recipient_email
          )) else '{}'::jsonb end || case
          when creation_target.field_contract_version in ('2'::jsonb, '3'::jsonb)
            then jsonb_build_object(
              'fiservApplicationFieldContractVersion',
              creation_target.field_contract_version
            )
          else '{}'::jsonb
        end,
        ${input.now},
        ${input.now}
      from creation_target
      where not exists (select 1 from individual_packet_completion_links where application_id = ${input.applicationId})
      returning public_path
    )
    select public_path as "publicPath"
    from existing_link
    where status = 'active'
      and revoked_at is null
      and (token_expires_at is null or token_expires_at > clock_timestamp())
      and btrim(coalesce(public_path, '')) <> ''
      and public_path ~ ${PACKET_COMPLETION_PUBLIC_PATH_SQL_PATTERN}
      and (setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
        or setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb)
      and setup_snapshot ->> 'sourceType' = 'individual_packet'
      and setup_snapshot ->> 'packetPackage' = 'fiserv'
      and setup_snapshot ->> 'processorTarget' = 'fiserv'
      and setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
      and setup_snapshot -> 'signatureRequired' in ('true'::jsonb, 'false'::jsonb)
      and (select count(*) from individual_packet_completion_links where application_id = ${input.applicationId}) = 1
      and field_contract_version_matches
      and signed_execution_contract_matches
    union all
    select public_path as "publicPath"
    from inserted_link
  `);
  const [, rows] = await db.batch([lockQuery, mutationQuery]);

  const [row] = rows.rows as Array<{ publicPath: string }>;

  return row?.publicPath ? { ok: true, publicPath: row.publicPath } : { ok: false };
}
