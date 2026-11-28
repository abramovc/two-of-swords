import "server-only";
import { auth } from "@clerk/nextjs/server";
import { partnerMachineFromAuth } from "./machine-identity";
import { getPartnerRuntime } from "./runtime";
import { PartnerAccessDenied, withPartnerCallerCapability, type PartnerCapability, type PartnerTransactionBounds, type PartnerTarget } from "./authority";

export type PartnerMachineActor = { kind: "machine"; keyId: string; credentialOperationId: string };

export class PartnerUnauthenticated extends PartnerAccessDenied {}

export async function withAuthenticatedPartnerCapability<T>(capability: PartnerCapability,
  run: (db: import("@neondatabase/serverless").PoolClient, target: PartnerTarget, actor: PartnerMachineActor) => Promise<T>, bounds?: PartnerTransactionBounds): Promise<T> {
  const runtime = getPartnerRuntime();
  if (!runtime) throw new PartnerAccessDenied();
  const verified = await auth({ acceptsToken: "api_key" });
  if (!verified.isAuthenticated || verified.tokenType !== "api_key") throw new PartnerUnauthenticated();
  const identity = partnerMachineFromAuth(verified, capability);
  if (!identity) throw new PartnerAccessDenied();
  return withPartnerCallerCapability({ ...identity, tokenType: "api_key", issuer: runtime.issuer }, capability, async (db, target) => {
    const { rows } = await db.query(`select id from partner_credential_operations where id = $1 and caller_id = $2
      and provider_key_id = $3 and subject = $4 and clerk_issuer = $5 and environment = $6
      and state in ('issued', 'delivered') and $7 = any(scopes) for share`,
    [identity.attemptId, target.callerId, identity.keyId, identity.subject, runtime.issuer, runtime.environment, capability]);
    if (rows.length !== 1) throw new PartnerAccessDenied();
    return run(db, target, { kind: "machine", keyId: identity.keyId, credentialOperationId: identity.attemptId });
  }, bounds);
}
