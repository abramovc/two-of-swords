import { isSentryPrivacyQaEnabled } from "@/scripts/qa/sentry-586/gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (!isSentryPrivacyQaEnabled()) return new Response(null, { status: 404 });
  const { captureSentryPrivacyProbe } = await import("@/scripts/qa/sentry-586/capture");
  return Response.json({
    ...await captureSentryPrivacyProbe("node"), sha: process.env.VERCEL_GIT_COMMIT_SHA,
  }, { headers: { "Cache-Control": "no-store" } });
}
