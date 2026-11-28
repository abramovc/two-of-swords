import "server-only";
import { lockCaller, partnerTransaction, PartnerAccessDenied, hasProductionApproval } from "./authority";
import { getPartnerRuntime } from "./runtime";
import { authorizePersonal, ensurePrincipal } from "./personal-identity";
import type { PersonalRequest } from "./personal-contract";
import type { withCredentialManager } from "./credential-manager";

export function personalCredentialManager(request: PersonalRequest): typeof withCredentialManager {
  return async (callerId, purpose, run) => {
    const runtime=getPartnerRuntime(); if (!runtime) throw new PartnerAccessDenied();
    const check=() => authorizePersonal(request.actor,request.owner,request.cleanup,purpose==='issue');
    await check();
    return partnerTransaction(async db => {
      await db.query("select pg_advisory_xact_lock(hashtextextended($1,906))",[callerId]);
      const target=await lockCaller(db,callerId,runtime,purpose==='manage');
      const actorId=await ensurePrincipal(db,request.actor);
      const {rows}=await db.query(`select i.id from partner_personal_integrations i join partner_principals p on p.id=i.owner_principal_id
        where i.caller_id=$1 and p.source_issuer=$2 and p.source_user_id=$3 and p.source_clerk_user_id=$4
        for share of i,p`,[callerId,request.owner.issuer,request.owner.userId,request.owner.clerkUserId]);
      if (rows.length!==1 || (purpose==='issue' && !hasProductionApproval(target))) throw new PartnerAccessDenied();
      await check();
      return run(db,{target,userId:null,clerkUserId:request.actor.clerkUserId,principalId:actorId},async()=>{await check();});
    },{lockTimeoutMs:5000,statementTimeoutMs:15000});
  };
}
