import type {
  EnrichmentEvidence,
  EnrichmentObservation,
} from "./enrichment-view";
import { registrationStanding } from "./registration-standing";
import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";

// Presentation of known source vocabulary only; unknown literals stay intact.
const reportLabels: Record<string, string> = {
  GOOD_STANDING: "Good standing",
  CORPORATION: "Corporation",
  GOVERNINGPERSON: "Governing person",
  EXECUTOR: "Executor",
  MEMBER: "Member",
  ORGANIZER: "Organizer",
  DIRECTOR: "Director",
  SECRETARY: "Secretary",
  "AUTHORIZED SIGNER": "Authorized signer",
  "REGISTERED AGENT": "Registered agent",
  "REGISTERED CORPORATE AGENT": "Registered corporate agent",
  "CHIEF EXECUTIVE OFFICER": "Chief executive officer",
  "CHIEF FINANCIAL OFFICER": "Chief financial officer",
  active: "Active",
  inactive: "Inactive",
  dissolved: "Dissolved",
  revoked: "Revoked",
};
export const overviewReportLabel = (value: string) =>
  value
    .split(" · ")
    .map((v) => (Object.hasOwn(reportLabels, v) ? reportLabels[v] : v))
    .join(" · ");
export const overviewJurisdiction = (value: string) =>
  FISERV_US_STATE_OPTIONS.find((s) => s.value === value)?.label ?? value;

export type FilingReport = {
  identity: string;
  jurisdiction: string;
  relationship: string;
  standing: string;
  substatus: string;
  statusDetails: string;
  entityType: string;
  registeredOn: string;
  fileNumber: string;
  conflict: boolean;
  agents: { name: string; address: string }[];
  officers: { name: string; role: string }[];
  detailNotice: string;
};
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strings = (v: unknown) =>
  Array.isArray(v) ? v.map(text).filter(Boolean) : [];

/** Explicit display DTO. Filing roles join by exact filing + response identity,
 * never by a name or shared jurisdiction. Contacts and arbitrary payloads cannot
 * enter this projection. The caller pages the resulting filing reports. */
export function overviewFilings(
  evidence: EnrichmentEvidence | null,
  recoveredAt: Record<string, string>,
) {
  const rows: { value: string; source: string; filing: FilingReport }[] = [];
  for (const [index, o] of (evidence?.observations ?? []).entries()) {
    if (o.kind !== "registration" || o.attributes.submitted === true) continue;
    const standing = registrationStanding({
      version: 2,
      observations: [o],
      limitations: [],
    }).rows[0];
    const a = o.attributes;
    const roles = (evidence?.observations ?? []).filter(
      (r) =>
        r.kind === "registered_role" &&
        r.attributes.submitted !== true &&
        (o.providerId
          ? r.attributes.registration_id === o.providerId
          : !r.attributes.registration_id &&
            !!text(a.file_number) &&
            !!text(a.state) &&
            r.attributes.file_number === a.file_number &&
            r.attributes.state === a.state) &&
        r.provenance?.responseId === o.provenance?.responseId,
    );
    const agents = roles
      .filter((r) => r.attributes.role === "Registered agent")
      .map((r) => ({
        name: text(r.attributes.name),
        address: text(r.attributes.reported_address),
      }));
    const officers = roles
      .filter((r) => r.attributes.role !== "Registered agent")
      .map((r) => ({
        name: text(r.attributes.name) || "Name not reported",
        role:
          [
            ...new Set(
              [
                ...strings(r.attributes.titles),
                text(r.attributes.title),
                text(r.attributes.role),
              ].filter(Boolean),
            ),
          ].join(" · ") || "Role not reported",
      }));
    const filing: FilingReport = {
      identity: o.providerId
        ? `id:${o.providerId}`
        : text(a.file_number)
          ? JSON.stringify([
              text(a.state),
              text(a.country_code),
              text(a.file_number),
            ])
          : `unidentified:${index}`,
      jurisdiction: standing.jurisdiction,
      relationship: /^(domestic|foreign)$/i.test(text(a.jurisdiction))
        ? text(a.jurisdiction)
            .toLowerCase()
            .replace(/^./, (s) => s.toUpperCase())
        : text(a.jurisdiction),
      standing: text(a.status),
      substatus: text(a.sub_status),
      statusDetails: text(a.status_details),
      entityType: text(a.entity_type),
      registeredOn: text(a.registration_date),
      fileNumber: text(a.file_number),
      conflict: false,
      agents: agents.slice(0, 20),
      officers: officers.slice(0, 20),
      detailNotice:
        agents.length > 20 || officers.length > 20
          ? "Some filing entries are omitted from this display."
          : "",
    };
    const recovery = o.provenance?.responseId
      ? recoveredAt[o.provenance.responseId]
      : undefined;
    const source = [
      standing.source || "Business record",
      recovery
        ? `Middesk recovery · Retrieved ${new Date(recovery).toISOString()}`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    // Only identical reports with established filing identity collapse. Keep
    // separately attributed recovery even when its values match publication.
    if (
      rows.some(
        (r) =>
          r.filing.identity === filing.identity &&
          JSON.stringify(r.filing) === JSON.stringify(filing) &&
          r.source === source,
      )
    )
      continue;
    rows.push({
      value: `${standing.jurisdiction} — ${standing.standing}`,
      source,
      filing,
    });
  }
  const comparable = (f: FilingReport) => [
    f.jurisdiction,
    f.relationship,
    f.standing,
    f.substatus,
    f.statusDetails,
    f.entityType,
    f.registeredOn,
    f.fileNumber,
  ];
  for (const row of rows)
    row.filing.conflict = rows.some(
      (other) =>
        other !== row &&
        other.filing.identity === row.filing.identity &&
        comparable(row.filing).some(
          (v, i) =>
            v &&
            comparable(other.filing)[i] &&
            v.toLowerCase() !== comparable(other.filing)[i].toLowerCase(),
        ),
    );
  for (const row of rows)
    if (row.filing.conflict) row.value += " — Conflicting evidence";
  return rows.sort(
    (a, b) =>
      Number(b.filing.relationship === "Domestic") -
        Number(a.filing.relationship === "Domestic") ||
      a.filing.jurisdiction.localeCompare(b.filing.jurisdiction) ||
      a.filing.identity.localeCompare(b.filing.identity),
  );
}

export type ReportDetail =
  | {
      kind: "person" | "registered_role";
      name: string;
      role: string;
      identity: string;
      filing: string;
    }
  | { kind: "address"; address: string; roles: string[]; notes: string[] }
  | {
      kind: "classification";
      code?: string;
      description: string;
      system?: "NAICS" | "MCC";
    }
  | {
      kind: "formation" | "registration-date";
      date: string;
      jurisdiction: string;
    };

export function reportIdentity(o: EnrichmentObservation, index: number) {
  return o.providerId
    ? JSON.stringify([o.kind, o.providerId])
    : `unidentified:${index}`;
}
