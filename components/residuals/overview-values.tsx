import { formatUsd } from "@/modules/residuals/decimal";
import { monthChange } from "@/modules/residuals/overview-format";
export function OverviewAmount({
  value,
  unavailable = "Not available",
}: {
  value: string | null;
  unavailable?: string;
}) {
  return value === null ? (
    <span className="whitespace-normal text-[12px] font-normal text-[#66727F]">
      {unavailable}
    </span>
  ) : (
    formatUsd(value)
  );
}
export function OverviewMom({
  now,
  before,
  partial,
  provisional,
}: {
  now: string | null;
  before: string | null | undefined;
  partial?: boolean;
  provisional?: boolean;
}) {
  const change = monthChange(now, before);
  if (!change || partial) return null;
  const tone =
    change.direction > 0
      ? "text-[#0F766E]"
      : change.direction < 0
        ? "text-[#B42318]"
        : "text-[#66727F]";
  return (
    <span className="mt-0.5 block whitespace-normal text-[12px] font-normal">
      <span className={tone}>{change.text}</span>
      {provisional && <span className="text-[#66727F]"> prov.</span>}
    </span>
  );
}

/** Pinned EarningsValue, using saved availability rather than the fixture's accounts proxy. */
export function OverviewEarnings({
  value,
  unknownCount,
  excludedCount,
  partial,
}: {
  value: string | null;
  unknownCount: number;
  excludedCount: number;
  partial?: boolean;
}) {
  return (
    <>
      {value === null ? (
        <span className="text-[#66727F]">
          {unknownCount
            ? "Not supplied"
            : excludedCount
              ? "Excluded"
              : "Not available"}
        </span>
      ) : (
        formatUsd(value)
      )}
      {partial && value !== null && (
        <span className="mt-0.5 block text-[12px] font-normal text-[#66727F]">
          Known subtotal
        </span>
      )}
    </>
  );
}
