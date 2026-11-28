"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { V2_SALES_METHODS, type SalesMethodV2 } from "../fixtures/selected-flow"

/* ---------- Calm section break inside a long form ---------- */
export function SectionBreak({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
        {children}
      </span>
      <span className="h-px flex-1 bg-slate-100" aria-hidden />
    </div>
  )
}

/* ---------- Editable sales-method mix ----------
   Percentage inputs are the primary control; a thin bar is secondary.
   A live "Total" indicator confirms the mix sums to 100%. */
export function SalesMethodEditor({
  methods = V2_SALES_METHODS,
  values,
  onChange,
}: {
  methods?: SalesMethodV2[]
  values?: Record<string, number>
  onChange?: (methodId: string, value: number) => void
}) {
  const [localValues, setLocalValues] = useState<Record<string, number>>(
    Object.fromEntries(methods.map((m) => [m.id, m.value])),
  )
  const currentValues = values ?? localValues

  const total = Object.values(currentValues).reduce((sum, n) => sum + (n || 0), 0)
  const balanced = total === 100

  function update(id: string, raw: string) {
    const digits = raw.replace(/[^0-9]/g, "")
    const next = digits === "" ? 0 : Math.min(100, Number.parseInt(digits, 10))
    onChange?.(id, next)
    if (!values) {
      setLocalValues((prev) => ({ ...prev, [id]: next }))
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-[13px] font-medium text-slate-600">
          Sales method mix
        </p>
        <span
          className={cn(
            "text-[11px] font-medium tabular-nums",
            balanced ? "text-teal-700" : "text-amber-600",
          )}
        >
          Total: {total}%
        </span>
      </div>

      <div className="mt-3 space-y-2.5">
        {methods.map((m) => {
          const value = currentValues[m.id] ?? 0
          return (
            <div
              key={m.id}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-3"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-700">{m.label}</span>
                <div className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 focus-within:border-teal-600">
                  <input
                    inputMode="numeric"
                    value={value}
                    onChange={(e) => update(m.id, e.target.value)}
                    aria-label={`${m.label} percentage`}
                    className="w-9 bg-transparent text-right text-sm font-medium text-slate-800 tabular-nums outline-none"
                  />
                  <span className="text-sm text-slate-400">%</span>
                </div>
              </div>
              <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-teal-600 transition-all"
                  style={{ width: `${value}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      {!balanced && (
        <p className="mt-2 text-[11px] text-amber-600">
          Adjust the values so they total 100%.
        </p>
      )}
    </div>
  )
}
