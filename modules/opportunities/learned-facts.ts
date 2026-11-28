import type { EnrichmentView } from "./enrichment-view";
import type { OpportunityReferenceRow } from "./reference";
import { businessSources } from "./business-source";

export type LearnedOpportunityFact = { id: string; value: string; source: string };

/** Existing entry-study facts, not a second characterization engine.
 * Quote available registration and trade evidence; never infer an operating
 * start date, ownership, address role, or business description from page text. */
export function learnedOpportunityFacts({ enrichment, business }: {
  enrichment?: EnrichmentView; business: OpportunityReferenceRow[];
}): LearnedOpportunityFact[] {
  const facts: LearnedOpportunityFact[] = [];
  const seen = new Set<string>();
  for (const registration of enrichment?.evidence?.observations ?? []) {
    if (registration.kind !== "registration" || typeof registration.attributes.status !== "string" || !registration.attributes.status.trim()) continue;
    const a = registration.attributes, status = String(a.status);
    const state = a.state || a.jurisdiction;
    const value = `${status.charAt(0).toUpperCase()}${status.slice(1)}${typeof a.sub_status === "string" ? ` / ${a.sub_status}` : ""}${typeof state === "string" ? ` · ${state}` : ""} registration`;
    const source = businessSources([registration]).join(" · ") || "Business record";
    const key = `${registration.providerId ?? ""}:${value}:${source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ id: `registration:${facts.length}`, value, source });
  }
  const trade = business.find((row) => row.id === "products_services_sold" && row.value && row.provenance.class !== "unresolved");
  if (trade) facts.push({ id: "trade", value: trade.value, source: trade.provenance.label });
  return facts;
}
