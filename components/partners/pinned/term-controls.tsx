"use client";

import type { ReactNode } from "react";
import type { TermRow } from "@/modules/partners/contracts";
type MonthId = string;
type TermStatus = TermRow["status"];
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  label: new Date(Date.UTC(2026, i, 1)).toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  }),
}));
import { cn } from "@/lib/utils";
import { AppSelect } from "./app-select";

export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";
export const inputClass =
  "h-9 w-full rounded-[8px] border border-[#C9D1DB] bg-white px-3 text-[14px] text-[#172033] focus-visible:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 aria-[invalid=true]:border-[#B42318]";
export const labelClass = "text-[13px] font-medium text-[#172033]";
export const hintClass = "text-[12px] leading-relaxed text-[#66727F]";
export const errorClass = "text-[12px] leading-relaxed text-[#B42318]";
export const eyebrowClass =
  "text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]";

export const secondaryButton = cn(
  "inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-[#C9D1DB] bg-white px-3.5 text-[13px] font-medium text-[#172033] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]",
  focusRing,
);
export const quietButton = cn(
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-[6px] px-2 text-[13px] font-medium text-[#0F766E] transition-colors hover:bg-sidebar-accent",
  focusRing,
);
export const primaryButton = cn(
  "inline-flex h-9 items-center justify-center gap-2 rounded-[8px] bg-[#0F766E] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#0B5E59]",
  focusRing,
  "focus-visible:ring-offset-2",
);

/** "Effective starting" month + year. Value is YYYY-MM. */
export function MonthYearPicker({
  id,
  currentMonth,
  disabled,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  currentMonth: string;
  disabled?: boolean;
  value: MonthId;
  onChange: (v: MonthId) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [year, month] = value.split("-");
  const y = Number(currentMonth.slice(0, 4));
  const YEAR_OPTIONS = [...new Set([y, y + 1, y + 2, Number(year)])]
    .sort()
    .map(String);
  return (
    <fieldset className="flex flex-col gap-1.5" aria-describedby={describedBy}>
      <legend className={cn(labelClass, "mb-1.5")}>Effective starting</legend>
      <div className="flex gap-2">
        <label htmlFor={`${id}-month`} className="sr-only">
          Month
        </label>
        <AppSelect
          disabled={disabled}
          id={`${id}-month`}
          value={month}
          onValueChange={(m) => onChange(`${year}-${m}`)}
          aria-invalid={invalid || undefined}
          options={MONTH_OPTIONS.map((m) => ({
            value: m.value,
            label: m.label,
          }))}
          className={cn(inputClass, "w-36")}
        />
        <label htmlFor={`${id}-year`} className="sr-only">
          Year
        </label>
        <AppSelect
          disabled={disabled}
          id={`${id}-year`}
          value={year}
          onValueChange={(y) => onChange(`${y}-${month}`)}
          aria-invalid={invalid || undefined}
          options={YEAR_OPTIONS.map((y) => ({
            value: String(y),
            label: String(y),
          }))}
          className={cn(inputClass, "w-24")}
        />
      </div>
    </fieldset>
  );
}

export function StatusTag({ status }: { status: TermStatus }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full border px-2 text-[12px] font-medium",
        status === "Current" && "border-[#0F766E]/40 text-[#0F766E]",
        status === "Scheduled" &&
          "border-dashed border-[#C9D1DB] text-[#172033]",
        status === "Past" && "border-transparent text-[#66727F]",
      )}
    >
      {status}
    </span>
  );
}

/** Inline form frame used for scheduling and adding. White surface, teal rule. */
export function FormPanel({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 rounded-xl border border-[#0F766E]/30 bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <h3 className="text-[14px] font-medium text-[#172033]">{title}</h3>
        {description && (
          <p className="max-w-[620px] text-pretty text-[13px] leading-relaxed text-[#66727F]">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

export function FormButtons({
  onCancel,
  submitLabel,
  busy = false,
  uncertain = false,
}: {
  onCancel?: () => void;
  submitLabel: string;
  busy?: boolean;
  uncertain?: boolean;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          disabled={busy || uncertain}
          className={cn(
            quietButton,
            "h-9 px-3.5 text-[#66727F] hover:text-[#172033]",
          )}
        >
          Cancel
        </button>
      )}
      <button
        type="submit"
        disabled={busy}
        className={cn(primaryButton, busy && "opacity-50")}
      >
        {busy ? "Saving…" : uncertain ? "Retry same request" : submitLabel}
      </button>
    </div>
  );
}

/** Percentage input with a trailing % unit. */
export function PercentInput({
  disabled,
  id,
  label,
  value,
  onChange,
  error,
  hint,
}: {
  disabled?: boolean;
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  hint?: ReactNode;
}) {
  const msgId = `${id}-msg`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          disabled={disabled}
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? msgId : undefined}
          className={cn(inputClass, "pr-8 tabular-nums")}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[14px] text-[#66727F]"
        >
          %
        </span>
      </div>
      {(error || hint) && (
        <p
          id={msgId}
          className={error ? errorClass : hintClass}
          role={error ? "alert" : undefined}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function SectionHeader({
  id,
  title,
  description,
  action,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-[17px] font-medium text-[#172033]">
          {title}
        </h2>
        {description && (
          <p className="max-w-[620px] text-pretty text-[14px] leading-relaxed text-[#66727F]">
            {description}
          </p>
        )}
      </div>
      {action && (
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      )}
    </div>
  );
}
