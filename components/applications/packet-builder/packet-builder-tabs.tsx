import { packetSections } from "./constants";
import { cn } from "./styles";

type PacketBuilderTabsProps = {
  activeTab: string;
  onTabChange: (tab: string) => void;
};

export function PacketBuilderTabs({
  activeTab,
  onTabChange
}: PacketBuilderTabsProps) {
  return (
    <div
      className="mb-6 overflow-x-auto border-b border-[#E5EAF0]"
      aria-label="Packet sections"
    >
      <nav className="flex gap-6">
        {packetSections.map((section) => (
          <button
            key={section.id}
            type="button"
            onClick={() => onTabChange(section.id)}
            aria-current={activeTab === section.id ? "step" : undefined}
            className={cn(
              "whitespace-nowrap border-b-2 pb-3 text-[14px] font-medium transition-colors -mb-px",
              activeTab === section.id
                ? "border-[#0ABAB5] text-[#172033]"
                : "border-transparent text-[#7A8696] hover:text-[#3B4A5C]"
            )}
          >
            {section.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
