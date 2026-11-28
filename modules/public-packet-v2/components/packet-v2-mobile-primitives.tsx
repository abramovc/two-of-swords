import { Lock, ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePacketV2Demo } from "./packet-v2-demo-context"
import { PacketV2Wordmark } from "./packet-v2-wordmark"
import { PHASES, type PhaseKey, type FormField } from "../fixtures/selected-flow"

/* ---------- Slim mobile header + quiet progress ---------- */
export function MobileHeader({ current }: { current: PhaseKey }) {
  const currentIndex = PHASES.findIndex((p) => p.key === current)
  return (
    <header className="border-b border-slate-200/80 px-5 py-3">
      <div className="flex items-center justify-between gap-3">
        <PacketV2Wordmark textClassName="text-sm" markClassName="h-4 w-4" />
        <ol className="flex items-center gap-1 text-[10px]">
          {PHASES.map((phase, index) => {
            const isActive = index === currentIndex
            const isDone = index < currentIndex
            return (
              <li key={phase.key} className="flex items-center gap-1">
                <span
                  className={cn(
                    "tracking-wide transition-colors",
                    isActive
                      ? "font-semibold text-teal-700"
                      : isDone
                        ? "text-slate-500"
                        : "text-slate-300",
                  )}
                >
                  {phase.label}
                </span>
                {index < PHASES.length - 1 && (
                  <span className="text-slate-300" aria-hidden>
                    ·
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </header>
  )
}

/* ---------- Clean mobile field ----------
   Only label + value/input. No source/status metadata.
   Attention is expressed as a very quiet field-level state. */
export function MobileField({ field }: { field: FormField }) {
  const needsAttention = field.status === "missing"
  const isEmpty = !field.value
  // Sensitive fields keep minimal helper text; everything else stays bare.
  const isSensitive =
    field.label === "Social Security number" ||
    field.label === "Date of birth"

  return (
    <div>
      <label className="text-[13px] font-medium text-slate-600">
        {field.label}
      </label>
      <div
        className={cn(
          "mt-1.5 rounded-lg border bg-white px-3.5 py-3 text-[15px]",
          isEmpty ? "text-slate-400" : "text-slate-800",
          needsAttention ? "border-amber-300" : "border-slate-200",
        )}
      >
        {field.value || field.placeholder}
      </div>
      {needsAttention ? (
        <p className="mt-1.5 text-[11px] text-amber-600">Required to continue</p>
      ) : (
        isSensitive &&
        field.hint && (
          <p className="mt-1.5 text-[11px] text-slate-400">{field.hint}</p>
        )
      )}
    </div>
  )
}

export function MobileFieldList({ fields }: { fields: FormField[] }) {
  return (
    <div className="space-y-4">
      {fields.map((field) => (
        <MobileField key={field.label} field={field} />
      ))}
    </div>
  )
}

/* ---------- Sticky bottom action bar ----------
   Anchored to the bottom of the viewport, outside form flow.
   Back ~28% width, primary ~72% and visually dominant. */
export function MobileActionBar({
  primaryLabel = "Save and continue",
  backLabel = "Back",
}: {
  primaryLabel?: string
  backLabel?: string
}) {
  const demo = usePacketV2Demo()

  return (
    <div className="absolute inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="flex items-stretch gap-2.5 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)]">
        <button
          type="button"
          onClick={demo?.goPreviousStep}
          disabled={demo?.currentStep === 0}
          className="w-[28%] rounded-lg border border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
        >
          {backLabel}
        </button>
        <button
          type="button"
          onClick={demo?.goNextStep}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
        >
          {primaryLabel}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

export function MobileSecureFooter() {
  return (
    <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
      <Lock className="h-3 w-3" />
      Secure connection powered by Plaid.
    </p>
  )
}

export function MobileEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-teal-700">
      {children}
    </p>
  )
}

export function MobileHeading({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="mt-2.5 font-[family-name:var(--font-fraunces)] text-[26px] font-light leading-[1.12] tracking-tight text-slate-900 text-balance">
      {children}
    </h1>
  )
}
