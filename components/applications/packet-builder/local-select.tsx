"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "./styles";

type LocalSelectOption = {
  value: string;
  label: string;
};

type LocalSelectProps = {
  ariaLabel: string;
  value: string;
  options: LocalSelectOption[];
  placeholder?: string;
  onChange: (value: string) => void;
};

export function LocalSelect({
  ariaLabel,
  value,
  options,
  placeholder,
  onChange
}: LocalSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedOption = options.find((option) => option.value === value);

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        className={cn(
          "flex h-[36px] w-full items-center justify-between rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-left text-[13px] text-[#172033] transition-colors",
          "hover:border-[#C5CCD6] focus:outline-none focus-visible:border-[#0ABAB5] focus-visible:ring-2 focus-visible:ring-[#0ABAB5]/20 focus-visible:ring-offset-0"
        )}
      >
        <span
          className={cn(
            "min-w-0 truncate",
            !selectedOption && "text-[#94A3B8]"
          )}
        >
          {selectedOption?.label ?? placeholder ?? "Select"}
        </span>
        <ChevronDown
          className={cn(
            "ml-2 size-4 shrink-0 text-[#7A8696] transition-transform",
            isOpen && "rotate-180"
          )}
          strokeWidth={1.8}
        />
      </button>
      {isOpen ? (
        <div className="absolute left-0 right-0 top-[40px] z-30 overflow-hidden rounded-[8px] border border-[#E5EAF0] bg-white p-1 shadow-[0_10px_28px_rgba(23,32,51,0.12)]">
          {placeholder ? (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange("");
                setIsOpen(false);
              }}
              className={cn(
                "flex min-h-[30px] w-full items-center rounded-[6px] px-2 text-left text-[12.5px] transition-colors hover:bg-[#F8FAFB]",
                value ? "text-[#7A8696]" : "bg-[#F5F7F9] text-[#536170]"
              )}
            >
              {placeholder}
            </button>
          ) : null}
          {options.map((option) => {
            const isSelected = value === option.value;

            return (
              <button
                key={option.value}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={cn(
                  "flex min-h-[30px] w-full items-center rounded-[6px] px-2 text-left text-[12.5px] transition-colors hover:bg-[#F8FAFB]",
                  isSelected
                    ? "bg-[#E6FFFA] font-medium text-[#087F7A]"
                    : "text-[#172033]"
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
