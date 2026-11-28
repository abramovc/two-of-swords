import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid } from "@/modules/opportunities/intake";
import type { OpportunityActor, OpportunityDb } from "@/modules/opportunities/queries";
import type { Mentionable, NoteRecord } from "./mentions";
import { recipientAccess } from "./mention-sql";

/** Revalidate the actual record and inherited Note sources; possession of a
 * Note UUID, cached receipt or Merchant access never grants Application access. */
export async function readNoteContext(actor: OpportunityActor, record: NoteRecord, db: OpportunityDb = getDb()) {
  if (!record || !isOpportunityUuid(record.id) || !["opportunity", "application", "merchant"].includes(record.kind)) return null;
  const table = { opportunity: sql`opportunities`, application: sql`applications`, merchant: sql`merchants` }[record.kind];
  const inheritedOpportunity = sql`exists(select 1 from opportunities origin where origin.id = note.opportunity_id and origin.organization_id = application.organization_id and origin.linked_application_id = application.id)`;
  const source = record.kind === "opportunity" ? sql`note.opportunity_id = record.id`
    : record.kind === "application" ? sql`(note.application_id = record.id or exists(select 1 from applications application where application.id = record.id and ${inheritedOpportunity}))`
    : sql`(note.merchant_id = record.id or exists(select 1 from applications application
      join organization_memberships viewer on viewer.organization_id = application.organization_id and viewer.user_id = ${actor.userId}::uuid and viewer.status = 'active'
      where application.merchant_id = record.id and application.organization_id = record.organization_id and application.archived_at is null
        and ${recipientAccess("application", sql`application`, sql`viewer`)}
        and (note.application_id = application.id or ${inheritedOpportunity})))`;
  const { rows } = await db.execute<{ people: Mentionable[]; noteIds: string[] }>(sql`
    select coalesce((select jsonb_agg(jsonb_build_object('id', member.id, 'name', coalesce(nullif(trim(member.name), ''), member.email), 'email', member.email) order by coalesce(member.name, member.email), member.id)
      from organization_memberships membership join users member on member.id = membership.user_id
      where membership.organization_id = record.organization_id and membership.status = 'active'
        and ${recipientAccess(record.kind, sql`record`, sql`membership`)}), '[]'::jsonb) as people,
      coalesce((select jsonb_agg(note.id) from application_notes note where note.organization_id = record.organization_id and ${source}), '[]'::jsonb) as "noteIds"
    from ${table} record join organization_memberships actor on actor.organization_id = record.organization_id
      and actor.user_id = ${actor.userId}::uuid and actor.status = 'active'
    where record.id = ${record.id}::uuid and record.organization_id = ${actor.organizationId}::uuid
      and ${recipientAccess(record.kind, sql`record`, sql`actor`)}
  `);
  return rows[0] ?? null;
}
