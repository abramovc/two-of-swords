import type { WorkspaceActivityRow } from "@/modules/activity/read-model";

/** Safe scalar receipts only. Provider payloads and note bodies are not Activity. */
export type OpportunityActivityReceipt = {
  sourceType: "opportunity_created" | "opportunity_enrichment_settled" | "note_added" | "application_created";
  sourceId: string;
  opportunityId: string;
  recordLabel: string | null;
  occurredAt: string;
  actorUserId: string | null;
  actorName: string | null;
  intakeSource: string;
  outcome: string | null;
  applicationAccessible?: boolean;
};

export function projectOpportunityActivity(row: OpportunityActivityReceipt): WorkspaceActivityRow {
  const system = row.sourceType === "opportunity_enrichment_settled";
  const website = row.sourceType === "opportunity_created" && row.intakeSource === "payline_website";
  const source = row.intakeSource === "payline_website" ? "Two of Swords lead form"
    : row.intakeSource === "internal_manual" ? "Created in Two of Swords" : null;
  const settlement = row.outcome === "failed" ? "Business Enrichment failed"
    : row.outcome === "partial" ? "Business Enrichment completed — partial results"
    : row.outcome === "no_result" ? "Business Enrichment completed — no usable results"
    : "Business Enrichment completed";
  return {
    id: `${row.sourceType}:${row.sourceId}`,
    occurredAt: new Date(row.occurredAt).toISOString(),
    actorKind: system || website ? "payline" : row.actorUserId ? "internal" : "unknown",
    actorDisplay: system ? "Two of Swords" : website ? "Two of Swords lead form"
      : row.actorUserId ? row.actorName?.trim() || "Former user" : "Unknown",
    activityLabel: row.sourceType === "opportunity_created" ? `Opportunity created${source ? ` · ${source}` : ""}`
      : system ? settlement
      : row.sourceType === "application_created" ? "Application created from Opportunity" : "Opportunity note added",
    recordKey: row.sourceType === "application_created" ? `application:${row.sourceId}` : `opportunity:${row.opportunityId}`,
    recordLabel: row.recordLabel?.trim() || "Opportunity",
    destination: row.sourceType === "application_created"
      ? row.applicationAccessible ? `/applications/${row.sourceId}` : null
      : `/opportunities/${row.opportunityId}`,
    sourceType: row.sourceType,
    result: system ? row.outcome === "failed" ? "failure" : row.outcome === "completed" ? "success" : null : null,
  };
}
