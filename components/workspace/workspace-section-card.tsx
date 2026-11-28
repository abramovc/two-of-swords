import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type WorkspaceSectionCardProps = {
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  noPadding?: boolean;
  className?: string;
  contentClassName?: string;
};

export function WorkspaceSectionCard({
  title,
  icon: Icon,
  action,
  children,
  noPadding = false,
  className,
  contentClassName
}: WorkspaceSectionCardProps) {
  return (
    <div
      className={cn(
        "rounded-[12px] border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#EEF2F6] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          {Icon ? (
            <Icon className="size-4 shrink-0 text-[#94A3B8]" strokeWidth={1.8} />
          ) : null}
          <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#172033]">
            {title}
          </h2>
        </div>
        {action}
      </div>
      <div className={cn(noPadding ? "" : "px-5 py-4", contentClassName)}>
        {children}
      </div>
    </div>
  );
}
