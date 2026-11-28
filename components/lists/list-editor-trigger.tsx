"use client";

import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The existing domain control supplies its ref, keyboard handlers and pending state. */
export function ListEditorTrigger({
  cell,
  strip,
  children,
  className,
  ...props
}: ComponentProps<"button"> & { cell?: boolean; strip?: boolean }) {
  if (strip) return (
    <button {...props} className="group/trigger -mx-2 inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 self-start rounded-lg px-2 text-left text-[15px] font-medium text-[#172033] ring-1 ring-transparent transition-shadow hover:ring-[#0F766E]/55 aria-expanded:ring-[#0F766E]/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:cursor-not-allowed disabled:opacity-70">
      {children}
      <ChevronDown className="size-3.5 shrink-0 text-[#8A95A3] group-hover/trigger:text-[#0F766E] group-aria-expanded/trigger:text-[#0F766E]" strokeWidth={1.75} aria-hidden />
    </button>
  );
  if (!cell)
    return (
      <button {...props} className={className}>
        {children}
      </button>
    );
  return (
    <button
      {...props}
      className={cn(
        "group/edit flex h-full w-full items-center px-3 py-3.5 text-left focus:outline-none disabled:cursor-wait disabled:opacity-75",
      )}
    >
      <span
        className={cn(
          "-mx-1.5 inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 ring-1 ring-transparent transition-shadow group-hover/edit:ring-[#0F766E]/25 group-focus-visible/edit:ring-2 group-focus-visible/edit:ring-[#0F766E]/40",
          props["aria-expanded"] && "ring-[#0F766E]/40",
        )}
      >
        {children}
        <ChevronDown
          className={cn(
            "size-3 shrink-0 text-[#A6B0BC] opacity-0 transition-opacity duration-150 group-hover/edit:text-[#0F766E] group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100",
            props["aria-expanded"] && "text-[#0F766E] opacity-100",
          )}
          strokeWidth={2}
        />
      </span>
    </button>
  );
}
