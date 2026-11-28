import { notFound } from "next/navigation";

import { AgentDashboardStateHarness } from "@/components/dashboard/agent-dashboard-state-harness";
import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";

export const dynamic = "force-dynamic";

export default async function AgentDashboardStateHarnessPage() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.VERCEL_ENV === "preview" ||
    process.env.VERCEL_ENV === "production"
  ) {
    notFound();
  }

  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  return <AgentDashboardStateHarness />;
}
