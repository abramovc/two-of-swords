import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type WorkspaceEmptyStateProps = {
  title: string;
  description: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
};

export function WorkspaceEmptyState({
  title,
  description,
  icon: Icon,
  action,
  className
}: WorkspaceEmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#D7DEE7] bg-white px-6 py-16 text-center",
        className
      )}
    >
      {Icon ? (
        <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#E6FFFA]">
          <Icon className="size-6 text-[#0ABAB5]" strokeWidth={1.7} />
        </span>
      ) : null}
      <h2 className="text-[20px] font-medium tracking-[-0.01em] text-[#172033]">
        {title}
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#7A8696]">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
