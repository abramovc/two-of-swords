import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { recipientAccess, mentionSelection } from "@/modules/notes/mention-sql";
import { isOpportunityUuid } from "@/modules/opportunities/intake";
import type { OpportunityActor, OpportunityDb } from "@/modules/opportunities/queries";
import type { NoteNotification } from "./view";

/** The original Note/recipient pair IS the notification. No fanout or duplicate
 * event table. All content and destinations come from currently authorized
 * native sources; access to a descendant never grants access to its parent. */
function membership(actor: OpportunityActor, lock = false) {
  return sql`membership as materialized (
    select * from organization_memberships where organization_id=${actor.organizationId}::uuid
      and user_id=${actor.userId}::uuid and status='active'
      ${lock ? sql`for share` : sql``}
  )`;
}
function sources(actor: OpportunityActor) {
  return sql`${membership(actor)}, sources as (
    select o.id, 'opportunity' as kind,
      coalesce(nullif(trim(case when o.working_state->'fields' ? 'business_legal_name'
        then o.working_state->'fields'->'business_legal_name'->'current'->>'value'
        else o.intake->>'business_legal_name' end),''),'Opportunity') as name
    from opportunities o cross join membership m
    where o.organization_id=${actor.organizationId}::uuid and ${recipientAccess("opportunity", sql`o`, sql`m`)}
    union all
    select a.id, 'application', coalesce(nullif(trim(merchant.display_name),''),nullif(trim(merchant.dba_name),''),nullif(trim(merchant.legal_name),''),
      nullif(trim(a.draft_data->'business'->>'dba'),''),nullif(trim(a.draft_data->'business'->>'legalName'),''),
      nullif(trim(latest_session.dba),''),nullif(trim(latest_session.legal_name),''),nullif(trim(latest_session.email),''),'New application')
    from applications a cross join membership m
    left join merchants merchant on merchant.id=a.merchant_id and merchant.organization_id=a.organization_id
    left join lateral (
      -- Same title precedence and session selection as existing global search;
      -- project only these display fields, never the complete submission.
      select session.autosave_data->'business'->>'dba' as dba,
        session.autosave_data->'business'->>'legalName' as legal_name, session.email
      from public_submission_sessions session
      left join individual_packet_completion_links link
        on link.id=session.individual_packet_completion_link_id and link.organization_id=session.organization_id
      where session.organization_id=a.organization_id
        and (session.converted_application_id=a.id or link.application_id=a.id)
      order by case when session.status='submitted' then 0 else 1 end,session.created_at desc,session.id desc
      limit 1
    ) latest_session on true
    where a.organization_id=${actor.organizationId}::uuid and ${recipientAccess("application", sql`a`, sql`m`)}
    union all
    select merchant.id, 'merchant', coalesce(nullif(trim(merchant.display_name),''),nullif(trim(merchant.dba_name),''),nullif(trim(merchant.legal_name),''),'Merchant')
    from merchants merchant cross join membership m
    where merchant.organization_id=${actor.organizationId}::uuid and ${recipientAccess("merchant", sql`merchant`, sql`m`)}
  )`;
}
const sourceJoin = sql`source.id=coalesce(note.opportunity_id,note.application_id,note.merchant_id)
  and source.kind=case when note.opportunity_id is not null then 'opportunity' when note.application_id is not null then 'application' else 'merchant' end`;
function own(actor: OpportunityActor) {
  return sql`recipient.user_id=${actor.userId}::uuid and note.organization_id=${actor.organizationId}::uuid
    and note.created_by_user_id is distinct from recipient.user_id and exists(select 1 from membership)`;
}
export async function readNotifications(actor: OpportunityActor, db: OpportunityDb = getDb()): Promise<NoteNotification[]> {
  const { rows } = await db.execute<NoteNotification>(sql`with ${sources(actor)}
    select recipient.note_id as "noteId", recipient.read_at is not null as read,
      recipient.archived_at is not null as archived, source.id is not null as available,
      case when source.id is not null then coalesce(nullif(trim(author.name),''),author.email,'Former user') end as author,
      source.name as "recordName", case when source.id is not null then note.body end as excerpt,
      case when source.id is not null then ${mentionSelection(sql`note.id`)} else '[]'::jsonb end as mentions,
      case when source.id is not null then note.created_at::text end as at
    from note_mention_recipients recipient join application_notes note on note.id=recipient.note_id
    left join sources source on ${sourceJoin} left join users author on author.id=note.created_by_user_id
    where ${own(actor)} order by note.created_at desc,note.id desc`);
  return rows;
}
export async function readUnreadNotification(actor: OpportunityActor, db: OpportunityDb = getDb()) {
  const { rows } = await db.execute<{ unread: boolean }>(sql`with ${sources(actor)} select exists(
    select 1 from note_mention_recipients recipient join application_notes note on note.id=recipient.note_id
    join sources source on ${sourceJoin} where ${own(actor)} and recipient.read_at is null and recipient.archived_at is null
  ) as unread`);
  return rows[0]?.unread ?? false;
}

/** Only the requested column changes. Read is monotone; archive/restore are
 * explicit assignments, never toggles, so replay and independent actions commute.
 * Archive-all is one statement over the recipient's current Inbox. */
export async function archiveNotifications(actor: OpportunityActor, noteId: string | null, archived: boolean, db: OpportunityDb = getDb()) {
  if (typeof archived !== 'boolean' || (noteId !== null && !isOpportunityUuid(noteId)) || (noteId === null && !archived)) return false;
  const { rows } = await db.execute<{ ok: boolean }>(sql`with ${membership(actor, true)}, updated as (
    update note_mention_recipients recipient set archived_at=${archived ? sql`coalesce(recipient.archived_at,clock_timestamp())` : sql`null`}
    from application_notes note where note.id=recipient.note_id and ${own(actor)}
      and ${noteId === null ? sql`recipient.archived_at is null` : sql`recipient.note_id=${noteId}::uuid`}
    returning recipient.note_id)
    select exists(select 1 from membership) and ${noteId === null ? sql`true` : sql`exists(select 1 from updated)`} as ok`);
  return rows[0]?.ok ?? false;
}
export async function openNotification(actor: OpportunityActor, noteId: string, db: OpportunityDb = getDb()): Promise<string | null> {
  if (!isOpportunityUuid(noteId)) return null;
  // Follow the existing Notes lock order: membership, native source (including
  // Merchant's granting Applications), then recipient. A snapshot-only access
  // predicate can survive a wait on the recipient row after revocation commits.
  // These targeted locks recheck a winning revocation and retain authority until
  // the state write finishes when opening wins. Do not lock unrelated sources.
  const { rows } = await db.execute<{ kind: string; id: string }>(sql`with ${membership(actor, true)},
    target as materialized (
      select note.* from application_notes note
      join note_mention_recipients recipient on recipient.note_id=note.id
      where ${own(actor)} and note.id=${noteId}::uuid
    ), locked_opportunity as materialized (
      select o.id from opportunities o join target on target.opportunity_id=o.id cross join membership m
      where o.organization_id=${actor.organizationId}::uuid and ${recipientAccess("opportunity", sql`o`, sql`m`)}
      for share of o
    ), locked_application as materialized (
      select a.id from applications a join target on target.application_id=a.id cross join membership m
      where a.organization_id=${actor.organizationId}::uuid and ${recipientAccess("application", sql`a`, sql`m`)}
      for share of a
    ), locked_merchant as materialized (
      select merchant.* from merchants merchant join target on target.merchant_id=merchant.id
      cross join membership m where merchant.organization_id=${actor.organizationId}::uuid
      for share of merchant
    ), merchant_applications as materialized (
      select a.* from applications a join locked_merchant merchant
        on a.merchant_id=merchant.id and a.organization_id=merchant.organization_id
      where a.archived_at is null order by a.id for share of a
    ), sources as (
      select id,'opportunity' as kind from locked_opportunity
      union all select id,'application' from locked_application
      union all select merchant.id,'merchant' from locked_merchant merchant cross join membership m
        where ${recipientAccess("merchant", sql`merchant`, sql`m`, sql`merchant_applications`)}
    )
    update note_mention_recipients recipient set read_at=coalesce(recipient.read_at,clock_timestamp())
    from application_notes note join sources source on ${sourceJoin}
    where note.id=recipient.note_id and ${own(actor)} and recipient.note_id=${noteId}::uuid
    returning source.kind,source.id`);
  const source = rows[0];
  return source ? `/${source.kind === 'opportunity' ? 'opportunities' : source.kind === 'application' ? 'applications' : 'merchants'}/${source.id}?note=${noteId}` : null;
}
