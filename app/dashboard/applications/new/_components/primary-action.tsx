"use client"

import { Send, Globe } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Mode } from "./types"

/**
 * State-aware primary action.
 * - Centered, fixed min-width on desktop; full-width in the mobile sticky bar.
 * - Disabled (neutral) until the required fields are satisfied.
 */
export function PrimaryAction({
  mode,
  requirementMet,
  label,
  onCreate,
  pending,
  fullWidth,
}: {
  mode: Mode | null
  requirementMet: boolean
  label: string
  onCreate: () => void
  pending?: boolean
  fullWidth?: boolean
}) {
  const isDisabled = !requirementMet || pending

  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={onCreate}
      className={cn(
        "flex items-center justify-center gap-2 rounded-[10px] px-8 py-3 text-[14px] font-medium transition-colors",
        !isDisabled ? "bg-[#0F766E] text-white hover:bg-[#0B5E59]" : "cursor-not-allowed bg-[#F5F7F9] text-[#94A3B8]",
        fullWidth ? "w-full py-3.5" : "min-w-[280px]",
      )}
    >
      {mode === "individual" ? (
        <Send className="size-[18px]" strokeWidth={2} />
      ) : (
        <Globe className="size-[18px]" strokeWidth={2} />
      )}
      {pending ? "Creating..." : label}
    </button>
  )
}
