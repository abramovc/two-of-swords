import "server-only";
import { normalizeMentions, trimMentionBody } from "@/modules/notes/mentions";
import { mentionSelection, mentionMemberships, mentionEligibility, insertMentions } from "@/modules/notes/mention-sql";
import { sql } from "drizzle-orm";
import { merchantVisibility } from "./access";
import { getDb } from "@/db/client";
import { validateNoteBody } from "@/modules/applications/note-body";
import { isOpportunityUuid } from "@/modules/opportunities/intake";
import type { OpportunityActor, OpportunityDb } from "@/modules/opportunities/queries";
import type { OpportunityNote, OpportunityNoteRequest, OpportunityNoteResult } from "@/modules/opportunities/note-view";

const selection = sql`note.id, note.body, note.created_by_user_id as "createdByUserId",
  coalesce(nullif(trim(author.name), ''), nullif(trim(author.email), ''), 'Former user') as author,
  note.created_at::text as "createdAt", ${mentionSelection(sql`note.id`)} as mentions`;

/** Current active Merchant editors, including terminal lifecycle states. */
function editable(actor: OpportunityActor) {
  return sql`exists (select 1 from organization_memberships membership
    where membership.organization_id = merchant.organization_id
      and membership.user_id = ${actor.userId}::uuid and membership.status = 'active'
      and (membership.role = 'admin' or merchant.owner_user_id = membership.user_id
        or merchant.assignee_user_id = membership.user_id))`;
}

export async function readMerchantNotes(actor: OpportunityActor, merchantId: string, db: OpportunityDb = getDb()) {
  if (!isOpportunityUuid(merchantId)) return [];
  const { rows } = await db.execute<OpportunityNote>(sql`
    select ${selection} from merchants
    join application_notes note on note.merchant_id = merchants.id and note.organization_id = merchants.organization_id
    left join users author on author.id = note.created_by_user_id
    where merchants.id = ${merchantId}::uuid and ${merchantVisibility({ organization: { id: actor.organizationId }, user: { id: actor.userId } })}
    order by note.created_at desc, note.id desc
  `);
  return rows;
}

/** Reuse the existing Notes UUID protocol: membership then Merchant lock;
 * insert plus Last activity is atomic, and recovery rechecks current authority.
 * No linked Application, operational revision or history is mutated.
 */
export async function writeMerchantNote({ actor, merchantId, input, db = getDb() }: {
  actor: OpportunityActor; merchantId: string; input: OpportunityNoteRequest; db?: OpportunityDb;
}): Promise<OpportunityNoteResult> {
  const validated = validateNoteBody(input?.body);
  if (validated.error !== null) return { ok: false, error: "invalid", message: validated.error };
  if (!isOpportunityUuid(merchantId) || !isOpportunityUuid(input?.id)) {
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
        select merchant.* from merchants merchant cross join actor_membership membership
        where merchant.id = ${merchantId}::uuid and merchant.organization_id = ${actor.organizationId}::uuid
          and (membership.role = 'admin' or merchant.owner_user_id = ${actor.userId}::uuid or merchant.assignee_user_id = ${actor.userId}::uuid)
        for update of merchant
      ), mention_applications as materialized (
        select ma.* from applications ma join eligible on ma.merchant_id = eligible.id and ma.organization_id = eligible.organization_id
        where ma.archived_at is null order by ma.id for share of ma
      ), inserted as (
        insert into application_notes (id, organization_id, merchant_id, created_by_user_id, body, created_at, updated_at)
        select ${input.id}::uuid, ${actor.organizationId}::uuid, eligible.id, ${actor.userId}::uuid,
          ${validated.body}, clock_timestamp(), clock_timestamp() from eligible
        where ${mentionEligibility("merchant", mentions)}
        on conflict (id) do nothing
        returning id, merchant_id
      ), ${insertMentions(mentions)}, touched as (
      update merchants merchant set updated_at = greatest(merchant.updated_at, clock_timestamp())
      from inserted where merchant.id = inserted.merchant_id returning merchant.id
      ) select exists(select 1 from eligible where not ${mentionEligibility("merchant", mentions)}) as "recipientRejected"
    `);
    recipientRejected = outcome.rows[0]?.recipientRejected ?? false;
  } catch { uncertain = true; }
  try {
    // A separate statement sees a UUID committed while INSERT waited. Never
    // update a conflicting note or mistake an inherited note for this request.
    const { rows } = await db.execute<{ note: OpportunityNote | null; editable: boolean; conflict: boolean }>(sql`
      select exists(select 1 from application_notes where id = ${input.id}::uuid) as conflict, ${editable(actor)} as editable, (select row_to_json(saved) from (
        select ${selection} from application_notes note
        left join users author on author.id = note.created_by_user_id
        where note.id = ${input.id}::uuid and note.merchant_id = merchant.id
          and note.organization_id = merchant.organization_id
          and note.created_by_user_id = ${actor.userId}::uuid and note.body = ${validated.body}
            and ${mentionSelection(sql`note.id`)} = ${JSON.stringify(mentions)}::jsonb
      ) saved) as note
      from merchants merchant
      where merchant.id = ${merchantId}::uuid and merchant.organization_id = ${actor.organizationId}::uuid
        and exists (select 1 from merchants where merchants.id = merchant.id
          and ${merchantVisibility({ organization: { id: actor.organizationId }, user: { id: actor.userId } })})
    `);
    if (!rows[0]) return { ok: false, error: "denied", message: "Merchant not found." };
    if (rows[0].note) return { ok: true, note: rows[0].note, editable: rows[0].editable };
    if (!rows[0].editable) return { ok: false, error: "read_only", message: "Merchant notes are read-only for your current access." };
    if (recipientRejected && !rows[0].conflict) return { ok: false, error: "invalid", message: "A selected teammate no longer has access. Remove or choose the mention again." };
    if (!uncertain) return { ok: false, error: "denied", message: "Note could not be saved." };
  } catch { /* An exception does not establish rollback. Retain the request. */ }
  return { ok: false, error: "unconfirmed", message: "Couldn’t confirm this note. Try again to check the same save." };
}
