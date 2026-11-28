import "server-only";
import { createHash } from "node:crypto";
import type { QueryResultRow } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, type ResidualActor } from "@/modules/residuals/foundation";
import type { PrimaryPartnerAssignment } from "@/modules/merchants/primary-partner";
import { uuid } from "@/modules/merchants/accounts";

export type PrimaryPartnerBackfill = {
  batch: string;
  organizationId: string;
  provenance: Record<string, unknown>;
  merchants: {
    merchantId: string;
    groupKey: string;
    partnerId: string;
    partnerKey: string;
    partnerName: string;
    partnerBusinessName: string | null;
    expectedOwnerUserId: string | null;
    expectedAssigneeUserId: string | null;
    expectedRevision: number;
    accounts: { id: string; provider: string; kind: string; namespace: string; identifier: string }[];
  }[];
};
const insist: (value: unknown, message: string) => asserts value = (value, message) => {
  if (!value) throw new Error(message);
};
export function primaryPartnerBackfillCommand(manifest: PrimaryPartnerBackfill, row: PrimaryPartnerBackfill["merchants"][number], sha256: string): PrimaryPartnerAssignment {
  const hash = createHash("sha256").update(`${manifest.batch}:${manifest.organizationId}:${row.merchantId}:${sha256}`).digest("hex");
  return {
    operation: "setPrimaryPartner",
    requestId: `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,
    merchantId: row.merchantId, partnerId: row.partnerId, expectedPartnerId: null,
    expectedRevision: row.expectedRevision,
    reason: `${manifest.batch}; frozen mapping SHA256 ${sha256}; r18 explicit primary relationship; group ${row.groupKey}; Partner ${row.partnerKey}`,
  };
}

/** Dedicated pinned connection. One whole-batch transaction; existing product
 * writer commits each effect+receipt into a savepoint, never a partial batch.
 * No import, identity creation, entitlement change or external side effect.
 */
export async function runPrimaryPartnerBackfill(db: Database, actor: ResidualActor, manifest: PrimaryPartnerBackfill, sha256: string, apply = false) {
  insist(actor.organizationId === manifest.organizationId && uuid(actor.userId), "actor scope mismatch");
  insist(/^[a-f0-9]{64}$/.test(sha256) && manifest.merchants.length > 0, "invalid manifest");
  insist(new Set(manifest.merchants.map(r => r.merchantId)).size === manifest.merchants.length, "duplicate Merchant");
  insist(new Set(manifest.merchants.flatMap(r => r.accounts.map(a => a.id))).size === manifest.merchants.reduce((n,r)=>n+r.accounts.length,0), "duplicate account");
  const ordered = [...manifest.merchants].sort((a,b)=>a.merchantId.localeCompare(b.merchantId));
  for (const r of ordered) insist(uuid(r.merchantId) && uuid(r.partnerId) && r.accounts.length && r.accounts.every(a=>uuid(a.id)) && Number.isSafeInteger(r.expectedRevision) && r.expectedRevision >= 0, "invalid mapping");
  try {
    await db.query("begin");
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='30s'");
    insist((await db.query(`select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin' for share`,[actor.organizationId,actor.userId])).rows.length, "Admin required");
    await db.query(`select residual_lock_dependencies($1)`,[actor.organizationId]);
    // Freeze all dependencies before validating or applying any assignment.
    await db.query(`select id from earnings_payees where organization_id=$1 and id=any($2::uuid[]) order by id for share`,[actor.organizationId,[...new Set(ordered.map(r=>r.partnerId))]]);
    await db.query(`select id from merchants where organization_id=$1 and id=any($2::uuid[]) order by id for update`,[actor.organizationId,ordered.map(r=>r.merchantId)]);
    await db.query(`select id from merchant_accounts where organization_id=$1 and merchant_id=any($2::uuid[]) order by id for share`,[actor.organizationId,ordered.map(r=>r.merchantId)]);
    const pending: PrimaryPartnerAssignment[] = [];
    let completed = 0;
    for (const row of ordered) {
      const command = primaryPartnerBackfillCommand(manifest,row,sha256);
      const state = (await db.query<{ primary: string | null; revision: number; owner: string | null; assignee: string | null }>(`select primary_partner_id as primary,operational_revision as revision,owner_user_id as owner,assignee_user_id as assignee from merchants where id=$1 and organization_id=$2`,[row.merchantId,actor.organizationId])).rows[0];
      insist(state && state.owner === row.expectedOwnerUserId && state.assignee === row.expectedAssigneeUserId, `Merchant identity/responsibility drift: ${row.groupKey}`);
      const partner=(await db.query<{ name:string; business_name:string|null }>(`select name,business_name from earnings_payees where id=$1 and organization_id=$2`,[row.partnerId,actor.organizationId])).rows[0];
      insist(partner && partner.name===row.partnerName && partner.business_name===row.partnerBusinessName, `Partner identity drift: ${row.partnerKey}`);
      const accounts=(await db.query<PrimaryPartnerBackfill["merchants"][number]["accounts"][number]>(`select id,provider,kind,namespace,identifier from merchant_accounts where merchant_id=$1 and organization_id=$2 order by id`,[row.merchantId,actor.organizationId])).rows;
      insist(accounts.length===row.accounts.length && accounts.every(a=>row.accounts.some(b=>Object.keys(a).every(k=>a[k as keyof typeof a]===b[k as keyof typeof b]))),`account identity drift: ${row.groupKey}`);
      const receipt=(await db.query<{ matches:boolean; result:{before:{primaryPartnerId:string|null;revision:number};after:{primaryPartnerId:string;revision:number}} }>(`select input=$4::jsonb as matches,result from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3`,[actor.organizationId,actor.userId,command.requestId,JSON.stringify(command)])).rows[0];
      if (receipt) {
        insist(receipt.matches && receipt.result.before.primaryPartnerId===null && receipt.result.before.revision===row.expectedRevision && receipt.result.after.primaryPartnerId===row.partnerId && receipt.result.after.revision===row.expectedRevision+1 && state.primary===row.partnerId && state.revision===row.expectedRevision+1, `receipt/state conflict: ${row.groupKey}`);
        completed++;
      } else {
        insist(state.primary===null && state.revision===row.expectedRevision, `assignment/revision conflict: ${row.groupKey}`);
        pending.push(command);
      }
    }
    if (!apply) {
      await db.query("rollback");
      return { mode:"preflight", total:ordered.length, completed, pending:pending.length };
    }
    const nested: Database = { async query<Row extends QueryResultRow>(sql: string, values?:unknown[]) {
      if(sql==="begin") return db.query<Row>("savepoint primary_partner_assignment");
      if(sql==="commit") return db.query<Row>("release savepoint primary_partner_assignment");
      if(sql==="rollback") return db.query<Row>("rollback to savepoint primary_partner_assignment");
      return db.query<Row>(sql,values);
    }};
    for (const command of pending) {
      const result=await runResidualMutation(nested,actor,command);
      insist(result.ok, `assignment unconfirmed; reconcile batch read-only: ${command.requestId}`);
    }
    await db.query("commit");
    return { mode:"completed", total:ordered.length, completed:ordered.length, changed:pending.length };
  } catch (error) {
    await db.query("rollback").catch(()=>undefined);
    // A failed COMMIT acknowledgement is ambiguous. Never retry here.
    throw error;
  }
}
