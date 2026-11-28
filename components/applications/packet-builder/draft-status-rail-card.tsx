import { RailCard } from "./rail-card";

export function DraftStatusRailCard() {
  return (
    <RailCard title="Draft status">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] text-[#7A8696]">Record</span>
          <span className="text-[12.5px] text-[#172033]">Not created</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] text-[#7A8696]">Last saved</span>
          <span className="text-[12.5px] text-[#172033]">Not saved yet</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] text-[#7A8696]">Preview</span>
          <span className="text-[12.5px] text-[#172033]">Unavailable</span>
        </div>
      </div>
    </RailCard>
  );
}
