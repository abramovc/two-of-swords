import { withCredentialTiming, credentialPhase } from "@/modules/partner-access/credential-timing";
import { InvalidCredentialName } from "@/modules/partner-access/credential-name";
import { currentProductionPrincipal, productionEligibility, samePrincipal } from "@/modules/partner-access/personal-identity";
import { parsePersonalCommand, executePersonalCredential } from "@/modules/partner-access/personal-credentials";
import { personalEnvironment, type PersonalRequest } from "@/modules/partner-access/personal-contract";
import { callService, personalReply, readSmallJson, serviceConfig } from "@/modules/partner-access/personal-service";
import { withPartnerRequest, PartnerAccessDenied, partnerTransaction, validCallerId } from "@/modules/partner-access/authority";
import type { CredentialOverview, CredentialResult } from "@/modules/partner-access/credential-contract";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export function POST(request:Request) {
  return withCredentialTiming(() => withPartnerRequest(() => handle(request)));
}
async function handle(request:Request) {
  try {
    if (request.headers.get('origin')!==new URL(request.url).origin) throw new PartnerAccessDenied();
    const actor=await credentialPhase("gateway_auth", () => currentProductionPrincipal());
    const {value}=await readSmallJson(request);
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new PartnerAccessDenied();
    const {environment,cleanupOwnerUserId,...command}=value as Record<string,unknown>;
    if (!personalEnvironment(environment)) throw new PartnerAccessDenied();
    const parsed=parsePersonalCommand(command);
    let owner=actor; const cleanup=cleanupOwnerUserId!==undefined;
    if (cleanup) {
      if (typeof cleanupOwnerUserId!=='string' || !validCallerId(cleanupOwnerUserId) || !(await productionEligibility(actor)).admin || !['overview','check','revoke'].includes(parsed.action)) throw new PartnerAccessDenied();
      const {rows}=await partnerTransaction(db=>db.query(`select clerk_user_id from users where id=$1`,[cleanupOwnerUserId]));
      if (!rows[0]?.clerk_user_id) throw new PartnerAccessDenied();
      owner={...actor,userId:cleanupOwnerUserId,clerkUserId:rows[0].clerk_user_id};
    }
    const input:PersonalRequest={actor,owner,cleanup,command:parsed};
    const result=environment==='sandbox' ? await callService<CredentialOverview|CredentialResult>('credentials',input) : await executePersonalCredential(input);
    // The gateway is another secret-delivery boundary. Do not forward after identity/authority loss.
    if (!samePrincipal(actor,await credentialPhase("gateway_final", () => currentProductionPrincipal()))) throw new PartnerAccessDenied();
    const now=await productionEligibility(actor);
    if (!now.active || (cleanup && !now.admin) || (!cleanup && environment==='production' && ['issue','acknowledge'].includes(parsed.action) && !now.approved)) throw new PartnerAccessDenied();
    const body='credentials' in result ? {...result,apiBaseUrl:(environment==='sandbox'?serviceConfig('credentials').origin:new URL(request.url).origin)+'/api/v1'} : result;
    return personalReply(body,'status' in result && result.status==='review'?409:200);
  } catch(error) { if (error instanceof InvalidCredentialName) return personalReply({status:"invalid-name",message:error.message},400); return personalReply({status:error instanceof PartnerAccessDenied?'denied':'review'},error instanceof PartnerAccessDenied?403:409); }
}
