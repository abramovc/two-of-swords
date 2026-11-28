import "server-only";

import { isIP } from "node:net";
import { headers } from "next/headers";
import { checkRateLimit } from "@vercel/firewall";

export class OnlineStartRateLimited extends Error {}

export const ONLINE_START_RETRY_MESSAGE =
  "Too many new applications have been started from this network. Please wait and retry this same Start.";

const RATE_LIMIT_ID = "online-form-start";
const TIMEOUT_MS = 1000;

function reportFailure(reason: "context" | "blocked" | "not-found" | "timeout" | "provider") {
  // Never report the exception, headers, IP, email, receipt or packet credentials.
  console.warn("Online Form Start rate limit unavailable; allowing Start", { reason });
}

/** Called only for validated, uncommitted canonical Online Starts. */
export async function isOnlineStartRateLimited(formId: string): Promise<boolean> {
  // Local headers have no provider trust. Native enforcement is proved on Preview.
  if (process.env.VERCEL !== "1") return false;
  try {
    const environment = process.env.VERCEL_ENV;
    const host = process.env.VERCEL_URL;
    const ip = (await headers()).get("x-vercel-forwarded-for");
    if (!host || !ip || !isIP(ip) ||
        !["preview", "production", "development"].includes(environment ?? "")) {
      reportFailure("context");
      return false;
    }
    const result = await checkRateLimit(RATE_LIMIT_ID, {
      rateLimitKey: JSON.stringify([environment, formId, ip]),
      // Use the provider deployment host, never a caller-selected destination.
      // Only forward the headers needed by the SDK, not cookies or form metadata.
      headers: new Headers({ host, "x-real-ip": ip, "x-forwarded-for": ip }),
      timeout: TIMEOUT_MS,
    });
    // A blocked SDK subrequest is a provider failure, not a counted Start denial.
    if (result.error) {
      reportFailure(result.error);
      return false;
    }
    return result.rateLimited;
  } catch (error) {
    reportFailure(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "provider");
    return false;
  }
}
