import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { malformedObservations, type EnrichmentEvidence } from "./enrichment-view";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const labels: Record<string, string> = {
  active: "Active", inactive: "Inactive", dissolved: "Dissolved",
  revoked: "Revoked", unknown: "Unknown",
};
const label = (value: string) => Object.hasOwn(labels, value.toLowerCase()) ? labels[value.toLowerCase()] : value;
const incompleteLimitations = new Set([
  "Observation limit reached", "Some observations were malformed",
  "Some source references were malformed", "Middesk acquisition is incomplete",
  "Some Middesk retrievals failed or were interrupted",
  malformedObservations.registration,
]);

/** Display only, consuming the existing authorized, sanitized evidence read.
 * Never resolve a Working Value, reprocess provider bodies, or infer entity-wide
 * standing. Keep each report's status/details together and its provenance intact.
 */
export function registrationStanding(evidence: EnrichmentEvidence | null) {
  const rows: {
    jurisdiction: string; standing: string; source: string;
    responseIds: string[]; identity: string; values: string[];
    conflict: boolean;
  }[] = [];
  for (const observation of evidence?.observations ?? []) {
    if (observation.kind !== "registration" || observation.attributes.submitted === true) continue;
    const a = observation.attributes;
    const state = text(a.state), country = text(a.country_code);
    const usState = (!country || country === "US")
      ? FISERV_US_STATE_OPTIONS.find(option => option.value === state)
      : undefined;
    // jurisdiction is DOMESTIC/FOREIGN, not the geographic jurisdiction.
    const jurisdiction = usState?.label || [state, country].filter(Boolean).join(", ") || "Jurisdiction not reported";
    const values = [text(a.status), text(a.sub_status), text(a.status_details)];
    const details = [...new Set(values.slice(1).filter(Boolean).map(label))]
      .filter(value => value !== label(values[0]));
    const standing = `${label(values[0]) || "Status not reported"}${details.length ? ` (${details.join("; ")})` : ""}`;
    const source = usState ? `${state} Registry` : "";
    // Distinct filings in one state are not automatically contradictory.
    // Without a filing identity retain separate reports rather than invent one.
    const identity = observation.providerId
      ? `id:${observation.providerId}`
      : text(a.file_number)
        ? JSON.stringify([state, country, text(a.file_number)])
        : `unidentified:${rows.length}`;
    const responseId = observation.provenance?.responseId;
    const duplicate = rows.find(row => row.identity === identity && row.jurisdiction === jurisdiction &&
      values.every((value, index) => value.toLowerCase() === row.values[index + 2].toLowerCase()));
    if (duplicate) {
      if (responseId && !duplicate.responseIds.includes(responseId)) duplicate.responseIds.push(responseId);
    } else rows.push({ jurisdiction, standing, source, identity,
      responseIds: responseId ? [responseId] : [], values: [state, country, ...values], conflict: false });
  }
  for (const row of rows) {
    row.conflict = rows.some(other => other !== row && other.identity === row.identity && (
      row.values.some((value, index) =>
        value && other.values[index] && value.toLowerCase() !== other.values[index].toLowerCase())
    ));
  }
  const incomplete = evidence?.limitations.some(value => incompleteLimitations.has(value)) ?? false;
  return {
    rows: rows.sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction) || a.identity.localeCompare(b.identity) || a.standing.localeCompare(b.standing)),
    notice: incomplete
      ? "Registration evidence is incomplete; available reports may not show every registration or disagreement."
      : !evidence
        ? "Registration evidence is unavailable."
        : !rows.length
          ? "No registration evidence reported."
          : "",
  };
}
