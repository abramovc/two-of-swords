"use client"

import { forwardRef } from "react"
import Link from "next/link"
import { Copy, ExternalLink, PenLine } from "lucide-react"
import type { Mode } from "./types"

/**
 * Post-draft "payoff" panel: the generated link is the reward — copy it or jump
 * to the record.
 */
export const GeneratedLinkPanel = forwardRef<
  HTMLDivElement,
  {
    mode: Mode
    url: string
    applicationPath: string
    copyState: "idle" | "copied" | "error"
    onCopy: () => void
  }
>(function GeneratedLinkPanel({ mode, url, applicationPath, copyState, onCopy }, ref) {
  return (
    <div
      ref={ref}
      className="scroll-mt-6 rounded-[12px] border border-[#E5EAF0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] sm:p-6"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
        {mode === "reusable" ? "Public link" : "Completion link"}
      </p>

      <div className="mt-2.5 flex items-center gap-3 rounded-[9px] border border-[#E5EAF0] bg-[#FAFBFC] py-2.5 pl-3.5 pr-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-[#172033]">{url}</span>
        <button
          type="button"
          onClick={onCopy}
          aria-label="Copy link"
          title="Copy link"
          className="flex size-7 shrink-0 items-center justify-center rounded-[7px] text-[#0F766E] transition-colors hover:bg-[#EAF6F4]"
        >
          <Copy className="size-4" strokeWidth={2} />
        </button>
      </div>
      {copyState === "error" ? (
        <p className="mt-1.5 text-[11px] text-[#B42318]">
          Copy failed. Select the link above instead.
        </p>
      ) : null}

      <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={onCopy}
          className="flex items-center justify-center gap-1.5 rounded-[9px] bg-[#0F766E] px-5 py-2.5 text-[13px] font-medium text-white shadow-sm transition-colors hover:bg-[#0B5E59]"
        >
          <Copy className="size-4" strokeWidth={2} />
          {copyState === "copied" ? "Copied" : "Copy link"}
        </button>
        <Link
          href={applicationPath}
          className="flex items-center justify-center gap-1.5 rounded-[9px] border border-[#E5EAF0] px-5 py-2.5 text-[13px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
        >
          {mode === "reusable" ? (
            <>
              <ExternalLink className="size-4" strokeWidth={2} />
              Open in Online Forms
            </>
          ) : (
            <>
              <PenLine className="size-4" strokeWidth={2} />
              Prefill information
            </>
          )}
        </Link>
      </div>
    </div>
  )
})
