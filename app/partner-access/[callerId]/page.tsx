import { resolvePartnerAccess } from "@/modules/partner-access/context";
import { withCredentialManager } from "@/modules/partner-access/credential-manager";
import { PartnerAccountMenu } from "@/components/dashboard/partner-account-menu";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { validCallerId } from "@/modules/partner-access/authority";

export const dynamic = "force-dynamic";

export default async function PartnerAccessPage({ params, searchParams }: {
  params: Promise<{ callerId: string }>;
  searchParams: Promise<{ inspection?: string }>;
}) {
  const { callerId } = await params;
  const { inspection } = await searchParams;
  if (isSandboxWorkspace()) {
    if (!validCallerId(callerId) || (inspection !== undefined && inspection !== "1")) notFound();
    redirect(`/partner-access/${callerId}/applications${inspection === "1" ? "?inspection=1" : ""}`);
  }
  const context = await resolvePartnerAccess(callerId, inspection === "1" ? "inspection" : "partner")
    .catch(() => null);
  // Disabled use cannot hide the manager's metadata/revocation entry point.
  const manager = !context && inspection !== "1" ? await withCredentialManager(callerId, "manage",
    async (_db, value) => ({ organization: value.target.organizationName })).catch(() => null) : null;
  return <main className="mx-auto max-w-xl space-y-4 p-8">
    <h1 className="text-2xl font-semibold">Partner access</h1>
    {context?.kind === "partner_read" || manager ? <PartnerAccountMenu key={callerId} callerId={callerId} /> : null}
    {!context ? <p>{manager ? `Integration access is disabled for ${manager.organization}. Authorized credential management remains available in Account.` : "Access unavailable. Sign in with your invited account or contact Two of Swords."}</p> : <>
      <p>Access confirmed for {context.target.organizationName}.</p>
      <p>Signed in as {context.actor.name ?? "invited user"}.</p>
      <p>{context.kind === "platform_inspection" ? "Two of Swords inspection" : "Partner inspection"} is read-only.</p>
      <Link className="inline-block text-primary underline" href={`/partner-access/${callerId}/applications${inspection === "1" ? "?inspection=1" : ""}`}>View Applications</Link>
    </>}
    {!context && !manager && <Link className="inline-block text-primary underline" href={`/sign-in?redirect_url=${encodeURIComponent(`/partner-access/${callerId}`)}`}>Sign in</Link>}
  </main>;
}
