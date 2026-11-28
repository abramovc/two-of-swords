import { CheckCircle2 } from "lucide-react";

type QuickSendSummaryProps = {
  isReady: boolean;
  readyTitle?: string;
  pendingTitle?: string;
  readyDetail?: string;
  pendingDetail?: string;
  badgeLabel?: string;
};

export function QuickSendSummary({
  isReady,
  readyTitle = "Quick send available",
  pendingTitle = "Quick send pending",
  readyDetail = "Setup ready",
  pendingDetail = "Setup needed",
  badgeLabel = "Start setup"
}: QuickSendSummaryProps) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <CheckCircle2
          className={`size-4 shrink-0 ${isReady ? "text-[#0D9488]" : "text-[#94A3B8]"}`}
          strokeWidth={2}
        />
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 whitespace-nowrap text-[13px] font-medium text-[#172033]">
            {isReady ? readyTitle : pendingTitle}
          </span>
          <span className="min-w-0 truncate whitespace-nowrap text-[12px] text-[#7A8696]">
            {isReady ? readyDetail : pendingDetail}
          </span>
        </div>
      </div>
      <span className="shrink-0 whitespace-nowrap rounded-md border border-[#E5EAF0] bg-white px-2 py-1 text-[11.5px] font-medium text-[#536170]">
        {badgeLabel}
      </span>
    </div>
  );
}
