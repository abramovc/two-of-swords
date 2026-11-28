import type { OpportunityQueueRow } from "./queue-view";
export type FilterKey = "status" | "waitingOn" | "owner" | "assignee" | "archived";
export type ActiveFilter = { key: FilterKey; value: string };
export type DatePreset = "today" | "7d" | "30d" | "any" | "custom";
export type QuickFilter = "mine" | "waiting-payline" | "waiting-merchant" | "follow-up";
export type QueueFilters = { lensId: QuickFilter | null; filters: ActiveFilter[]; datePreset: DatePreset; customFrom: string; customTo: string };
export const defaultQueueFilters: QueueFilters = { lensId: null, filters: [], datePreset: "30d", customFrom: "", customTo: "" };
export const UNASSIGNED = "unassigned";
export function dayKeyToTime(key: string): number {
  return Date.parse(`${key}T00:00:00.000Z`);
}
export function inDateWindow(day: string, preset: DatePreset, from: string, to: string, today: string) {
  if (preset === "any") return true;
  if (preset === "custom") return (!from || day >= from) && (!to || day <= to);
  const days = preset === "today" ? 0 : preset === "7d" ? 6 : 29;
  return day <= today && dayKeyToTime(day) >= dayKeyToTime(today) - days * 86400000;
}
export function filterOpportunityQueue(rows: OpportunityQueueRow[], query: QueueFilters, currentUserId: string, today: string) {
  return rows.filter((row) => {
    if (row.archived !== query.filters.some((f) => f.key === "archived")) return false;
    if (query.lensId === "mine" && row.assignee?.id !== currentUserId) return false;
    if (query.lensId === "waiting-payline" && row.waitingOn !== "Two of Swords") return false;
    if (query.lensId === "waiting-merchant" && row.waitingOn !== "Merchant") return false;
    if (query.lensId === "follow-up" && row.status !== "Follow-up") return false;
    if (!inDateWindow(row.lastActivityAt, query.datePreset, query.customFrom, query.customTo, today)) return false;
    for (const key of new Set(query.filters.map((f) => f.key))) {
      if (key === "archived") continue;
      const current = key === "owner" || key === "assignee" ? row[key]?.id ?? UNASSIGNED : row[key];
      if (!query.filters.some((f) => f.key === key && f.value === current)) return false;
    }
    return true;
  });
}
