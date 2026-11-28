import { publicFormCountryHistory, type CountryObservation } from "@/modules/online-forms/country";
import { getApplicationSubmissionOccurrence } from "./submission-occurrence";
/** Application Detail only. Domain records remain the history authority. */
type Actor = { id: string | null; name: string | null };
type OccurrenceTime = Date | string | null;

export type ApplicationActivityItem = {
  id: string;
  label: string;
  actor: string;
  occurredAt: string;
  opportunityHref?: string;
};

type ApplicationActivitySources = {
  id: string;
  createdAt: OccurrenceTime;
  createdByCallerId?: string | null;
  createdByUserId: string | null;
  createdByUserName: string | null;
  externalReference: string | null;
  draftData?: Record<string, unknown>;
  fromOpportunity?: boolean;
  activityOpportunityId?: string | null;
  packetSetup?: { id?: string; updatedAt?: OccurrenceTime; signatureAddedAt?: OccurrenceTime; signatureAddedByUserId?: string | null; signatureAddedByName?: string | null } | null;
  countryObservations?: CountryObservation[];
  acceptedSubmission?: ReturnType<typeof getApplicationSubmissionOccurrence>;
  publicSubmission: {
    id: string;
    convertedApplicationId: string | null;
    sourceType: string;
    submittedAt: OccurrenceTime;
  } | null;
  promotion?: { id: string; occurredAt: OccurrenceTime } | null;
  notes: {
    id: string;
    opportunityId?: string | null;
    createdByUserId: string | null;
    createdByUserName: string | null;
    createdAt: OccurrenceTime;
  }[];
  responsibilityHistory: {
    id: string;
    responsibilityType: string;
    actorUserId: string | null;
    actorName: string | null;
    occurredAt: OccurrenceTime;
  }[];
};

function internalActor({ id, name }: Actor) {
  return id ? name?.trim() || "Internal user" : "Unknown";
}

function occurrenceMillis(value: OccurrenceTime) {
  return value === null ? NaN : new Date(value).getTime();
}

export function getApplicationActivity(
  application: ApplicationActivitySources,
): ApplicationActivityItem[] {
  const createdAt = occurrenceMillis(application.createdAt);
  const rows: ApplicationActivityItem[] = [];
  const submission = application.publicSubmission;
  const boundSubmission = submission?.convertedApplicationId === application.id
    ? submission
    : null;

  function add(id: string, label: string, actor: string, time: OccurrenceTime) {
    const occurredAt = occurrenceMillis(time);
    if (!Number.isFinite(occurredAt) || !Number.isFinite(createdAt) || occurredAt < createdAt) {
      return;
    }
    rows.push({ id, label, actor, occurredAt: new Date(occurredAt).toISOString() });
  }

  // Public ensure/submit uses the source form's internal owner as createdBy.
  // That reference is not evidence that the owner performed public creation.
  const entry = application.draftData?.applicationEntry as { kind?: string } | undefined;
  const creator = application.createdByCallerId ? "Partner API" : application.fromOpportunity
    ? internalActor({ id: application.createdByUserId, name: application.createdByUserName })
    : entry?.kind === "online_form" || boundSubmission?.sourceType === "evergreen_online_form"
    ? "Two of Swords"
    : application.externalReference?.startsWith("public-session:") &&
        boundSubmission?.sourceType !== "individual_packet"
      ? "Unknown"
      : internalActor({ id: application.createdByUserId, name: application.createdByUserName });

  add(`application:${application.id}`, application.fromOpportunity ? "Application created from Opportunity" : "Application created", creator, application.createdAt);
  if (application.fromOpportunity && application.activityOpportunityId && rows[0]) {
    rows[0].opportunityHref = `/opportunities/${application.activityOpportunityId}`;
  }
  const occurrence = application.acceptedSubmission ?? getApplicationSubmissionOccurrence(application.id, boundSubmission);
  const country = publicFormCountryHistory(application.countryObservations ?? [], occurrence);
  if (occurrence) {
    add(`submission:${occurrence.id}`, country.summary?.label ?? "Merchant submitted", occurrence.actor, occurrence.submittedAt);
  } else if (country.summary) {
    add(`country-start:${application.id}`, country.summary.label, "Merchant", country.summary.occurredAt);
  }
  for (const change of country.changes) add(change.id, change.label, "Merchant", change.occurredAt);
  const acquisition = application.packetSetup;
  if (acquisition?.id && acquisition.signatureAddedAt && acquisition.signatureAddedByUserId) {
    add(`signature-added:${acquisition.id}`, "Signature added", internalActor({ id: acquisition.signatureAddedByUserId, name: acquisition.signatureAddedByName ?? null }), acquisition.signatureAddedAt);
  }
  for (const history of application.responsibilityHistory) {
    const label = history.responsibilityType === "assignee"
      ? "Assignee changed"
      : history.responsibilityType === "waiting_on"
        ? "Waiting On changed"
        : null;
    if (label) {
      add(`responsibility:${history.id}`, label,
        internalActor({ id: history.actorUserId, name: history.actorName }), history.occurredAt);
    }
  }
  if (application.promotion) {
    add(`application_promoted:${application.promotion.id}`, "Promoted Application to Merchant", "Unknown", application.promotion.occurredAt);
  }
  for (const note of application.notes) {
    if (note.opportunityId) continue; // Inherited history is not an Application note-added event.
    add(`note:${note.id}`, "Note added",
      internalActor({ id: note.createdByUserId, name: note.createdByUserName }), note.createdAt);
  }

  // Ascending occurrence order matches the approved timeline. Source IDs keep
  // repeated labels distinct and equal timestamps deterministic across refreshes.
  return rows.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
}
