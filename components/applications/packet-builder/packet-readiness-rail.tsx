import { CheckCircle2 } from "lucide-react";

import { RailCard } from "./rail-card";
import { cn } from "./styles";
import type { ReadinessItem } from "./types";

type PacketReadinessRailProps = {
  title?: string;
  isReady: boolean;
  readyLabel?: string;
  pendingLabel?: string;
  footerCopy?: string;
  readinessItems: ReadinessItem[];
};

export function PacketReadinessRail({
  title = "Packet readiness",
  isReady,
  readyLabel = "Ready for setup",
  pendingLabel = "Needs before setup",
  footerCopy = "Preview and send stay disabled until future delivery behavior is explicitly scoped.",
  readinessItems
}: PacketReadinessRailProps) {
  return (
    <RailCard title={title} accent>
      <div className="space-y-3">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[14px] font-semibold text-[#172033]">
            {isReady ? readyLabel : pendingLabel}
          </span>
          <CheckCircle2
            className={`size-4 ${isReady ? "text-[#0D9488]" : "text-[#D0D5DD]"}`}
            strokeWidth={2}
            aria-hidden="true"
          />
        </div>
        <div className="space-y-2 mb-3">
          {readinessItems.map((item) => (
            <div key={item.label} className="flex items-start gap-2">
              <CheckCircle2
                className={cn(
                  "mt-0.5 size-3.5",
                  item.isComplete ? "text-[#0D9488]" : "text-[#D0D5DD]"
                )}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block text-[12.5px] text-[#172033]">
                  {item.label}
                </span>
                <span
                  className={cn(
                    "block truncate text-[11px]",
                    item.label === "Recipient / Signer" && !item.isComplete
                      ? "text-[#E07A5F]"
                      : "text-[#7A8696]"
                  )}
                >
                  {item.detail}
                </span>
              </span>
            </div>
          ))}
        </div>
        <p className="text-[12px] leading-5 text-[#7A8696]">
          {footerCopy}
        </p>
      </div>
    </RailCard>
  );
}
