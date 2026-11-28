import { getFiservMccOption } from "@/modules/applications/fiserv-mcc-options";
import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  currentWorkingField,
  workingOpportunityReference,
} from "./working-state";
import { projectOpportunityRow, type OpportunityFieldId } from "./reference";
import {
  workspaceFieldSource,
  type OpportunityWorkspaceData,
} from "./workspace-view";
import { evidenceDate } from "./reported-evidence";

export type OverviewSource = {
  name: string;
  detail?: string;
  asReported?: string;
};
export type OverviewFact = {
  value: string;
  unavailable?: boolean;
  code?: string;
  attribution: string;
  sources: OverviewSource[];
  reports: { value: string; source: string }[];
  empty: string;
};
const verbs = {
  accept: "Selected",
  edit: "Edited",
  clear: "Cleared",
  reject: "Rejected suggestion",
  no_website: "No website recorded",
  undo: "",
};
/** Current Working Values are the only primary answers. Reports/alternatives are
 * secondary, including when a saved answer is empty. No writes or resolution. */
export function overviewWorkingFact(
  data: Pick<OpportunityWorkspaceData, "context" | "state">,
  id: OpportunityFieldId,
): OverviewFact {
  const field = currentWorkingField(data.context, data.state, id);
  const ref = workingOpportunityReference(data.context, data.state);
  const row = [
    ...ref.Business,
    ...ref.Owners.flatMap((o) => o.rows),
    ...ref.Processing,
  ].find((r) => r.id === id)!;
  const decision =
    field.decision && field.decision.kind !== "undo" ? field.decision : null;
  const noWebsite =
    id === "business_website" && decision?.kind === "no_website";
  const mcc =
    id === "business_industry" && row.value
      ? getFiservMccOption(String(field.current.value))
      : undefined;
  const value = noWebsite
    ? "No website"
    : id === "business_start_date" && row.value
      ? evidenceDate(row.value)
      : id === "legal_address_same_as_business" && row.value
        ? String(field.current.value) === "true"
          ? "Yes"
          : "No"
        : id === "state_filed"
          ? FISERV_US_STATE_OPTIONS.find((s) => s.value === row.value)?.label ||
            row.value
          : mcc
            ? mcc.label
            : row.value;
  const sources = [
    ...new Set(
      [
        workspaceFieldSource(field.current),
        ...(field.current.businessSupport?.qualifications ?? []),
        ...(row.relationship ? [row.relationship] : []),
      ].filter(Boolean),
    ),
  ].map((name): OverviewSource => ({ name }));
  // A provider placeholder is not a business activity. A deliberate human
  // selection/edit of the same text remains the authoritative saved answer.
  const unavailable =
    id === "products_services_sold" &&
    !decision &&
    field.current.origin.class === "provider" &&
    /^insufficient data$/i.test(value);
  if (unavailable) {
    const source = sources.find((s) => s.name === "Business classification");
    if (source) source.asReported = value;
    else sources.push({ name: "Business classification", asReported: value });
  }
  return {
    value,
    ...(unavailable ? { unavailable: true } : {}),
    ...(mcc ? { code: mcc.mcc } : {}),
    sources:
      decision && field.current.origin.class === "internal"
        ? sources.filter((s) => s.name !== decision.actor.name)
        : sources,
    attribution: decision
      ? `${verbs[decision.kind]} by ${decision.actor.name} · ${formatOperationalTimestamp(decision.at, { month: "short", day: "numeric" }, { includeZoneSuffix: false })}`
      : "",
    empty: decision?.kind === "clear" ? "Not set" : "Not saved",
    reports: field.alternatives
      .filter(
        (a) =>
          !(a.status === "pending" && a.field.value === field.current.value),
      )
      .map((a) => ({
        value: `${projectOpportunityRow(id, row.label, a.field).value || "Value unavailable"}${a.status === "rejected" ? " · Suggestion not used" : a.status === "accepted" ? " · Previously selected" : ""}`,
        source: workspaceFieldSource(a.field) || "Reported suggestion",
      })),
  };
}
export function overviewAddress(
  data: Pick<OpportunityWorkspaceData, "context" | "state">,
  kind: "legal" | "business",
): OverviewFact {
  const ids = [
    `${kind}_address`,
    `${kind}_city`,
    `${kind}_state`,
    `${kind}_zip`,
  ] as OpportunityFieldId[];
  const facts = ids.map((id) => overviewWorkingFact(data, id));
  return {
    value: facts
      .map((f) => f.value)
      .filter(Boolean)
      .join(", "),
    empty: facts.some((f) => f.empty === "Not set") ? "Not set" : "Not saved",
    attribution: [
      ...new Set(facts.map((f) => f.attribution).filter(Boolean)),
    ].join(" · "),
    sources: facts.flatMap((f, i) =>
      f.sources.map((s) => ({
        name: s.name,
        detail: `${["Street", "City", "State", "ZIP"][i]}: ${f.value || f.empty}`,
      })),
    ),
    reports: facts.flatMap((f, i) =>
      f.reports.map((r) => ({
        ...r,
        value: `${["Street", "City", "State", "ZIP"][i]}: ${r.value}`,
      })),
    ),
  };
}
