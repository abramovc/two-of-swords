import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
/** Minimal synthetic equivalents of five authorized read-only Production shapes
 * observed 2026-10-25. No Production names, values, IDs or provider bodies.
 * See shared parity ledger for the structural findings and read-only evidence. */
import { workspaceFixture } from "./opportunity-workspace-fixture";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";
import type { EnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import type { OpportunityFieldId } from "@/modules/opportunities/reference";
export const productionShapeNames = [
  "populated",
  "human",
  "partial",
  "historical",
  "inactive",
] as const;
export function productionShapeFixture(name: string) {
  if (
    !productionShapeNames.includes(
      name as (typeof productionShapeNames)[number],
    )
  )
    throw new Error("Unknown shape");
  const historical = name === "human" || name === "historical";
  const data = workspaceFixture(historical ? "historical" : "settled");
  data.context.intake = { business_legal_name: `Synthetic ${name} business` };
  data.state.fields = {};
  const save = (
    id: OpportunityFieldId,
    value: string | boolean,
    human = false,
  ) => {
    data.state.fields[id] = {
      current: {
        value,
        origin: human
          ? { class: "internal", actorName: "Synthetic reviewer" }
          : { class: "provider", source: "Middesk" },
        ...(human
          ? {}
          : {
              businessSupport: {
                sources: ["Business record"],
                responseIds: [],
                rule: "direct",
              },
            }),
      },
      decision: human
        ? {
            kind: "edit",
            actor: {
              id: "22222222-2222-4222-8222-222222222222",
              name: "Synthetic reviewer",
            },
            at: "2026-10-25T00:00:00Z",
          }
        : null,
      history: [],
      alternatives: [],
    };
  };
  save("business_legal_name", `Synthetic ${name} business`);
  save(
    "products_services_sold",
    historical ? "Human selected services" : "Reported services",
    historical,
  );
  if (["populated", "human", "historical"].includes(name))
    save(
      "company_structure",
      getFiservV3FieldDefinition("company_structure").options!.find(
        (o) => o.label === "LLC",
      )!.value,
    );
  if (historical) {
    save("business_industry", "5999", true);
    save("owner_first_name", "Synthetic", name === "human");
    save("owner_last_name", "Owner", name === "human");
    save("owner_ownership_pct", "25", true);
  }
  if (name === "historical") {
    save("business_dba", "Human saved trade name", true);
    save("business_address", "20 Synthetic Business Avenue", true);
    save("business_website", "saved-human-site.test", true);
  }
  if (name === "partial")
    data.research = data.context.research = {
      enrichment: "partial",
      settled: true,
    };
  const evidence: EnrichmentEvidence = {
    version: 2,
    limitations: [],
    observations: [
      {
        kind: "registration",
        providerId: "synthetic-filing",
        attributes: {
          state: "CA",
          jurisdiction: "DOMESTIC",
          status: name === "inactive" ? "inactive" : "active",
          status_details: name === "inactive" ? "Terminated" : "Active",
          registration_date: "2020-01-02",
          entity_type: "LLC",
        },
        sources: [],
      },
      {
        kind: "classification",
        attributes: { name: "Reported category", naics_codes: ["541990"] },
        sources: [],
      },
      ...Array.from(
        { length: name === "inactive" ? 3 : name === "historical" ? 2 : 1 },
        (_, i) => ({
          kind: "person" as const,
          providerId: `synthetic-person-${i}`,
          attributes: { name: `Reported Person ${i + 1}`, titles: ["Member"] },
          sources: [],
        }),
      ),
    ],
  };
  data.reported = reportedEvidence(evidence, "c".repeat(64));
  data.enrichment.evidence = null;
  return data;
}
