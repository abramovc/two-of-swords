import { AlertCircle, CheckCircle2 } from "lucide-react";

import { SectionCard } from "./section-card";
import {
  builderFocusClassName,
  builderInputClassName,
  builderSelectClassName,
  cn
} from "./styles";
import type { ProcessingInformationDraft } from "./types";

type FieldStatus = "optional" | "edited";

type ProcessingInformationSectionProps = {
  processingInformation: ProcessingInformationDraft;
  onProcessingInformationChange: (
    field: keyof ProcessingInformationDraft,
    value: string
  ) => void;
};

const deliveryTimingOptions = [
  { value: "0_7_days", label: "0-7 Days" },
  { value: "8_14_days", label: "8-14 Days" },
  { value: "15_30_days", label: "15-30 Days" },
  { value: "30_plus_days", label: "30+ Days" }
];

const tppOptions = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" }
];

function parsePercent(value: string) {
  const parsedValue = Number.parseFloat(value);

  return Number.isFinite(parsedValue) ? parsedValue : 0;
}

function formatPercentTotal(total: number) {
  return Number.isInteger(total) ? String(total) : total.toFixed(2);
}

export function ProcessingInformationSection({
  processingInformation,
  onProcessingInformationChange
}: ProcessingInformationSectionProps) {
  const transactionMixValues = [
    processingInformation.cardPresentPct,
    processingInformation.ecommercePct,
    processingInformation.motoKeyedPct
  ];
  const hasTransactionMix = transactionMixValues.some((value) =>
    value.trim()
  );
  const transactionMixTotal = transactionMixValues.reduce(
    (total, value) => total + parsePercent(value),
    0
  );
  const isTransactionMixComplete =
    hasTransactionMix && transactionMixTotal === 100;

  return (
    <SectionCard
      title="Processing information"
      action={
        <div className="flex items-center gap-3">
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Optional agent prefill
          </span>
          <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
            Local only
          </span>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        <ProcessingField
          label="Average Monthly Card Volume"
          value={processingInformation.averageMonthlyCardVolume}
          onChange={(value) =>
            onProcessingInformationChange("averageMonthlyCardVolume", value)
          }
          placeholder="50000"
          inputMode="decimal"
          mono
        />
        <ProcessingField
          label="Average Transaction Amount"
          value={processingInformation.averageTransactionAmount}
          onChange={(value) =>
            onProcessingInformationChange("averageTransactionAmount", value)
          }
          placeholder="750"
          inputMode="decimal"
          mono
        />
        <ProcessingSelect
          label="Product/service delivery timing"
          value={processingInformation.deliveryTiming}
          onChange={(value) =>
            onProcessingInformationChange("deliveryTiming", value)
          }
          placeholder="Select timing"
          options={deliveryTimingOptions}
        />
        <ProcessingRadioGroup
          label="Third-party provider / TPP cardholder data"
          value={processingInformation.usesTppCardholderData}
          onChange={(value) =>
            onProcessingInformationChange("usesTppCardholderData", value)
          }
          options={tppOptions}
        />

        <div className="col-span-2 rounded-lg border border-[#E5EAF0] bg-[#FAFBFC] p-3.5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#172033]">
                Mode of Transaction split
              </h3>
              <p className="mt-1 text-[11.5px] leading-4 text-[#7A8696]">
                CardConnect reference total should equal 100%.
              </p>
            </div>
            <TransactionMixStatus
              hasTransactionMix={hasTransactionMix}
              isComplete={isTransactionMixComplete}
              total={transactionMixTotal}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <ProcessingField
              label="Card-present %"
              value={processingInformation.cardPresentPct}
              onChange={(value) =>
                onProcessingInformationChange("cardPresentPct", value)
              }
              placeholder="25"
              type="number"
              suffix="%"
              mono
            />
            <ProcessingField
              label="Ecommerce %"
              value={processingInformation.ecommercePct}
              onChange={(value) =>
                onProcessingInformationChange("ecommercePct", value)
              }
              placeholder="50"
              type="number"
              suffix="%"
              mono
            />
            <ProcessingField
              label="MOTO / keyed %"
              value={processingInformation.motoKeyedPct}
              onChange={(value) =>
                onProcessingInformationChange("motoKeyedPct", value)
              }
              placeholder="25"
              type="number"
              suffix="%"
              mono
            />
          </div>
          {hasTransactionMix && !isTransactionMixComplete ? (
            <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-[#9A6B19]">
              <AlertCircle className="size-3.5" strokeWidth={2} />
              Transaction mix should total 100%.
            </p>
          ) : null}
        </div>
      </div>
    </SectionCard>
  );
}

function TransactionMixStatus({
  hasTransactionMix,
  isComplete,
  total
}: {
  hasTransactionMix: boolean;
  isComplete: boolean;
  total: number;
}) {
  if (!hasTransactionMix) {
    return (
      <span className="rounded bg-[#F5F7F9] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
        Total: -
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium",
        isComplete ? "bg-[#E6FFFA] text-[#087F7A]" : "bg-[#FFF7E8] text-[#9A6B19]"
      )}
    >
      {isComplete ? <CheckCircle2 className="size-3" strokeWidth={2.5} /> : null}
      Total: {formatPercentTotal(total)}%
    </span>
  );
}

function ProcessingStatusBadge({ status }: { status: FieldStatus }) {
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

function ProcessingLabel({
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
      <ProcessingStatusBadge status={isEdited ? "edited" : "optional"} />
    </div>
  );
}

function ProcessingField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
  mono,
  suffix
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number";
  inputMode?: "decimal" | "numeric";
  mono?: boolean;
  suffix?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <ProcessingLabel label={label} isEdited={Boolean(value.trim())} />
      <div className="relative">
        <input
          type={type}
          inputMode={inputMode}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={cn(
            builderInputClassName,
            mono && "font-mono tabular-nums",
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

function ProcessingSelect({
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
      <ProcessingLabel label={label} isEdited={Boolean(value)} />
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={builderSelectClassName}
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

function ProcessingRadioGroup({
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
      <ProcessingLabel label={label} isEdited={Boolean(value)} />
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
