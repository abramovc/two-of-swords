"use client";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  eyebrowClass,
  hintClass,
  labelClass,
} from "@/components/partners/pinned/term-controls";

/** Pinned residual-resolve-dialog Earnings block. 943 owns the surrounding link transaction. */
export function ReportingMonthTerms({
  merchantName,
  month,
  mode,
  onChange,
  terms,
  error,
  canEdit = true,
}: {
  merchantName: string;
  month: string;
  mode: "merchant-terms" | "change" | "no-residual";
  onChange: (mode: "merchant-terms" | "change" | "no-residual") => void;
  terms: string | null;
  error?: string;
  canEdit?: boolean;
}) {
  const id = useId();
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className={cn(labelClass, "mb-2")}>Earnings</legend>
        <Radio
          name={`${id}-earn`}
          checked={mode === "merchant-terms"}
          onChange={() => onChange("merchant-terms")}
        >
          Use {merchantName}&apos;s {month} terms
        </Radio>
        {canEdit && (
          <Radio
            name={`${id}-earn`}
            checked={mode === "change"}
            onChange={() => onChange("change")}
          >
            Change {merchantName}&apos;s terms
          </Radio>
        )}
        <Radio
          name={`${id}-earn`}
          checked={mode === "no-residual"}
          onChange={() => onChange("no-residual")}
        >
          Explicit no downstream residual
        </Radio>
      </fieldset>
      {(mode === "merchant-terms" || mode === "change") && (
        <div className="flex flex-col gap-1.5 rounded-[8px] border border-[#E3E8EE] px-3 py-3">
          <span className={eyebrowClass}>{month} terms</span>
          <span className="text-[14px] text-[#172033]">
            {terms ?? "No terms for this month"}
          </span>
          <p
            className={
              error ? "text-[12px] leading-relaxed text-[#B42318]" : hintClass
            }
          >
            {error ??
              (mode === "change"
                ? "Staging the link opens Edit allocation for this Merchant. Choose this month only, or a recurring change that's applied to recurring terms on approval."
                : "This account follows the Merchant's terms for the month, including any staged allocation change. Nothing to re-enter.")}
          </p>
        </div>
      )}
    </>
  );
}
function Radio({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-center gap-2.5 text-[14px] text-[#172033]">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-4 accent-[#0F766E]"
      />
      {children}
    </label>
  );
}
