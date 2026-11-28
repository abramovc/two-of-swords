import { recordCredentialPhase } from "./credential-timing";
import "server-only";
import { credentialName, InvalidCredentialName } from "./credential-name";
import { clerkClient } from "@clerk/nextjs/server";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import type { PoolClient } from "@neondatabase/serverless";
import { hasProductionApproval, PartnerAccessDenied, partnerTransaction, validCallerId, type PartnerTarget } from "./authority";
import { withCredentialManager, type CredentialManager } from "./credential-manager";
import { ATTEMPT_CLAIM, CALLER_CLAIM, type CredentialOverview, type CredentialResult,
  type CredentialState } from "./credential-contract";

type ProviderKey = Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>["apiKeys"]["get"]>>;
type Operation = {
  name: string | null;
  id: string; caller_id: string; actor_user_id: string | null; actor_principal_id: string | null; clerk_actor_id: string;
  environment: string; clerk_issuer: string; subject: string; scopes: string[];
  predecessor_key_id: string | null; provider_key_id: string | null; state: CredentialState;
  created_at: Date | string; delivered_at: Date | string | null;
};

// Custom enum-array OIDs are not decoded by the runtime driver. Project a
// built-in text[] so provider requests and JSON metadata receive real arrays.
const operationColumns = `name, id, caller_id, actor_user_id, actor_principal_id, clerk_actor_id, environment,
  clerk_issuer, subject, scopes::text[] as scopes, predecessor_key_id, provider_key_id,
  state, created_at, delivered_at`;

function inScope(row: Operation, target: PartnerTarget) {
  return row.caller_id === target.callerId && row.subject === target.clerkOrganizationId &&
    row.environment === target.environment && row.clerk_issuer === target.clerkIssuer;
}

export function keyMatchesOperation(key: Pick<ProviderKey, "id" | "subject" | "claims" | "scopes">,
  row: Pick<Operation, "id" | "caller_id" | "subject" | "provider_key_id" | "scopes">) {
  return (!row.provider_key_id || row.provider_key_id === key.id) && key.subject === row.subject &&
    key.claims?.[CALLER_CLAIM] === row.caller_id && key.claims?.[ATTEMPT_CLAIM] === row.id;
}

async function operation(db: PoolClient, manager: CredentialManager, id: string) {
  if (!validCallerId(id)) throw new PartnerAccessDenied();
  const { rows } = await db.query<Operation>(`select ${operationColumns} from partner_credential_operations
    where id = $1 and caller_id = $2 for update`, [id, manager.target.callerId]);
  if (rows.length !== 1 || !inScope(rows[0], manager.target)) throw new PartnerAccessDenied();
  return rows[0];
}

function sameActor(row: Operation, manager: CredentialManager) {
  return manager.principalId ? row.actor_principal_id === manager.principalId :
    row.actor_principal_id === null && row.actor_user_id === manager.userId;
}

async function ownedKey(row: Operation) {
  if (!row.provider_key_id) throw new PartnerAccessDenied();
  const key = await (await clerkClient()).apiKeys.get(row.provider_key_id);
  if (!keyMatchesOperation(key, row)) throw new PartnerAccessDenied();
  return key;
}

// Do not forward SDK errors/objects: they may include secrets or request details.
export async function safeCredentialOperation(run: () => Promise<CredentialResult>): Promise<CredentialResult> {
  try { return await run(); }
  catch (error) {
    return error instanceof InvalidCredentialName ? { status: "invalid-name", message: error.message } : error instanceof PartnerAccessDenied ? { status: "denied" } : { status: "review" };
  }
}

/** Optional in-process measurements: durations only, never serialized with credentials. */
export type CredentialOverviewTimings = Partial<Record<"totalMs" | "queryMs" | "providerMs" | "recheckMs" | "authorizationAndTransactionMs", number>>;

export async function credentialOverview(callerId: string, page = 0, authorize = withCredentialManager,
  timings?: CredentialOverviewTimings): Promise<CredentialOverview> {
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000000) throw new PartnerAccessDenied();
  const started = Date.now();
  let queryMs = 0, providerMs = 0, recheckMs = 0;
  try { return await authorize(callerId, "manage", async (db, manager, recheck) => {
    const { target } = manager;
    const queryStarted = Date.now();
    const { rows } = await db.query<Operation>(`select ${operationColumns} from partner_credential_operations
      where caller_id = $1 order by (state in ('reserved', 'pending', 'issued', 'revoking')) desc, created_at desc, id
      limit 21 offset $2`, [callerId, page * 20]);
    const pending = await db.query<{ unresolved: boolean }>(`select exists(select 1 from partner_credential_operations
      where caller_id = $1 and state in ('reserved', 'pending', 'issued', 'revoking')) as unresolved`, [callerId]);
    queryMs = Date.now() - queryStarted;
    const visible = rows.slice(0, 20);
    // Validate the whole page before dispatching any provider read.
    for (const row of visible) if (!inScope(row, target)) throw new PartnerAccessDenied();
    const keys: Array<ProviderKey | null> = new Array(visible.length);
    let next = 0;
    const providerStarted = Date.now();
    // Only independent metadata reads overlap. All started workers settle before
    // throwing, so no provider work escapes the existing transaction/lock lifetime.
    const workers = await Promise.allSettled(Array.from({ length: Math.min(4, visible.length) }, async () => {
      while (next < visible.length) {
        const index = next++;
        const row = visible[index];
        keys[index] = row.provider_key_id ? await ownedKey(row) : null;
      }
    }));
    providerMs = Date.now() - providerStarted;
    for (const result of workers) if (result.status === "rejected") throw result.reason;
    const credentials: CredentialOverview["credentials"] = visible.map((row, index) => {
      const key = keys[index];
      return { name: row.name, attemptId: row.id, keyId: row.provider_key_id, createdAt: new Date(row.created_at).toISOString(),
        state: row.state, predecessorKeyId: row.predecessor_key_id, scopes: key ? key.scopes.filter(scope => row.scopes.includes(scope)) : row.scopes,
        status: row.state === "abandoned" ? "Not issued" : key?.revoked ? "Revoked" : key?.expired ? "Expired" : row.state === "delivered" && key ? "Active" : "Needs review" };
    });
    const recheckStarted = Date.now();
    try { await recheck(); } finally { recheckMs = Date.now() - recheckStarted; }
    return { organization: target.organizationName, callerId: target.callerId, environment: target.environment,
      canIssue: target.callerEnabled && target.bindingEnabled && hasProductionApproval(target) &&
        target.capabilities.length > 0 && !pending.rows[0].unresolved, credentials, hasMore: rows.length > 20 };
  }); } finally {
    const totalMs = Date.now() - started;
    recordCredentialPhase("overview_sql", queryMs);
    recordCredentialPhase("overview_provider", providerMs);
    recordCredentialPhase("overview_recheck", recheckMs);
    if (timings) Object.assign(timings, { totalMs, queryMs, providerMs, recheckMs,
      authorizationAndTransactionMs: totalMs - queryMs - providerMs - recheckMs });
  }
}

export async function issueCredential(callerId: string, attemptId: string, predecessorKeyId: string | null, authorize = withCredentialManager, name: string | null = null): Promise<CredentialResult> {
  const requestedName = credentialName(name);
  if (!validCallerId(attemptId)) throw new PartnerAccessDenied();
  // This commit is deliberately separate from the external effect. A repeated
  // request may observe/reconcile this attempt but can never invoke create again.
  const reserved = await authorize(callerId, "issue", async (db, manager) => {
    const { target } = manager;
    const existing = await db.query(`select id from partner_credential_operations
      where id = $1 or (caller_id = $2 and state in ('reserved', 'pending', 'issued', 'revoking')) limit 1`, [attemptId, callerId]);
    if (existing.rows.length) return false;
    if (!target.capabilities.length) throw new PartnerAccessDenied();
    let reservedName = requestedName;
    if (predecessorKeyId) {
      const { rows } = await db.query<Operation>(`select ${operationColumns} from partner_credential_operations
        where caller_id = $1 and provider_key_id = $2 and state = 'delivered'`, [callerId, predecessorKeyId]);
      if (rows.length !== 1 || !inScope(rows[0], target)) throw new PartnerAccessDenied();
      const predecessor = await ownedKey(rows[0]);
      if (predecessor.revoked || predecessor.expired) throw new PartnerAccessDenied();
      reservedName = rows[0].name ?? null;
    }
    await db.query(`insert into partner_credential_operations
      (id, caller_id, actor_user_id, clerk_actor_id, environment, clerk_issuer, subject, scopes, predecessor_key_id, actor_principal_id, name)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [attemptId, callerId, manager.userId, manager.clerkUserId,
      target.environment, target.clerkIssuer, target.clerkOrganizationId, target.capabilities, predecessorKeyId, manager.principalId ?? null, reservedName]);
    return true;
  });
  if (!reserved) return { status: "review" };
  let providerInvoked = false;
  let providerRejectedCreate = false;
  try {
    // Commit dispatch intent before any provider call. A check can safely abandon
    // a reservation, but never treats an empty inventory as proof against a
    // possibly dispatched create. Only this fresh invocation owns dispatch.
    const dispatched = await authorize(callerId, "issue", async (db, manager) => {
      const row = await operation(db, manager, attemptId);
      if (row.state !== "reserved" || !sameActor(row, manager)) return false;
      await db.query(`update partner_credential_operations set state = 'pending', updated_at = now()
        where id = $1`, [attemptId]);
      return true;
    });
    if (!dispatched) return { status: "review" };
    return await authorize(callerId, "issue", async (db, manager, recheck) => {
      const row = await operation(db, manager, attemptId);
      if (row.state !== "pending" || row.provider_key_id || !sameActor(row, manager)) return { status: "review" };
      const provider = (await clerkClient()).apiKeys;
      providerInvoked = true;
      let key: ProviderKey;
      try {
        key = await provider.create({
          name: `Integration ${manager.target.callerId} / ${attemptId}`, subject: row.subject,
          ...(manager.principalId ? {} : { createdBy: manager.clerkUserId }), scopes: row.scopes,
          claims: { [CALLER_CLAIM]: row.caller_id, [ATTEMPT_CLAIM]: attemptId },
        });
      } catch (error) {
        // A typed rejection of this create request is not an uncertain success.
        // Exclude timeouts, conflicts, server/network errors and all subsequent
        // local/authorization failures. None may authorize a second create.
        providerRejectedCreate = isClerkAPIResponseError(error) && error.errors.length > 0 &&
          [400, 401, 403, 404, 422, 429].includes(error.status);
        throw error;
      }
      if (!keyMatchesOperation(key, row) || !key.secret || key.revoked || key.expired ||
        key.scopes.length !== row.scopes.length || !row.scopes.every(scope => key.scopes.includes(scope))) throw new Error("Unconfirmed issuance");
      await recheck();
      await db.query(`update partner_credential_operations set provider_key_id = $2, state = 'issued', updated_at = now()
        where id = $1`, [attemptId, key.id]);
      // withCredentialManager commits before returning this sole secret response.
      return { status: "issued", attemptId, secret: key.secret };
    });
  } catch (error) {
    if (!providerInvoked || providerRejectedCreate) {
      // Only this request knows create was not invoked or was explicitly rejected.
      // Closing its own intent
      // grants no access and is safe even if its manager authorization was lost.
      // A failed cleanup leaves evidence fail-closed; never retry provider create.
      try {
        await partnerTransaction(async db => {
          await db.query("select pg_advisory_xact_lock(hashtextextended($1, 906))", [callerId]);
          await db.query(`update partner_credential_operations set state = 'abandoned', updated_at = now()
            where id = $1 and caller_id = $2 and provider_key_id is null and state in ('reserved', 'pending')`,
          [attemptId, callerId]);
        });
      } catch { /* Preserve the original outcome and the unresolved evidence. */ }
    }
    throw error;
  }
}

/** The UI acknowledges receipt, not clipboard success. No response replays a secret. */
export async function acknowledgeCredential(callerId: string, attemptId: string, authorize = withCredentialManager): Promise<CredentialResult> {
  return authorize(callerId, "issue", async (db, manager, recheck) => {
    const row = await operation(db, manager, attemptId);
    if (!sameActor(row, manager) || !["issued", "delivered"].includes(row.state)) return { status: "review" };
    const key = await ownedKey(row);
    if (key.revoked || key.expired) return { status: "review" };
    await recheck();
    await db.query(`update partner_credential_operations set state = 'delivered',
      delivered_at = coalesce(delivered_at, now()), updated_at = now() where id = $1`, [attemptId]);
    return { status: "complete" };
  });
}

/** Find only backend-correlated keys; mutable names/descriptions are never authority. */
async function findCreatedKey(row: Operation) {
  const provider = (await clerkClient()).apiKeys;
  const matches: ProviderKey[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await provider.list({ subject: row.subject, includeInvalid: true, limit: 100, offset });
    if (page.totalCount > 1000) throw new Error("Inventory exceeds reconciliation bound");
    if (total !== undefined && page.totalCount !== total) throw new Error("Inventory changed during reconciliation");
    total = page.totalCount;
    for (const key of page.data) {
      if (seen.has(key.id)) throw new Error("Inventory changed during reconciliation");
      seen.add(key.id);
      if (keyMatchesOperation(key, row)) matches.push(key);
    }
    if (seen.size >= page.totalCount) return matches.length === 1 ? matches[0] : null;
    if (!page.data.length) throw new Error("Incomplete inventory");
  }
  throw new Error("Incomplete inventory");
}

export async function revokeCredential(callerId: string, attemptId: string, reconcileOnly = false, authorize = withCredentialManager): Promise<CredentialResult> {
  const intent = await authorize(callerId, "manage", async (db, manager, recheck) => {
    const row = await operation(db, manager, attemptId);
    if (row.state === "abandoned" || row.state === "revoked" || (reconcileOnly && row.state === "delivered")) return "complete";
    if (row.state === "reserved") {
      // The dispatching request must acquire the same lock and observe this
      // terminal state before it could call Clerk.
      await db.query(`update partner_credential_operations set state = 'abandoned', updated_at = now()
        where id = $1`, [attemptId]);
      return "complete";
    }
    const key = row.provider_key_id ? await ownedKey(row) : await findCreatedKey(row);
    // Zero matches cannot rule out delayed completion of a timed-out create.
    if (!key) return "review";
    await recheck();
    await db.query(`update partner_credential_operations set provider_key_id = $2, state = 'revoking',
      revoke_requested_at = coalesce(revoke_requested_at, now()), revoked_by_user_id = case when revoke_requested_at is null then $3 else revoked_by_user_id end,
      revoked_by_principal_id = case when revoke_requested_at is null then $4 else revoked_by_principal_id end,
      updated_at = now() where id = $1`, [attemptId, key.id, manager.userId, manager.principalId ?? null]);
    return "revoke";
  });
  if (intent !== "revoke") return { status: intent };
  return authorize(callerId, "manage", async (db, manager, recheck) => {
    const row = await operation(db, manager, attemptId);
    if (row.state === "revoked") return { status: "complete" };
    if (row.state !== "revoking") return { status: "review" };
    let key = await ownedKey(row);
    if (!key.revoked) key = await (await clerkClient()).apiKeys.revoke({ apiKeyId: key.id, revocationReason: "Authorized integration credential revocation" });
    if (!keyMatchesOperation(key, row) || !key.revoked) throw new Error("Unconfirmed revocation");
    await recheck();
    await db.query(`update partner_credential_operations set state = 'revoked', revoked_at = coalesce(revoked_at, now()),
      updated_at = now() where id = $1`, [attemptId]);
    return { status: "complete" };
  });
}

/** Name setter only: no provider mutation, lifecycle transition or provisioning. */
export async function renameCredential(callerId: string, attemptId: string, value: string | null, authorize = withCredentialManager): Promise<CredentialResult> {
  const name = credentialName(value);
  return authorize(callerId, "manage", async (db, manager, recheck) => {
    const row = await operation(db, manager, attemptId);
    if (!row.provider_key_id) throw new PartnerAccessDenied();
    await recheck();
    await db.query(`update partner_credential_operations set name = $2, updated_at = now() where id = $1`, [row.id, name]);
    // Recheck before the transaction commits; a lost response remains uncertain.
    await recheck();
    return { status: "renamed", attemptId: row.id, name };
  });
}
