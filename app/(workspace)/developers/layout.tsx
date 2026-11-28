import { headers } from "next/headers";
import { DeveloperSettingsPage } from "@/components/dashboard/developer-settings/page";

function apiUrl(origin: string | undefined) {
  try {
    const url = new URL(origin ?? "");
    return ["https:", "http:"].includes(url.protocol) && url.origin === origin ? `${origin}/api/v1` : undefined;
  } catch { return undefined; }
}

export default async function DevelopersLayout({children}: {children: React.ReactNode}) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
  // Public endpoint labels only; credentials and permissions still require the
  // guarded overview. The Production label matches the gateway request origin.
  return <><DeveloperSettingsPage apiBaseUrls={{
    sandbox: apiUrl(process.env.DEVELOPER_SANDBOX_ORIGIN),
    production: apiUrl(`${protocol}://${host}`),
  }} />{children}</>;
}
