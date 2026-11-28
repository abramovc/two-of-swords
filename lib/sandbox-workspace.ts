/** Deployment policy only. Request hosts/parameters never select this mode. */
export function isSandboxWorkspace(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.PARTNER_ACCESS_ENVIRONMENT === "sandbox";
}

/** Preserve separately authenticated service and merchant contracts. Internal
 * workspace endpoints remain denied; supported pages must transport Clerk
 * session-synchronization actions. Every internal writer still checks its own
 * server context, including a replay sent through an otherwise allowed page. */
export function permitsSandboxRequest(path: string, method: string, serverAction: boolean) {
  if (path.startsWith("/forms/")) return true; // Existing token/session-bound merchant writers.
  if (path === "/__clerk" || path.startsWith("/__clerk/")) return true;
  const read = method === "GET" || method === "HEAD";
  // Existing Clerk installations may still use this canonical root alias.
  if (path === "/dashboard" || path === "/dashboard/") return read;
  if (path === "/" || path === "/login" || path === "/access-pending" ||
      /^\/sign-(in|up)(\/|$)/.test(path) || path === "/partner-access" ||
      /^\/partner-access\/[0-9a-f-]+(?:\/applications(?:\/.*)?|\/docs)?\/?$/i.test(path)) return read || (method === "POST" && serverAction);
  if (serverAction) return false;
  if (/^\/api\/partner-access\/[0-9a-f-]+\/applications(?:\/|$)/i.test(path) ||
      path === "/api/partner-access/capability-check" || path === "/api/health/db") return read;
  // Machine capabilities, HMAC services and existing webhook/cron authentication
  // remain authoritative. This policy grants no access by itself.
  if (/^\/api\/v1\/applications(?:\/|$)/.test(path)) return true;
  if (["/api/internal/developer-credentials", "/api/internal/developer-eligibility",
    "/api/internal/partner-sandbox-readiness", "/api/opportunities/intake",
    "/api/webhooks/middesk", "/api/fiserv_pdf_writer"].includes(path)) return method === "POST";
  if (["/api/cron/opportunities", "/api/cron/software-intelligence"].includes(path)) return read;
  return false;
}
