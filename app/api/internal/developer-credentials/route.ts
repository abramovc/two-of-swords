import { withCredentialTiming } from "@/modules/partner-access/credential-timing";
import { InvalidCredentialName } from "@/modules/partner-access/credential-name";
import { receiveService, personalReply } from "@/modules/partner-access/personal-service";
import { executePersonalCredential, parsePersonalRequest } from "@/modules/partner-access/personal-credentials";
import { getPartnerRuntime } from "@/modules/partner-access/runtime";
import { withPartnerRequest, PartnerAccessDenied } from "@/modules/partner-access/authority";
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export function POST(request:Request) {
  return withCredentialTiming(() => withPartnerRequest(() => handle(request)));
}
async function handle(request:Request) {
  try {
    if(getPartnerRuntime()?.environment!=='sandbox') throw new PartnerAccessDenied();
    const input=parsePersonalRequest(await receiveService(request,'credentials'));
    return personalReply(await executePersonalCredential(input));
  } catch(error) { if (error instanceof InvalidCredentialName) return personalReply({status:"invalid-name",message:error.message},400); return personalReply({status:error instanceof PartnerAccessDenied?'denied':'review'},error instanceof PartnerAccessDenied?403:409); }
}
