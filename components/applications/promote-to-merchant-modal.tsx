"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowRight, Loader2, Store, X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  parsePromotionVolumeToCents,
  type ApplicationPromotionEconomicsInput,
  type ApplicationPromotionFieldErrors
} from "@/modules/applications/application-promotion";
import {
  PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
  calculatePaymentProcessingEconomics,
  type PaymentProcessingProcessor,
  type PaymentProcessingRiskType
} from "@/modules/merchants/payment-processing-economics-v1";

export type PromoteDetails = {
  merchantName: string;
  product: string;
  packageSource: string;
  partner: string;
  reference: string;
};

const PROCESSOR_OPTIONS: { value: PaymentProcessingProcessor; label: string }[] = [
  { value: "fiserv", label: "Fiserv" },
  { value: "cardconnect", label: "CardConnect" },
  { value: "maverick", label: "Maverick" },
  { value: "nexio", label: "Nexio" },
  { value: "nuvei", label: "Nuvei" },
  { value: "ems", label: "EMS" },
  { value: "other", label: "Other" }
];

const RISK_OPTIONS: { value: PaymentProcessingRiskType; label: string }[] = [
  { value: "low", label: "Low Risk" },
  { value: "moderate", label: "Moderate Risk" },
  { value: "high", label: "High Risk" }
];

function formatCurrencyCents(cents: bigint) {
  const dollars = cents / BigInt(100);
  const remainder = cents % BigInt(100);

  return `$${new Intl.NumberFormat("en-US").format(dollars)}.${remainder
    .toString()
    .padStart(2, "0")}`;
}

function FieldError({ id, children }: { id: string; children?: string }) {
  return children ? (
    <p id={id} className="mt-1 text-[11.5px] leading-relaxed text-[#B54708]">
      {children}
    </p>
  ) : null;
}

export function PromoteToMerchantModal({
  open,
  details,
  pending,
  error,
  fieldErrors,
  disabledReason,
  onInputChange,
  onConfirm,
  onClose
}: {
  open: boolean;
  details: PromoteDetails;
  pending?: boolean;
  error?: string | null;
  fieldErrors?: ApplicationPromotionFieldErrors;
  disabledReason?: string | null;
  onInputChange?: () => void;
  onConfirm: (input: ApplicationPromotionEconomicsInput) => void;
  onClose: () => void;
}) {
  const [processor, setProcessor] = useState<PaymentProcessingProcessor | "">("");
  const [otherProcessorName, setOtherProcessorName] = useState("");
  const [riskType, setRiskType] = useState<PaymentProcessingRiskType | "">("");
  const [approvedMonthlyVolume, setApprovedMonthlyVolume] = useState("");
  const [basisPoints, setBasisPoints] = useState("");

  useEffect(() => {
    if (open) {
      setProcessor("");
      setOtherProcessorName("");
      setRiskType("");
      setApprovedMonthlyVolume("");
      setBasisPoints("");
    }
  }, [details.reference, open]);

  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, pending]);

  const clientValidation = useMemo(() => {
    const volumeCents = parsePromotionVolumeToCents(approvedMonthlyVolume);
    const result = calculatePaymentProcessingEconomics({
      rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
      processor,
      otherProcessorName: processor === "other" ? otherProcessorName : undefined,
      riskType,
      approvedMonthlyProcessingVolumeCents: volumeCents ?? "",
      basisPoints
    });

    return { result, volumeCents };
  }, [approvedMonthlyVolume, basisPoints, otherProcessorName, processor, riskType]);

  if (!open) return null;

  const localFieldErrors = clientValidation.result.ok
    ? {}
    : clientValidation.result.fieldErrors;
  const visibleFieldErrors: ApplicationPromotionFieldErrors = {
    processor: fieldErrors?.processor ?? (processor ? localFieldErrors.processor : undefined),
    otherProcessorName:
      fieldErrors?.otherProcessorName ??
      (processor === "other" ? localFieldErrors.otherProcessorName : undefined),
    riskType: fieldErrors?.riskType ?? (riskType ? localFieldErrors.riskType : undefined),
    approvedMonthlyProcessingVolumeCents:
      fieldErrors?.approvedMonthlyProcessingVolumeCents ??
      (approvedMonthlyVolume
        ? localFieldErrors.approvedMonthlyProcessingVolumeCents
        : undefined),
    basisPoints:
      fieldErrors?.basisPoints ?? (basisPoints ? localFieldErrors.basisPoints : undefined)
  };
  const actionDisabled = Boolean(pending || disabledReason || !clientValidation.result.ok);
  const estimatedMrr = clientValidation.result.ok
    ? formatCurrencyCents(
        clientValidation.result.economics.estimatedMonthlyRecurringRevenueCents
      )
    : "$—";

  const updateInput = (callback: () => void) => {
    callback();
    onInputChange?.();
  };

  const confirm = () => {
    if (
      !clientValidation.result.ok ||
      !clientValidation.volumeCents ||
      !processor ||
      !riskType
    ) {
      return;
    }

    onConfirm({
      processor,
      otherProcessorName: processor === "other" ? otherProcessorName : undefined,
      riskType,
      approvedMonthlyProcessingVolumeCents: clientValidation.volumeCents.toString(),
      basisPoints
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="promote-title"
    >
      <div
        className="absolute inset-0 bg-[#0B1220]/40 backdrop-blur-[1px]"
        onClick={() => !pending && onClose()}
        aria-hidden
      />
      <div
        className="relative z-[61] flex max-h-[92vh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[16px] border border-[#E8EDF2] bg-white shadow-[0_24px_64px_-16px_rgba(16,24,40,0.4)] sm:rounded-[16px]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF6F4]">
            <Store className="size-4.5 text-[#0F766E]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="promote-title" className="text-[16px] font-semibold tracking-[-0.01em] text-[#172033]">
              Promote application to merchant?
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#536170]">
              This creates a new merchant record and establishes its initial processing
              economics.
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#697A8B]">
              <span className="font-medium text-[#3B4A5C]">{details.merchantName}</span>
              <span className="text-[#C5CCD6]" aria-hidden>
                ·
              </span>
              <span className="font-mono text-[11px] text-[#697A8B]">
                {details.reference}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Close"
            className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[#94A3B8] transition-colors hover:bg-[#F5F7FA] hover:text-[#536170] disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        <div className="mt-4 flex-1 overflow-y-auto px-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Field
              label="Processor"
              className={processor === "other" ? "sm:col-span-1" : "sm:col-span-2"}
              errorId="promotion-processor-error"
              error={visibleFieldErrors.processor}
            >
              <SelectControl
                value={processor}
                onChange={(value) =>
                  updateInput(() => {
                    setProcessor(value as PaymentProcessingProcessor | "");
                    if (value !== "other") setOtherProcessorName("");
                  })
                }
                placeholder="Select processor"
                options={PROCESSOR_OPTIONS}
                ariaLabel="Processor"
                disabled={pending}
                invalid={Boolean(visibleFieldErrors.processor)}
                describedBy={
                  visibleFieldErrors.processor
                    ? "promotion-processor-error"
                    : undefined
                }
              />
            </Field>

            {processor === "other" ? (
              <Field
                label="Processor name"
                errorId="promotion-other-processor-error"
                error={visibleFieldErrors.otherProcessorName}
              >
                <input
                  type="text"
                  value={otherProcessorName}
                  onChange={(event) =>
                    updateInput(() => setOtherProcessorName(event.target.value))
                  }
                  disabled={pending}
                  aria-invalid={Boolean(visibleFieldErrors.otherProcessorName)}
                  aria-describedby={
                    visibleFieldErrors.otherProcessorName
                      ? "promotion-other-processor-error"
                      : undefined
                  }
                  placeholder="Enter processor name"
                  aria-label="Processor name"
                  className={inputClass}
                />
              </Field>
            ) : null}

            <Field
              label="Risk type"
              className="sm:col-span-2"
              errorId="promotion-risk-error"
              error={visibleFieldErrors.riskType}
            >
              <SelectControl
                value={riskType}
                onChange={(value) =>
                  updateInput(() =>
                    setRiskType(value as PaymentProcessingRiskType | "")
                  )
                }
                placeholder="Select risk type"
                options={RISK_OPTIONS}
                ariaLabel="Risk type"
                disabled={pending}
                invalid={Boolean(visibleFieldErrors.riskType)}
                describedBy={
                  visibleFieldErrors.riskType ? "promotion-risk-error" : undefined
                }
              />
            </Field>

            <Field
              label="Approved monthly volume"
              errorId="promotion-volume-error"
              error={visibleFieldErrors.approvedMonthlyProcessingVolumeCents}
            >
              <input
                inputMode="decimal"
                value={approvedMonthlyVolume}
                onChange={(event) =>
                  updateInput(() => setApprovedMonthlyVolume(event.target.value))
                }
                disabled={pending}
                aria-invalid={Boolean(visibleFieldErrors.approvedMonthlyProcessingVolumeCents)}
                aria-describedby={
                  visibleFieldErrors.approvedMonthlyProcessingVolumeCents
                    ? "promotion-volume-error"
                    : undefined
                }
                placeholder="$500,000"
                aria-label="Approved monthly processing volume"
                className={inputClass}
              />
            </Field>

            <Field
              label="Basis points"
              hint="50 = 0.50%"
              errorId="promotion-basis-points-error"
              error={visibleFieldErrors.basisPoints}
            >
              <input
                inputMode="numeric"
                pattern="[0-9]*"
                value={basisPoints}
                onChange={(event) =>
                  updateInput(() => setBasisPoints(event.target.value))
                }
                disabled={pending}
                aria-invalid={Boolean(visibleFieldErrors.basisPoints)}
                aria-describedby={
                  visibleFieldErrors.basisPoints
                    ? "promotion-basis-points-error"
                    : undefined
                }
                placeholder="50"
                aria-label="Basis points"
                className={inputClass}
              />
            </Field>
          </div>

          <div className="mb-1 mt-4 flex items-center justify-between rounded-[10px] border border-[#DCEEE9] bg-[#F2FAF8] px-3.5 py-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#4E7A72]">
              Estimated Monthly Recurring Revenue
            </span>
            <span
              className="tabular-nums text-[18px] font-semibold tracking-[-0.01em] text-[#0F766E]"
              aria-live="polite"
            >
              {estimatedMrr}
              <span className="ml-1 text-[11px] font-medium text-[#4E7A72]">
                / mo
              </span>
            </span>
          </div>

          {error || disabledReason ? (
            <div
              className={cn(
                "mb-1 mt-3 flex gap-2 rounded-[10px] border px-3 py-2.5 text-[12.5px] leading-relaxed",
                error
                  ? "border-[#F9D3C7] bg-[#FFF7ED] text-[#9A3412]"
                  : "border-[#E5EAF0] bg-[#F8FAFC] text-[#536170]"
              )}
            >
              <AlertCircle
                className={cn(
                  "mt-0.5 size-3.5 shrink-0",
                  error ? "text-[#9A3412]" : "text-[#64748B]"
                )}
                strokeWidth={2.1}
              />
              <span>{error ?? disabledReason}</span>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#F1F4F7] px-5 py-4">
          <button type="button" onClick={onClose} disabled={pending} className="inline-flex items-center rounded-[8px] border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#536170] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC] disabled:pointer-events-none disabled:opacity-60">Cancel</button>
          <button
            type="button"
            onClick={confirm}
            disabled={actionDisabled}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors",
              actionDisabled
                ? "cursor-not-allowed bg-[#B6C2CD]"
                : "bg-[#0F766E] hover:bg-[#0B5E59]"
            )}
          >
            {pending ? (
              <><Loader2 className="size-3.5 animate-spin" strokeWidth={2.2} />Promoting</>
            ) : (
              <>Promote to merchant<ArrowRight className="size-3.5" strokeWidth={2.2} /></>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputClass =
  "w-full rounded-[8px] border border-[#E1E7EE] bg-white px-3 py-2 text-[13px] text-[#172033] outline-none transition-colors placeholder:text-[#A9B4C0] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F8FAFC]";

function Field({
  label,
  hint,
  className,
  errorId,
  error,
  children
}: {
  label: string;
  hint?: string;
  className?: string;
  errorId: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[11.5px] font-medium text-[#536170]">{label}</span>
        {hint ? <span className="text-[10.5px] text-[#94A3B8]">{hint}</span> : null}
      </span>
      {children}
      <FieldError id={errorId}>{error}</FieldError>
    </label>
  );
}

function SelectControl({
  value,
  onChange,
  placeholder,
  options,
  ariaLabel,
  disabled,
  invalid,
  describedBy
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        disabled={disabled}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={cn(
          inputClass,
          "cursor-pointer appearance-none pr-8",
          value === "" && "text-[#A9B4C0]"
        )}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value} className="text-[#172033]">
            {option.label}
          </option>
        ))}
      </select>
      <svg
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-[#94A3B8]"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden
      >
        <path
          d="M6 8l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
