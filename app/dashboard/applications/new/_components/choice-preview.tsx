"use client"

import { cn } from "@/lib/utils"
import type { ChoiceKind } from "./types"

/**
 * Small built-in diagram so each option previews what it produces.
 * Pure presentational SVG — no assets, no dependencies.
 *
 * Full Standard uses three stacked papers so it reads as the full application
 * package while Standard stays a single paper.
 */
export function ChoicePreview({ kind, selected }: { kind: ChoiceKind; selected: boolean }) {
  const ink = selected ? "#0F766E" : "#AEB8C4"
  const soft = selected ? "#BFEDEB" : "#E2E8F0"
  const faint = selected ? "#EAF6F4" : "#F1F4F8"

  return (
    <div
      className={cn(
        "relative flex h-[72px] w-full items-center justify-center overflow-hidden rounded-[9px] border transition-colors duration-200",
        selected ? "border-[#BFEDEB] bg-[#F2FDFC]" : "border-[#EDF1F5] bg-[#FAFBFC]",
      )}
      aria-hidden="true"
    >
      {/* faint grid backdrop */}
      <div
        className="absolute inset-0 opacity-[0.5]"
        style={{
          backgroundImage: `linear-gradient(${faint} 1px, transparent 1px), linear-gradient(90deg, ${faint} 1px, transparent 1px)`,
          backgroundSize: "11px 11px",
        }}
      />

      {kind === "standard" ? (
        <svg viewBox="0 0 120 60" className="relative h-[46px] w-auto">
          <rect x="34" y="9" width="52" height="42" rx="5" fill="#fff" stroke={soft} strokeWidth="1.5" />
          <rect x="42" y="17" width="26" height="3.5" rx="1.75" fill={ink} />
          <rect x="42" y="27" width="36" height="3" rx="1.5" fill={soft} />
          <rect x="42" y="35" width="30" height="3" rx="1.5" fill={soft} />
          <rect x="42" y="43" width="16" height="3" rx="1.5" fill={ink} opacity="0.55" />
        </svg>
      ) : null}

      {kind === "fiserv" ? (
        <svg viewBox="0 0 120 60" className="relative h-[48px] w-auto">
          <rect x="28" y="17" width="42" height="34" rx="5" fill="#fff" stroke={soft} strokeWidth="1.5" />
          <rect x="36" y="9" width="42" height="34" rx="5" fill="#fff" stroke={soft} strokeWidth="1.5" />
          <rect x="44" y="13" width="42" height="34" rx="5" fill="#fff" stroke={ink} strokeWidth="1.5" />
          <rect x="52" y="21" width="21" height="3.5" rx="1.75" fill={ink} />
          <rect x="52" y="30" width="27" height="3" rx="1.5" fill={soft} />
          <rect x="52" y="38" width="22" height="3" rx="1.5" fill={soft} />
        </svg>
      ) : null}

      {kind === "reusable" ? (
        <svg viewBox="0 0 120 60" className="relative h-[48px] w-auto">
          <line x1="38" y1="30" x2="70" y2="14" stroke={soft} strokeWidth="1.5" />
          <line x1="38" y1="30" x2="70" y2="30" stroke={soft} strokeWidth="1.5" />
          <line x1="38" y1="30" x2="70" y2="46" stroke={soft} strokeWidth="1.5" />
          <rect x="14" y="22" width="26" height="16" rx="8" fill="#fff" stroke={ink} strokeWidth="1.5" />
          <circle cx="23" cy="30" r="2.4" fill={ink} />
          <circle cx="31" cy="30" r="2.4" fill={ink} />
          {[14, 30, 46].map((cy) => (
            <circle key={cy} cx="78" cy={cy} r="6.5" fill="#fff" stroke={soft} strokeWidth="1.5" />
          ))}
          {[14, 30, 46].map((cy) => (
            <circle key={`d${cy}`} cx="78" cy={cy} r="2.2" fill={ink} />
          ))}
        </svg>
      ) : null}

      {kind === "individual" ? (
        <svg viewBox="0 0 120 60" className="relative h-[48px] w-auto">
          <rect x="30" y="14" width="30" height="32" rx="4" fill="#fff" stroke={soft} strokeWidth="1.5" />
          <rect x="36" y="21" width="18" height="2.5" rx="1.25" fill={ink} />
          <rect x="36" y="28" width="14" height="2.5" rx="1.25" fill={soft} />
          <rect x="36" y="35" width="16" height="2.5" rx="1.25" fill={soft} />
          <line x1="60" y1="30" x2="78" y2="30" stroke={soft} strokeWidth="1.5" strokeDasharray="3 3" />
          <circle cx="90" cy="24" r="6" fill="#fff" stroke={ink} strokeWidth="1.5" />
          <path d="M82 44c0-5 4-8 8-8s8 3 8 8" fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      ) : null}
    </div>
  )
}
