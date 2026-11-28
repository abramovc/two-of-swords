import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";
import type { EnrichmentObservation } from "./enrichment-view";

const states = new Set(FISERV_US_STATE_OPTIONS.map(s => s.value));
export const businessSourceLabels = new Set([
  ...[...states].map(s => `${s} SOS`), "Business record", "Business classification",
  "Business website", "Business contact", "Ownership record", "Derived from NAICS",
]);
export const businessQualifications = new Set(["Ownership unconfirmed", "Address role conflict", "Inactive registration"]);
export type BusinessSupport = { sources: string[]; responseIds: string[]; qualificationResponseIds?: string[]; qualifications?: string[]; rule: "direct" | "registration" | "ownership" | "naics-v1" | "naics-v2" | "principal" | "merchant-address" | "classification" };
export function businessSources(observations: EnrichmentObservation[]): string[] {
  const labels = observations.flatMap(o => [
    ...o.sources.filter(s => s.type === "registration").map(s => s.state),
    ...(["registration", "registered_role"].includes(o.kind) ? [o.attributes.state] : []),
  ]).flatMap(state => typeof state === "string" && states.has(state) ? [`${state} SOS`] : []);
  return [...new Set(labels)].sort();
}
