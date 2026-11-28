import { Code, FileText, Link2, Tags } from "lucide-react";

import { SectionCard } from "./section-card";
import { builderFocusClassName, cn } from "./styles";

const distributionRows = [
  {
    icon: Link2,
    label: "Public link",
    value: "Draft first"
  },
  {
    icon: Code,
    label: "Embed code",
    value: "Later"
  },
  {
    icon: Tags,
    label: "UTM defaults",
    value: "Later"
  }
];

type EvergreenFuturePanelProps = {
  internalFormName: string;
  publicFormTitle: string;
  onInternalFormNameChange: (value: string) => void;
  onPublicFormTitleChange: (value: string) => void;
};

export function EvergreenFuturePanel({
  internalFormName,
  publicFormTitle,
  onInternalFormNameChange,
  onPublicFormTitleChange
}: EvergreenFuturePanelProps) {
  return (
    <SectionCard title="Reusable online form setup">
      <div className="space-y-3">
        <div className="rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] p-4">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#E6FFFA]">
              <Link2 className="size-4 text-[#0ABAB5]" strokeWidth={1.7} />
            </div>
            <div className="min-w-0">
              <h3 className="mb-1 text-[13px] font-semibold text-[#172033]">
                Reusable online form
              </h3>
              <p className="text-[12.5px] leading-5 text-[#536170]">
                Create a reusable online form draft from the same package and
                pricing setup. Publishing and copying the public URL happen in
                Online Forms management.
              </p>
            </div>
          </div>

          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <ReusableFormIntentField
              id="reusableOnlineFormName"
              label="Internal form name"
              badge="Required"
              required
              value={internalFormName}
              onChange={onInternalFormNameChange}
              placeholder="Website pre-application"
            />
            <ReusableFormIntentField
              id="reusableOnlineFormPublicTitle"
              label="Public form title"
              badge="Optional"
              value={publicFormTitle}
              onChange={onPublicFormTitleChange}
              placeholder="Apply for payment processing"
            />
          </div>

          <div className="space-y-2">
            {distributionRows.map((row) => {
              const Icon = row.icon;

              return (
                <div
                  key={row.label}
                  className="flex items-center gap-2 rounded-lg border border-[#E5EAF0] bg-white px-3 py-2.5"
                >
                  <Icon className="size-4 text-[#7A8696]" strokeWidth={1.7} />
                  <span className="min-w-0 flex-1 text-[12.5px] text-[#536170]">
                    {row.label}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium",
                      row.value === "Draft first"
                        ? "text-[#087F7A]"
                        : "text-[#7A8696]"
                    )}
                  >
                    {row.value}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-dashed border-[#D0D5DD] bg-[#FAFBFC] px-3 py-3">
          <div className="flex items-start gap-2.5">
            <FileText
              className="mt-0.5 size-4 shrink-0 text-[#94A3B8]"
              strokeWidth={1.7}
            />
            <p className="text-[12.5px] leading-5 text-[#7A8696]">
              Creating the draft saves this reusable form configuration only. It
              does not create a public session, Merchant, or Application.
              Publish and copy URL are handled in Online Forms management.
            </p>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

function ReusableFormIntentField({
  id,
  label,
  value,
  onChange,
  placeholder,
  badge,
  required = false
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  badge: string;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[12px] font-medium text-[#536170]">
          {label}
        </label>
        <span className="shrink-0 rounded bg-[#F5F7F9] px-1.5 py-0.5 text-[10.5px] font-medium text-[#7A8696]">
          {badge}
        </span>
      </div>
      <input
        id={id}
        type="text"
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={`h-[36px] w-full rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] transition-colors placeholder:text-[#94A3B8] focus:border-[#0ABAB5] focus:outline-none focus:ring-2 focus:ring-[#0ABAB5]/20 ${builderFocusClassName}`}
      />
    </div>
  );
}
