import { cn } from "./styles";
import type { PacketState } from "./types";

type DebugPacketStateProps = {
  packetState: PacketState;
  onPacketStateChange: (packetState: PacketState) => void;
};

const packetStates: PacketState[] = ["draft", "ready", "sent", "signed"];

export function DebugPacketState({
  packetState,
  onPacketStateChange
}: DebugPacketStateProps) {
  return (
    <div className="rounded-[10px] border border-dashed border-[#D0D5DD] bg-[#FAFBFC] p-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#94A3B8]">
        Dev: Packet state
      </p>
      <div className="flex flex-wrap gap-1.5">
        {packetStates.map((state) => (
          <button
            key={state}
            type="button"
            onClick={() => onPacketStateChange(state)}
            className={cn(
              "rounded px-2 py-1 text-[11px] font-medium transition-colors",
              packetState === state
                ? "bg-[#E6FFFA] text-[#087F7A]"
                : "border border-[#E5EAF0] bg-white text-[#536170] hover:bg-[#F5F7F9]"
            )}
          >
            {state}
          </button>
        ))}
      </div>
    </div>
  );
}
