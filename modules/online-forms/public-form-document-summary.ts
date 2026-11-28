import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";

function joinSummaryParts(parts: string[]) {
  const summary = parts.filter(Boolean).join(" · ");

  return summary || "Ready to review";
}

export function getPublicFormDocumentsSummary({
  documentSummaries,
  requestedDocuments,
  showRequestedDocuments,
}: {
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
}) {
  if (!showRequestedDocuments || requestedDocuments.length === 0) {
    return documentSummaries.length > 0
      ? `${documentSummaries.length} received`
      : "No supporting documents requested";
  }

  const requiredDocuments = requestedDocuments.filter(
    (documentRequirement) => documentRequirement.required,
  );
  const optionalDocuments = requestedDocuments.filter(
    (documentRequirement) => !documentRequirement.required,
  );
  const requiredDocumentCount = requiredDocuments.filter(
    (documentRequirement) =>
      documentSummaries.some(
        (document) =>
          document.requirementKey === documentRequirement.requirementKey,
      ),
  ).length;
  const optionalDocumentCount = optionalDocuments.filter(
    (documentRequirement) =>
      documentSummaries.some(
        (document) =>
          document.requirementKey === documentRequirement.requirementKey,
      ),
  ).length;
  const additionalDocumentCount = documentSummaries.filter(
    (document) =>
      !requestedDocuments.some(
        (documentRequirement) =>
          documentRequirement.requirementKey === document.requirementKey,
      ),
  ).length;

  return joinSummaryParts([
    requiredDocuments.length > 0
      ? `${requiredDocumentCount}/${requiredDocuments.length} required received`
      : "",
    optionalDocuments.length > 0
      ? `${optionalDocumentCount}/${optionalDocuments.length} optional received`
      : "",
    additionalDocumentCount
      ? `${additionalDocumentCount} additional received`
      : "",
  ]);
}
