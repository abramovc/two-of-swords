import { withAuthenticatedPartnerCapability } from "@/modules/partner-access/machine-auth";
import { getPartnerRuntime } from "@/modules/partner-access/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Nonmutating Sandbox proof of the same production adapter 909 will consume. */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (getPartnerRuntime()?.environment !== "sandbox") return new Response(null, { status: 404, headers });
  try {
    return await withAuthenticatedPartnerCapability("applications:read", async (_db, target) =>
      Response.json({ callerId: target.callerId, capability: "applications:read" }, { headers }));
  } catch { return Response.json({ error: "access_unavailable" }, { status: 403, headers }); }
}
