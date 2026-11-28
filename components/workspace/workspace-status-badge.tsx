import { Clock } from "lucide-react";

import { cn } from "@/lib/utils";

export type WorkspaceStatusTone =
  | "neutral"
  | "blue"
  | "green"
  | "amber"
  | "teal"
  | "red";

const pillToneClassNames: Record<WorkspaceStatusTone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#E6FFFA] text-[#0D8A85]",
  red: "bg-[#FDECEC] text-[#B42318]"
};

const dotToneClassNames: Record<WorkspaceStatusTone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0D8A85]",
  red: "bg-[#B42318]"
};

export type WorkspaceStatusBadgeProps = {
  label: string;
  tone?: WorkspaceStatusTone;
  subtext?: string;
  className?: string;
};

export function WorkspaceStatusBadge({
  label,
  tone = "neutral",
  subtext,
  className
}: WorkspaceStatusBadgeProps) {
  return (
    <span className={cn("inline-flex flex-col gap-1", className)}>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium",
          pillToneClassNames[tone]
        )}
      >
        <span
          className={cn("size-2 shrink-0 rounded-full", dotToneClassNames[tone])}
        />
        {label}
      </span>
      {subtext ? (
        <span className="inline-flex items-center gap-1 pl-0.5 text-[11px] text-[#94A3B8]">
          <Clock className="size-3 shrink-0" strokeWidth={1.8} />
          {subtext}
        </span>
      ) : null}
    </span>
  );
}
