import { UserCheck } from "lucide-react";

import { Label } from "@/components/ui/label";

import { LocalSelect } from "./local-select";
import { SectionCard } from "./section-card";

type AssignedAgentSectionProps = {
  assignedAgentId: string;
  assignedAgentName: string;
};

export function AssignedAgentSection({
  assignedAgentId,
  assignedAgentName
}: AssignedAgentSectionProps) {
  return (
    <SectionCard title="Assigned Agent">
      <div className="grid grid-cols-[minmax(260px,360px)_1fr] gap-4">
        <div className="rounded-lg border border-[#D7F7F4] bg-[#FBFEFE] p-3.5">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#E6FFFA]">
              <UserCheck className="size-4 text-[#0ABAB5]" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#172033]">
                {assignedAgentName}
              </p>
              <p className="text-[11.5px] text-[#087F7A]">
                Current internal user
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-[12.5px] text-[#536170] font-medium">
              Assigned Agent
            </Label>
            <LocalSelect
              ariaLabel="Assigned Agent"
              value={assignedAgentId}
              onChange={() => {}}
              options={[{ value: assignedAgentId, label: assignedAgentName }]}
            />
          </div>
        </div>
        <div className="flex items-center text-[12.5px] leading-5 text-[#7A8696]">
          <p>
            Defaults to the current internal user and is saved with the packet
            setup. Future reassignment can transfer ownership without changing
            who created the draft.
          </p>
        </div>
      </div>
    </SectionCard>
  );
}
