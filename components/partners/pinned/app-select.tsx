"use client";

import type { CSSProperties, ReactNode } from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type AppSelectOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  group?: string;
};

/* Radix items cannot use "" as a value, so an explicit empty option is mapped to a sentinel. */
const EMPTY = "__app_select_empty__";

export function AppSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className,
  style,
  size = "default",
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: AppSelectOption[];
  placeholder?: ReactNode;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  size?: "default" | "sm";
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const hasEmpty = options.some((o) => o.value === "");
  const toItem = (v: string) => (v === "" ? EMPTY : v);
  const rootValue = value === "" ? (hasEmpty ? EMPTY : "") : value;

  const groups: { label?: string; items: AppSelectOption[] }[] = [];
  for (const o of options) {
    const last = groups[groups.length - 1];
    if (last && last.label === o.group) last.items.push(o);
    else groups.push({ label: o.group, items: [o] });
  }

  const itemClass = cn(
    "relative flex w-full cursor-pointer select-none items-center rounded-[6px] pl-8 pr-3 text-[#172033] outline-none transition-colors",
    "data-[highlighted]:bg-[#EEF6F4] data-[highlighted]:text-[#0F766E] data-[state=checked]:font-medium data-[state=checked]:text-[#0F766E]",
    "data-[disabled]:cursor-default data-[disabled]:text-[#A6B0BC] data-[disabled]:data-[highlighted]:bg-transparent",
    size === "sm" ? "py-1.5 text-[12.5px]" : "py-2 text-[14px]",
  );

  return (
    <SelectPrimitive.Root
      value={rootValue}
      onValueChange={(v) => onValueChange(v === EMPTY ? "" : v)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        style={style}
        className={cn(
          "flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 data-[placeholder]:text-[#98A2AE]",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown
            className="size-4 shrink-0 text-[#66727F]"
            strokeWidth={1.75}
            aria-hidden
          />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-[100] max-h-[min(320px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[8px] border border-[#D5DCE4] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(23,32,51,0.12)]"
        >
          <SelectPrimitive.Viewport className="flex flex-col p-1">
            {groups.map((g, gi) => (
              <SelectPrimitive.Group key={`${g.label ?? "group"}-${gi}`}>
                {g.label && (
                  <SelectPrimitive.Label className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]">
                    {g.label}
                  </SelectPrimitive.Label>
                )}
                {g.items.map((o) => (
                  <SelectPrimitive.Item
                    key={toItem(o.value)}
                    value={toItem(o.value)}
                    disabled={o.disabled}
                    className={itemClass}
                  >
                    <span className="absolute left-2.5 flex size-4 items-center justify-center">
                      <SelectPrimitive.ItemIndicator>
                        <Check
                          className="size-3.5 text-[#0F766E]"
                          strokeWidth={2}
                          aria-hidden
                        />
                      </SelectPrimitive.ItemIndicator>
                    </span>
                    <SelectPrimitive.ItemText>
                      {o.label}
                    </SelectPrimitive.ItemText>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.Group>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
