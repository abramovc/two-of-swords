import { notFound } from "next/navigation";
import { isSentryPrivacyQaEnabled } from "@/scripts/qa/sentry-586/gate";
import { PrivacyProbe } from "./probe";

export const dynamic = "force-dynamic";

export default function SentryPrivacyQaPage() {
  if (!isSentryPrivacyQaEnabled()) notFound();
  return <PrivacyProbe sha={process.env.VERCEL_GIT_COMMIT_SHA ?? "unavailable"} />;
}
