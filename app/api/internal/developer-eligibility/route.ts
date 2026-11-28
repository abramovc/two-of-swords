import { withCredentialTiming } from "@/modules/partner-access/credential-timing";
import { receiveService, personalReply } from "@/modules/partner-access/personal-service";
import { productionEligibility, isPrincipal } from "@/modules/partner-access/personal-identity";
import { getPartnerRuntime } from "@/modules/partner-access/runtime";
import { withPartnerRequest, PartnerAccessDenied } from "@/modules/partner-access/authority";
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function POST(request:Request) {
  return withCredentialTiming(() => withPartnerRequest(() => handle(request)));
}
async function handle(request:Request) {
  try {
    if(getPartnerRuntime()?.environment!=='production') throw new PartnerAccessDenied();
    const input=await receiveService(request,'eligibility');
    if(!isPrincipal(input)) throw new PartnerAccessDenied();
    return personalReply(await productionEligibility(input));
  } catch(error) { return personalReply({status:error instanceof PartnerAccessDenied?'denied':'unavailable'},error instanceof PartnerAccessDenied?403:503); }
}
