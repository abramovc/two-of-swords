export const FISERV_SIGNED_DATE_FORMATTER_VERSION =
  "fiserv-visible-signed-date:iana-or-utc-v1";

export type FiservVisibleSignedDate = {
  date: string;
  displayRule: string;
  formatterVersion: string;
  timezoneUsed: string;
  usedUtcFallback: boolean;
};

function getValidTimezone(timezone: string | null | undefined) {
  const candidate = timezone?.trim();
  if (!candidate) {
    return null;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return null;
  }
}

export function formatFiservVisibleSignedDate({
  completedAt,
  timezone,
}: {
  completedAt: Date;
  timezone: string | null | undefined;
}): FiservVisibleSignedDate {
  if (Number.isNaN(completedAt.getTime())) {
    throw new Error("Completed timestamp is invalid.");
  }

  const validTimezone = getValidTimezone(timezone);
  const timezoneUsed = validTimezone ?? "UTC";
  const formatter = new Intl.DateTimeFormat("en-US", {
    calendar: "iso8601",
    day: "2-digit",
    month: "2-digit",
    numberingSystem: "latn",
    timeZone: timezoneUsed,
    year: "numeric",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(completedAt)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;

  return {
    date,
    displayRule: validTimezone ? `evidence timezone: ${validTimezone}` : "UTC fallback",
    formatterVersion: FISERV_SIGNED_DATE_FORMATTER_VERSION,
    timezoneUsed,
    usedUtcFallback: validTimezone === null,
  };
}
