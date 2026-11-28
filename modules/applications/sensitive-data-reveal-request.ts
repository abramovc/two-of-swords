import type { SensitiveDataRevealErrorCode } from "@/modules/applications/sensitive-data-reveal-contract";

export const SENSITIVE_DATA_REVEAL_RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  Pragma: "no-cache",
  Vary: "Cookie, Authorization",
};

function getExpectedRequestOrigin(request: Request) {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  const forwardedProtocol = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const protocol =
    forwardedProtocol || (process.env.NODE_ENV === "production" ? "https" : "http");

  if (!host) {
    return null;
  }

  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}

export function hasValidSensitiveDataRevealOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expectedOrigin = getExpectedRequestOrigin(request);

  if (!origin || !expectedOrigin) {
    return false;
  }

  try {
    return new URL(origin).origin === expectedOrigin;
  } catch {
    return false;
  }
}

export function hasEmptySensitiveDataRevealJsonBody(value: unknown) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  );
}

export function getSensitiveDataRevealFailureStatus(
  code: SensitiveDataRevealErrorCode,
) {
  switch (code) {
    case "invalid_request":
      return 400;
    case "not_authenticated":
      return 401;
    case "not_authorized":
      return 404;
    case "fresh_auth_required":
      return 428;
    case "application_ineligible":
    case "no_revealable_values":
    case "protected_data_unavailable":
      return 409;
    case "service_unavailable":
      return 503;
  }
}
