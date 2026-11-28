import { after } from "next/server";
import { receiveMiddeskWebhook } from "@/modules/opportunities/middesk-webhook";
import { processOpportunityNotifications } from "@/modules/opportunities/notification-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  return receiveMiddeskWebhook(request, {
    dispatch: target => after(() => processOpportunityNotifications({ target })),
  });
}
