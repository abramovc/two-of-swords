import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { SandboxEntry } from "@/components/partner-access/sandbox-entry";
import InternalDashboardPage from "@/components/dashboard/internal-dashboard-page";
import WorkspaceLayout from "./(workspace)/layout";

export default function HomePage() {
  if (isSandboxWorkspace()) return <SandboxEntry />;
  return <WorkspaceLayout><InternalDashboardPage /></WorkspaceLayout>;
}
