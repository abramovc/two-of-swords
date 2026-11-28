import { redirect } from "next/navigation";
import { ClerkRouteProvider } from "@/components/auth/clerk-route-provider";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { resolveSandboxWorkspace } from "@/modules/partner-access/workspace";

export async function SandboxEntry() {
  const access = await resolveSandboxWorkspace();
  if (access.kind === "ready") redirect(`/partner-access/${access.callerId}/applications`);
  return <ClerkRouteProvider><DashboardShell role="standard" sandboxApplicationsPath="/">
    <section className="mx-auto max-w-xl space-y-4 p-8" role="status">
      <h1 className="text-2xl font-semibold">Applications access unavailable</h1>
      <p>{access.kind === "ambiguous"
        ? "More than one integration is available. Ask Two of Swords to confirm the integration for this account, or select its organization in your existing session and return here."
        : "Your account does not currently have an available Applications integration. Contact Two of Swords to confirm your invitation and integration access, or log out and use your invited account."}</p>
      <p>No Applications have been opened.</p>
    </section>
  </DashboardShell></ClerkRouteProvider>;
}
