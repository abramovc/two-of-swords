import { packetPackageOptions } from "./constants";
import { SectionCard } from "./section-card";
import { cn } from "./styles";
import type { PacketPackageId } from "./types";

type PacketPackageSectionProps = {
  selectedPackageId: PacketPackageId | null;
  onSelectPackage: (packageId: PacketPackageId) => void;
};

export function PacketPackageSection({
  selectedPackageId,
  onSelectPackage
}: PacketPackageSectionProps) {
  const selectedPackage = packetPackageOptions.find(
    (packetPackage) => packetPackage.id === selectedPackageId
  );

  return (
    <SectionCard title="Application package">
      <div className="flex gap-2">
        {packetPackageOptions.map((packetPackage) => {
          const isSelected = selectedPackageId === packetPackage.id;
          const Icon = packetPackage.icon;

          return (
            <button
              key={packetPackage.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectPackage(packetPackage.id)}
              className={cn(
                "flex flex-1 flex-col items-center gap-2 rounded-lg border px-3 py-3 transition-all duration-75",
                isSelected
                  ? "border-[#0ABAB5] bg-[#F7FFFE] ring-1 ring-[#0ABAB5]/20"
                  : "border-[#E5EAF0] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
              )}
            >
              <div
                className={cn(
                  "flex size-8 items-center justify-center rounded-lg",
                  isSelected ? "bg-[#E6FFFA]" : "bg-[#F5F7F9]"
                )}
              >
                <Icon
                  className={cn(
                    "size-4",
                    isSelected ? "text-[#0ABAB5]" : "text-[#7A8696]"
                  )}
                  strokeWidth={1.5}
                />
              </div>
              <span
                className={cn(
                  "text-[12.5px] font-medium",
                  isSelected ? "text-[#172033]" : "text-[#536170]"
                )}
              >
                {packetPackage.name}
              </span>
              <span className="text-[10.5px] text-[#94A3B8]">
                {packetPackage.sections.length}s &middot;{" "}
                {packetPackage.documents}d
              </span>
            </button>
          );
        })}
      </div>
      {selectedPackage ? (
        <p className="mt-3 text-[12px] text-[#7A8696]">
          {selectedPackage.description}
        </p>
      ) : null}
    </SectionCard>
  );
}
