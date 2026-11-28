/** Exact base-ten arithmetic. No currency display value enters the calculator. */
export type Decimal = { units: bigint; scale: number };
export function decimal(value: string): Decimal {
  if (!/^-?\d{1,160}(\.\d{1,160})?$/.test(value))
    throw new Error("Unsupported decimal precision");
  const [whole, fraction = ""] = value.split(".");
  return { units: BigInt(whole + fraction), scale: fraction.length };
}
export const zero = (): Decimal => ({ units: BigInt(0), scale: 0 });
const power = (n: number) => BigInt(10) ** BigInt(n);
export function add(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return {
    units: a.units * power(scale - a.scale) + b.units * power(scale - b.scale),
    scale,
  };
}
export function multiply(a: Decimal, b: Decimal): Decimal {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}
export function decimalText(d: Decimal): string {
  const negative = d.units < BigInt(0),
    raw = (negative ? -d.units : d.units).toString().padStart(d.scale + 1, "0");
  const text = d.scale
    ? `${raw.slice(0, -d.scale)}.${raw.slice(-d.scale)}`.replace(/\.?0+$/, "")
    : raw;
  return `${negative ? "-" : ""}${text || "0"}`;
}
export function roundCents(d: Decimal): string {
  if (d.scale <= 2) return (d.units * power(2 - d.scale)).toString();
  const divisor = power(d.scale - 2),
    sign = d.units < BigInt(0) ? BigInt(-1) : BigInt(1),
    absolute = d.units * sign;
  return (
    (absolute / divisor +
      ((absolute % divisor) * BigInt(2) >= divisor ? BigInt(1) : BigInt(0))) *
    sign
  ).toString();
}
export const fromCents = (value: string): Decimal => ({
  units: BigInt(value),
  scale: 2,
});
export function percentage(value: string) {
  const d = decimal(value);
  return decimalText({ units: d.units, scale: d.scale + 2 });
}
export function asPercent(value: string) {
  const d = decimal(value);
  return decimalText(multiply(d, decimal("100")));
}

/** Display-only cents; never use this rounded text as calculation input. */
export function formatUsd(value: string): string {
  const cents = BigInt(roundCents(decimal(value))),
    absolute = cents < BigInt(0) ? -cents : cents;
  return `${cents < BigInt(0) ? "−" : ""}$${(absolute / BigInt(100)).toLocaleString("en-US")}.${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
}
