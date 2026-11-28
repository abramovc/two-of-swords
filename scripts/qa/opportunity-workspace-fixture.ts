import { initialOpportunityWorkingState } from "@/modules/opportunities/initial-working-state";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
import { changeOpportunityField } from "@/modules/opportunities/working-state";
import { registrationFixture } from "./registration-standing-fixture";
const stamp = "2026-10-03T16:31:00.000Z";
export function workspaceFixture(
  scenario = "settled",
): OpportunityWorkspaceData {
  const research = { enrichment: "completed", settled: true };
  const data: OpportunityWorkspaceData = {
    id: "11111111-1111-4111-8111-111111111111",
    context: {
      intake: { business_legal_name: "Sonoran Shade Co. LLC" },
      creatorName: "Casey Brenner",
      creatorEmail: null,
      source: "internal_manual",
      research,
    },
    state: { fields: {} },
    revision: 0,
    research,
    enrichment: { outcome: "completed", message: "", evidence: null },
    application: null,
    editable: true,
    status: "new",
    closureReason: null,
    operationalRevision: 0,
    owner: "Example Administrator",
    assignee: "Casey Brenner",
    assigneeId: "22222222-2222-4222-8222-222222222222",
    people: [
      { id: "22222222-2222-4222-8222-222222222222", name: "Casey Brenner" },
    ],
    capabilities: { status: true, waiting: true, assign: true, archive: true },
    createdAt: stamp,
    updatedAt: stamp,
    settledAt: stamp,
    execution: {
      startedAt: "2026-10-03T16:30:00.000Z",
      businessId: "33333333-3333-4333-8333-333333333333",
    },
    notes: [],
  };
  const values: Record<string, string> = {
    business_dba: "Sonoran Shade",
    business_start_date: "2019-03-01",
    company_structure: getFiservV3FieldDefinition(
      "company_structure",
    ).options!.find((option) => option.label === "LLC")!.value,
    state_filed: "AZ",
    business_website: "sonoranshadeco.com",
    business_address: "1180 W Warner Rd",
    business_city: "Tempe",
    business_state: "AZ",
    business_zip: "85284",
    legal_address: "1180 W Warner Rd",
    legal_city: "Tempe",
    legal_state: "AZ",
    legal_zip: "85284",
    owner_first_name: "Daniel",
    owner_last_name: "Ruiz",
    owner_title: "Managing member",
    owner_ownership_pct: "100",
    products_services_sold: "Specialty trade contracting",
  };
  for (const [id, value] of Object.entries(values))
    data.state.fields[id as keyof typeof data.state.fields] = {
      current: {
        value,
        origin: { class: "provider", source: "Middesk" },
        businessSupport: {
          sources: ["AZ SOS"],
          responseIds: [],
          rule: "registration",
        },
      },
      decision: null,
      alternatives: [],
      history: [],
    };
  if (
    ["manual", "enriching", "taking-longer", "failed", "unconfirmed"].includes(
      scenario,
    )
  ) {
    research.settled = false;
    data.settledAt = null;
    research.enrichment =
      scenario === "manual"
        ? "unavailable"
        : scenario === "failed"
          ? "failed"
          : scenario === "unconfirmed"
            ? "uncertain"
            : "pending";
    data.execution =
      scenario === "manual"
        ? null
        : {
            ...data.execution!,
            startedAt: new Date(
              Date.now() - (scenario === "taking-longer" ? 300_000 : 5000),
            ).toISOString(),
          };
  }
  if (["historical", "registration-historical"].includes(scenario)) {
    data.application = {
      id: "44444444-4444-4444-8444-444444444444",
      reference: "APP-QA810",
      status: "Draft",
      accessible: true,
    };
    data.status = "application_created";
    data.editable = false;
  }
  if (scenario.startsWith("registration-")) data.enrichment.evidence = registrationFixture(scenario);
  // 833: populated history and pending alternatives in every Level 2 subject.
  if (scenario === "evidence-history") {
    const edits = [
      [
        "business_dba",
        "Sonoran Shade — Residential and Commercial Outdoor Living",
      ],
      ["owner_first_name", "Danielle"],
      ["gross_monthly_sales_volume", "25000"],
    ] as const;
    for (const [index, [fieldId, value]] of edits.entries()) {
      const evidence = {
        value: "10000",
        origin: { class: "provider" as const, source: "Middesk" },
        businessSupport: {
          sources: ["AZ SOS"],
          responseIds: [],
          rule: "registration" as const,
          qualifications: ["Synthetic evidence qualification"],
        },
      };
      data.state.fields[fieldId] = {
        current: data.state.fields[fieldId]?.current ?? evidence,
        decision: null,
        alternatives: [
          {
            id: `55555555-5555-4555-8555-55555555555${index}`,
            field: evidence,
            context: "Synthetic alternative",
            status: "pending",
          },
        ],
        history: [],
      };
      const changed = changeOpportunityField({
        context: data.context,
        state: data.state,
        currentRevision: data.revision,
        request: {
          operationId: `66666666-6666-4666-8666-66666666666${index}`,
          expectedRevision: data.revision,
          fieldId,
          kind: "edit",
          value,
        },
        actor: {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Casey Brenner",
        },
        now: stamp,
      });
      data.state = changed.state;
      data.revision += Number(changed.changed);
    }
  }
  if (scenario === "selected") {
    data.context.intake = {};
    data.state = initialOpportunityWorkingState({ candidateReference: "synthetic", selectedCandidate: {
      name: "Sonoran Shade Co. LLC", address: "1180 W Warner Rd, Tempe, AZ 85284",
    } });
    research.settled = false;
    research.enrichment = "pending";
    data.settledAt = null;
  }
  return data;
}
