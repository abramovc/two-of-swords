export type PublicFormResumeStep =
  | "business"
  | "owners"
  | "processing"
  | "bank"
  | "documents"
  | "review";

export function shouldStartPublicFormAtBusiness(sessionStatus: string) {
  return sessionStatus === "email_captured";
}

export function getInitialPublicFormResumeStep({
  hasBusiness,
  hasOwners,
  hasProcessing,
  hasBank,
  requiresBank,
  hasIncompleteRequiredDocuments,
}: {
  hasBusiness: boolean;
  hasOwners: boolean;
  hasProcessing: boolean;
  hasBank: boolean;
  requiresBank: boolean;
  hasIncompleteRequiredDocuments: boolean;
}): PublicFormResumeStep {
  if (!hasBusiness) {
    return "business";
  }

  if (!hasOwners) {
    return "owners";
  }

  if (!hasProcessing) {
    return "processing";
  }

  if (requiresBank && !hasBank) {
    return "bank";
  }

  if (hasIncompleteRequiredDocuments) {
    return "documents";
  }

  return "review";
}
