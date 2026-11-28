"use client"

import type React from "react"
import type { Status } from "./types"
import { StatusBadge } from "./status-badge"

/**
 * Calm divider row used to group a setup area (Recipient / Online form setup /
 * Pricing) inside the single setup surface. Renders a title, optional subtitle,
 * an optional "done" status pill, and its children below.
 */
export function SetupSection({
  title,
  subtitle,
  status,
  children,
}: {
  title: string
  subtitle?: string
  status?: Status
  children: React.ReactNode
}) {
  return (
    <div className="px-5 py-5 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#172033]">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[12px] leading-relaxed text-[#7A8696]">{subtitle}</p> : null}
        </div>
        {status ? <StatusBadge status={status} /> : null}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  )
}
