import "server-only";
import { sql } from "drizzle-orm";

export type OwnerOneContact = { firstName: string; lastName: string; email: string; signerTitle: string | null };

export function hasCompleteOwnerOneContact(owner: OwnerOneContact) {
  return !!(owner.firstName.trim() && owner.lastName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email.trim()));
}

/** Both Owner writers supply an authorized, current owner_write_target under
 * their Application lock. Partial answers do not invent a recipient. Existing
 * identity is updated in place; an unbound historical recipient is a conflict,
 * never permission to select a person by email or overwrite sort-order zero.
 */
export function ownerOneRecipientWriteCtes(owner: OwnerOneContact, now: Date) {
  const complete = hasCompleteOwnerOneContact(owner);
  return sql`
    owner_identity_eligible as materialized (
      select target.application_id, target.organization_id, setup.id as setup_id,
        setup.primary_signer_recipient_id
      from owner_write_target target
      join application_packet_setups setup on setup.application_id = target.application_id
        and setup.organization_id = target.organization_id
      where setup.packet_package = 'fiserv'
        and (setup.signer_is_owner is null or setup.signer_is_owner is true)
        and (setup.configured_owner_count is null or setup.configured_owner_count = 1)
        and (
          (setup.primary_signer_recipient_id is null and setup.owner_one_initialized_at is null
            and not exists (select 1 from application_recipients recipient where recipient.application_id = target.application_id))
          or exists (select 1 from application_recipients recipient
            where recipient.id = setup.primary_signer_recipient_id
              and recipient.application_id = target.application_id and recipient.organization_id = target.organization_id)
        )
      for update of setup
    ), inserted_owner_recipient as (
      insert into application_recipients (organization_id, application_id, first_name, last_name, email, signer_title, sort_order, created_at, updated_at)
      select organization_id, application_id, ${owner.firstName}, ${owner.lastName}, ${owner.email}, ${owner.signerTitle}, 0, ${now}, ${now}
      from owner_identity_eligible where primary_signer_recipient_id is null and ${complete}
      returning id, application_id
    ), updated_owner_recipient as (
      update application_recipients recipient
      set first_name = ${owner.firstName}, last_name = ${owner.lastName}, email = ${owner.email},
        signer_title = ${owner.signerTitle}, updated_at = ${now}
      from owner_identity_eligible eligible
      where recipient.id = eligible.primary_signer_recipient_id
        and recipient.application_id = eligible.application_id and recipient.organization_id = eligible.organization_id
      returning recipient.id, recipient.application_id
    ), written_owner_recipient as (
      select * from inserted_owner_recipient union all select * from updated_owner_recipient
    ), initialized_owner_setup as (
      update application_packet_setups setup
      set primary_signer_recipient_id = recipient.id, signer_is_owner = true, configured_owner_count = 1,
        owner_one_initialized_at = coalesce(setup.owner_one_initialized_at, ${now}), updated_at = ${now}
      from owner_identity_eligible eligible join written_owner_recipient recipient on recipient.application_id = eligible.application_id
      where setup.id = eligible.setup_id and ${complete}
        and (setup.primary_signer_recipient_id is null or setup.signer_is_owner is null
          or setup.configured_owner_count is null or setup.owner_one_initialized_at is null)
      returning setup.id
    ), owner_identity_written as materialized (
      select eligible.application_id, eligible.organization_id
      from owner_identity_eligible eligible
      where (select count(*) from initialized_owner_setup) >= 0
        and ((not ${complete} and eligible.primary_signer_recipient_id is null)
          or exists (select 1 from written_owner_recipient recipient where recipient.application_id = eligible.application_id))
    )
  `;
}
