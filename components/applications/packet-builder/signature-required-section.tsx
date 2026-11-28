import { SectionCard } from "./section-card";
import { cn } from "./styles";
import type { SignatureRequired } from "./types";

type SignatureRequiredSectionProps = {
  signatureRequired: SignatureRequired;
  onChange: (value: boolean) => void;
};

export function SignatureRequiredSection({
  signatureRequired,
  onChange
}: SignatureRequiredSectionProps) {
  const options = [
    {
      value: true,
      label: "Signature required",
      description: "Recipient / Signer is required before a future signature send."
    },
    {
      value: false,
      label: "Signature not required",
      description: "Recipient / Signer does not block readiness for an information request."
    }
  ];

  return (
    <SectionCard title="Signature requirement">
      <div className="grid grid-cols-2 gap-3">
        {options.map((option) => {
          const isSelected = signatureRequired === option.value;

          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(option.value)}
              className={cn(
                "rounded-[10px] border p-4 text-left transition-all duration-75",
                isSelected
                  ? "border-[#0ABAB5] bg-[#F7FFFE] ring-1 ring-[#0ABAB5]/20"
                  : "border-[#E5EAF0] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
              )}
            >
              <span
                className={cn(
                  "block text-[14px] font-semibold mb-1",
                  isSelected
                    ? "text-[#172033]"
                    : "text-[#3B4A5C]"
                )}
              >
                {option.label}
              </span>
              <span className="block text-[12.5px] text-[#7A8696] leading-relaxed">
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
    </SectionCard>
  );
}
