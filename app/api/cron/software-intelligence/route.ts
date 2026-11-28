import { refreshCurrentSoftwareIntelligence } from "@/modules/software-intelligence/refresh.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim() || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const result = await refreshCurrentSoftwareIntelligence();
    console.info("Software Intelligence hourly refresh", result);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.info("Software Intelligence hourly refresh failed");
    return Response.json({ error: "Hourly report refresh failed." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
