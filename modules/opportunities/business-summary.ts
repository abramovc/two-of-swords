import {
  currentWorkingField,
  workingOpportunityReference,
} from "./working-state";
import {
  workspaceSource,
  type OpportunityWorkspaceData,
} from "./workspace-view";
import {
  evidenceDate,
  reportedEvidence,
  type EvidenceRow,
} from "./reported-evidence";
import type { OpportunityFieldId } from "./reference";

/** Small deterministic presentation of existing answers/reports, not resolution.
 * Human clears suppress summary fallbacks; the separate reports stay inspectable. */
export function opportunityBusinessSummary(
  data: OpportunityWorkspaceData,
): EvidenceRow[] {
  const reference = workingOpportunityReference(data.context, data.state);
  const fields = [
    ...reference.Business,
    ...reference.Owners.flatMap((o) => o.rows),
  ];
  const value = (id: OpportunityFieldId) =>
    fields.find((f) => f.id === id)?.value || "";
  const human = (id: OpportunityFieldId) => {
    const f = currentWorkingField(data.context, data.state, id);
    return (
      (f.decision && f.decision.kind !== "undo") ||
      f.current.origin.class === "internal" ||
      f.current.origin.class === "intake"
    );
  };
  const reports = (
    data.reported ?? reportedEvidence(data.enrichment.evidence, "legacy")
  ).summary;
  const lines: EvidenceRow[] = [];
  const add = (id: OpportunityFieldId, prefix: string) => {
    if (value(id))
      lines.push({
        value: `${prefix}${value(id)}`,
        source: workspaceSource(data, id),
      });
  };
  if (value("products_services_sold"))
    add("products_services_sold", "Products / services: ");
  else if (!human("products_services_sold")) {
    const activities = reports.activities;
    lines.push(
      ...activities
        .slice(0, 2)
        .map((r) => ({
          ...r,
          value: `Reported ${/^(NAICS|MCC) /.test(r.value) ? "classification" : "activity"}: ${r.value}`,
        })),
    );
  }
  if (!value("products_services_sold"))
    add("business_industry", "Business classification: ");
  if (value("company_structure")) add("company_structure", "Structure: ");
  else if (!human("company_structure"))
    lines.push(
      ...reports.structures.map((r) => ({
        ...r,
        value: `Reported structure: ${r.value}`,
      })),
    );
  const date = value("business_start_date");
  if (date) {
    const field = currentWorkingField(
      data.context,
      data.state,
      "business_start_date",
    ).current;
    const reportedDate =
      !human("business_start_date") &&
      (field.businessSupport?.rule === "registration" ||
        field.origin.class === "provider");
    lines.push({
      value: `${reportedDate ? "Formed / registered" : "Business start / formation date"}: ${evidenceDate(date)}`,
      source: workspaceSource(data, "business_start_date"),
    });
  } else if (!human("business_start_date")) lines.push(...reports.formation);
  add("state_filed", "State filed: ");
  const name = [value("owner_first_name"), value("owner_last_name")]
    .filter(Boolean)
    .join(" ");
  if (name)
    lines.push({
      value: `${name}${value("owner_title") ? ` — ${value("owner_title")}` : ""}`,
      source: [
        ...new Set(
          [
            workspaceSource(data, "owner_first_name"),
            workspaceSource(data, "owner_last_name"),
            workspaceSource(data, "owner_title"),
          ].filter(Boolean),
        ),
      ].join(" · "),
    });
  else if (
    !["owner_first_name", "owner_last_name", "owner_title"].some((id) =>
      human(id as OpportunityFieldId),
    )
  )
    lines.push(
      ...reports.people.map((r) => ({ ...r, value: `Reported: ${r.value}` })),
    );
  add("has_additional_owners_25_pct", "Additional owners (25%+): ");
  const unique = new Map<string, EvidenceRow>();
  for (const line of lines) {
    const prior = unique.get(line.value);
    unique.set(line.value, {
      ...line,
      source: [...new Set([prior?.source, line.source].filter(Boolean))].join(
        " · ",
      ),
    });
  }
  return [...unique.values()];
}
