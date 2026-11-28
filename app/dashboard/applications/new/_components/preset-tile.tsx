"use client"

import { Check } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Pricing type selector tile (IC Plus / Surcharge / Flat Rate).
 *
 * REFERENCE ONLY: the three options here are visual placeholders. Wire to the
 * app's real pricing-type model on port.
 */
export function PresetTile({
  title,
  meta,
  selected,
  onSelect,
}: {
  title: string
  meta: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex flex-col gap-1 rounded-[9px] border px-3.5 py-3 text-left transition-all duration-100",
        selected
          ? "border-[#0F766E] bg-[#F2FDFC] shadow-[0_0_0_3px_rgba(15,118,110,0.12)]"
          : "border-[#E5EAF0] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
      )}
    >
      <div className="flex items-center justify-between">
        <span className={cn("text-[13px] font-semibold", selected ? "text-[#172033]" : "text-[#3B4A5C]")}>{title}</span>
        {selected ? <Check className="size-3.5 text-[#0F766E]" strokeWidth={3} /> : null}
      </div>
      <span className="text-[11.5px] text-[#94A3B8]">{meta}</span>
    </button>
  )
}
