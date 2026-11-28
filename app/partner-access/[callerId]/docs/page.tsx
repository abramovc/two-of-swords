import Link from "next/link";
import { resolvePartnerAccess } from "@/modules/partner-access/context";
import { withCredentialManager } from "@/modules/partner-access/credential-manager";

export const dynamic = "force-dynamic";

export default async function DeveloperDocs({ params }: { params: Promise<{ callerId: string }> }) {
  const { callerId } = await params;
  const allowed = await resolvePartnerAccess(callerId).catch(() =>
    withCredentialManager(callerId, "manage", async () => true).catch(() => false));
  if (!allowed) return <main className="p-8">Developer docs are unavailable for this account.</main>;
  return <main className="mx-auto max-w-2xl space-y-5 p-8">
    <h1 className="text-2xl font-semibold">Developer docs</h1>
    <p>Organization managers can issue and manage integration credentials in Developer Settings. Use the environment and API base URL displayed there.</p>
    <h2 className="text-lg font-semibold">Using credentials</h2>
    <p>Store your secret securely on your server. Send it in the Authorization header as a Bearer token. Never put it in browser code, URLs, logs or support messages.</p>
    <h2 className="text-lg font-semibold">Replacement and revocation</h2>
    <p>A replacement belongs to the same integration. Move your server to the new credential, then explicitly revoke the predecessor. Both can remain valid during cutover. Revoking an API credential does not revoke merchant links.</p>
    <h2 className="text-lg font-semibold">Interrupted delivery</h2>
    <p>Secrets are shown once by this application. If issuance is interrupted, select Check status. An identified undelivered key is revoked before another can be issued. If status remains uncertain, contact Two of Swords without sending any secrets.</p>
    <h2 className="text-lg font-semibold">Environment access</h2>
    <p>Sandbox and Production credentials are separate. Production issuance and API use require Two of Swords approval. An authorized manager can still revoke credentials after integration access is disabled.</p>
    <p><Link href={`/partner-access/${callerId}`} className="text-primary underline">Return to partner access</Link></p>
  </main>;
}
