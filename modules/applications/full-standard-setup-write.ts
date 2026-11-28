import { signingWriteAuthoritySql } from "./signing-write-authority";
import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";

export type PersistFullStandardPacketSetupInput = {
  applicationId: string;
  organizationId: string;
  recipientId: string;
  expectedSigningAuthority?: string;
  legalBusinessName: string;
  primaryOwnerFirstName: string;
  primaryOwnerLastName: string;
  primaryOwnerEmail: string;
};

export type PersistFullStandardPacketSetupResult =
  | {
      ok: true;
      packetPackage: string;
      signatureRequired: boolean | null;
      primarySigner: {
        id: string;
        firstName: string;
        lastName: string;
        email: string;
      };
      signerIsOwner: boolean;
      configuredOwnerCount: number;
      ownerOneInitializedAt: Date | null;
      ownerOneInitializationClaimed: boolean;
    }
  | { ok: false };

export type FullStandardSetupDb = Pick<ReturnType<typeof getDb>, "execute" | "batch">;

function getOwnerOneInitializationDraftSql() {
  const draftData = sql`coalesce(application.draft_data, '{}'::jsonb)`;
  const business = sql`coalesce(${draftData} -> 'business', '{}'::jsonb)`;
  const owners = sql`case
    when jsonb_typeof(${draftData} -> 'owners') = 'array'
      and jsonb_array_length(${draftData} -> 'owners') > 0
      then ${draftData} -> 'owners'
    else '[{}]'::jsonb
  end`;
  const ownerOne = sql`coalesce(${draftData} -> 'owners' -> 0, '{}'::jsonb)`;

  return sql`jsonb_set(
    jsonb_set(
      ${draftData},
      '{business}'::text[],
      jsonb_set(
        ${business},
        '{legalName}'::text[],
        to_jsonb(scoped_target.legal_business_name),
        true
      ),
      true
    ),
    '{owners}'::text[],
    jsonb_set(
      ${owners},
      '{0}'::text[],
      ${ownerOne} || jsonb_build_object(
        'firstName', scoped_target.first_name,
        'lastName', scoped_target.last_name,
        'email', scoped_target.email
      ),
      true
    ),
    true
  )`;
}

/**
 * The packet-setup mutation boundary serializes on the Application before a
 * fresh authority check, then upserts the only permitted recipient at sort order
 * zero, and conditionally claims the one-time Owner 1 initialization.
 */
export async function persistFullStandardPacketSetup(
  db: FullStandardSetupDb,
  input: PersistFullStandardPacketSetupInput,
): Promise<PersistFullStandardPacketSetupResult> {
  const now = new Date();
  const legalBusinessName = input.legalBusinessName.trim();
  const primaryOwnerFirstName = input.primaryOwnerFirstName.trim();
  const primaryOwnerLastName = input.primaryOwnerLastName.trim();
  const primaryOwnerEmail = input.primaryOwnerEmail.trim();
  const initializedOwnerOneDraft = getOwnerOneInitializationDraftSql();

  const source = input.expectedSigningAuthority ?? (await db.execute<{authority:string}>(
    sql`select ${signingWriteAuthoritySql(input.applicationId)} as authority`,
  )).rows[0]?.authority;
  const lock = db.execute(sql`select id from applications where id = ${input.applicationId}
    and organization_id = ${input.organizationId} for update`);
  const write = db.execute<{
    packetPackage: string;
    signatureRequired: boolean | null;
    primarySignerRecipientId: string;
    firstName: string;
    lastName: string;
    email: string;
    signerIsOwner: boolean;
    configuredOwnerCount: number;
    ownerOneInitializedAt: Date | null;
    ownerOneInitializationClaimed: boolean;
  }>(sql`
    with scoped_target as (
      select
        setup.id as setup_id,
        setup.application_id,
        setup.organization_id,
        setup.owner_one_initialized_at,
        ${input.recipientId}::uuid as recipient_id,
        ${primaryOwnerFirstName}::text as first_name,
        ${primaryOwnerLastName}::text as last_name,
        ${primaryOwnerEmail}::text as email,
        ${legalBusinessName}::text as legal_business_name
      from application_packet_setups as setup
      inner join applications as application
        on application.id = setup.application_id
       and application.organization_id = setup.organization_id
      inner join application_pricing as pricing
        on pricing.application_id = application.id
       and pricing.organization_id = application.organization_id
      where setup.application_id = ${input.applicationId}
        and setup.organization_id = ${input.organizationId}
        and setup.packet_package = 'fiserv'
        and setup.signature_required is not null
        and (application.draft_data -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
          or ${signingWriteAuthoritySql(input.applicationId)} = ${source ?? null})
        and application.archived_at is null
        and application.status <> 'submitted'
        and application.merchant_id is null
        and pricing.pricing_mode = 'custom'
        and pricing.selected_pricing_template_key is null
        and pricing.modified_from_template = false
        and pricing.pricing_data ->> 'fiservPricingMode' in ('ic_plus', 'surcharge', 'flat_rate')
        and not exists (
          select 1
          from individual_packet_completion_links as completion_link
          where completion_link.application_id = application.id
            and completion_link.organization_id = application.organization_id
        )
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
      for update of setup, application, pricing
    ),
    upserted_recipient as (
      insert into application_recipients (
        id, organization_id, application_id, first_name, last_name, email,
        sort_order, created_at, updated_at
      )
      select recipient_id, organization_id, application_id, first_name, last_name,
             email, 0, ${now}, ${now}
      from scoped_target
      on conflict (application_id, sort_order) do update
        set first_name = excluded.first_name,
            last_name = excluded.last_name,
            email = excluded.email,
            updated_at = excluded.updated_at
      returning id, application_id, organization_id, first_name, last_name, email
    ),
    updated_application as (
      update applications as application
         set draft_data = ${initializedOwnerOneDraft},
             updated_at = ${now}
        from scoped_target
       where application.id = scoped_target.application_id
      returning application.id
    ),
    updated_setup as (
      update application_packet_setups as setup
         set primary_signer_recipient_id = upserted_recipient.id,
             signer_is_owner = true,
             configured_owner_count = 1,
             owner_one_initialized_at = case
               when exists (
                 select 1 from scoped_target
                 where scoped_target.owner_one_initialized_at is null
               ) then ${now}
               else setup.owner_one_initialized_at
             end,
             updated_at = ${now}
        from scoped_target
        inner join upserted_recipient
          on upserted_recipient.application_id = scoped_target.application_id
         and upserted_recipient.organization_id = scoped_target.organization_id
       where setup.id = scoped_target.setup_id
      returning setup.packet_package, setup.signature_required,
                setup.primary_signer_recipient_id, setup.signer_is_owner,
                setup.configured_owner_count, setup.owner_one_initialized_at
    )
    select
      updated_setup.packet_package as "packetPackage",
      updated_setup.signature_required as "signatureRequired",
      updated_setup.primary_signer_recipient_id as "primarySignerRecipientId",
      upserted_recipient.first_name as "firstName",
      upserted_recipient.last_name as "lastName",
      upserted_recipient.email as "email",
      updated_setup.signer_is_owner as "signerIsOwner",
      updated_setup.configured_owner_count as "configuredOwnerCount",
      updated_setup.owner_one_initialized_at as "ownerOneInitializedAt",
      exists (
        select 1 from scoped_target
        where scoped_target.owner_one_initialized_at is null
      ) as "ownerOneInitializationClaimed"
    from updated_setup
    cross join upserted_recipient
  `);
  const [, rows] = await db.batch([lock, write]);
  const [row] = rows.rows;

  if (!row) {
    return { ok: false };
  }

  return {
    ok: true,
    packetPackage: row.packetPackage,
    signatureRequired: row.signatureRequired,
    primarySigner: {
      id: row.primarySignerRecipientId,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
    },
    signerIsOwner: row.signerIsOwner,
    configuredOwnerCount: row.configuredOwnerCount,
    ownerOneInitializedAt: row.ownerOneInitializedAt,
    ownerOneInitializationClaimed: row.ownerOneInitializationClaimed,
  };
}
