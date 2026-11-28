import "server-only";
import { normalizeMentions, trimMentionBody } from "@/modules/notes/mentions";
import { mentionSelection, mentionMemberships, mentionEligibility, insertMentions } from "@/modules/notes/mention-sql";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { validateNoteBody } from "./note-body";
import { isOpportunityUuid } from "@/modules/opportunities/intake";
import type { OpportunityActor, OpportunityDb } from "@/modules/opportunities/queries";
import type { OpportunityNote, OpportunityNoteRequest, OpportunityNoteResult } from "@/modules/opportunities/note-view";

const selection = sql`note.id, note.body, note.created_by_user_id as "createdByUserId",
  coalesce(nullif(trim(author.name), ''), nullif(trim(author.email), ''), 'Former user') as author,
  note.created_at::text as "createdAt", ${mentionSelection(sql`note.id`)} as mentions`;

/** Same direct-record permission as Application reads: archived records are admin-only.
 * Read membership at the operation boundary, not from a previously loaded page.
 */
function visibility(actor: OpportunityActor) {
  return sql`application.organization_id = ${actor.organizationId}::uuid
    and exists (select 1 from organization_memberships membership
      where membership.organization_id = application.organization_id
        and membership.user_id = ${actor.userId}::uuid and membership.status = 'active'
        and (membership.role = 'admin' or (application.archived_at is null and
          (application.owner_user_id = membership.user_id or application.assignee_user_id = membership.user_id))))`;
}

export async function writeApplicationNote({ actor, applicationId, input, db = getDb() }: {
  actor: OpportunityActor; applicationId: string; input: OpportunityNoteRequest; db?: OpportunityDb;
}): Promise<OpportunityNoteResult> {
  const validated = validateNoteBody(input?.body);
  if (validated.error !== null) return { ok: false, error: "invalid", message: validated.error };
  if (!isOpportunityUuid(applicationId) || !isOpportunityUuid(input?.id)) {
    return { ok: false, error: "invalid", message: "Note could not be saved." };
  }
  const rawMentions = normalizeMentions(input.body, input.mentions);
  if (!rawMentions) return { ok: false, error: "invalid", message: "Choose mention recipients again before saving." };
  const mentions = trimMentionBody(input.body, rawMentions).mentions;
  let recipientRejected = false;
  let uncertain = false;
  try {
    const outcome = await db.execute<{ recipientRejected: boolean }>(sql`
      with ${mentionMemberships(actor, mentions)}, eligible as materialized (
        select application.* from applications application cross join actor_membership membership
        where application.id = ${applicationId}::uuid and application.organization_id = ${actor.organizationId}::uuid
          and (membership.role = 'admin' or (application.archived_at is null and
            (application.owner_user_id = ${actor.userId}::uuid or application.assignee_user_id = ${actor.userId}::uuid)))
        for update of application
      ), inserted as (
        insert into application_notes (id, organization_id, application_id, created_by_user_id, body, created_at, updated_at)
        select ${input.id}::uuid, ${actor.organizationId}::uuid, eligible.id, ${actor.userId}::uuid,
          ${validated.body}, clock_timestamp(), clock_timestamp() from eligible
        where ${mentionEligibility("application", mentions)}
        on conflict (id) do nothing
        returning id, application_id
      ), ${insertMentions(mentions)}, touched as (
      update applications application set updated_at = greatest(application.updated_at, clock_timestamp())
      from inserted where application.id = inserted.application_id returning application.id
      ) select exists(select 1 from eligible where not ${mentionEligibility("application", mentions)}) as "recipientRejected"
    `);
    recipientRejected = outcome.rows[0]?.recipientRejected ?? false;
  } catch { uncertain = true; }
  try {
    // A separate statement sees a UUID committed while INSERT waited. Never
    // update a conflicting note or mistake an inherited note for this request.
    const { rows } = await db.execute<{ note: OpportunityNote | null; conflict: boolean }>(sql`
      select exists(select 1 from application_notes where id = ${input.id}::uuid) as conflict, (select row_to_json(saved) from (
        select ${selection} from application_notes note
        left join users author on author.id = note.created_by_user_id
        where note.id = ${input.id}::uuid and note.application_id = application.id
          and note.organization_id = application.organization_id
          and note.created_by_user_id = ${actor.userId}::uuid and note.body = ${validated.body}
            and ${mentionSelection(sql`note.id`)} = ${JSON.stringify(mentions)}::jsonb
      ) saved) as note
      from applications application
      where application.id = ${applicationId}::uuid and ${visibility(actor)}
    `);
    if (!rows[0]) return { ok: false, error: "denied", message: "Application not found." };
    if (rows[0].note) return { ok: true, note: rows[0].note, editable: true };
    if (recipientRejected && !rows[0].conflict) return { ok: false, error: "invalid", message: "A selected teammate no longer has access. Remove or choose the mention again." };
    if (!uncertain) return { ok: false, error: "denied", message: "Note could not be saved." };
  } catch { /* An exception does not establish rollback. Retain the request. */ }
  return { ok: false, error: "unconfirmed", message: "Couldn’t confirm this note. Try again to check the same save." };
}
