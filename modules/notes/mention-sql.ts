import "server-only";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { NoteMention, NoteRecord } from "./mentions";
import type { OpportunityActor } from "@/modules/opportunities/queries";

/** Alias record is the native source, membership is a current active member. */
export function recipientAccess(kind: NoteRecord["kind"], record: SQL, member: SQL, merchantApps?: SQL) {
  const direct = sql`${member}.role = 'admin' or (${record}.owner_user_id = ${member}.user_id or ${record}.assignee_user_id = ${member}.user_id)`;
  if (kind === "application") return sql`(${member}.role = 'admin' or (${record}.archived_at is null and (${record}.owner_user_id = ${member}.user_id or ${record}.assignee_user_id = ${member}.user_id)))`;
  if (kind === "merchant") return sql`(${direct} or exists (select 1 from ${merchantApps ?? sql`applications`} ma where ma.organization_id = ${record}.organization_id and ma.merchant_id = ${record}.id and ma.archived_at is null and (ma.owner_user_id = ${member}.user_id or ma.assignee_user_id = ${member}.user_id)))`;
  return sql`(${direct})`;
}
export const mentionSelection = (note: SQLWrapper) => sql<NoteMention[]>`coalesce((select jsonb_agg(jsonb_build_object('userId', mr.user_id, 'start', r.value->'start', 'end', r.value->'end') order by (r.value->>'start')::int)
  from note_mention_recipients mr cross join lateral jsonb_array_elements(mr.ranges) r(value) where mr.note_id = ${note}), '[]'::jsonb)`;

/** Membership locks are taken in one deterministic order before the record lock. */
export function mentionMemberships(actor: OpportunityActor, mentions: NoteMention[]) {
  const ids = [...new Set([actor.userId, ...mentions.map(m => m.userId)])].sort();
  return sql`locked_memberships as materialized (
    select membership.* from organization_memberships membership
    where membership.organization_id = ${actor.organizationId}::uuid
      and membership.user_id in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)})
    order by membership.user_id for share
  ), actor_membership as materialized (
    select role from locked_memberships where user_id = ${actor.userId}::uuid and status = 'active'
  )`;
}
export function mentionEligibility(kind: NoteRecord["kind"], mentions: NoteMention[]) {
  const ids = [...new Set(mentions.map(m => m.userId))];
  return sql`(select count(*) from locked_memberships membership where membership.status = 'active'
    and membership.user_id in (select value::uuid from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
    and ${recipientAccess(kind, sql`eligible`, sql`membership`, kind === "merchant" ? sql`mention_applications` : undefined)}) = ${ids.length}`;
}
export function insertMentions(mentions: NoteMention[]) {
  const grouped = [...new Set(mentions.map(m => m.userId))].map(userId => ({ user_id: userId,
    ranges: mentions.filter(m => m.userId === userId).map(({ start, end }) => ({ start, end })) }));
  return sql`inserted_mentions as (
    insert into note_mention_recipients(note_id, user_id, ranges)
    select inserted.id, selected.user_id, selected.ranges from inserted
    cross join jsonb_to_recordset(${JSON.stringify(grouped)}::jsonb) as selected(user_id uuid, ranges jsonb)
  )`;
}
