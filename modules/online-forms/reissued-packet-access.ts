import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { partnerTransaction } from "@/modules/partner-access/authority";
import { assertSensitiveDataEncryptionMetadata, decryptSensitiveJsonPayload } from "./sensitive-data";
import { getPublicSessionCookieName, hashPublicCompletionLinkToken, hashPublicSessionToken } from "./session-tokens";

/** Purpose-specific credential recovery, never a generic session serializer.
 * Only unsigned holders of the CURRENT reissued grant can receive its cookie.
 * The same encrypted credential survives response loss without another rotation.
 * Once signing is accepted, only an already-issued cookie grants completed access.
 */
export async function getReissuedPacketSessionCredential(routeToken: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(routeToken)) return null;
  return partnerTransaction(async db => {
    const { rows: [app] } = await db.query<{ id: string }>(`select a.id from applications a
      join individual_packet_completion_links l on l.application_id=a.id and l.organization_id=a.organization_id
      where l.token_hash=$1 for update of a`, [hashPublicCompletionLinkToken(routeToken)]);
    if (!app) return null;
    // A fresh statement after the shared Application lock rejects any preceding
    // reissue, revocation, signing or archive. No merchant facts are changed.
    const { rows: [row] } = await db.query(`select r.encrypted_payload as "encryptedPayload",
      r.encryption_key_id as "encryptionKeyId",r.encryption_version as "encryptionVersion",
      r.application_id as "applicationId",r.replacement_link_id as "linkId",r.session_id as "sessionId",
      s.session_token_hash as "tokenHash",s.token_expires_at as "expiresAt"
      from partner_application_reissue_receipts r
      join applications a on a.id=r.application_id and a.organization_id=r.organization_id and a.created_by_caller_id=r.caller_id
      join individual_packet_completion_links l on l.id=r.replacement_link_id and l.application_id=a.id and l.organization_id=a.organization_id
      join public_submission_sessions s on s.id=r.session_id and s.individual_packet_completion_link_id=l.id and s.organization_id=a.organization_id
      where a.id=$1 and l.token_hash=$2 and l.status='active' and l.revoked_at is null
        and l.token_expires_at>clock_timestamp() and s.token_expires_at>clock_timestamp() and s.revoked_at is null
        and a.archived_at is null and a.merchant_id is null and a.status in ('draft','in_progress')
        and a.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and l.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and l.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb
        and l.setup_snapshot ->> 'sourceType' = 'individual_packet'
        and l.setup_snapshot ->> 'packetPackage' = 'fiserv'
        and l.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'partner_api'
        and s.form_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and s.autosave_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and s.status in ('initialized','opened','email_captured','in_progress')
        and s.submitted_at is null and s.converted_application_id is null and s.converted_at is null and s.converted_merchant_id is null
        and s.source_type='individual_packet' and s.online_application_form_id is null and s.initialized_by_caller_id=r.caller_id
        and not exists(select 1 from application_signing_ceremonies where application_id=a.id)
        and not exists(select 1 from individual_packet_completion_links other
          where other.application_id=a.id and other.id<>l.id and other.status='active' and other.revoked_at is null)
        and (select count(*) from public_submission_sessions candidate
          left join individual_packet_completion_links source on source.id=candidate.individual_packet_completion_link_id
          where source.application_id=a.id or candidate.converted_application_id=a.id)=1`, [app.id,hashPublicCompletionLinkToken(routeToken)]);
    if (!row) return null;
    const payload = decryptSensitiveJsonPayload<{ purpose?: unknown; applicationId?: unknown; completionLinkId?: unknown; sessionId?: unknown; token?: unknown }>(assertSensitiveDataEncryptionMetadata(row));
    if (payload.purpose !== "reissued_packet_session:v1" || payload.applicationId !== row.applicationId ||
        payload.completionLinkId !== row.linkId || payload.sessionId !== row.sessionId || typeof payload.token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(payload.token) || hashPublicSessionToken(payload.token) !== row.tokenHash)
      throw new Error("Reissued packet access unavailable.");
    // The shared PostgreSQL parser can return timestamptz as text. Normalize at
    // this boundary before cookie serialization or a Drizzle timestamp write.
    const expiresAt = row.expiresAt instanceof Date ? row.expiresAt :
      typeof row.expiresAt === "string" ? new Date(row.expiresAt) : null;
    if (!expiresAt || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())
      throw new Error("Reissued packet access unavailable.");
    return { token: payload.token, expiresAt };
  }, { lockTimeoutMs: 5000, statementTimeoutMs: 15000 });
}

/** Transparent credential handoff; no new merchant step or raw token in props. */
export async function ensureReissuedPacketBrowserAccess(routeToken: string, review = false) {
  const credential = await getReissuedPacketSessionCredential(routeToken).catch(() => undefined);
  if (credential === undefined) redirect("/forms/unavailable");
  if (!credential) return;
  const cookie = (await cookies()).get(getPublicSessionCookieName(`packet/${routeToken}`))?.value;
  if (!cookie || hashPublicSessionToken(cookie) !== hashPublicSessionToken(credential.token))
    redirect(`/forms/packet/${encodeURIComponent(routeToken)}/access${review ? "?view=review" : ""}`);
}
