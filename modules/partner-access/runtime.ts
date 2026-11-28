import "server-only";

export type PartnerEnvironment = "sandbox" | "production";
export type PartnerRuntime = { environment: PartnerEnvironment; issuer: string };

/** Explicit deployment configuration; never a request parameter or provider mode. */
export function getPartnerRuntime(env: Readonly<Record<string, string | undefined>> = process.env): PartnerRuntime | null {
  const environment = env.PARTNER_ACCESS_ENVIRONMENT;
  if (environment !== "sandbox" && environment !== "production") return null;
  const key = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!key?.match(/^pk_(test|live)_[A-Za-z0-9=]+$/)) return null;
  const host = Buffer.from(key.split("_")[2], "base64").toString("utf8");
  if (!host.match(/^[a-zA-Z0-9.-]+\$$/)) return null;
  return { environment, issuer: `https://${host.slice(0, -1)}` };
}
