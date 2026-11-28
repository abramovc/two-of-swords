import "server-only";
import { credentialName } from "./credential-name";
import { credentialOverview, issueCredential, acknowledgeCredential, revokeCredential, renameCredential } from "./credentials";
import { personalIntegration } from "./personal-provisioning";
import { personalCredentialManager } from "./personal-manager";
import { authorizePersonal, isPrincipal } from "./personal-identity";
import { getPartnerRuntime } from "./runtime";
import { PartnerAccessDenied, validCallerId } from "./authority";
import { personalAction, type PersonalCommand, type PersonalRequest } from "./personal-contract";
import type { CredentialOverview, CredentialResult } from "./credential-contract";

export function parsePersonalCommand(value: unknown): PersonalCommand {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new PartnerAccessDenied();
  const c=value as Record<string,unknown>;
  if (Object.keys(c).some(k=>!['action','page','attemptId','predecessorKeyId','name'].includes(k)) || !personalAction(c.action) ||
    (c.page!==undefined && (!Number.isSafeInteger(c.page) || Number(c.page)<0 || Number(c.page)>1000000)) ||
    (c.action!=='overview' && (typeof c.attemptId!=='string' || !validCallerId(c.attemptId))) ||
    (c.predecessorKeyId!=null && (typeof c.predecessorKeyId!=='string' || c.predecessorKeyId.length>200))) throw new PartnerAccessDenied();
  if (('name' in c && !['issue','rename'].includes(c.action)) || (c.action==='rename' && (!('name' in c) || c.predecessorKeyId!==undefined || c.page!==undefined))) throw new PartnerAccessDenied();
  const name = 'name' in c ? credentialName(c.name) : undefined;
  return { ...('name' in c ? {name} : {}), action:c.action, page:c.page as number|undefined, attemptId:(c.attemptId as string|undefined)?.toLowerCase(), predecessorKeyId:c.predecessorKeyId as string|null|undefined };
}
export function parsePersonalRequest(value: unknown): PersonalRequest {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new PartnerAccessDenied();
  const r=value as PersonalRequest;
  if (Object.keys(r).some(k=>!['actor','owner','cleanup','command'].includes(k)) || !isPrincipal(r.actor) || !isPrincipal(r.owner) || typeof r.cleanup!=='boolean') throw new PartnerAccessDenied();
  return {...r,command:parsePersonalCommand(r.command)};
}
export async function executePersonalCredential(request: PersonalRequest): Promise<CredentialOverview|CredentialResult> {
  const env=getPartnerRuntime()?.environment; if (!env) throw new PartnerAccessDenied();
  const {command:c}=request;
  if (request.cleanup && !['overview','check','revoke'].includes(c.action)) throw new PartnerAccessDenied();
  const eligibility=await authorizePersonal(request.actor,request.owner,request.cleanup,c.action==='issue'||c.action==='acknowledge');
  const canProvision=c.action!=='rename' && !request.cleanup && (env==='sandbox'||eligibility.approved);
  let callerId:string;
  try { callerId=await personalIntegration(request,canProvision); }
  catch(error) {
    if (error instanceof PartnerAccessDenied && c.action==='overview' && !request.cleanup && env==='production' && !eligibility.approved)
      return {organization:'Personal integration',callerId:'',environment:env,canIssue:false,credentials:[],hasMore:false,approvalRequired:true};
    throw error;
  }
  const manager=personalCredentialManager(request);
  switch(c.action) {
    case 'overview': {
      const overview=await credentialOverview(callerId,c.page??0,manager);
      const current=await authorizePersonal(request.actor,request.owner,request.cleanup,false);
      return {...overview, canIssue:overview.canIssue&&!request.cleanup&&(env==='sandbox'||current.approved),
        approvalRequired:env==='production'&&!current.approved};
    }
    case 'issue': return issueCredential(callerId,c.attemptId!,c.predecessorKeyId??null,manager,c.name??null);
    case 'rename': return renameCredential(callerId,c.attemptId!,c.name??null,manager);
    case 'acknowledge': return acknowledgeCredential(callerId,c.attemptId!,manager);
    case 'check': return revokeCredential(callerId,c.attemptId!,true,manager);
    case 'revoke': return revokeCredential(callerId,c.attemptId!,false,manager);
  }
}
