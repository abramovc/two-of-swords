import { Check, FileText, Globe } from "lucide-react";

import { SectionCard } from "./section-card";
import { builderFocusClassName, cn } from "./styles";

export type CreationMethod = "individual" | "evergreen";

type CreationMethodSectionProps = {
  selectedMethod: CreationMethod;
  onSelectMethod: (method: CreationMethod) => void;
};

const creationMethods = [
  {
    id: "individual",
    title: "Individual merchant packet",
    description:
      "Create a packet for a specific merchant or recipient. Use this when you know who should receive or sign the packet.",
    icon: FileText
  },
  {
    id: "evergreen",
    title: "Reusable online form",
    description:
      "Create a reusable public form link that can collect multiple submissions before a merchant/application exists. Use this for website placement, campaigns, referral links, or repeatable intake.",
    icon: Globe
  }
] satisfies {
  id: CreationMethod;
  title: string;
  description: string;
  icon: typeof FileText;
}[];

export function CreationMethodSection({
  selectedMethod,
  onSelectMethod
}: CreationMethodSectionProps) {
  const methodCards = creationMethods.map((method) => {
    const isSelected = selectedMethod === method.id;
    const Icon = method.icon;

    return (
      <button
        key={method.id}
        type="button"
        aria-pressed={isSelected}
        onClick={() => onSelectMethod(method.id)}
        className={cn(
          `flex flex-1 items-start gap-4 rounded-[10px] border p-4 text-left transition-all duration-75 ${builderFocusClassName}`,
          isSelected
            ? "border-[#0ABAB5] bg-[#F7FFFE] ring-1 ring-[#0ABAB5]/20"
            : "border-[#E5EAF0] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
        )}
      >
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg",
            isSelected ? "bg-[#E6FFFA]" : "bg-[#F5F7F9]"
          )}
        >
          <Icon
            className={cn(
              "size-5",
              isSelected ? "text-[#0ABAB5]" : "text-[#7A8696]"
            )}
            strokeWidth={1.5}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-3">
            <span
              className={cn(
                "text-[14px] font-semibold",
                isSelected ? "text-[#172033]" : "text-[#3B4A5C]"
              )}
            >
              {method.title}
            </span>
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                isSelected
                  ? "border-[#0ABAB5] bg-[#0ABAB5]"
                  : "border-[#D0D5DD]"
              )}
              aria-hidden="true"
            >
              {isSelected ? (
                <Check className="size-3 text-white" strokeWidth={3} />
              ) : null}
            </span>
          </span>
          <span className="mt-1 block text-[12.5px] leading-relaxed text-[#7A8696]">
            {method.description}
          </span>
        </span>
      </button>
    );
  });

  return (
    <SectionCard title="Packet use / delivery mode">
      <div className="space-y-4">
        <p className="text-[12.5px] leading-5 text-[#7A8696]">
          Package and pricing apply to either path. Choose whether this setup is
          for a specific recipient or for a reusable public intake source.
        </p>
        <div className="flex gap-4">{methodCards}</div>
      </div>
    </SectionCard>
  );
}
