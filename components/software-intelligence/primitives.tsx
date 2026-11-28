"use client"

import type React from "react"
import { ChevronDown, ExternalLink as ExternalLinkIcon } from "lucide-react"

/**
 * Software Intelligence design tokens.
 *
 * Principle for this pass: supporting chrome is restrained; analytical objects
 * are confident. Cooler/neutral light ground (distinct from the warm Business
 * Dashboard). Navy ink + a single restrained teal accent. Higher primary
 * contrast; provenance recedes but stays legible; decisive panel borders.
 */
export const SI = {
  canvas: "#F6F8FA", // cool light ground with a little more presence
  panel: "#FFFFFF",
  panelAlt: "#EFF3F7", // control tracks / subtle fills
  // Ink — raised contrast for primary
  ink: "#0E1B2E", // primary text / numbers (near-black navy)
  inkBody: "#293646",
  inkSoft: "#4B5A6B",
  inkMeta: "#64717F", // provenance / metadata — readable, NOT disabled
  inkFaint: "#95A1AF", // sparing, truly secondary
  // Structure
  hair: "#E3E9EF",
  hairStrong: "#D0D9E2", // decisive panel edges
  // Single accent
  teal: "#0E7C74",
  tealDeep: "#0B5F59",
  tealSoft: "#E4F3F0",
  tealGhost: "#B7DCD6",
  navy: "#22405F",
  // ── Earned semantic tones ────────────────────────────────────────────────
  // Used ONLY where an authoritative benchmark or a vendor-defined state
  // exists. Never to manufacture a judgment. Teal above stays non-semantic
  // (reference / link / magnitude), distinct from "good".
  good: "#1F7A47",
  goodSoft: "#E4F1E9",
  amber: "#A6641A",
  amberSoft: "#F7EDDF",
  poor: "#B23124",
  poorSoft: "#F7E6E3",
  // Back-compat aliases (vendor adverse == amber-leaning)
  adverse: "#A6641A",
  adverseSoft: "#F7EDDF",
} as const

/* Benchmark band → tone tokens. Single source of truth for benchmark color. */
export type BandTone = "good" | "needs" | "poor"
export const BAND_TONE: Record<BandTone, { fg: string; bg: string; dot: string }> = {
  good: { fg: SI.good, bg: SI.goodSoft, dot: SI.good },
  needs: { fg: SI.amber, bg: SI.amberSoft, dot: SI.amber },
  poor: { fg: SI.poor, bg: SI.poorSoft, dot: SI.poor },
}

export const mono = "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace"

/* ────────────────────────────────────────────────────────────────────────
   Kicker — small uppercase section label. Used sparingly, kept legible.
   ──────────────────────────────────────────────────────────────────────── */
export function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="text-[11px] font-semibold uppercase"
      style={{ color: SI.inkMeta, letterSpacing: "0.07em" }}
    >
      {children}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   SegTabs — editorial underline tabs. Flat labels on a full-width hairline
   baseline; the active tab darkens and grows a 2px underline that overlaps
   the baseline. Restrained chrome, confident selected state.
   ──────────────────────────────────────────────────────────────────────── */
export function SegTabs<T extends string>({
  items,
  value,
  onChange,
  right,
}: {
  items: { key: T; label: string; suffix?: string; icon?: React.ReactNode }[]
  value: T
  onChange: (k: T) => void
  right?: React.ReactNode
}) {
  return (
    <div className="flex items-end justify-between border-b" style={{ borderColor: SI.hairStrong }} role="tablist">
      <div className="flex items-end gap-7">
        {items.map((it) => {
          const active = it.key === value
          return (
            <button
              key={it.key}
              role="tab"
              aria-selected={active}
              onClick={() => onChange(it.key)}
              className="group relative flex items-center gap-1.5 pb-2.5 text-[13.5px] font-medium transition-colors"
              style={{ color: active ? SI.ink : SI.inkSoft }}
            >
              {it.icon ? (
                <span className="flex items-center" style={{ color: active ? SI.ink : SI.inkFaint }} aria-hidden>
                  {it.icon}
                </span>
              ) : null}
              {it.label}
              {it.suffix ? (
                <span className="text-[10.5px]" style={{ color: active ? SI.inkMeta : SI.inkFaint, fontFamily: mono }}>
                  {it.suffix}
                </span>
              ) : null}
              <span
                aria-hidden
                className="absolute inset-x-0 -bottom-px h-[2px] rounded-full transition-colors"
                style={{ background: active ? SI.ink : "transparent" }}
              />
            </button>
          )
        })}
      </div>
      {right ? <div className="pb-2.5">{right}</div> : null}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   Segmented — compact segmented control with an OWNED, filled selected state.
   Distinct from the editorial family tabs; used for in-panel switches
   (p75/p90, metric filter). Chrome stays quiet; the active segment is solid.
   ──────────────────────────────────────────────────────────────────────── */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: { key: T; label: string }[]
  value: T
  onChange: (k: T) => void
  ariaLabel?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-lg p-0.5"
      style={{ background: SI.panelAlt, border: `1px solid ${SI.hair}` }}
    >
      {items.map((it) => {
        const active = it.key === value
        return (
          <button
            key={it.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            className="rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors"
            style={
              active
                ? { background: SI.panel, color: SI.ink, border: `1px solid ${SI.hairStrong}`, boxShadow: "0 1px 2px rgba(15,27,46,0.06)" }
                : { background: "transparent", color: SI.inkSoft, border: "1px solid transparent" }
            }
          >
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   ControlButton — reads as operable: surface, border, hover, chevron.
   ──────────────────────────────────────────────────────────────────────── */
export function ControlButton({
  label,
  value,
  icon,
  chevron = true,
  title,
}: {
  label?: string
  value: string
  icon?: React.ReactNode
  chevron?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      className="group flex items-center gap-2 rounded-md px-3 py-2 transition-colors"
      style={{ background: SI.panel, border: `1px solid ${SI.hairStrong}`, color: SI.ink }}
    >
      {icon ? <span style={{ color: SI.inkMeta }}>{icon}</span> : null}
      {label ? (
        <span className="text-[11px] font-medium uppercase" style={{ color: SI.inkMeta, letterSpacing: "0.05em" }}>
          {label}
        </span>
      ) : null}
      <span className="text-[13px] font-medium" style={{ color: SI.ink }}>
        {value}
      </span>
      {chevron ? <ChevronDown className="h-3.5 w-3.5" style={{ color: SI.inkFaint }} /> : null}
    </button>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   Quality states — first-class truth, never alarming, never disabled-looking.
   ──────────────────────────────────────────────────────────────────────── */
type Quality = "complete" | "partial" | "insufficient" | "unavailable" | "unsupported" | "stale"

const QUALITY_LABEL: Record<Quality, string> = {
  complete: "Complete",
  partial: "Partial",
  insufficient: "Insufficient evidence",
  unavailable: "Unavailable",
  unsupported: "Unsupported",
  stale: "Stale",
}

export function QualityChip({ quality }: { quality: Quality }) {
  if (quality === "complete") return null // complete is the quiet default
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium"
      style={{ color: SI.inkSoft, background: SI.panelAlt, fontFamily: mono, letterSpacing: "0.01em" }}
    >
      {QUALITY_LABEL[quality]}
    </span>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   Provenance — source · window · as-of. Recedes but stays clearly legible.
   ──────────────────────────────────────────────────────────────────────── */
export function Provenance({ parts }: { parts: (string | undefined | false)[] }) {
  return (
    <div className="text-[11.5px]" style={{ color: SI.inkMeta, fontFamily: mono }}>
      {parts.filter(Boolean).join("  ·  ")}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   Delta — direction-neutral (no good/bad color). Absolute + percent.
   ──────────────────────���───────────────────────────────────────────────── */
export function Delta({
  cur,
  prev,
  fmtAbs = (n) => `${n}`,
}: {
  cur: number
  prev: number | null
  fmtAbs?: (n: number) => string
}) {
  if (prev === null) {
    return (
      <span className="text-[11.5px]" style={{ color: SI.inkFaint, fontFamily: mono }}>
        no previous
      </span>
    )
  }
  if (prev === 0) {
    return (
      <span className="text-[11.5px]" style={{ color: SI.inkMeta, fontFamily: mono }}>
        {cur > 0 ? "new" : "→ 0"}
      </span>
    )
  }
  const abs = cur - prev
  const arrow = abs > 0 ? "↑" : abs < 0 ? "↓" : "→"
  const pct = Math.round((abs / prev) * 100)
  const signAbs = abs > 0 ? "+" : abs < 0 ? "−" : ""
  return (
    <span className="text-[11.5px]" style={{ color: SI.inkMeta, fontFamily: mono }}>
      {arrow} {signAbs}
      {fmtAbs(Math.abs(abs))} ({pct > 0 ? "+" : ""}
      {pct}%)
    </span>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   Panel — decisive hairline region. Stronger edge; optional header slot.
   ──────────────────────────────────────────────────────────────────────── */
export function Panel({
  children,
  className = "",
  padded = true,
  raised = false,
}: {
  children: React.ReactNode
  className?: string
  padded?: boolean
  raised?: boolean
}) {
  return (
    <div
      className={`rounded-xl ${padded ? "p-5" : ""} ${className}`}
      style={{
        background: SI.panel,
        border: `1px solid ${SI.hairStrong}`,
        boxShadow: raised ? "0 1px 2px rgba(15,27,46,0.05)" : undefined,
      }}
    >
      {children}
    </div>
  )
}

export function PanelHeader({
  title,
  right,
}: {
  title: React.ReactNode
  right?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: SI.hair }}>
      <Kicker>{title}</Kicker>
      {right}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   RankRow — magnitude-encoded row: label · bar (current + previous tick) ·
   value · neutral delta. The core "not a spreadsheet" primitive.
   ──────────────────────────────────────────────────────────────────────── */
export function RankRow({
  label,
  cur,
  prev,
  max,
  fmtVal = (n) => n.toLocaleString("en-US"),
  soft = false,
  sub,
  note,
}: {
  label: React.ReactNode
  cur: number
  prev?: number | null
  max: number
  fmtVal?: (n: number) => string
  soft?: boolean
  sub?: React.ReactNode
  note?: React.ReactNode
}) {
  const w = max > 0 ? Math.max((cur / max) * 100, cur > 0 ? 2 : 0) : 0
  const pw = prev != null && max > 0 ? (prev / max) * 100 : null
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 flex-1 truncate text-[13px]" style={{ color: SI.ink }}>
          {label}
        </span>
        <span className="flex shrink-0 items-baseline gap-2.5">
          <span className="text-[13.5px] font-semibold tabular-nums" style={{ color: SI.ink, fontFamily: mono }}>
            {fmtVal(cur)}
          </span>
          {prev !== undefined ? <Delta cur={cur} prev={prev ?? null} fmtAbs={fmtVal} /> : null}
        </span>
      </div>
      <div className="relative mt-2 h-2 overflow-visible rounded-full" style={{ background: SI.panelAlt }}>
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${w}%`, background: soft ? SI.tealGhost : SI.teal }}
        />
        {pw != null ? (
          <span
            className="absolute top-1/2 h-3 w-[1.5px] -translate-y-1/2"
            style={{ left: `calc(${pw}% - 0.75px)`, background: SI.inkFaint }}
            title={`previous ${prev}`}
            aria-hidden
          />
        ) : null}
      </div>
      {sub ? <div className="mt-1 text-[11px]" style={{ color: SI.inkMeta, fontFamily: mono }}>{sub}</div> : null}
      {note ? <div className="mt-1 text-[11px]" style={{ color: SI.inkFaint }}>{note}</div> : null}
    </div>
  )
}

/* ──────────────���─────────────────────────────────────────────────────────
   NoneState — an intentional empty (e.g. no Regressed issues). Not "broken".
   ──────────────────────────────────────────────────────────────────────── */
export function NoneState({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex items-center gap-2 rounded-lg px-4 py-3 text-[12.5px]"
      style={{ background: SI.panelAlt, color: SI.inkMeta, border: `1px dashed ${SI.hairStrong}` }}
    >
      {children}
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   BenchmarkDot — a small marker expressing an ESTABLISHED benchmark band.
   Rendered only when a band exists (caller passes null otherwise). The band is
   encoded by SHAPE as well as color so it survives color-blindness and
   grayscale: good = solid disc, needs = hollow ring, poor = solid triangle.
   A visually-hidden label carries the band name to assistive tech.
   ──────────────────────────────────────────────────────────────────────── */
const BAND_SR_LABEL: Record<BandTone, string> = {
  good: "Good",
  needs: "Needs improvement",
  poor: "Poor",
}

export function BenchmarkDot({ tone, title }: { tone: BandTone; title?: string }) {
  const c = BAND_TONE[tone].dot
  return (
    <span className="inline-flex shrink-0 items-center" title={title} role="img" aria-label={`Benchmark band: ${BAND_SR_LABEL[tone]}`}>
      {tone === "poor" ? (
        // solid triangle
        <span
          className="inline-block h-0 w-0"
          style={{ borderLeft: "4px solid transparent", borderRight: "4px solid transparent", borderBottom: `7px solid ${c}` }}
          aria-hidden
        />
      ) : tone === "needs" ? (
        // hollow ring
        <span className="inline-block h-2 w-2 rounded-full" style={{ border: `1.5px solid ${c}` }} aria-hidden />
      ) : (
        // solid disc
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: c }} aria-hidden />
      )}
    </span>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   ContextBand — a thin, view-specific context row that sits directly below
   the family tabs and above the analytical containers. One short sentence
   plus optional compact legend/keys. Deliberately NOT a card.
   ──────────────────────────────────────────────────────────────────────── */
export function ContextBand({
  sentence,
  children,
}: {
  sentence: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div
      className="flex flex-col gap-2 rounded-lg px-4 py-2.5 md:flex-row md:items-center md:justify-between md:gap-6"
      style={{ background: SI.panelAlt, border: `1px solid ${SI.hair}` }}
    >
      <div className="text-[12px] leading-snug" style={{ color: SI.inkSoft }}>
        {sentence}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">{children}</div> : null}
    </div>
  )
}

/* LegendKey — a compact colored key used inside a ContextBand. `tone` accepts a
   band tone or a raw color; `title` carries the threshold detail into a hover. */
export function LegendKey({
  label,
  tone,
  color,
  title,
}: {
  label: string
  tone?: BandTone
  color?: string
  title?: string
}) {
  const dot = tone ? BAND_TONE[tone].dot : color ?? SI.inkFaint
  return (
    <span className="flex items-center gap-1.5 text-[11px]" style={{ color: SI.inkMeta }} title={title}>
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: dot }} aria-hidden />
      {label}
    </span>
  )
}

/* ────────────────────────────────────────────────────────────────────────
   ExternalLink — small, restrained affordance to an exact partner destination.
   Vendor branding stays quiet; the destination must be a stable, provided URL.
   ──────────────────────────────────────────────────────────────────────── */
export function ExternalLink({
  href,
  label,
  title,
}: {
  href: string
  label: string
  title?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      title={title ?? label}
      className="group inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:text-[color:var(--si-accent)] focus-visible:[outline:2px_solid_var(--si-accent)] focus-visible:outline-offset-1"
      style={{ color: SI.inkMeta, ["--si-accent" as string]: SI.tealDeep }}
    >
      <span className="truncate underline decoration-transparent underline-offset-2 transition-colors group-hover:decoration-current">
        {label}
      </span>
      <ExternalLinkIcon className="h-3 w-3 shrink-0 transition-transform group-hover:-translate-y-px group-hover:translate-x-px" />
    </a>
  )
}
