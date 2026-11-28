import "server-only";
import { headers } from "next/headers";
import { sql, type SQL } from "drizzle-orm";
import { normalizeCountry } from "./country";

export type PublicFormCountry = { country: string | null };
type Target = { organizationId: string; applicationId: string; publicSubmissionSessionId: string };

export function countryFromRequest(request: Request): PublicFormCountry {
  return { country: process.env.VERCEL === "1" ? normalizeCountry(request.headers.get("x-vercel-ip-country")) : null };
}

export async function publicFormCountry(): Promise<PublicFormCountry> {
  const requestHeaders = await headers();
  return { country: process.env.VERCEL === "1" ? normalizeCountry(requestHeaders.get("x-vercel-ip-country")) : null };
}

/** Call only inside the successful domain writer, using its durable occurrence time.
 * The database function isolates secondary recording failures from that writer.
 * SELECT CTE callers must consume this result so the observation actually runs.
 * Omitted context means an internal/API writer, not public merchant activity. */
export function insertCountryObservation(target: Target, context: PublicFormCountry | undefined, action: "start" | "save" | "upload" | "submission", source: SQL, occurredAt: SQL, sourceKey: SQL): SQL {
  return sql`select public.record_public_form_country(
      ${target.organizationId}::uuid, ${target.applicationId}::uuid, ${target.publicSubmissionSessionId}::uuid,
      ${sourceKey}::text, ${action}::text, ${normalizeCountry(context?.country)}::text, ${occurredAt}::timestamptz
    ) as recorded from ${source} where ${context !== undefined}`;
}
