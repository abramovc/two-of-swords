"use client";
import { useState } from "react";
import { ListEditorTrigger } from "@/components/lists/list-editor-trigger";
import { QueuePopover } from "./queue-popover";
import { cn } from "@/lib/utils";
const tones: Record<string, string> = {
  New: "bg-[#A6B0BC]",
  Researching: "bg-[#2563EB]",
  "Follow-up": "bg-[#D97706]",
  "Application created": "bg-[#16A34A]",
  Closed: "bg-[#C9D1DB]",
};
export function StandingStatus({ value }: { value: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[15px] font-semibold", value === "Application created" && "text-[#1B7F45]")}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tones[value])} />
      <span>{value}</span>
    </span>
  );
}

/** Pinned StripSelect grammar, with the existing accessible native popup. */
export function StandingSelect({
  label,
  value,
  options,
  onChange,
  disabled = false,
  status = false,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  status?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.value === value)?.label ?? value;
  const dot = (text: string) =>
    status ? (
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tones[text])} />
    ) : null;
  return (
    <span className="relative inline-flex min-w-0">
      <ListEditorTrigger
        strip
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${shown}. Change`}
        aria-haspopup="dialog"
        aria-expanded={open && !disabled}
        onClick={() => setOpen(!open)}
      >
        {dot(shown)}
        <span className={cn("truncate", status && "font-semibold")}>{shown}</span>
      </ListEditorTrigger>
      {open && !disabled ? (
        <QueuePopover onClose={() => setOpen(false)} width={status ? 208 : 220}>
          {options.map((option) => (
            <button
              type="button"
              key={option.value}
              aria-pressed={option.value === value}
              onClick={() => {
                setOpen(false);
                if (option.value !== value) onChange(option.value);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-[#172033] hover:bg-[#F1F8F7] focus-visible:outline-[#0F766E]"
            >
              {dot(option.label)}
              {option.label}
            </button>
          ))}
        </QueuePopover>
      ) : null}
    </span>
  );
}
