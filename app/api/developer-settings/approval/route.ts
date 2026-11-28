import { currentProductionPrincipal } from "@/modules/partner-access/personal-identity";
import { setPersonalProductionApproval } from "@/modules/partner-access/personal-approval";
import { personalReply, readSmallJson } from "@/modules/partner-access/personal-service";
import { PartnerAccessDenied, validCallerId } from "@/modules/partner-access/authority";
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request) {
  try {
    if(request.headers.get('origin')!==new URL(request.url).origin) throw new PartnerAccessDenied();
    const actor=await currentProductionPrincipal(), {value}=await readSmallJson(request);
    if(!value || typeof value!=='object' || Array.isArray(value)) throw new PartnerAccessDenied();
    const body=value as Record<string,unknown>;
    if(Object.keys(body).some(k=>!['ownerUserId','approved'].includes(k)) || typeof body.ownerUserId!=='string' || !validCallerId(body.ownerUserId) || typeof body.approved!=='boolean') throw new PartnerAccessDenied();
    return personalReply(await setPersonalProductionApproval(actor,body.ownerUserId,body.approved));
  } catch(error) {return personalReply({status:error instanceof PartnerAccessDenied?'denied':'review'},error instanceof PartnerAccessDenied?403:409);}
}
