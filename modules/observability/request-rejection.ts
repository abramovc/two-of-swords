import type { ErrorEvent } from "@sentry/nextjs";
import type { ActionBodyRejection } from "@/modules/security/action-body";

export type RequestRejection = ActionBodyRejection | "auth-token-invalid" | "action-unauthenticated";
const reasons = new Set(["action-json", "action-size", "action-stream", "auth-token-invalid", "action-unauthenticated"]);
const methods = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const routes = new Set(["/sign-in", "/__clerk/*", "/forms/:slug", "/forms/packet/:token",
  "/forms/continue/:token", "/forms/documents/:token", "/partner-access/:scope",
  "/api/opportunities/intake", "other"]);

export function rejectionRoute(path: string) {
  if (/^\/sign-in(?:\/|$)/.test(path)) return "/sign-in";
  if (/^\/__clerk(?:\/|$)/.test(path)) return "/__clerk/*";
  for (const family of ["packet", "continue", "documents"]) {
    if (path.startsWith(`/forms/${family}/`)) return `/forms/${family}/:token`;
  }
  if (path.startsWith("/forms/")) return "/forms/:slug";
  if (/^\/partner-access(?:\/|$)/.test(path)) return "/partner-access/:scope";
  if (path === "/api/opportunities/intake") return path;
  return "other";
}

export function requestRejectionEvent(reason: RequestRejection, pathname: string, method = "POST"): ErrorEvent {
  return {
    type: undefined,
    level: "warning",
    message: "Public request rejected",
    fingerprint: ["public-request-rejected", reason],
    tags: { security_rejection: reason, route_family: rejectionRoute(pathname) },
    request: { method: methods.test(method) ? method : undefined },
  };
}

// The SDK may enrich a capture with request headers, breadcrumbs or user data.
// Project again at beforeSend; only fixed categories and release identity survive.
export function sanitizeRequestRejection(event: ErrorEvent): ErrorEvent | null {
  const reason = event.tags?.security_rejection;
  if (typeof reason !== "string" || !reasons.has(reason)) return null;
  const route = event.tags?.route_family;
  return {
    type: undefined, event_id: event.event_id, timestamp: event.timestamp,
    release: event.release, environment: event.environment, dist: event.dist,
    platform: event.platform, level: "warning",
    // Relay's legacy JavaScript default infers an address even with user absent.
    // Hosted receipt proves IP is absent with this setting. Relay may still add
    // geography after ingestion; removing that requires provider-side scrubbing.
    sdk: { settings: { infer_ip: "never" } },
    message: "Public request rejected",
    fingerprint: ["public-request-rejected", reason],
    tags: { security_rejection: reason, route_family: typeof route === "string" && routes.has(route) ? route : "other" },
    request: { method: methods.test(event.request?.method ?? "") ? event.request?.method : undefined },
  };
}
