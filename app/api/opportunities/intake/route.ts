import { scheduleBusinessEnrichment } from "@/modules/opportunities/enrichment-schedule";
import { auth } from "@clerk/nextjs/server";
import { handleOpportunityIntake } from "@/modules/opportunities/api-handler";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return handleOpportunityIntake(request, { authenticate: () => auth({ acceptsToken: "api_key" }),
    onCreated: (machine, opportunityId) => {
      scheduleBusinessEnrichment({ authority: { machine }, opportunityId });
    } });
}

export const maxDuration = 300;
