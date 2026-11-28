import { SectionCard } from "./section-card";
import { builderFocusClassName, builderInputClassName, cn } from "./styles";
import type { BusinessInformationDraft } from "./types";

type FieldStatus = "optional" | "edited";

type BusinessInformationSectionProps = {
  businessInformation: BusinessInformationDraft;
  onBusinessInformationChange: (
    field: keyof BusinessInformationDraft,
    value: string
  ) => void;
};

const ownershipOptions = [
  { value: "llc", label: "LLC" },
  { value: "corporation", label: "Corporation" },
  { value: "sole_proprietor", label: "Sole Proprietor" },
  { value: "partnership", label: "Partnership" },
  { value: "non_profit", label: "Non-Profit" }
];

const stateOptions = [
  { value: "AZ", label: "Arizona" },
  { value: "CA", label: "California" },
  { value: "CO", label: "Colorado" },
  { value: "NV", label: "Nevada" },
  { value: "TX", label: "Texas" },
  { value: "UT", label: "Utah" }
];

export function BusinessInformationSection({
  businessInformation,
  onBusinessInformationChange
}: BusinessInformationSectionProps) {
  return (
    <SectionCard
      title="Business information"
      action={
        <div className="flex items-center gap-3">
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Optional agent prefill
          </span>
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Package rules later
          </span>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        <BusinessField
          label="Legal Business Name"
          value={businessInformation.legalName}
          onChange={(value) => onBusinessInformationChange("legalName", value)}
          placeholder="Legal Business Name"
        />
        <BusinessField
          label="DBA Name"
          value={businessInformation.dbaName}
          onChange={(value) => onBusinessInformationChange("dbaName", value)}
          placeholder="DBA Name"
        />
        <BusinessField
          label="Tax Filing Name"
          value={businessInformation.taxFilingName}
          onChange={(value) =>
            onBusinessInformationChange("taxFilingName", value)
          }
          placeholder="Tax Filing Legal Name"
        />
        <BusinessField
          label="Tax ID / EIN"
          value={businessInformation.taxIdEin}
          onChange={(value) => onBusinessInformationChange("taxIdEin", value)}
          placeholder="98-7321456"
          mono
        />
        <BusinessSelect
          label="Type of Ownership"
          value={businessInformation.typeOfOwnership}
          onChange={(value) =>
            onBusinessInformationChange("typeOfOwnership", value)
          }
          placeholder="Select ownership type"
          options={ownershipOptions}
        />
        <BusinessField
          label="Industry / MCC search"
          value={businessInformation.industryMcc}
          onChange={(value) => onBusinessInformationChange("industryMcc", value)}
          placeholder="Search MCC reference later"
          className="col-span-2"
        />
        <div className="col-span-2 rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2.5">
          <p className="text-[12px] leading-5 text-[#7A8696]">
            MCC uses the CardConnect-style field reference for now. A searchable
            reference list belongs to a later MCC/Admin Management slice.
          </p>
        </div>
        <BusinessTextarea
          label="Business Description"
          value={businessInformation.businessDescription}
          onChange={(value) =>
            onBusinessInformationChange("businessDescription", value)
          }
          placeholder="Residential plumbing"
          className="col-span-2"
        />
        <BusinessRadioGroup
          label="Quasi Cash Industry"
          value={businessInformation.quasiCashIndustry}
          onChange={(value) =>
            onBusinessInformationChange("quasiCashIndustry", value)
          }
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" }
          ]}
        />
        <BusinessField
          label="Business Start Date"
          value={businessInformation.businessStartDate}
          onChange={(value) =>
            onBusinessInformationChange("businessStartDate", value)
          }
          placeholder="05/01/2020"
          type="text"
        />
        <BusinessField
          label="Website"
          value={businessInformation.website}
          onChange={(value) => onBusinessInformationChange("website", value)}
          placeholder="https://plumbing.example/"
          type="url"
        />
        <BusinessField
          label="Business Phone"
          value={businessInformation.businessPhone}
          onChange={(value) =>
            onBusinessInformationChange("businessPhone", value)
          }
          placeholder="16027509999"
          type="tel"
          mono
        />
        <BusinessField
          label="Business Address"
          value={businessInformation.businessAddress}
          onChange={(value) =>
            onBusinessInformationChange("businessAddress", value)
          }
          placeholder="400 W Yellow Brick Rd"
          className="col-span-2"
        />
        <BusinessField
          label="City"
          value={businessInformation.city}
          onChange={(value) => onBusinessInformationChange("city", value)}
          placeholder="Phoenix"
        />
        <BusinessSelect
          label="State"
          value={businessInformation.state}
          onChange={(value) => onBusinessInformationChange("state", value)}
          placeholder="Select state"
          options={stateOptions}
        />
        <BusinessField
          label="Zip"
          value={businessInformation.zip}
          onChange={(value) => onBusinessInformationChange("zip", value)}
          placeholder="85033"
          mono
        />
        <div />
        <BusinessField
          label="Legal Mailing Address"
          value={businessInformation.legalMailingAddress}
          onChange={(value) =>
            onBusinessInformationChange("legalMailingAddress", value)
          }
          placeholder="400 W Yellow Brick Rd"
          className="col-span-2"
        />
        <BusinessField
          label="Legal City"
          value={businessInformation.legalCity}
          onChange={(value) => onBusinessInformationChange("legalCity", value)}
          placeholder="Phoenix"
        />
        <BusinessSelect
          label="Legal State"
          value={businessInformation.legalState}
          onChange={(value) => onBusinessInformationChange("legalState", value)}
          placeholder="Select legal state"
          options={stateOptions}
        />
        <BusinessField
          label="Legal Zip"
          value={businessInformation.legalZip}
          onChange={(value) => onBusinessInformationChange("legalZip", value)}
          placeholder="85033"
          mono
        />
      </div>
    </SectionCard>
  );
}

function BusinessStatusBadge({ status }: { status: FieldStatus }) {
  const statusClassName =
    status === "edited"
      ? "bg-[#E6FFFA] text-[#087F7A]"
      : "bg-[#F5F7F9] text-[#64748B]";

  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium",
        statusClassName
      )}
    >
      {status === "edited" ? "Edited" : "Optional"}
    </span>
  );
}

function BusinessField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  mono,
  className
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "email" | "tel" | "url";
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <BusinessLabel label={label} isEdited={Boolean(value.trim())} />
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={cn(builderInputClassName, mono && "font-mono tabular-nums")}
      />
    </div>
  );
}

function BusinessTextarea({
  label,
  value,
  onChange,
  placeholder,
  className
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <BusinessLabel label={label} isEdited={Boolean(value.trim())} />
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-[80px] w-full resize-none rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-2.5 text-[13px] text-[#172033] transition-colors placeholder:text-[#94A3B8] focus:border-[#0ABAB5] focus:outline-none focus:ring-2 focus:ring-[#0ABAB5]/20"
      />
    </div>
  );
}

function BusinessSelect({
  label,
  value,
  onChange,
  options,
  placeholder
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <BusinessLabel label={label} isEdited={Boolean(value)} />
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-[36px] w-full cursor-pointer appearance-none rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] transition-colors focus:border-[#0ABAB5] focus:outline-none focus:ring-2 focus:ring-[#0ABAB5]/20"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236B7B8D' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='m6 8 4 4 4-4'/%3e%3c/svg%3e\")",
          backgroundPosition: "right 8px center",
          backgroundRepeat: "no-repeat",
          backgroundSize: "20px"
        }}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function BusinessRadioGroup({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <BusinessLabel label={label} isEdited={Boolean(value)} />
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => {
          const isSelected = value === option.value;

          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(option.value)}
              className={cn(
                `flex h-[36px] items-center justify-center rounded-[8px] border px-3 text-[12.5px] font-medium transition-colors ${builderFocusClassName}`,
                isSelected
                  ? "border-[#0ABAB5] bg-[#F7FFFE] text-[#087F7A]"
                  : "border-[#E5EAF0] bg-white text-[#536170] hover:border-[#C5CCD6] hover:bg-[#F8FAFB]"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BusinessLabel({
  label,
  isEdited
}: {
  label: string;
  isEdited: boolean;
}) {
  return (
    <div className="flex items-center justify-between">
      <label className="text-[12.5px] font-medium text-[#536170]">
        {label}
      </label>
      <BusinessStatusBadge status={isEdited ? "edited" : "optional"} />
    </div>
  );
}
