"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

import { SectionCard } from "./section-card";
import { cn } from "./styles";
import type { PricingMode } from "./types";

type PricingSetupSectionProps = {
  pricingMode: PricingMode | null;
  selectedPricingTemplateId: string | null;
  pricingOptional?: boolean;
  qualifiedRate: string;
  midQualifiedRate: string;
  nonQualifiedRate: string;
  annualFee: string;
  gatewayFee: string;
  chargebackFee: string;
  pciComplianceFee: string;
  monthlyFee: string;
  transactionFee: string;
  onPricingStartChange: (value: string) => void;
  onQualifiedRateChange: (value: string) => void;
  onMidQualifiedRateChange: (value: string) => void;
  onNonQualifiedRateChange: (value: string) => void;
  onAnnualFeeChange: (value: string) => void;
  onGatewayFeeChange: (value: string) => void;
  onChargebackFeeChange: (value: string) => void;
  onPciComplianceFeeChange: (value: string) => void;
  onMonthlyFeeChange: (value: string) => void;
  onTransactionFeeChange: (value: string) => void;
};

export function PricingSetupSection({
  pricingMode,
  selectedPricingTemplateId,
  pricingOptional = false,
  qualifiedRate,
  midQualifiedRate,
  nonQualifiedRate,
  annualFee,
  gatewayFee,
  chargebackFee,
  pciComplianceFee,
  monthlyFee,
  transactionFee,
  onPricingStartChange,
  onQualifiedRateChange,
  onMidQualifiedRateChange,
  onNonQualifiedRateChange,
  onAnnualFeeChange,
  onGatewayFeeChange,
  onChargebackFeeChange,
  onPciComplianceFeeChange,
  onMonthlyFeeChange,
  onTransactionFeeChange
}: PricingSetupSectionProps) {
  const pricingFields = [
    {
      id: "qualifiedRate",
      label: "Qualified rate",
      value: qualifiedRate,
      onChange: onQualifiedRateChange,
      suffix: "%"
    },
    {
      id: "midQualifiedRate",
      label: "Mid-qualified rate",
      value: midQualifiedRate,
      onChange: onMidQualifiedRateChange,
      suffix: "%"
    },
    {
      id: "nonQualifiedRate",
      label: "Non-qualified rate",
      value: nonQualifiedRate,
      onChange: onNonQualifiedRateChange,
      suffix: "%"
    },
    {
      id: "transactionFee",
      label: "Transaction fee",
      value: transactionFee,
      onChange: onTransactionFeeChange,
      prefix: "$"
    },
    {
      id: "monthlyFee",
      label: "Monthly fee",
      value: monthlyFee,
      onChange: onMonthlyFeeChange,
      prefix: "$"
    },
    {
      id: "annualFee",
      label: "Annual fee",
      value: annualFee,
      onChange: onAnnualFeeChange,
      prefix: "$"
    },
    {
      id: "gatewayFee",
      label: "Gateway fee",
      value: gatewayFee,
      onChange: onGatewayFeeChange,
      prefix: "$"
    },
    {
      id: "chargebackFee",
      label: "Chargeback fee",
      value: chargebackFee,
      onChange: onChargebackFeeChange,
      prefix: "$"
    },
    {
      id: "pciComplianceFee",
      label: "PCI compliance fee",
      value: pciComplianceFee,
      onChange: onPciComplianceFeeChange,
      prefix: "$"
    }
  ];
  const pricingTemplateValue =
    pricingMode === "custom" ? "custom" : selectedPricingTemplateId ?? "";

  return (
    <SectionCard
      title="Pricing setup"
      action={
        <PricingTemplateSelect
          value={pricingTemplateValue}
          onChange={onPricingStartChange}
          pricingOptional={pricingOptional}
        />
      }
    >
      <p className="mb-4 text-[12.5px] text-[#7A8696]">
        {pricingOptional
          ? "Pricing is optional. It will not appear on public review unless configured."
          : "Compact package-dependent setup for Start. Advanced package-specific pricing can expand later."}
      </p>

      <div className="grid grid-cols-3 gap-x-4 gap-y-3">
        {pricingFields.map((field) => (
          <PricingField key={field.id} {...field} />
        ))}
      </div>
    </SectionCard>
  );
}

function PricingField({
  id,
  label,
  value,
  onChange,
  prefix,
  suffix
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12px] font-medium text-[#536170]">
        {label}
      </label>
      <div className="relative">
        {prefix ? (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]">
            {prefix}
          </span>
        ) : null}
        <input
          id={id}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            "h-[36px] w-full rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] transition-colors placeholder:text-[#94A3B8] focus:border-[#0ABAB5] focus:outline-none focus:ring-2 focus:ring-[#0ABAB5]/20",
            "font-mono tabular-nums",
            prefix && "pl-7",
            suffix && "pr-10"
          )}
        />
        {suffix ? (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]">
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function PricingTemplateSelect({
  value,
  onChange,
  pricingOptional
}: {
  value: string;
  onChange: (value: string) => void;
  pricingOptional: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const pricingOptions = [
    { value: "standard-payment-processing", label: "Standard Retail" },
    { value: "cardconnect-starter", label: "High Volume" },
    { value: "fiserv-starter", label: "E-commerce" },
    { value: "custom", label: "Custom" }
  ];
  const options = pricingOptional
    ? [{ value: "", label: "No pricing shown" }, ...pricingOptions]
    : pricingOptions;
  const selectedOption = options.find((option) => option.value === value);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={dropdownRef} className="flex flex-col gap-1.5">
      <label className="text-[12px] font-medium text-[#536170]" />
      <div className="relative">
        <button
          type="button"
          aria-label="Pricing template"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((current) => !current)}
          className={cn(
            "flex h-[36px] w-full min-w-[200px] cursor-pointer items-center rounded-[8px] border bg-white px-3 pr-8 text-left text-[13px] transition-all",
            isOpen
              ? "border-[#0ABAB5] ring-2 ring-[#0ABAB5]/20"
              : "border-[#E5EAF0] hover:border-[#D0D5DD]",
            value ? "text-[#172033]" : "text-[#9BA6B2]"
          )}
        >
          <span className="flex-1 truncate">
            {selectedOption?.label ||
              (pricingOptional ? "No pricing shown" : "Select...")}
          </span>
          <ChevronDown
            className={cn(
              "absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-[#7A8696] transition-transform",
              isOpen && "rotate-180"
            )}
            strokeWidth={2}
          />
        </button>

        {isOpen ? (
          <div className="absolute z-50 mt-1 max-h-[240px] w-full overflow-auto rounded-lg border border-[#E5EAF0] bg-white py-1 shadow-lg shadow-black/5">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between px-3 py-2 text-left text-[13px] transition-colors",
                  option.value === value
                    ? "bg-[#F3FFFD] font-medium text-[#0ABAB5]"
                    : "text-[#172033] hover:bg-[#FAFBFC]"
                )}
              >
                <span>{option.label}</span>
                {option.value === value ? (
                  <Check className="size-4 text-[#0ABAB5]" strokeWidth={2} />
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
