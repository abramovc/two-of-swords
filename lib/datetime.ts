// Shared operational presentation, extending the existing email convention.
// Storage, reporting boundaries and recorded signing zones do not use this module.
export const OPERATIONAL_TIME_ZONE = "America/Phoenix";
export const OPERATIONAL_TIME_ZONE_LABEL = "MST";

type Instant = Date | string | number;
type DateFields = Pick<Intl.DateTimeFormatOptions, "year" | "month" | "day">;
type TimestampFields = DateFields &
  Pick<Intl.DateTimeFormatOptions, "hour" | "minute">;

const dateFields: DateFields = { month: "short", day: "numeric", year: "numeric" };

/** Only operational instants. Callers retain their existing missing/invalid fallbacks. */
export function formatOperationalTimestamp(
  value: Instant,
  fields: TimestampFields = { ...dateFields, hour: "numeric", minute: "2-digit" },
  { includeZoneSuffix = true }: { includeZoneSuffix?: boolean } = {},
) {
  const label = new Intl.DateTimeFormat("en-US", {
    ...fields,
    timeZone: OPERATIONAL_TIME_ZONE,
  }).format(new Date(value));
  return includeZoneSuffix ? `${label} ${OPERATIONAL_TIME_ZONE_LABEL}` : label;
}

/** Standing-strip metadata only; callers choose an unavailable label or omit a transition. */
export function formatCompactOperationalTimestamp(value: unknown): string | null {
  if (
    !(value instanceof Date) &&
    typeof value !== "string" &&
    typeof value !== "number"
  ) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return formatOperationalTimestamp(date, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }, { includeZoneSuffix: false });
}

const dayKeyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: OPERATIONAL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Phoenix calendar day for UI grouping/filtering and generation-date filenames. */
export function operationalDayKey(value: Instant) {
  const parts = dayKeyFormatter.formatToParts(new Date(value));
  const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** A YYYY-MM-DD calendar value, never an instant to convert to Phoenix. */
export function formatCalendarDate(value: string, fields: DateFields = dateFields) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError("Expected a calendar date in YYYY-MM-DD form.");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError("Invalid calendar date.");
  }
  return new Intl.DateTimeFormat("en-US", { ...fields, timeZone: "UTC" }).format(date);
}
