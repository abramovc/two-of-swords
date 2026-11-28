import type { CaptureResult } from "posthog-js";

import { canonicalizeProtectedPublicLink } from "@/lib/protected-public-link";

const protectedRoutes = new Set([
  "/forms/packet/:token",
  "/forms/continue/:token",
  "/forms/documents/:token",
]);
const directUrlProperties = [
  "$current_url",
  "$pathname",
  "$referrer",
  "$prev_pageview_pathname",
  "$session_entry_url",
  "$session_entry_pathname",
  "$session_entry_referrer",
] as const;
const webVitalsProperties = [
  "$web_vitals_LCP_event",
  "$web_vitals_CLS_event",
  "$web_vitals_FCP_event",
  "$web_vitals_INP_event",
] as const;

function canonicalizeProperties(
  properties: Record<string, unknown>,
  propertyNames: readonly string[],
) {
  const sanitized = { ...properties };

  for (const propertyName of propertyNames) {
    const value = sanitized[propertyName];

    if (typeof value === "string") {
      sanitized[propertyName] = canonicalizeProtectedPublicLink(value);
    }
  }

  return sanitized;
}

export function sanitizePostHogEvent(
  captureResult: CaptureResult | null,
): CaptureResult | null {
  if (!captureResult) {
    return null;
  }

  const rawProperties = captureResult.properties as Record<string, unknown>;
  const targetsProtectedRoute = [
    rawProperties.$current_url,
    rawProperties.$pathname,
  ].some(
    (value) =>
      typeof value === "string" &&
      protectedRoutes.has(canonicalizeProtectedPublicLink(value)),
  );

  if (rawProperties.$is_identified === true && targetsProtectedRoute) {
    return null;
  }

  const properties = canonicalizeProperties(rawProperties, directUrlProperties);

  for (const propertyName of webVitalsProperties) {
    const webVital = properties[propertyName];

    if (webVital && typeof webVital === "object" && !Array.isArray(webVital)) {
      properties[propertyName] = canonicalizeProperties(
        webVital as Record<string, unknown>,
        ["$current_url", "navigationURL"],
      );
    }
  }

  const setOnce = captureResult.$set_once
    ? canonicalizeProperties(
        captureResult.$set_once as Record<string, unknown>,
        ["$initial_current_url", "$initial_referrer"],
      )
    : undefined;

  return {
    ...captureResult,
    properties,
    ...(setOnce ? { $set_once: setOnce } : {}),
  };
}
