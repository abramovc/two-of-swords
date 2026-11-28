"use client"

import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import type { ChoiceKind } from "./types"
import { ChoicePreview } from "./choice-preview"

/**
 * Selectable option card used for both "Choose a package" and
 * "Choose a collection method" rows. Selected state = teal border, lift,
 * tinted shadow, animated left accent edge, and a filled check indicator.
 */
export function ChoiceCard({
  kind,
  title,
  subtitle,
  selected,
  onSelect,
}: {
  kind: ChoiceKind
  title: string
  subtitle: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "group relative flex flex-1 flex-col gap-3 overflow-hidden rounded-[13px] border p-3.5 text-left transition-all duration-200 ease-out",
        "active:scale-[0.985]",
        selected
          ? "-translate-y-0.5 border-[#0F766E] bg-white shadow-[0_8px_24px_-10px_rgba(15,118,110,0.45)]"
          : "border-[#E5EAF0] bg-white hover:-translate-y-0.5 hover:border-[#C5CCD6] hover:shadow-[0_8px_20px_-12px_rgba(16,24,40,0.22)]",
      )}
    >
      {/* accent edge that grows in when selected */}
      <span
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#0F766E] transition-transform duration-300 ease-out",
          selected ? "scale-y-100" : "scale-y-0",
        )}
      />

      <ChoicePreview kind={kind} selected={selected} />

      <div className="flex items-start justify-between gap-2 pl-0.5">
        <div className="min-w-0">
          <h3
            className={cn(
              "text-[14.5px] font-semibold leading-snug transition-colors",
              selected ? "text-[#172033]" : "text-[#2A3645]",
            )}
          >
            {title}
          </h3>
          <p className="mt-0.5 text-[12px] leading-relaxed text-[#7A8696]">{subtitle}</p>
        </div>
        <span
          className={cn(
            "mt-0.5 flex size-[19px] shrink-0 items-center justify-center rounded-full border transition-all duration-200",
            selected
              ? "scale-100 border-transparent bg-[#0F766E]"
              : "scale-95 border-[#D7DEE6] bg-white group-hover:border-[#B0B8C4]",
          )}
        >
          <Check
            className={cn(
              "size-2.5 text-white transition-all duration-200",
              selected ? "scale-100 opacity-100" : "scale-50 opacity-0",
            )}
            strokeWidth={3.5}
          />
        </span>
      </div>
    </button>
  )
}
