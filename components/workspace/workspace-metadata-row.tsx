import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type WorkspaceMetadataRowProps = {
  label: string;
  value: ReactNode;
  helperValue?: ReactNode;
  trailing?: ReactNode;
  muted?: boolean;
  className?: string;
};

export function WorkspaceMetadataRow({
  label,
  value,
  helperValue,
  trailing,
  muted = false,
  className
}: WorkspaceMetadataRowProps) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-2",
        className
      )}
    >
      <span className="shrink-0 text-[12px] text-[#7A8696]">{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex min-w-0 flex-col items-end">
          <span
            className={cn(
              "min-w-0 truncate text-right text-[12.5px]",
              muted ? "text-[#A6B0BC]" : "font-medium text-[#172033]"
            )}
          >
            {value}
          </span>
          {helperValue ? (
            <span className="mt-0.5 max-w-full truncate text-right text-[11px] text-[#94A3B8]">
              {helperValue}
            </span>
          ) : null}
        </span>
        {trailing}
      </span>
    </div>
  );
}
