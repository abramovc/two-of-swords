import "server-only";
import { Pool } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import {
  validMerchantOperation,
  type MerchantOperationInput,
  type MerchantOperationResult,
} from "./operations";

type Actor = { organizationId: string; userId: string };
const columns = {
  status: "status",
  waitingOn: "waiting_on",
  ownerUserId: "owner_user_id",
  assigneeUserId: "assignee_user_id",
  mid: "mid",
} as const;

/** Membership and record locks, current authority, revision check and history
 * belong to one transaction. Only the server-owned column allowlist enters SQL.
 */
export async function runMerchantOperation(
  database: ApplicationPromotionDatabase,
  actor: Actor,
  input: MerchantOperationInput,
): Promise<MerchantOperationResult> {
  if (!validMerchantOperation(input)) return { ok: false, error: "invalid" };
  const people =
    input.field === "ownerUserId" || input.field === "assigneeUserId";
  let committed = false;
  try {
    await database.query("begin");
    const memberships = await database.query<{ userId: string; role: string }>(
      `
      select user_id as "userId", role from organization_memberships
      where organization_id = $1 and user_id = any($2::uuid[]) and status = 'active'
      order by user_id for share`,
      [
        actor.organizationId,
        [actor.userId, ...(people && input.value ? [input.value] : [])],
      ],
    );
    const membership = memberships.rows.find(
      (row) => row.userId === actor.userId,
    );
    const admin = membership?.role === "admin";
    if (
      !membership ||
      (people &&
        (!admin ||
          (input.value &&
            !memberships.rows.some((row) => row.userId === input.value))))
    ) {
      await database.query("rollback");
      return { ok: false, error: "denied" };
    }
    if (input.field === "mid") await database.query(`select residual_lock_dependencies($1)`,[actor.organizationId]);
    const column = columns[input.field];
    const {
      rows: [merchant],
    } = await database.query<{
      value: string | null;
      reason: string | null;
      owner: string | null;
      assignee: string | null;
      revision: number;
      authority: number;
      status: string | null;
      origin: string;
      waiting_known: boolean;
      account: string | null;
    }>(
      `select ${column}::text as value, status_reason as reason, owner_user_id as owner,
      assignee_user_id as assignee, operational_revision as revision, account_authority_version as authority, legacy_account_id as account, status, record_origin as origin, exists(select 1 from merchant_operational_history h where h.merchant_id=merchants.id and h.field='waitingOn') as waiting_known from merchants
      where id = $1 and organization_id = $2 for update`,
      [input.merchantId, actor.organizationId],
    );
    if (
      !merchant ||
      (!admin &&
        merchant.owner !== actor.userId &&
        merchant.assignee !== actor.userId)
    ) {
      await database.query("rollback");
      return { ok: false, error: "denied" };
    }
    if (input.field === "mid" && merchant.authority > 0) {
      if (!input.requestId || !/^[0-9a-f-]{36}$/i.test(input.requestId)) { await database.query("rollback"); return {ok:false,error:"conflict"}; }
      const receipt=(await database.query<{matches:boolean;result:{changed:boolean}}>(`select input=$4::jsonb as matches,result from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3`,[actor.organizationId,actor.userId,input.requestId,JSON.stringify(input)])).rows[0];
      if (receipt) { await database.query("commit"); committed=true; return receipt.matches ? {ok:true,changed:receipt.result.changed} : {ok:false,error:"conflict"}; }
      if (!merchant.account || input.accountId !== merchant.account || !input.requestId || !/^[0-9a-f-]{36}$/i.test(input.requestId)) {
        await database.query("rollback"); return {ok:false,error:"conflict"};
      }
      const account=(await database.query<{version:number;identifier:string}>(`select version,identifier from merchant_accounts where id=$1 and organization_id=$2 and merchant_id=$3 and kind='processor' for update`,[merchant.account,actor.organizationId,input.merchantId])).rows[0];
      if (!account || account.version!==input.expectedAccountVersion || merchant.revision!==input.expectedRevision) { await database.query("rollback"); return {ok:false,error:"conflict"}; }
      // Clearing an association requires the explicit Admin correction action.
      if (input.value===null) { await database.query("rollback"); return {ok:false,error:"invalid"}; }
      if (merchant.value!==input.value) {
        await database.query(`update merchant_accounts set identifier=$2,version=version+1,updated_at=clock_timestamp() where id=$1`,[merchant.account,input.value]);
        await database.query(`update merchants set mid=$2,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1`,[input.merchantId,input.value]);
        await database.query(`insert into merchant_operational_history(organization_id,merchant_id,actor_user_id,field,previous_value,next_value) values($1,$2,$3,'mid',$4,$5)`,[actor.organizationId,input.merchantId,actor.userId,merchant.value,input.value]);
      }
      await database.query(`insert into residual_mutation_receipts(organization_id,actor_user_id,request_id,operation,input,result) values($1,$2,$3,'legacyMid',$4::jsonb,$5::jsonb)`,[actor.organizationId,actor.userId,input.requestId,JSON.stringify(input),JSON.stringify({changed:merchant.value!==input.value,before:{mid:merchant.value,accountVersion:account.version},after:{mid:input.value,accountVersion:account.version+(merchant.value!==input.value?1:0)}})]);
      await database.query("commit"); committed=true; return {ok:true,changed:merchant.value!==input.value};
    }
    if (input.field === "waitingOn" && merchant.status === null) { await database.query("rollback"); return {ok:false,error:"invalid"}; }
    const reason = input.field === "status" ? (input.reason ?? null) : null;
    if (
      !(input.field === "waitingOn" && merchant.origin === "minimal" && !merchant.waiting_known) &&
      merchant.value === input.value &&
      (input.field !== "status" || merchant.reason === reason)
    ) {
      await database.query("commit");
      committed = true;
      return { ok: true, changed: false };
    }
    if (merchant.revision !== input.expectedRevision) {
      await database.query("rollback");
      return { ok: false, error: "conflict" };
    }
    await database.query(
      `with changed as (
      update merchants set ${column} = $3${people ? "::uuid" : ""},
        ${input.field === "status" ? "status_reason = $4," : ""}
        operational_revision = operational_revision + 1, updated_at = greatest(updated_at, clock_timestamp())
      where id = $1 and organization_id = $2 returning id, organization_id, updated_at
    ) insert into merchant_operational_history
      (organization_id, merchant_id, actor_user_id, field, previous_value, next_value, previous_reason, next_reason, occurred_at)
      select organization_id, id, $5::uuid, $6, $7, $3::text, $8, $4::text, updated_at from changed`,
      [
        input.merchantId,
        actor.organizationId,
        input.value,
        reason,
        actor.userId,
        input.field,
        merchant.value,
        input.field === "status" ? merchant.reason : null,
      ],
    );
    await database.query("commit");
    committed = true;
    return { ok: true, changed: true };
  } catch (error) {
    // A missing COMMIT response is ambiguous. The UI refreshes before another
    // attempt; an unchanged retry is a no-op and a later conflicting edit wins.
    if (!committed) await database.query("rollback").catch(() => undefined);
    if (input.field === "mid" && error && typeof error === "object" &&
      "code" in error && error.code === "23505" &&
      "constraint" in error && error.constraint === "merchant_accounts_identity_uidx") {
      return { ok: false, error: "conflict" };
    }
    return { ok: false, error: "unconfirmed" };
  }
}

export async function writeMerchantOperation(
  actor: Actor,
  input: MerchantOperationInput,
) {
  if (!validMerchantOperation(input))
    return { ok: false, error: "invalid" } as const;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    const client = await pool.connect();
    try {
      return await runMerchantOperation(client, actor, input);
    } finally {
      client.release();
    }
  } catch {
    return { ok: false, error: "unconfirmed" } as const;
  } finally {
    await pool.end().catch(() => undefined);
  }
}
