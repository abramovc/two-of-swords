import { formatOperationalTimestamp, operationalDayKey } from "@/lib/datetime";
import { operationalCapabilities, OPPORTUNITY_STATUSES, STATUS_VALUE, WAITING_VALUE, WAITING_VALUES, type ClosureReason, type OpportunityStatus, type WaitingOnParty } from "./operations";
import { effectiveOpportunityFields, parseOpportunityWorkingState } from "./working-state";
import { projectOpportunityRow } from "./reference";
import type { Opportunity } from "./queries";
import { capturedOpportunityLocality, correlatedOpportunityName } from "./correlation";

export type OpportunityPerson = { id: string; name: string; initials: string };
export type OpportunityQueueRow = {
  id: string; displayName: string; city: string; state: string;
  owner: OpportunityPerson | null; assignee: OpportunityPerson | null;
  status: OpportunityStatus; waitingOn: WaitingOnParty; closureReason?: ClosureReason;
  lastActivity: string; lastActivityAt: string; archived: boolean; revision: number;
  capabilities: ReturnType<typeof operationalCapabilities>;
};
export type QueueData = { rows: OpportunityQueueRow[]; people: OpportunityPerson[]; currentUserId: string; today: string };
export type QueueResult = { ok: true; data: QueueData } | { ok: false };
export type QueueRecord = Omit<Opportunity, "linkedApplicationId"> & {
  ownerName: string | null; ownerEmail: string | null; assigneeName: string | null; assigneeEmail: string | null;
  updatedAt: string; archivedAt: string | null; closureReason: ClosureReason | null; operationalRevision: number;
};
export function queuePerson(id: string | null, name: string | null, email: string | null): OpportunityPerson | null {
  if (!id) return null;
  const label = name?.trim() || email || id;
  return { id, name: label, initials: label.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase() };
}
export function projectQueueRow(record: QueueRecord, actor: { userId: string; role: "admin" | "standard" }): OpportunityQueueRow {
  const state = parseOpportunityWorkingState(record.workingState);
  const fields = effectiveOpportunityFields(record, state);
  const locality = capturedOpportunityLocality(record.correlation);
  const value = (id: "business_legal_name") => projectOpportunityRow(id, "", fields[id]).value;
  const status = OPPORTUNITY_STATUSES.find((label) => STATUS_VALUE[label] === record.status);
  const waitingOn = WAITING_VALUES.find((label) => WAITING_VALUE[label] === record.waitingOn);
  if (!status || !waitingOn) throw new Error("Invalid Opportunity lifecycle");
  return {
    id: record.id, displayName: correlatedOpportunityName(value("business_legal_name"), !!state.fields.business_legal_name, record.correlation), ...locality,
    owner: queuePerson(record.ownerUserId, record.ownerName, record.ownerEmail),
    assignee: queuePerson(record.assigneeUserId, record.assigneeName, record.assigneeEmail),
    status, waitingOn, closureReason: record.closureReason ?? undefined,
    lastActivity: formatOperationalTimestamp(record.updatedAt, { month: "short", day: "numeric" }, { includeZoneSuffix: false }),
    lastActivityAt: operationalDayKey(record.updatedAt), archived: record.archivedAt !== null, revision: record.operationalRevision,
    capabilities: operationalCapabilities(actor.role, actor.userId, record)
  };
}
