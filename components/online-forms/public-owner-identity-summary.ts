import type { PublicSubmissionOwnerIdentityMaskedSummary } from "@/db/schema";

export type PublicSubmissionOwnerIdentityFieldSummary =
  PublicSubmissionOwnerIdentityMaskedSummary & {
    ownerIndex: number;
  };

export function getOwnerIdentityFieldSummary({
  summaries,
  ownerIndex,
  fieldKey,
}: {
  summaries: PublicSubmissionOwnerIdentityFieldSummary[];
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityMaskedSummary["fieldKey"];
}) {
  return (
    summaries.find(
      (summary) =>
        summary.ownerIndex === ownerIndex && summary.fieldKey === fieldKey,
    ) ?? null
  );
}

export function replaceOwnerIdentityFieldSummary({
  summaries,
  nextSummary,
}: {
  summaries: PublicSubmissionOwnerIdentityFieldSummary[];
  nextSummary: PublicSubmissionOwnerIdentityFieldSummary;
}) {
  const withoutExistingSummary = summaries.filter(
    (summary) =>
      summary.ownerIndex !== nextSummary.ownerIndex ||
      summary.fieldKey !== nextSummary.fieldKey,
  );

  return [...withoutExistingSummary, nextSummary].sort((left, right) => {
    if (left.ownerIndex !== right.ownerIndex) {
      return left.ownerIndex - right.ownerIndex;
    }

    return left.fieldKey.localeCompare(right.fieldKey);
  });
}

export function getOwnerIdentityFieldSummaryValue(
  summary: PublicSubmissionOwnerIdentityFieldSummary,
) {
  if (summary.fieldKey === "date_of_birth") {
    return "Date of birth saved";
  }

  return `SSN ending in ${summary.ssnLast4}`;
}
