import "server-only";
import { normalizeMentions, trimMentionBody } from "@/modules/notes/mentions";
import { mentionSelection, mentionMemberships, mentionEligibility, insertMentions } from "@/modules/notes/mention-sql";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { validateNoteBody } from "@/modules/applications/note-body";
import { isOpportunityUuid } from "./intake";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";
import type { OpportunityNote, OpportunityNoteRequest, OpportunityNoteResult } from "./note-view";

const noteSelection = sql`note.id, note.body, note.created_by_user_id as "createdByUserId",
  coalesce(nullif(trim(author.name), ''), nullif(trim(author.email), ''), 'Former user') as author,
  note.created_at::text as "createdAt", ${mentionSelection(sql`note.id`)} as mentions`;

export async function readOpportunityNotes(actor: OpportunityActor, opportunityId: string, db: OpportunityDb = getDb()) {
  if (!isOpportunityUuid(opportunityId)) return [];
  const { rows } = await db.execute<OpportunityNote>(sql`
    select ${noteSelection}
    from opportunities opportunity
    join application_notes note on note.opportunity_id = opportunity.id and note.organization_id = opportunity.organization_id
    left join users author on author.id = note.created_by_user_id
    where opportunity.id = ${opportunityId}::uuid and ${opportunityVisibility(actor)}
    order by note.created_at desc, note.id desc
  `);
  return rows;
}

export async function countOpportunityNotes(actor: OpportunityActor, opportunityId: string, db: OpportunityDb = getDb()) {
  const { rows } = await db.execute<{ count: number }>(sql`
    select count(note.id)::integer as count from opportunities opportunity
    join application_notes note on note.opportunity_id = opportunity.id and note.organization_id = opportunity.organization_id
    where opportunity.id = ${opportunityId}::uuid and ${opportunityVisibility(actor)}
  `);
  return rows[0]?.count ?? 0;
}

/** Same lock order as 761/763/764: current membership, then Opportunity.
 * The cutoff check, insert and Last Activity update form one statement. A note
 * never touches canonical fields, revisions, Application rows or Activity.
 * The client retains the UUID and exact body until an uncertain save resolves.
 */
export async function writeOpportunityNote({ actor, opportunityId, input, db = getDb() }: {
  actor: OpportunityActor; opportunityId: string; input: OpportunityNoteRequest; db?: OpportunityDb;
}): Promise<OpportunityNoteResult> {
  const validated = validateNoteBody(input?.body);
  if (validated.error !== null) return { ok: false, error: "invalid", message: validated.error };
  if (!isOpportunityUuid(opportunityId) || !isOpportunityUuid(input?.id)) {
    return { ok: false, error: "invalid", message: "This note could not be saved. Reload the Opportunity." };
  }
  const rawMentions = normalizeMentions(input.body, input.mentions);
  if (!rawMentions) return { ok: false, error: "invalid", message: "Choose mention recipients again before saving." };
  const mentions = trimMentionBody(input.body, rawMentions).mentions;
  let recipientRejected = false;
  let uncertain = false;
  try {
    const outcome = await db.execute<{ recipientRejected: boolean }>(sql`
      with ${mentionMemberships(actor, mentions)}, eligible as materialized (
        select opportunity.* from opportunities opportunity cross join actor_membership membership
        where opportunity.id = ${opportunityId}::uuid and opportunity.organization_id = ${actor.organizationId}
          and (membership.role = 'admin' or opportunity.owner_user_id = ${actor.userId} or opportunity.assignee_user_id = ${actor.userId})
          and opportunity.linked_application_id is null
          and opportunity.status in ('new', 'researching', 'follow_up', 'closed')
        for update of opportunity
      ), inserted as (
        insert into application_notes (id, organization_id, opportunity_id, created_by_user_id, body, created_at, updated_at)
        select ${input.id}::uuid, ${actor.organizationId}::uuid, eligible.id, ${actor.userId}::uuid,
          ${validated.body}, clock_timestamp(), clock_timestamp() from eligible
        where ${mentionEligibility("opportunity", mentions)}
        on conflict (id) do nothing
        returning id, opportunity_id
      ), ${insertMentions(mentions)}, touched as (
      update opportunities opportunity set updated_at = greatest(opportunity.updated_at, clock_timestamp())
      from inserted where opportunity.id = inserted.opportunity_id returning opportunity.id
      ) select exists(select 1 from eligible where not ${mentionEligibility("opportunity", mentions)}) as "recipientRejected"
    `);
    recipientRejected = outcome.rows[0]?.recipientRejected ?? false;
  } catch {
    uncertain = true; // An exception cannot establish rollback.
  }
  try {
    // Fresh statement: sees a conflicting UUID committed while INSERT waited.
    // Recovery is payload/actor/source bound and rechecks current visibility.
    const { rows } = await db.execute<{
      editable: boolean; conflict: boolean; note: OpportunityNote | null;
    }>(sql`
      select exists(select 1 from application_notes where id = ${input.id}::uuid) as conflict, opportunity.linked_application_id is null as editable,
        (select row_to_json(saved) from (
          select ${noteSelection} from application_notes note
          left join users author on author.id = note.created_by_user_id
          where note.id = ${input.id}::uuid and note.opportunity_id = opportunity.id
            and note.organization_id = opportunity.organization_id
            and note.created_by_user_id = ${actor.userId}::uuid and note.body = ${validated.body}
            and ${mentionSelection(sql`note.id`)} = ${JSON.stringify(mentions)}::jsonb
        ) saved) as note
      from opportunities opportunity
      where opportunity.id = ${opportunityId}::uuid and ${opportunityVisibility(actor)}
    `);
    const current = rows[0];
    if (!current) return { ok: false, error: "denied", message: "This Opportunity is unavailable. Reload before continuing." };
    if (current.note) return { ok: true, note: current.note, editable: current.editable };
    if (!current.editable) return { ok: false, error: "read_only", message: "Opportunity notes are now read-only. Add new notes on the Application." };
    if (recipientRejected && !current.conflict) return { ok: false, error: "invalid", message: "A selected teammate no longer has access. Remove or choose the mention again." };
    if (!uncertain) return { ok: false, error: "denied", message: "This Opportunity or note changed. Reload before continuing." };
  } catch { /* Keep the same save identity while its result is unavailable. */ }
  return { ok: false, error: "unconfirmed", message: "Couldn’t confirm this note. Try again to check the same save." };
}
