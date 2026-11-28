"use client";

import { ChevronDown } from "lucide-react";

export function FiservAdvancedPricingToggle({
  expanded,
  fieldCount,
  onToggle,
}: {
  expanded: boolean;
  fieldCount: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F7F9FB]"
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-[#172033]">
          Advanced pricing{" "}
          <span className="font-normal text-[#7A8696]">
            — {fieldCount} fields
          </span>
        </span>
        <span className="mt-0.5 block text-[12px] text-[#7A8696]">
          View additional pricing details
        </span>
      </span>
      <ChevronDown
        className={`size-4 shrink-0 text-[#7A8696] transition-transform ${expanded ? "rotate-180" : ""}`}
        strokeWidth={1.5}
      />
    </button>
  );
}
