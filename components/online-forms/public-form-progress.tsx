"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

export type PublicFormStepId =
  | "business"
  | "owners"
  | "processing"
  | "bank"
  | "documents"
  | "review"
  | "pricing"
  | "signing"
  | "signature";

type PublicFormStepStatus = "complete" | "current" | "incomplete";

export type PublicFormProgressStep = {
  id: PublicFormStepId;
  label: string;
  status: PublicFormStepStatus;
};

type PublicFormProgressProps = {
  steps: PublicFormProgressStep[];
};

function getStepClasses(status: PublicFormStepStatus) {
  if (status === "complete") {
    return {
      item: "text-[#172033]",
      icon: "bg-[#0F766E] text-white",
      label: "text-[#172033]",
    };
  }

  if (status === "current") {
    return {
      item: "border border-[#0F766E]/15 bg-[#0F766E]/5 text-[#172033]",
      icon: "border-2 border-[#0F766E] bg-white text-[#0F766E]",
      label: "text-[#0F766E]",
    };
  }

  return {
    item: "text-[#536170]",
    icon: "border border-[#E5EAF0] bg-[#F5F7F9] text-[#7A8696]",
    label: "text-[#536170]",
  };
}

function ProgressStep({
  step,
  index,
}: {
  step: PublicFormProgressStep;
  index: number;
}) {
  const classes = getStepClasses(step.status);

  return (
    <div
      className={`flex min-w-0 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-all ${classes.item}`}
      aria-current={step.status === "current" ? "step" : undefined}
    >
      <div
        className={`flex size-6 shrink-0 items-center justify-center rounded-full ${classes.icon}`}
      >
        {step.status === "complete" ? (
          <Check className="size-3.5" strokeWidth={2.5} />
        ) : (
          <span className="text-[11px] font-semibold">{index + 1}</span>
        )}
      </div>
      <span
        className={`min-w-0 flex-1 break-words text-[13px] font-medium [overflow-wrap:anywhere] ${classes.label}`}
      >
        {step.label}
      </span>
      {step.status === "current" ? (
        <ChevronRight className="size-4 text-[#0F766E]" strokeWidth={2} />
      ) : null}
    </div>
  );
}

export function PublicFormProgress({ steps }: PublicFormProgressProps) {
  const [isOpen, setIsOpen] = useState(false);
  const completedCount = steps.filter((step) => step.status === "complete").length;
  const totalCount = steps.length;
  const allStepsComplete = completedCount === totalCount;
  const activeStepIndex = steps.findIndex((step) => step.status === "current");
  const nextIncompleteStepIndex = steps.findIndex(
    (step) => step.status === "incomplete",
  );
  const currentStepIndex = allStepsComplete
    ? totalCount - 1
    : activeStepIndex >= 0
      ? activeStepIndex
      : nextIncompleteStepIndex >= 0
        ? nextIncompleteStepIndex
        : 0;
  const currentStep = steps[currentStepIndex];
  const currentStepNumber = currentStepIndex + 1;

  return (
    <div className="overflow-hidden rounded-xl border border-[#E5EAF0] bg-white">
      <button
        type="button"
        onClick={() => setIsOpen((value) => !value)}
        className="flex min-w-0 w-full items-center justify-between gap-3 p-4 text-left lg:hidden"
        aria-expanded={isOpen}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0F766E]">
            {allStepsComplete ? (
              <Check className="size-4" strokeWidth={2.5} />
            ) : (
              <span className="text-[12px] font-bold">{currentStepNumber}</span>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
              {allStepsComplete
                ? "All sections complete"
                : `Step ${currentStepNumber} of ${totalCount}`}
            </p>
            {allStepsComplete ? null : (
              <p className="min-w-0 break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                {currentStep?.label}
              </p>
            )}
          </div>
        </div>
        <ChevronDown
          className={`size-4 text-[#7A8696] transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      <div
        className={`border-t border-[#EEF2F6] lg:block lg:border-t-0 ${
          isOpen ? "block" : "hidden"
        }`}
      >
        <div className="px-3 py-2 lg:py-4">
          <div className="space-y-0.5">
            {steps.map((step, index) => (
              <ProgressStep key={step.id} step={step} index={index} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
