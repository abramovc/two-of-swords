import "server-only";
import { after } from "next/server";
import { checkBusinessEnrichment } from "./enrichment";

/** Start once after the intentional operation. Known pending provider work is
 * reconciled by the server service. Failure preserves the creation receipt. */
export function scheduleBusinessEnrichment(input: Parameters<typeof checkBusinessEnrichment>[0]) {
  try { after(async () => { await checkBusinessEnrichment(input); }); } catch { /* Preserve the creation receipt; never recover through navigation. */ }
}
