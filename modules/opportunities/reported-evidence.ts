import { overviewFilings, reportIdentity, type FilingReport, type ReportDetail } from "./overview-evidence";
import { boundedActivityText, malformedObservations, type EnrichmentEvidence, type EnrichmentObservation } from "./enrichment-view";
import { businessSources } from "./business-source";
import { registrationStanding } from "./registration-standing";
import { formatCalendarDate } from "@/lib/datetime";

export const evidenceGroups = [
  "activities",
  "naics",
  "formation",
  "people",
  "addresses",
  "registrations",
] as const;
export type EvidenceGroup = (typeof evidenceGroups)[number];
export type EvidenceRow = {
  value: string;
  source: string;
  topic?: "structure" | "formation";
  detail?: ReportDetail;
  filing?: FilingReport;
};
export type EvidencePage = {
  rows: EvidenceRow[];
  offset: number;
  total: number;
  notice: string;
};
export type ReportedEvidence = {
  key: string;
  standingConcern?: string;
  websiteState: "reported" | "not-reported" | "unavailable";
  summary: {
    activities: EvidenceRow[];
    structures: EvidenceRow[];
    formation: EvidenceRow[];
    people: EvidenceRow[];
  };
  groups: Record<EvidenceGroup, EvidencePage>;
};
export type EvidenceRequest = {
  key: string;
  group: EvidenceGroup;
  offset: number;
};
export const evidencePageSize = 5;
export const evidenceTitles: Record<EvidenceGroup, string> = {
  activities: "Reported activities",
  naics: "NAICS",
  formation: "Reported structure and formation",
  people: "Reported people and roles",
  addresses: "Reported addresses",
  registrations: "Registration standing",
};
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strings = (v: unknown) =>
  Array.isArray(v) ? v.map(text).filter(Boolean) : [];
export function evidenceDate(v: string) {
  try {
    return formatCalendarDate(v, {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return v;
  } // Retain the literal reported date; never invent a corrected date.
}

/** Presentation only. Input has already crossed the existing privacy allowlist.
 * Group before paging so one large category cannot hide every other category.
 * Never turn these reports into Working Values or Application answers. */
export function reportedEvidence(
  evidence: EnrichmentEvidence | null,
  key: string,
  request?: EvidenceRequest,
  displayLimitedKinds: EnrichmentObservation["kind"][] = [],
  recoveredAt: Record<string, string> = {},
): ReportedEvidence {
  const rows: Record<EvidenceGroup, EvidenceRow[]> = {
    activities: [],
    naics: [],
    formation: [],
    people: [],
    addresses: [],
    registrations: [],
  };
  const seen = new Set<string>();
  function add(
    group: EvidenceGroup,
    value: string,
    source: string,
    identity = "",
    topic?: EvidenceRow["topic"],
    detail?: ReportDetail,
  ) {
    if (!value) return;
    const signature = JSON.stringify([group, identity, value, source]);
    if (seen.has(signature)) return;
    seen.add(signature);
    rows[group].push({ value, source, ...(topic ? { topic } : {}), ...(detail ? { detail } : {}) });
  }
  for (const [index, o] of (evidence?.observations ?? []).entries()) {
    // Input echoes are selection evidence, not independent Business reports.
    if (o.attributes.submitted === true && o.kind !== "address") continue;
    if (o.kind === "address" && o.attributes.submitted === true && !o.attributes.labels && !o.sources.length && typeof o.attributes.is_registered_agent !== "boolean") continue;
    const a = o.attributes;
    const source = [...new Set([
      ...businessSources([o]).map(s => s.replace(" SOS", " Registry")),
      ...o.sources.filter(s => s.type === "registration" && s.fileNumber).map(s => `Filing ${s.fileNumber}`),
    ])].join(" · ");
    if (o.kind === "classification") {
      add(
        "activities",
        boundedActivityText(text(a.name) || text(a.sector)),
        source || "Business classification", "", undefined, { kind: "classification", description: boundedActivityText(text(a.name) || text(a.sector)) },
      );
      for (const code of strings(a.naics_codes))
        add("activities", `NAICS ${code}`, source || "Business classification", boundedActivityText(text(a.name) || text(a.sector)), undefined, { kind: "classification", system: "NAICS", code, description: boundedActivityText(text(a.name) || text(a.sector)) });
      for (const code of strings(a.mcc_codes))
        add("activities", `MCC ${code}`, source || "Business classification", "", undefined, { kind: "classification", system: "MCC", code, description: "" });
    }
    if (o.kind === "formation" || o.kind === "registration") {
      const date = text(
        o.kind === "formation" ? a.formation_date : a.registration_date,
      );
      add(
        "formation",
        text(a.entity_type),
        source || "Business record",
        "",
        "structure",
      );
      if (date || (o.kind === "formation" && text(a.formation_state)))
        add(
          "formation",
          [
            `${o.kind === "formation" ? date ? "Formed" : "Formation reported" : "Registered"} ${evidenceDate(date)}`,
            text(o.kind === "formation" ? a.formation_state : a.state),
          ]
            .filter(Boolean)
            .join(" · "),
          source || "Business record",
          "",
          "formation",
          { kind: o.kind === "formation" ? "formation" : "registration-date", date, jurisdiction: text(o.kind === "formation" ? a.formation_state : a.state) },
        );
    }
    if (o.kind === "person" || o.kind === "registered_role") {
      const name =
        text(a.name) ||
        [text(a.first_name), text(a.last_name)].filter(Boolean).join(" ");
      // Unidentified report entries remain visible, without inferring a person.
      const roles = [
        ...new Set(
          [...strings(a.titles), text(a.title), text(a.role)].filter(Boolean),
        ),
      ];
      // Only a person/role provider ID establishes identity. A registration ID
      // identifies a filing, not a person; equal names do not establish identity.
      // Preserve unidentified reports without putting their contact data in the DTO.
      for (const role of [roles.length ? roles.join(" · ") : "Role not reported"])
        add(
          "people",
          `${name || "Name not reported"} — ${role}`,
          source || "Business record",
          reportIdentity(o, index), undefined, { kind: o.kind, name: name || "Name not reported", role, identity: reportIdentity(o, index), filing: text(a.registration_id) ? [text(a.state), text(a.file_number)].filter(Boolean).join(" · ") || "Linked filing" : o.sources.filter(s => s.type === "registration").map(s => [s.state, s.fileNumber].filter(Boolean).join(" · ")).filter(Boolean).join("; ") },
        );
    }
    if (o.kind === "address") {
      const address =
        text(a.full_address) ||
        [
          text(a.address_line1),
          text(a.address_line2),
          text(a.city),
          text(a.state),
          text(a.postal_code),
        ]
          .filter(Boolean)
          .join(", ");
      if (!address) continue;
      const labels = [
        ...strings(a.labels),
        ...o.sources.flatMap((s) => s.labels ?? []),
      ];
      const roles = [
        ...new Set([
          ...(a.is_registered_agent === true ? ["Registered agent"] : []),
          ...labels.flatMap((l) => {
            const normalized = l.toLowerCase().replace(/_/g, " ");
            return [
              "principal",
              "physical",
              "business",
              "mailing",
              "registered agent",
            ].includes(normalized)
              ? [normalized.charAt(0).toUpperCase() + normalized.slice(1)]
              : [];
          }),
        ]),
      ];
      const registrationId = text(a.registration_id);
      const registration = registrationId
        ? evidence?.observations.find(
            (r) => r.kind === "registration" && r.providerId === registrationId,
          )
        : undefined;
      const addressSource =
        source ||
        (registration
          ? businessSources([registration])
              .map((s) => s.replace(" SOS", " Registry"))
              .join(" · ")
          : "");
      add(
        "addresses",
        `${address} — ${roles.join(" / ") || (a.registration_id ? "Registration address" : "Role not reported")}`,
        [addressSource || "Business record", a.submitted === true ? "Submitted address metadata" : ""].filter(Boolean).join(" · "), reportIdentity(o, index), undefined,
        { kind: "address", address, roles: roles.length ? roles : [registrationId ? "Registration address" : "Role not reported"], notes: [
          ...(a.submitted === true ? ["Submitted address; metadata does not independently corroborate the address"] : []),
          ...(roles.some(r => r.toLowerCase() === "registered agent") && a.is_registered_agent === false ? ["Labeled as a registered agent address, but not flagged as one"] : []),
          ...(text(a.reported_agent_name) ? [`Reported with the agent name ${text(a.reported_agent_name)}`] : []),
          ...(a.cmra === true ? ["Reported as a commercial mail receiving agency"] : []),
          ...(a.deliverable === false ? ["Reported as undeliverable"] : []),
          ...(text(a.property_type) ? [`Reported property type: ${text(a.property_type)}`] : []),
        ] },
      );
    }
  }
  rows.people.sort((a, b) => Number(b.detail?.kind === "person") - Number(a.detail?.kind === "person"));
  rows.activities.sort(
    (a, b) =>
      Number(/^(NAICS|MCC) /.test(a.value)) -
      Number(/^(NAICS|MCC) /.test(b.value)),
  );
  rows.naics = rows.activities.filter(r => r.detail?.kind === "classification" && r.detail.system === "NAICS");
  const registrations = registrationStanding(evidence);
  // Keep the existing filing identity/conflict algorithm and all status details.
  rows.registrations = overviewFilings(evidence, recoveredAt);
  const incomplete = evidence?.limitations.some((l) =>
    [
      "Observation limit reached",
      "Some observations were malformed",
      "Some source references were malformed",
      "Middesk acquisition is incomplete",
      "Some Middesk retrievals failed or were interrupted",
    ].includes(l),
  );
  const peopleIncomplete = evidence?.peopleEvidenceComplete === undefined ? incomplete :
    !evidence.peopleEvidenceComplete || evidence.limitations.some(l => ["Observation limit reached", "Some observations were malformed", "Some source references were malformed"].includes(l));
  const classificationIncomplete = evidence?.limitations.some((l) =>
    [
      "Industry classification is incomplete",
      "Industry classification is malformed",
      malformedObservations.classification,
    ].includes(l),
  );
  const groups = Object.fromEntries(
    evidenceGroups.map((group) => {
      const offset = request?.group === group ? request.offset : 0;
      const categoryLimitations = {
        activities: [malformedObservations.classification],
        naics: [malformedObservations.classification],
        formation: [malformedObservations.formation],
        people: [malformedObservations.person, malformedObservations.registered_role],
        addresses: [malformedObservations.address],
        registrations: [malformedObservations.registration, malformedObservations.registered_role],
      };
      const categoryKinds: Record<EvidenceGroup, EnrichmentObservation["kind"][]> = {
        activities: ["classification"], naics: ["classification"], formation: ["formation"], people: ["person", "registered_role"],
        addresses: ["address"], registrations: ["registration", "registered_role"],
      };
      const displayNotice = categoryKinds[group].some(kind => displayLimitedKinds.includes(kind))
        ? "Some reported values are omitted or shortened for display." : "";
      return [
        group,
        {
          rows: rows[group].slice(offset, offset + evidencePageSize),
          offset,
          total: rows[group].length,
          notice:
            group === "registrations"
              ? incomplete || evidence?.limitations.includes(malformedObservations.registration)
                ? registrations.notice
                : evidence?.limitations.includes(malformedObservations.registered_role)
                  ? "Available filing details may be incomplete."
                  : displayNotice || registrations.notice
              : !evidence
                ? "Business reports are unavailable."
                : (group === "activities" || group === "naics") && classificationIncomplete
                  ? rows[group].length
                    ? "Activity classification may be incomplete."
                    : "Activity classification is unavailable."
                  : (group === "people" ? peopleIncomplete : incomplete) || evidence.limitations.some(l => categoryLimitations[group].includes(l))
                    ? "Available reports may be incomplete."
                    : displayNotice,
        },
      ];
    }),
  ) as ReportedEvidence["groups"];
  const standingConcern = registrations.rows.some((r) => r.conflict)
    ? "Some registration reports conflict; see Registration standing."
    : registrations.rows.some((r) =>
          /^(Inactive|Dissolved|Revoked)\b/.test(r.standing),
        )
      ? "Some registrations report inactive standing; see Registration standing."
      : "";
  // Choose orientation facts before pagination: a large filing inventory must
  // not displace the formation date or generic structure from the summary.
  const summary = {
    activities: rows.activities.slice(0, 2),
    structures: rows.formation
      .filter((r) => r.topic === "structure")
      .slice(0, 2),
    formation: rows.formation
      .filter((r) => r.topic === "formation")
      .sort((a, b) => Number(b.detail?.kind === "formation") - Number(a.detail?.kind === "formation"))
      .slice(0, 2),
    people: rows.people.slice(0, 2),
  };
  const websiteState = evidence?.observations.some(o => o.kind === "website" && o.attributes.submitted !== true && text(o.attributes.url))
    ? "reported" : !evidence || incomplete || evidence.limitations.some(l => /website/i.test(l)) ? "unavailable" : "not-reported";
  return { key, groups, summary, standingConcern, websiteState };
}

export function validEvidenceRequest(value: unknown): value is EvidenceRequest {
  if (!value || typeof value !== "object") return false;
  const r = value as EvidenceRequest;
  return (
    typeof r.key === "string" &&
    /^[a-f0-9]{64}$/.test(r.key) &&
    evidenceGroups.includes(r.group) &&
    Number.isSafeInteger(r.offset) &&
    r.offset >= 0 &&
    r.offset % evidencePageSize === 0
  );
}
