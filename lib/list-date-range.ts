import { formatCalendarDate, operationalDayKey } from "@/lib/datetime";

export type ListDateRange = {
  preset: "today" | "7d" | "30d" | "any" | "custom";
  from: string;
  to: string;
};
export const DEFAULT_LIST_DATE_RANGE: ListDateRange = {
  preset: "30d",
  from: "",
  to: "",
};
export const LIST_DATE_PRESETS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "any", label: "Any time" },
] as const;
export function listDateLabel({ preset, from, to }: ListDateRange) {
  const format = (day: string) =>
    formatCalendarDate(day, { month: "short", day: "numeric" });
  if (preset === "custom")
    return from && to
      ? `${format(from)} – ${format(to)}`
      : from
        ? `From ${format(from)}`
        : to
          ? `Until ${format(to)}`
          : "Custom range";
  return LIST_DATE_PRESETS.find((option) => option.value === preset)!.label;
}
export function calendarDaysBefore(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    formatCalendarDate(value);
    return true;
  } catch {
    return false;
  }
}
export function restoreListDateRange(value: unknown): ListDateRange {
  if (!value || typeof value !== "object") return DEFAULT_LIST_DATE_RANGE;
  const range = value as Partial<ListDateRange>;
  if (
    range.preset === "custom" &&
    (range.from === "" || isCalendarDay(range.from)) &&
    (range.to === "" || isCalendarDay(range.to)) &&
    (!range.from || !range.to || range.from <= range.to)
  ) {
    return { preset: "custom", from: range.from!, to: range.to! };
  }
  if (LIST_DATE_PRESETS.some((option) => option.value === range.preset))
    return { preset: range.preset!, from: "", to: "" };
  return DEFAULT_LIST_DATE_RANGE;
}
/** Apply to the authoritative instant, never its display label. Keeps source ordering. */
export function isInListDateRange(
  value: Date | string,
  range: ListDateRange,
  today: string,
) {
  if (range.preset === "any") return true;
  const day = operationalDayKey(value);
  if (range.preset === "custom")
    return (!range.from || day >= range.from) && (!range.to || day <= range.to);
  const days = range.preset === "today" ? 0 : range.preset === "7d" ? 6 : 29;
  return day <= today && day >= calendarDaysBefore(today, days);
}
