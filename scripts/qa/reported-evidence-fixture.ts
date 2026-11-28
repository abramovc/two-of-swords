import type { EnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
export function reportedEvidenceFixture(): EnrichmentEvidence {
  return {
    version: 2,
    limitations: [],
    observations: [
      ...Array.from({ length: 230 }, (_, i) => ({
        kind: "address" as const,
        attributes: {
          full_address: `${i + 1} Example Avenue, Dover, DE 19901`,
          labels: ["mailing"],
        },
        sources: [],
      })),
      {
        kind: "formation",
        attributes: {
          entity_type: "Corporation",
          formation_date: "2018-01-02",
          formation_state: "DE",
        },
        sources: [],
      },
      {
        kind: "classification",
        attributes: {
          name: "Commercial shade installation",
          naics_codes: ["238990"],
          mcc_codes: [],
        },
        sources: [],
      },
      {
        kind: "classification",
        attributes: {
          name: "Outdoor equipment wholesaling",
          naics_codes: ["423910"],
        },
        sources: [],
      },
      ...Array.from({ length: 8 }, (_, i) => ({
        kind: "person" as const,
        providerId: `person-${i}`,
        attributes: { name: `Alex Example ${i + 1}`, titles: ["Member"] },
        sources: [],
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        kind: "registration" as const,
        providerId: `filing-${i}`,
        attributes: {
          state: i % 2 ? "AZ" : "DE",
          status: "active",
          entity_type: "Corporation",
        },
        sources: [],
      })),
      {
        kind: "registration",
        providerId: "filing-0",
        attributes: {
          state: "DE",
          status: "inactive",
          status_details: "Dissolved",
        },
        sources: [],
      },
      {
        kind: "address",
        attributes: {
          full_address: "1 Agent Street, Dover, DE 19901",
          is_registered_agent: true,
        },
        sources: [],
      },
    ],
  };
}
