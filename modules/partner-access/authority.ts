import { credentialPhase } from "./credential-timing";
import { AsyncLocalStorage } from "node:async_hooks";
import "server-only";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import { getPartnerRuntime, type PartnerRuntime } from "./runtime";

export type PartnerCapability = "applications:create" | "applications:read" |
  "applications:handoff:reissue" | "applications:eligible-users:read";
export const PARTNER_CAPABILITIES: readonly PartnerCapability[] = [
  "applications:create", "applications:read", "applications:handoff:reissue", "applications:eligible-users:read"
];
export class PartnerAccessDenied extends Error {
  constructor() { super("Partner access unavailable."); }
}
export type PartnerTarget = {
  callerId: string; bindingId: string; organizationId: string;
  organizationName: string; environment: "sandbox" | "production";
  clerkIssuer: string; clerkOrganizationId: string;
};
export type CallerAuthority = PartnerTarget & {
  productionApprovedAt: Date | null; capabilities: PartnerCapability[];
  callerEnabled: boolean; bindingEnabled: boolean;
};
export function hasProductionApproval(target: Pick<CallerAuthority, "environment" | "productionApprovedAt">) {
  return target.environment === "sandbox" || target.productionApprovedAt != null;
}
export function validCallerId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
export type PartnerTransactionBounds = { lockTimeoutMs: number; statementTimeoutMs: number };
const requestPool = new AsyncLocalStorage<{pool?: Pool}>();

/** Credential requests may reuse a connection only after its transaction ends.
 * No connections survive the request; independent requests never share clients.
 * Two clients allow the existing manager transaction's nested eligibility check.
 */
export function withPartnerRequest<T>(run: () => Promise<T>): Promise<T> {
  return requestPool.run({}, async () => {
    try { return await run(); }
    finally { await credentialPhase("db_close", async () => requestPool.getStore()!.pool?.end()).catch(() => undefined); }
  });
}

export async function partnerTransaction<T>(run: (db: PoolClient) => Promise<T>, bounds?: PartnerTransactionBounds): Promise<T> {
  const scope = requestPool.getStore();
  let pool = scope?.pool;
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: scope ? 2 : 1 });
    pool.on("error", () => undefined);
    if (scope) scope.pool = pool;
  }
  const connectionPool = pool;
  try {
    const db = await credentialPhase("db_connect", () => connectionPool.connect());
    let failed = false;
    try {
      await credentialPhase("db_begin", () => db.query("begin"));
      if (bounds) await db.query("select set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)",
        [`${bounds.lockTimeoutMs}ms`, `${bounds.statementTimeoutMs}ms`]);
      const result = await credentialPhase("db_work", () => run(db));
      await credentialPhase("db_finish", () => db.query("commit"));
      return result;
    } catch (error) {
      failed = true;
      await credentialPhase("db_finish", () => db.query("rollback")).catch(() => undefined);
      // No automatic retry or compensation after an ambiguous COMMIT.
      throw error;
    } finally { db.release(failed); } // Never reuse a failed/ambiguous transaction's client.
  } finally { if (!scope) await credentialPhase("db_close", () => connectionPool.end()).catch(() => undefined); }
}
export async function lockCaller(db: PoolClient, callerId: string, runtime: PartnerRuntime,
  allowDisabledForManagement = false): Promise<CallerAuthority> {
  if (!validCallerId(callerId)) throw new PartnerAccessDenied();
  const { rows } = await db.query<CallerAuthority>(`
    select c.id as "callerId", b.id as "bindingId", b.organization_id as "organizationId",
      o.name as "organizationName", b.environment, b.clerk_issuer as "clerkIssuer",
      b.clerk_organization_id as "clerkOrganizationId",
      b.production_approved_at as "productionApprovedAt", c.capabilities::text[] as capabilities,
      c.enabled as "callerEnabled", b.enabled as "bindingEnabled"
    from partner_callers c join partner_bindings b on b.id = c.binding_id
    join organizations o on o.id = b.organization_id
    where c.id = $1 and ($4 or (c.enabled and b.enabled)) and b.environment = $2
      and b.clerk_issuer = $3 and o.slug <> 'two-of-swords-internal'
    for share of c, b, o`, [callerId, runtime.environment, runtime.issuer, allowDisabledForManagement]);
  if (rows.length !== 1) throw new PartnerAccessDenied();
  return rows[0];
}

/** Future authenticated API adapter supplies a verified organization subject and
 * stable caller, not raw request claims. This does not authenticate/issue keys or
 * create an API route. Callback must use this same transaction for durable work.
 */
export async function withPartnerCallerCapability<T>(identity: {
  tokenType: "api_key"; issuer: string; subject: string; callerId: string;
}, capability: PartnerCapability, run: (db: PoolClient, target: PartnerTarget) => Promise<T>, bounds?: PartnerTransactionBounds): Promise<T> {
  const runtime = getPartnerRuntime();
  if (!runtime || identity.tokenType !== "api_key" || identity.issuer !== runtime.issuer ||
      !PARTNER_CAPABILITIES.includes(capability)) throw new PartnerAccessDenied();
  return partnerTransaction(async (db) => {
    const target = await lockCaller(db, identity.callerId, runtime);
    if (identity.subject !== target.clerkOrganizationId || !hasProductionApproval(target) ||
        !target.capabilities.includes(capability)) throw new PartnerAccessDenied();
    await (await import("./personal-identity")).assertPersonalCallerEligible(db, target.callerId);
    return run(db, target);
  }, bounds);
}
