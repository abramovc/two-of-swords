import type { OverviewSource, OverviewTotals } from "./overview-contracts";
import { decimal, decimalText } from "./decimal";

/** Six preceding calendar months, preserving gaps. Clock comes from Phoenix SQL. */
export function overviewWindow(currentMonth: string) {
  const [year, month] = currentMonth.slice(0, 7).split("-").map(Number);
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 7 + i, 1));
    return d.toISOString().slice(0, 10);
  });
}
const abs = (n: bigint) => (n < BigInt(0) ? -n : n);
function roundedRatio(n: bigint, d: bigint) {
  const sign = n < BigInt(0) ? BigInt(-1) : BigInt(1);
  return (
    sign *
    (abs(n) / d + ((abs(n) % d) * BigInt(2) >= d ? BigInt(1) : BigInt(0)))
  );
}
/** Display-only ratio. Never round financial inputs or convert money to Number. */
export function monthChange(
  now: string | null,
  before: string | null | undefined,
) {
  if (now === null || before == null) return null;
  const a = decimal(now),
    b = decimal(before);
  const scale = Math.max(a.scale, b.scale);
  const n = a.units * BigInt(10) ** BigInt(scale - a.scale);
  const p = b.units * BigInt(10) ** BigInt(scale - b.scale);
  if (!p) return null;
  const tenths = roundedRatio((n - p) * BigInt(1000), abs(p));
  return {
    direction: tenths > 0 ? 1 : tenths < 0 ? -1 : 0,
    text: `${tenths > 0 ? "+" : tenths < 0 ? "−" : ""}${abs(tenths) / BigInt(10)}.${abs(tenths) % BigInt(10)}% MoM`,
  };
}
export function revenuePerMerchant(revenue: string | null, merchants: number) {
  if (revenue === null || !merchants) return null;
  const d = decimal(revenue);
  return decimalText({
    units: roundedRatio(
      d.units * BigInt(100),
      BigInt(merchants) * BigInt(10) ** BigInt(d.scale),
    ),
    scale: 2,
  });
}

// Presentation order from the accepted statement; this does not create source inventory.
const sourceOrder = [
  "Maverick",
  "CardConnect / Fiserv",
  "Nexio",
  "TSYS",
  "Nuvei",
  "Choice",
  "EMS",
  "NMI",
  "Authorize.Net",
];
export function windowSources(months: OverviewTotals[]): OverviewSource[] {
  const order = (s: OverviewSource) => {
    const i = sourceOrder.indexOf(s.name);
    return i < 0 ? sourceOrder.length : i;
  };
  return [
    ...new Map(months.flatMap((m) => m.sources).map((s) => [s.id, s])).values(),
  ].sort((a, b) =>
    (a.kind === b.kind ? 0 : a.kind === "processor" ? -1 : 1) ||
    Number(a.kind === "processor" && a.name === "Other processors") -
      Number(b.kind === "processor" && b.name === "Other processors") ||
    order(a) - order(b) || a.name.localeCompare(b.name),
  );
}
