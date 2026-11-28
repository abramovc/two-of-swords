import type { EnrichmentEvidence, EnrichmentObservation } from "@/modules/opportunities/enrichment-view";

// Synthetic filings only. No customer identities or retained response IDs.
export function registrationReport(state: string, status?: string, extra: Record<string, string> = {}): EnrichmentObservation {
  return { kind: "registration", providerId: `synthetic-${state}`, attributes: {
    state, ...(status === undefined ? {} : { status }), ...extra,
  }, sources: [], provenance: { surface: "graphql", responseId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } };
}
export function registrationFixture(scenario: string): EnrichmentEvidence {
  const observations = [
    registrationReport("IL", "inactive", { sub_status: "DISSOLVED", status_details: "Revoked", jurisdiction: "FOREIGN" }),
    registrationReport("DE", "unknown", { jurisdiction: "DOMESTIC" }),
  ];
  if (scenario === "registration-active") return { version: 2, observations: [registrationReport("AZ", "active")], limitations: [] };
  if (scenario === "registration-absent") return { version: 2, observations: [], limitations: [] };
  if (scenario === "registration-conflict") observations.push(registrationReport("IL", "active"));
  return { version: 2, observations, limitations: scenario === "registration-incomplete" ? ["Observation limit reached"] : [] };
}
