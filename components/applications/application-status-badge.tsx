import { cn } from "@/lib/utils";
import {
  formatApplicationStatus,
  getApplicationStatusTone,
  type ApplicationStatusTone
} from "@/modules/applications/status";

const statusStyles: Record<ApplicationStatusTone, { dot: string; text: string }> = {
  neutral: { dot: "bg-[#94A3B8]", text: "text-[#64748B]" },
  blue: { dot: "bg-[#2563A8]", text: "text-[#2563A8]" },
  green: { dot: "bg-[#1B7F45]", text: "text-[#1B7F45]" },
  amber: { dot: "bg-[#B45309]", text: "text-[#92400E]" },
  teal: { dot: "bg-[#0ABAB5]", text: "text-[#087F7A]" },
  red: { dot: "bg-[#B42318]", text: "text-[#B42318]" }
};

export function ApplicationStatusBadge({ status }: { status: string }) {
  const style = statusStyles[getApplicationStatusTone(status)];

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-[6px] rounded-full", style.dot)} />
      <span className={cn("text-[13px] font-medium", style.text)}>
        {formatApplicationStatus(status)}
      </span>
    </span>
  );
}
