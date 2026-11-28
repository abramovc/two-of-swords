import { ClerkRouteProvider } from "@/components/auth/clerk-route-provider";
import { WorkspaceSessionGuard } from "@/components/auth/workspace-session-guard";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getCurrentAppContext } from "@/lib/app-context";

export default async function WorkspaceLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const appContext = await getCurrentAppContext();

  return (
    <ClerkRouteProvider>
      <WorkspaceSessionGuard />
      <DashboardShell role={appContext.membership.role} accountScope={`${appContext.organization.id}:${appContext.user.id}`}>
        {children}
      </DashboardShell>
    </ClerkRouteProvider>
  );
}
