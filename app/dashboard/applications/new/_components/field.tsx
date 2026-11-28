"use client"

import { cn } from "@/lib/utils"
import type { FiservPricingUnit } from "@/modules/pricing/fiserv-v2-pricing-contract"

/**
 * Text field with the polished "required → amber" highlight state.
 *
 * Visual reference for the launcher. Wire `value`/`onChange` to the real form
 * state in the app. The amber treatment communicates "required & empty".
 */
export function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  optional,
  required,
  mono,
  unit,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: "text" | "email"
  optional?: boolean
  required?: boolean
  mono?: boolean
  unit?: FiservPricingUnit
}) {
  const needsValue = required && value.trim() === ""
  const prefix = unit === "currency" ? "$" : null
  const suffix = unit === "percent" ? "%" : null

  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1 text-[12px] font-medium text-[#536170]">
        {label}
        {optional ? <span className="ml-1 font-normal text-[#94A3B8]">(optional)</span> : null}
        {required ? <span className="text-[#E08600]">*</span> : null}
      </span>
      {unit ? (
        <span className="sr-only">
          {unit === "currency" ? "Amount in dollars" : "Percentage"}
        </span>
      ) : null}
      <span className="relative block">
        {prefix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {prefix}
          </span>
        ) : null}
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-required={required || undefined}
          className={cn(
            "h-[36px] w-full rounded-[8px] border px-3 text-[13px] text-[#172033] transition-colors focus:outline-none focus:ring-2",
            needsValue
              ? "border-[#EFD3A0] border-l-[3px] border-l-[#E0A84E] bg-[#FFFDF7] placeholder:text-[#C4A878] focus:border-[#E0A84E] focus:ring-[#E0A84E]/20"
              : "border-[#E5EAF0] bg-white placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:ring-[#0F766E]/20",
            mono && "font-mono tabular-nums",
            prefix && "pl-7",
            suffix && "pr-8",
          )}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {suffix}
          </span>
        ) : null}
      </span>
    </label>
  )
}
