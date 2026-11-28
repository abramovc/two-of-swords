import "server-only";
import { validMonth } from "./intake-contracts";
import { ReportError } from "./report-reader";

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const invalid = (field: string): never => {
  throw new ReportError(
    `Invalid or missing source period fields: ${field}. Original retained; no revenue added.`,
  );
};
function monthValue(year: string, month: string | number, field: string) {
  const value = `${year}-${String(month).padStart(2, "0")}-01`;
  if (!validMonth(value)) return invalid(field);
  return value;
}
function shiftMonth(month: string, by: number) {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}

/** Validate only evidenced representations. Raw period lexemes remain unchanged.
 * Optional month is omitted only by read-only adapter validation, never intake. */
export function validateSourcePeriods(
  family: string,
  periods: Record<string, string>[],
  reportingMonth?: string,
) {
  if (reportingMonth !== undefined && !validMonth(reportingMonth))
    return invalid("reporting month");
  const months = new Set<string>();
  for (const p of periods) {
    if (p.basis === "not_supplied" && ["ems", "nuvei", "nmi"].includes(family))
      continue;
    let sourceMonth: string;
    if (family === "authnet") {
      if (!/^(?:[1-9]|1[0-2])$/.test(p.collectionMonth ?? ""))
        return invalid("Collection Month / Collection Year");
      sourceMonth = monthValue(
        p.collectionYear,
        p.collectionMonth,
        "Collection Month / Collection Year",
      );
    } else if (family === "nmi") {
      if (
        !/^\d{4}-\d{2}-15$/.test(p.start ?? "") ||
        !/^\d{4}-\d{2}-15$/.test(p.end ?? "")
      )
        return invalid("Period Start / Period End (15th–15th)");
      sourceMonth = monthValue(
        p.start.slice(0, 4),
        p.start.slice(5, 7),
        "Period Start",
      );
      if (p.end !== shiftMonth(sourceMonth, 1).slice(0, 7) + "-15")
        return invalid("Period End (next month's 15th)");
    } else {
      const raw = p.raw ?? "";
      let year: string | undefined, month: string | number | undefined;
      if (family === "other-processors") {
        // XLSX reader retains dates as ISO text or their original serial lexeme.
        let date = raw;
        if (/^\d+(?:\.0+)?$/.test(raw)) {
          const n=Number(raw);
          if (n<1 || n>109575) return invalid("Activity_Month");
          date=new Date(Date.UTC(1899,11,30)+n*86400000).toISOString().slice(0,10);
        }
        const m=/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000Z)?)?$/.exec(date);
        if (!m || !Number.isFinite(new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`).getTime()) || new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`).toISOString().slice(0,10)!==date.slice(0,10)) return invalid("Activity_Month");
        [year,month]=[m[1],m[2]];
      } else if (family === "cardconnect") {
        const m = /^(\d{4}) ([A-Za-z]+)$/.exec(raw);
        if (m) [year, month] = [m[1], monthNames.indexOf(m[2]) + 1];
      } else if (family === "tsys") {
        const m = /^(\d{4})(\d{2})$/.exec(raw);
        if (m) [year, month] = [m[1], m[2]];
      } else if (family === "choice") {
        const m = /^([1-9]|1[0-2])\/(\d{4})$/.exec(raw);
        if (m) [year, month] = [m[2], m[1]];
      } else if (family === "maverick") {
        const m = /^([A-Za-z]{3})(?: (\d{4})|-(\d{2}))$/.exec(raw);
        if (m)
          [year, month] = [
            m[2] ?? `20${m[3]}`,
            monthNames.findIndex((n) => n.slice(0, 3) === m[1]) + 1,
          ];
      } else if (family === "nexio") {
        const m = /^(\d{2})\/01\/(\d{4}) 12:00 AM$/.exec(raw);
        if (m) [year, month] = [m[2], m[1]];
      }
      if (year === undefined || month === undefined)
        return invalid(p.field ?? "source period");
      sourceMonth = monthValue(year, month, p.field);
    }
    months.add(sourceMonth);
  }
  if (months.size > 1)
    throw new ReportError(
      "Conflicting source periods within this report. Original retained; no revenue added.",
    );
  const sourceMonth = [...months][0];
  if (reportingMonth && sourceMonth) {
    const expected =
      family === "authnet" ? shiftMonth(reportingMonth, -1) : reportingMonth;
    if (sourceMonth !== expected)
      throw new ReportError(
        `Unexpected source period ${sourceMonth.slice(0, 7)}; expected ${expected.slice(0, 7)}${family === "authnet" ? " collections" : ""} for reporting month ${reportingMonth.slice(0, 7)}. Original retained; no revenue added.`,
      );
  }
}
