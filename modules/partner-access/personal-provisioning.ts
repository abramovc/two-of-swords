import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import { randomUUID } from "node:crypto";
import { partnerTransaction, PartnerAccessDenied, PARTNER_CAPABILITIES } from "./authority";
import { getPartnerRuntime } from "./runtime";
import { authorizePersonal, ensurePrincipal, productionEligibility } from "./personal-identity";
import type { PersonalRequest } from "./personal-contract";

type Reservation = { id: string; correlation_id: string; state: string; caller_id: string | null };
const marker = "paylinePersonalIntegration";
export async function personalIntegration(request: PersonalRequest, allowProvision = true): Promise<string> {
  const runtime = getPartnerRuntime(); if (!runtime) throw new PartnerAccessDenied();
  await authorizePersonal(request.actor, request.owner, request.cleanup, false);
  const reservation = await partnerTransaction(async db => {
    const principal = await ensurePrincipal(db, request.owner);
    if (allowProvision && !request.cleanup) await db.query(`insert into partner_personal_integrations(owner_principal_id,environment,clerk_issuer)
      values($1,$2,$3) on conflict do nothing`, [principal,runtime.environment,runtime.issuer]);
    const { rows } = await db.query<Reservation>(`select id,correlation_id,state,caller_id from partner_personal_integrations
      where owner_principal_id=$1 and environment=$2 and clerk_issuer=$3 for update`, [principal,runtime.environment,runtime.issuer]);
    if (rows.length !== 1) throw new PartnerAccessDenied(); return rows[0];
  });
  if (reservation.caller_id) return reservation.caller_id;
  if (!allowProvision || request.cleanup) throw new Error("Integration setup needs review");
  const dispatch = await partnerTransaction(async db => {
    const result = await db.query(`update partner_personal_integrations set state='pending',updated_at=now()
      where id=$1 and state='reserved' returning id`, [reservation.id]);
    return result.rowCount === 1;
  });
  const matches = (org: { privateMetadata: Record<string, unknown> }) => {
    const value = org.privateMetadata[marker];
    return value === `${reservation.id}:${reservation.correlation_id}:${request.owner.issuer}`;
  };
  type Organization = Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>["organizations"]["createOrganization"]>>;
  let organization: Organization | undefined;
  let providerInvoked = false, providerRejectedCreate = false;
  try {
    const provider = (await clerkClient()).organizations;
    if (dispatch) {
      await authorizePersonal(request.actor, request.owner, false, false);
      providerInvoked = true;
      try {
        organization = await provider.createOrganization({ name: `Integration ${reservation.id}`,
          privateMetadata: { [marker]: `${reservation.id}:${reservation.correlation_id}:${request.owner.issuer}` } });
      } catch (error) {
        providerRejectedCreate = isClerkAPIResponseError(error) && error.errors.length > 0 &&
          [400,401,403,404,422,429].includes(error.status);
        throw error;
      }
    } else {
      // Correlation is private application intent, never a mutable display name.
      const found: Organization[] = []; const seen = new Set<string>(); let total: number | undefined;
      for (let offset=0; offset<1000; offset+=100) {
        const page = await provider.getOrganizationList({ limit:100, offset });
        if (page.totalCount>1000 || (total !== undefined && total !== page.totalCount)) throw new Error("Integration inventory needs review");
        total=page.totalCount;
        for (const org of page.data) { if (seen.has(org.id)) throw new Error("Integration inventory changed"); seen.add(org.id); if (matches(org)) found.push(org); }
        if (seen.size>=page.totalCount) break;
        if (!page.data.length) throw new Error("Incomplete integration inventory");
      }
      if (found.length !== 1) throw new Error("Integration setup needs review");
      organization=found[0];
    }
  } catch {
    // Only the invocation which won durable dispatch knows it did not invoke
    // create (including client setup/auth failure), or got a definite rejection.
    // An observer or a timed-out/crashed create can never reset a pending intent.
    if (dispatch && (!providerInvoked || providerRejectedCreate)) {
      try {
        await partnerTransaction(db => db.query(`update partner_personal_integrations set state='reserved',updated_at=now()
          where id=$1 and state='pending' and caller_id is null`, [reservation.id]));
      } catch { /* Unknown cleanup stays pending; reconcile, never assume reset. */ }
    }
    throw new Error("Integration setup needs review");
  }
  if (!organization || !matches(organization)) throw new Error("Integration setup needs review");
  const orgId=organization.id;
  await authorizePersonal(request.actor,request.owner,false,false);
  return partnerTransaction(async db => {
    if (runtime.environment === 'production') {
      // Same first lock as approval/disablement. An approval writer either sees
      // the committed binding, or finishes before we read the grant here.
      await db.query(`select m.id from organization_memberships m join organizations o on o.id=m.organization_id
        where m.user_id=$1 and o.slug='two-of-swords-internal' for update of m`, [request.owner.userId]);
      if (!(await productionEligibility(request.owner, db)).active) throw new PartnerAccessDenied();
    }
    const { rows } = await db.query<Reservation>(`select id,correlation_id,state,caller_id from partner_personal_integrations where id=$1 for update`,[reservation.id]);
    if (rows[0]?.caller_id) return rows[0].caller_id;
    if (rows[0]?.state !== 'pending') throw new PartnerAccessDenied();
    const tenant=randomUUID(), binding=randomUUID(), caller=randomUUID();
    await db.query(`insert into organizations(id,name,slug) values($1,$2,$3)`,[tenant,"Personal integration",`personal-${reservation.id}`]);
    // Production grant is synchronized from canonical authority below, never inferred from role.
    await db.query(`insert into partner_bindings(id,environment,clerk_issuer,clerk_organization_id,organization_id,enabled)
      values($1,$2,$3,$4,$5,true)`,[binding,runtime.environment,runtime.issuer,orgId,tenant]);
    await db.query(`insert into partner_callers(id,binding_id,enabled,capabilities) values($1,$2,true,$3)`,[caller,binding,PARTNER_CAPABILITIES]);
    await db.query(`update partner_personal_integrations set state='ready',caller_id=$2,updated_at=now() where id=$1`,[reservation.id,caller]);
    if (runtime.environment==='production') await db.query(`update partner_bindings b
      set production_approved_at=g.approved_at,production_approved_by_user_id=g.approved_by_user_id
      from partner_personal_grants g join organization_memberships m on m.user_id=g.user_id
      join organizations o on o.id=m.organization_id
      where b.id=$1 and g.user_id=$2 and m.status='active' and o.slug='two-of-swords-internal'`,[binding,request.owner.userId]);
    return caller;
  }, {lockTimeoutMs:5000,statementTimeoutMs:15000});
}
