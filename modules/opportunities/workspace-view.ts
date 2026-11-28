import type { OpportunityPresentation } from "./working-view";
import type { WorkingContext } from "./working-state";
import type { OpportunityNote } from "./note-view";
import type { operationalCapabilities } from "./operations";
import { currentWorkingField } from "./working-state";
import type { OpportunityFieldId, OpportunityField } from "./reference";
import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";

export type OpportunityWorkspaceData = OpportunityPresentation & {
  id: string;
  context: WorkingContext;
  editable: boolean;
  status: string;
  closureReason: string | null;
  operationalRevision: number;
  owner: string;
  assignee: string;
  assigneeId: string | null;
  people: { id: string; name: string }[];
  capabilities: ReturnType<typeof operationalCapabilities>;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
  execution: { startedAt: string | null; businessId: string | null } | null;
  notes: OpportunityNote[];
  activity?: import("@/modules/activity/read-model").WorkspaceActivityRow[];
  reported?: import("./reported-evidence").ReportedEvidence;
};

/** Outcome is not settlement, and operational status is never execution evidence. */
export function workspaceResearch(
  data: Pick<
    OpportunityWorkspaceData,
    "research" | "execution" | "application"
  >,
  now: number,
) {
  if (data.application)
    return { kind: "historical", label: "", primary: "", supporting: "" };
  const outcome = data.research?.enrichment;
  if (data.research?.settled)
    return {
      kind: "settled",
      label: "",
      primary: "",
      supporting: ["partial", "failed", "no_result"].includes(outcome ?? "")
        ? "Business Enrichment could not establish all details. The overview uses the supported information available."
        : "",
    };
  if (!data.execution)
    return {
      kind: "unavailable",
      label: "",
      primary: "Business Enrichment has not started",
      supporting:
        "No enrichment execution is recorded. You can review the available details and continue manually.",
    };
  if (outcome === "pending" && data.execution.startedAt) {
    // Presentation-only delay threshold; never advances, retries or settles work.
    const delayed = now - Date.parse(data.execution.startedAt) >= 120_000;
    return {
      kind: delayed ? "taking-longer" : "enriching",
      label: delayed ? "Still working" : "Thinking",
      primary: delayed
        ? "Gathering the details is taking longer than usual."
        : "Gathering business details from official records.",
      supporting: "You can leave this page and come back to check the result.",
    };
  }
  if (outcome === "failed")
    return {
      kind: "failed",
      label: "",
      primary: "Couldn’t gather business details",
      supporting:
        "Business Enrichment did not complete. You can review the available details and continue manually.",
    };
  if (["completed", "partial", "no_result"].includes(outcome ?? ""))
    return {
      kind: "publishing",
      label: "",
      primary: "Preparing available business details",
      supporting:
        "Business Enrichment returned a result. Available details are still being prepared.",
    };
  if (outcome === "reserved")
    return {
      kind: "queued",
      label: "",
      primary: "Business Enrichment is queued",
      supporting: "Provider work has not yet been confirmed.",
    };
  return {
    kind: "unconfirmed",
    label: "",
    primary: "Business Enrichment is unconfirmed",
    supporting:
      "No ongoing provider activity can be confirmed. Available details are preserved.",
  };
}

/** Display vocabulary only: keep values, qualifications and decision history intact. */
export function workspaceSource(
  data: Pick<OpportunityWorkspaceData, "context" | "state">,
  id: OpportunityFieldId,
) {
  const field = currentWorkingField(data.context, data.state, id);
  if (field.decision && field.decision.kind !== "undo")
    return field.decision.actor.name;
  return workspaceFieldSource(field.current);
}
export function workspaceFieldSource(field: OpportunityField) {
  if (field.origin.class === "internal") return field.origin.actorName;
  if (field.origin.class === "intake") return "Two of Swords lead form";
  if (field.origin.class === "provider" && field.evidence?.includes("Middesk Autocomplete")) return "Selected from Autocomplete";
  if (field.businessSupport?.rule === "ownership" && field.businessSupport.qualifications?.includes("Ownership unconfirmed")) return "Inferred from ownership roles";
  const labels = [
    ...(field.businessSupport?.sources ?? []),
    ...(field.evidence ?? []),
    ...(field.origin.class === "provider" ? [field.origin.source] : []),
  ];
  const source = [
    ...new Set(
      labels.flatMap((label) => {
        if (/^[A-Z]{2} SOS$/.test(label))
          return [label.replace(" SOS", " Registry")];
        const state = FISERV_US_STATE_OPTIONS.find(
          (s) =>
            label === `${s.label} registry` || label === `${s.value} registry`,
        );
        if (state) return [`${state.value} Registry`];
        if (label === "Derived from NAICS") return ["Based on NAICS"];
        if (label === "Business website") return ["Website"];
        if (["Business record", "Business classification", "Business contact", "Ownership record"].includes(label)) return [label === "Ownership record" ? "Reported ownership roles" : label];
        return [];
      }),
    ),
  ].join(" · ");
  return field.businessSupport?.rule === "principal"
    ? [source, "Reported role; ownership unconfirmed"].filter(Boolean).join(" · ")
    : source;
}

export const reviewedKey = (id: string) => `opportunity-details-visited:${id}`;
