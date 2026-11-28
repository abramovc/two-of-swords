"use client"

import { useState } from "react"
import { MapPin, Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { AUTOCOMPLETE } from "../fixtures/selected-flow"

/* ---------- Neutral address autocomplete (no Google / USPS branding) ----------
   Concept behavior: typing reveals a single suggested + verified address.
   `demoSuggest` forces the suggestion open so a static frame shows the language. */
export function AddressField({
  label,
  attempted = false,
  demoSuggest = false,
  value,
  onChange,
  verifiedValue,
  onVerify,
}: {
  label: string
  attempted?: boolean
  demoSuggest?: boolean
  value?: string
  onChange?: (value: string) => void
  verifiedValue?: string | null
  onVerify?: (value: string) => void
}) {
  const [localValue, setLocalValue] = useState("")
  const [localChosen, setLocalChosen] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const inputValue = value ?? localValue
  const chosen = verifiedValue ?? localChosen

  function update(nextValue: string) {
    onChange?.(nextValue)
    if (value === undefined) {
      setLocalValue(nextValue)
    }
  }

  function choose(nextValue: string) {
    onVerify?.(nextValue)
    onChange?.(nextValue)
    if (verifiedValue === undefined) {
      setLocalChosen(nextValue)
    }
    if (value === undefined) {
      setLocalValue(nextValue)
    }
    setFocused(false)
  }

  const empty = chosen === null && inputValue.trim() === ""
  const showRequired = attempted && empty
  const showSuggest =
    chosen === null && (demoSuggest || focused || inputValue.trim() !== "")

  return (
    <div>
      <label className="text-[12px] font-medium text-slate-500">{label}</label>

      {chosen ? (
        <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/60 px-3.5 py-3">
          <span className="text-[14px] text-slate-800">{chosen}</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-teal-700">
            <Check className="h-3 w-3" />
            {AUTOCOMPLETE.verifiedLabel}
          </span>
        </div>
      ) : (
        <input
          value={inputValue}
          onChange={(e) => update(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={AUTOCOMPLETE.placeholder}
          className={cn(
            "mt-1.5 w-full rounded-lg border bg-white px-3.5 py-3 text-[15px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-teal-600",
            showRequired ? "border-amber-300 bg-amber-50/40" : "border-slate-200",
          )}
        />
      )}

      {showSuggest && (
        <div className="mt-2 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <p className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {AUTOCOMPLETE.suggestedLabel}
          </p>
          <div className="flex items-center justify-between gap-3 px-3.5 py-3">
            <span className="flex items-center gap-2 text-[14px] text-slate-700">
              <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
              {AUTOCOMPLETE.suggestion}
            </span>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(AUTOCOMPLETE.suggestion)}
              className="shrink-0 rounded-md border border-teal-600 px-2.5 py-1 text-[12px] font-medium text-teal-700 transition-colors hover:bg-teal-50"
            >
              {AUTOCOMPLETE.useLabel}
            </button>
          </div>
        </div>
      )}

      {showRequired && (
        <p className="mt-1.5 text-[11px] text-amber-600">Please add this to continue.</p>
      )}
    </div>
  )
}

/* ---------- Plain text field for email / phone ---------- */
export function TextField({
  label,
  placeholder,
  attempted = false,
  value,
  onChange,
}: {
  label: string
  placeholder?: string
  attempted?: boolean
  value?: string
  onChange?: (value: string) => void
}) {
  const [localValue, setLocalValue] = useState("")
  const inputValue = value ?? localValue

  function update(nextValue: string) {
    onChange?.(nextValue)
    if (value === undefined) {
      setLocalValue(nextValue)
    }
  }

  const empty = inputValue.trim() === ""
  const showRequired = attempted && empty

  return (
    <div>
      <label className="text-[12px] font-medium text-slate-500">{label}</label>
      <input
        value={inputValue}
        onChange={(e) => update(e.target.value)}
        placeholder={placeholder}
        className={cn(
          "mt-1.5 w-full rounded-lg border bg-white px-3.5 py-3 text-[15px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-teal-600",
          showRequired ? "border-amber-300 bg-amber-50/40" : "border-slate-200",
        )}
      />
      {showRequired && (
        <p className="mt-1.5 text-[11px] text-amber-600">Please add this to continue.</p>
      )}
    </div>
  )
}
