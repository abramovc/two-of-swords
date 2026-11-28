import { productionActivationEnabled } from "@/modules/opportunities/activation";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { isOpportunityUuid } from "@/modules/opportunities/intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Bounded Business acquisition and stored-evidence publication recovery.
export const maxDuration = 300;

/** Scheduled in vercel.json; Production execution activation belongs to the related implementation. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim() || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!productionActivationEnabled("reconciliation")) return new Response("Not activated", { status: 503 });
  const opportunityId = new URL(request.url).searchParams.get("opportunityId") ?? undefined;
  if (opportunityId !== undefined && !isOpportunityUuid(opportunityId)) return new Response("Invalid Opportunity scope", { status: 400 });
  try {
    const result = await reconcileOpportunityProviders({ opportunityId });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Opportunity reconciliation unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
