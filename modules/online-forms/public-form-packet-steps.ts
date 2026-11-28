import type { PublicFormProgressStep } from "@/components/online-forms/public-form-progress";
import { FISERV_SIGNED_JOURNEY_STEPS } from "@/modules/online-forms/fiserv-signed-journey-steps";
import type { PublicFormResumeStep } from "@/modules/online-forms/public-form-resume-routing";

type PacketStepsInput = {
  activeStep: PublicFormResumeStep;
  hasBusiness: boolean;
  hasOwners: boolean;
  hasProcessing: boolean;
  hasBank: boolean;
  requiresBank: boolean;
  hasDocumentsStep: boolean;
  documentsStepComplete: boolean;
  showPricing: boolean;
  signatureRequired: boolean;
  isApplicationDetailFullStandard: boolean;
  packetPackage: string;
};

function getStepStatus({
  step,
  activeStep,
  isComplete,
}: {
  step: PublicFormResumeStep;
  activeStep: PublicFormResumeStep;
  isComplete: boolean;
}): PublicFormProgressStep["status"] {
  if (activeStep === step && !isComplete) {
    return "current";
  }

  return isComplete ? "complete" : "incomplete";
}

function getReviewStepStatus(
  activeStep: PublicFormResumeStep,
): PublicFormProgressStep["status"] {
  return activeStep === "review" ? "current" : "incomplete";
}

function isSignedFiservApplicationDetail(input: PacketStepsInput) {
  return (
    input.isApplicationDetailFullStandard &&
    input.signatureRequired &&
    input.packetPackage === "fiserv"
  );
}

function getSignedFiservPacketSteps(
  input: PacketStepsInput,
): PublicFormProgressStep[] {
  const completionByStep = {
    business: input.hasBusiness,
    owners: input.hasOwners,
    processing: input.hasProcessing,
    bank: input.hasBank,
    documents: input.documentsStepComplete,
  } as const;

  return FISERV_SIGNED_JOURNEY_STEPS.map((step) => {
    if (step.id === "review") {
      return { ...step, status: getReviewStepStatus(input.activeStep) };
    }

    if (step.id === "pricing" || step.id === "signing") {
      return { ...step, status: "incomplete" as const };
    }

    return {
      ...step,
      status: getStepStatus({
        step: step.id,
        activeStep: input.activeStep,
        isComplete: completionByStep[step.id],
      }),
    };
  });
}

export function getPublicFormPacketSteps(
  input: PacketStepsInput,
): PublicFormProgressStep[] {
  if (isSignedFiservApplicationDetail(input)) {
    return getSignedFiservPacketSteps(input);
  }

  const steps: PublicFormProgressStep[] = [
    {
      id: "business",
      label: "Business details",
      status: getStepStatus({
        step: "business",
        activeStep: input.activeStep,
        isComplete: input.hasBusiness,
      }),
    },
    {
      id: "owners",
      label: "Owner information",
      status: getStepStatus({
        step: "owners",
        activeStep: input.activeStep,
        isComplete: input.hasOwners,
      }),
    },
    {
      id: "processing",
      label: "Processing information",
      status: getStepStatus({
        step: "processing",
        activeStep: input.activeStep,
        isComplete: input.hasProcessing,
      }),
    },
  ];

  if (input.requiresBank) {
    steps.push({
      id: "bank",
      label: "Bank account",
      status: getStepStatus({
        step: "bank",
        activeStep: input.activeStep,
        isComplete: input.hasBank,
      }),
    });
  }

  if (input.hasDocumentsStep) {
    steps.push({
      id: "documents",
      label: "Documents",
      status: getStepStatus({
        step: "documents",
        activeStep: input.activeStep,
        isComplete: input.documentsStepComplete,
      }),
    });
  }

  steps.push({
    id: "review",
    label:
      input.packetPackage === "pre_application"
        ? "Review application"
        : input.packetPackage === "fiserv"
          ? "Review and submit"
          : input.showPricing
            ? "Review pricing & terms"
            : "Review terms",
    status: getReviewStepStatus(input.activeStep),
  });

  steps.push({ id: "signature", label: "Submit", status: "incomplete" });

  // Viewing a completed unsigned step does not undo its saved completion.
  // Only its presentation becomes current; signed journeys retain their rail.
  return input.signatureRequired
    ? steps
    : steps.map((step) =>
        step.id === input.activeStep ? { ...step, status: "current" } : step,
      );
}
