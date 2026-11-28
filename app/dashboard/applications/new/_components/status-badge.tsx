"use client"

import { Check } from "lucide-react"
import type { Status } from "./types"

/**
 * Inline section status badge.
 *
 * Only the positive "done" pill renders. The "needed" state is intentionally
 * communicated by the highlighted (amber) required fields instead of a pill,
 * so we suppress it here.
 */
export function StatusBadge({ status }: { status: Status }) {
  if (status.tone !== "done") {
    return null
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EAF6F4] px-2.5 py-1 text-[11px] font-medium text-[#0F766E]">
      <Check className="size-3" strokeWidth={3} />
      {status.label}
    </span>
  )
}
