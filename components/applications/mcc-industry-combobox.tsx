"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { AlertCircle, Check, ChevronDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  getFiservMccOption,
  searchFiservMccOptions,
} from "@/modules/applications/fiserv-mcc-options";

export type MccIndustryComboboxProps = {
  id?: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  required?: boolean;
  error?: string | null;
  disabled?: boolean;
  placeholder?: string;
  helpText?: string;
  variant?: "public" | "compact";
  emptyChoiceLabel?: string;
};

export function MccIndustryCombobox({
  id,
  name,
  label,
  value,
  onChange,
  onBlur,
  required = false,
  error = null,
  disabled = false,
  placeholder = "Search industry or MCC",
  helpText,
  variant = "public",
  emptyChoiceLabel,
}: MccIndustryComboboxProps) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const listboxId = `${inputId}-listbox`;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedOption = useMemo(() => getFiservMccOption(value), [value]);
  const [query, setQuery] = useState(selectedOption?.label ?? value);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const options = useMemo(
    () => [
      ...(emptyChoiceLabel
        ? [{ value: "", label: emptyChoiceLabel, mcc: "" }]
        : []),
      ...searchFiservMccOptions(query),
    ],
    [query, emptyChoiceLabel],
  );
  const selectedDisplayId = selectedOption ? `${inputId}-selection` : undefined;

  useEffect(() => {
    if (selectedOption) {
      setQuery(selectedOption.label);
      return;
    }

    if (!isOpen) {
      setQuery(value);
    }
  }, [isOpen, selectedOption, value]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function closeOnOutsidePointer(event: PointerEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        onBlur?.();
      }
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
    };
  }, [isOpen, onBlur]);

  function selectOption(option: (typeof options)[number]) {
    onChange(option.value);
    setQuery(option.value ? option.label : "");
    setIsOpen(false);
    setHighlightedIndex(0);
    inputRef.current?.focus();
  }

  function handleInputChange(nextQuery: string) {
    setQuery(nextQuery);
    setIsOpen(true);
    setHighlightedIndex(emptyChoiceLabel && nextQuery ? 1 : 0);

    if (value) {
      onChange("");
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setHighlightedIndex((index) => Math.min(index + 1, options.length - 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setHighlightedIndex((index) => Math.max(index - 1, 0));
      return;
    }

    if (event.key === "Enter" && isOpen && options[highlightedIndex]) {
      event.preventDefault();
      selectOption(options[highlightedIndex]);
      return;
    }

    if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={cn(
        "relative flex flex-col gap-1.5",
        variant === "public" ? "text-[14px]" : "text-[13px]",
      )}
    >
      <label
        htmlFor={inputId}
        className={cn(
          "font-medium text-[#536170]",
          variant === "public" ? "text-[13px]" : "text-[12px]",
        )}
      >
        {label}
        {required ? <span className="ml-0.5 text-[#E5484D]">*</span> : null}
      </label>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div className="relative">
        <Search
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute left-3 text-[#98A2B3]",
            variant === "compact" ? "top-2.5 size-4" : "top-3.5 size-4",
          )}
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-invalid={Boolean(error)}
          aria-describedby={selectedDisplayId}
          value={query}
          onChange={(event) => handleInputChange(event.target.value)}
          onFocus={() => setIsOpen(true)}
          onBlur={() => onBlur?.()}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder={emptyChoiceLabel ?? placeholder}
          autoComplete="off"
          className={cn(
            "w-full rounded-xl border bg-white pl-9 pr-10 text-[#172033] placeholder:text-[#94A3B8] transition-all focus:outline-none focus:ring-2",
            variant === "compact"
              ? "h-[36px] rounded-[8px] text-[13px]"
              : "h-[44px] text-[14px] sm:h-[42px]",
            error
              ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
              : variant === "compact"
                ? "border-[#E5EAF0] focus:border-[#0ABAB5] focus:ring-[#0ABAB5]/20"
                : "border-[#DCE3EA] focus:border-[#0ABAB5] focus:ring-[#0ABAB5]/20",
            disabled && "cursor-not-allowed bg-[#F8FAFC] text-[#667085]",
          )}
        />
        <button
          type="button"
          onClick={() => {
            if (!disabled) {
              setIsOpen((open) => !open);
              inputRef.current?.focus();
            }
          }}
          disabled={disabled}
          className={cn(
            "absolute right-2 inline-flex items-center justify-center rounded-md text-[#667085] transition-colors hover:bg-[#F2F4F7]",
            variant === "compact" ? "top-1.5 size-7" : "top-2.5 size-7",
          )}
          aria-label="Open industry options"
        >
          <ChevronDown className="size-4" />
        </button>
        {isOpen ? (
          <div
            id={listboxId}
            role="listbox"
            className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border border-[#D0D5DD] bg-white py-1 shadow-lg"
          >
            {options.length > 0 ? (
              options.map((option, index) => {
                const isSelected = option.value === value;
                const isHighlighted = index === highlightedIndex;

                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(option)}
                    className={cn(
                      "flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors",
                      isHighlighted ? "bg-[#F0FDFA]" : "hover:bg-[#F8FAFC]",
                    )}
                  >
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-[#D0D5DD] bg-white text-[#0A7A75]">
                      {isSelected ? <Check className="size-3.5" /> : null}
                    </span>
                    <span className="flex min-w-0 flex-1 items-start justify-between gap-3">
                      <span className="min-w-0 break-words text-[13px] font-medium leading-5 text-[#101828]">
                        {option.label}
                      </span>
                      {option.value && (
                        <span className="shrink-0 rounded-md bg-[#F3F6F8] px-1.5 py-0.5 font-mono text-[11.5px] text-[#667085]">
                          MCC {option.mcc}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-3 text-[13px] text-[#667085]">
                No matching industry found.
              </div>
            )}
            {emptyChoiceLabel && options.length === 1 ? (
              <div className="px-3 py-3 text-[13px] text-[#667085]">
                No matching industry found.
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {selectedOption ? (
        <div
          id={selectedDisplayId}
          className={cn(
            "flex items-start justify-between gap-3 rounded-lg border border-[#CCFBEF] bg-[#F0FDFA] px-3 py-2",
            variant === "compact" && "px-2.5 py-2",
          )}
        >
          <span className="min-w-0 break-words text-[13px] font-medium leading-5 text-[#0F172A]">
            {selectedOption.label}
          </span>
          <span className="shrink-0 rounded-md bg-white/70 px-1.5 py-0.5 font-mono text-[11.5px] text-[#0A7A75]">
            MCC {selectedOption.mcc}
          </span>
        </div>
      ) : helpText ? (
        <span className="text-[11.5px] leading-5 text-[#7A8696]">
          {helpText}
        </span>
      ) : null}
      {error ? (
        <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
