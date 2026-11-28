import { UserCheck } from "lucide-react";

import { RailCard } from "./rail-card";

type OwnerRailCardProps = {
  title: "Packet owner" | "Form owner";
  ownerName: string;
};

export function OwnerRailCard({ title, ownerName }: OwnerRailCardProps) {
  return (
    <RailCard title={title}>
      <div className="space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#E6FFFA]">
            <UserCheck className="size-4 text-[#0ABAB5]" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[#172033]">
              {ownerName}
            </p>
            <p className="text-[11.5px] text-[#087F7A]">
              Current internal user
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2.5">
          <p className="text-[11.5px] font-medium text-[#536170]">
            Assigned Agent
          </p>
          <p className="mt-1 truncate text-[12.5px] text-[#172033]">
            {ownerName}
          </p>
        </div>
      </div>
    </RailCard>
  );
}
