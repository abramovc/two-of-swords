"use client";

import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";

import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import { getPublicCompletionPath } from "@/modules/online-forms/public-paths";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";

type PublicFormDocumentsStepProps = {
  formSlug: string;
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
  onBackToBank: () => void;
  onContinueToReview: () => void;
  onDocumentSaved: (document: PublicSubmissionDocumentSummary) => void;
};

type UploadResponse = {
  document?: unknown;
  error?: unknown;
};

const documentFormId = "public-form-documents";
const acceptedDocumentFileTypes =
  ".pdf,.png,.jpg,.jpeg,.heic,.heif,application/pdf,image/png,image/jpeg,image/heic,image/heif";
const acceptedFormatsLabel = "PDF, JPG, PNG, HEIC, or HEIF (max 10MB)";

export function hasRequiredPublicFormDocuments({
  documentSummaries,
  requestedDocuments,
  showRequestedDocuments,
}: {
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
}) {
  if (!showRequestedDocuments || requestedDocuments.length === 0) {
    return true;
  }

  return requestedDocuments.every((documentRequirement) => {
    if (!documentRequirement.required) {
      return true;
    }

    return documentSummaries.some(
      (document) =>
        document.requirementKey === documentRequirement.requirementKey &&
        document.status === "uploaded",
    );
  });
}

function getMissingRequiredDocuments({
  documentSummaries,
  requestedDocuments,
  showRequestedDocuments,
}: {
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
}) {
  if (!showRequestedDocuments || requestedDocuments.length === 0) {
    return [];
  }

  return requestedDocuments.filter((documentRequirement) => {
    if (!documentRequirement.required) {
      return false;
    }

    return !documentSummaries.some(
      (document) =>
        document.requirementKey === documentRequirement.requirementKey &&
        document.status === "uploaded",
    );
  });
}

function formatMissingRequiredDocumentsMessage(
  missingRequiredDocuments: PublicFormRequestedDocument[],
) {
  const documentNames = missingRequiredDocuments
    .map((documentRequirement) => documentRequirement.label)
    .join(", ");

  if (missingRequiredDocuments.length === 1) {
    return `Upload this required document before continuing: ${documentNames}.`;
  }

  return `Upload these required documents before continuing: ${documentNames}.`;
}

function RequiredDocumentsBlocker({
  message,
  id,
}: {
  message: string;
  id?: string;
}) {
  return (
    <div
      id={id}
      className="flex min-w-0 items-start gap-2 rounded-[9px] border border-[#F4C7C3] bg-[#FFF7F6] px-3.5 py-2.5 text-[12px] leading-5 text-[#B42318]"
    >
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} />
      <p className="min-w-0 break-words [overflow-wrap:anywhere]">{message}</p>
    </div>
  );
}

function isPublicSubmissionDocumentSummary(
  value: unknown,
): value is PublicSubmissionDocumentSummary {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const document = value as Record<string, unknown>;

  return (
    typeof document.id === "string" &&
    typeof document.requirementKey === "string" &&
    typeof document.documentType === "string" &&
    typeof document.safeDisplayFilename === "string" &&
    typeof document.status === "string" &&
    typeof document.uploadedAt === "string" &&
    typeof document.sizeBytes === "number" &&
    typeof document.sizeLabel === "string" &&
    typeof document.mimeCategory === "string"
  );
}

function formatUploadedAt(uploadedAt: string) {
  const date = new Date(uploadedAt);

  if (Number.isNaN(date.getTime())) {
    return "Uploaded";
  }

  return `Uploaded ${formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function getSummariesForRequirement({
  documentSummaries,
  requirementKey,
}: {
  documentSummaries: PublicSubmissionDocumentSummary[];
  requirementKey: string;
}) {
  return documentSummaries.filter(
    (document) =>
      document.requirementKey === requirementKey &&
      document.status === "uploaded",
  );
}

function DocumentCard({
  documentRequirement,
  summaries,
  error,
  isPending,
  onSelectFile,
}: {
  documentRequirement: PublicFormRequestedDocument;
  summaries: PublicSubmissionDocumentSummary[];
  error: string | null;
  isPending: boolean;
  onSelectFile: () => void;
}) {
  const isUploaded = summaries.length > 0;
  const rowPillLabel = isUploaded
    ? "Received"
    : documentRequirement.required
      ? null
      : documentRequirement.requirementLabel;
  const rowPillClass = isUploaded
    ? "bg-[#E9F8EE] text-[#1B7F45]"
    : "bg-[#F1F4F7] text-[#536170]";

  return (
    <div
      className={`rounded-xl border p-4 transition-all ${
        isUploaded
          ? "border-[#CDE5E1] bg-[#F7FCFB]"
          : "border-[#E5EAF0] bg-white"
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${
            isUploaded ? "bg-[#EAF6F4]" : "bg-[#F5F7F9]"
          }`}
        >
          {isUploaded ? (
            <Check className="size-5 text-[#0F766E]" strokeWidth={2.5} />
          ) : (
            <FileText className="size-5 text-[#7A8696]" strokeWidth={2} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex min-w-0 items-start gap-2">
            <h3 className="min-w-0 flex-1 break-words text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere]">
              {documentRequirement.label}
            </h3>
            {rowPillLabel ? (
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${rowPillClass}`}
              >
                {rowPillLabel}
              </span>
            ) : null}
          </div>

          <p className="mb-3 break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
            {documentRequirement.helperText ??
              "Upload this supporting document for this package."}
          </p>

          {summaries.length > 0 ? (
            <div className="mb-3 grid gap-2">
              {summaries.map((summary) => (
                <div
                  key={summary.id}
                  className="min-w-0 max-w-full rounded-lg border border-[#DCE3EA] bg-white px-3 py-2"
                >
                  <p className="break-words text-[12px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                    {summary.safeDisplayFilename}
                  </p>
                  <p className="mt-0.5 break-words text-[11px] text-[#7A8696] [overflow-wrap:anywhere]">
                    {summary.documentType} /{" "}
                    {summary.mimeCategory.toUpperCase()} / {summary.sizeLabel} /{" "}
                    {formatUploadedAt(summary.uploadedAt)}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {isPending ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EAF6F4] px-3 text-[12px] font-medium text-[#0B5E59]">
                <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
                Uploading...
              </span>
            ) : isUploaded ? (
              <>
                <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EAF6F4] px-3 text-[12px] font-medium text-[#0B5E59]">
                  <CheckCircle2 className="size-3.5" strokeWidth={2} />
                  Uploaded
                </span>
                <button
                  type="button"
                  onClick={onSelectFile}
                  className="h-8 rounded-lg border border-[#DCE3EA] bg-white px-3 text-[12px] font-medium text-[#3B4A5C] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
                >
                  Upload another
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSelectFile}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#172033] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[#2A3441]"
                >
                  <Upload className="size-3.5" strokeWidth={2} />
                  Upload file
                </button>
                <button
                  type="button"
                  onClick={onSelectFile}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE3EA] bg-white px-3 text-[12px] font-medium text-[#3B4A5C] transition-colors hover:border-[#0F766E] hover:text-[#0F766E] sm:hidden"
                >
                  <Camera className="size-3.5" strokeWidth={2} />
                  Take photo
                </button>
              </>
            )}
          </div>

          <p className="mt-2 break-words text-[10.5px] text-[#94A3B8] [overflow-wrap:anywhere]">
            Accepted formats: {acceptedFormatsLabel}
          </p>

          {error ? (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#B42318]">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function PublicFormDocumentsStep({
  formSlug,
  documentSummaries,
  requestedDocuments,
  showRequestedDocuments,
  onBackToBank,
  onContinueToReview,
  onDocumentSaved,
}: PublicFormDocumentsStepProps) {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [pendingRequirementKey, setPendingRequirementKey] = useState<
    string | null
  >(null);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const hasRequiredDocuments = hasRequiredPublicFormDocuments({
    documentSummaries,
    requestedDocuments,
    showRequestedDocuments,
  });
  const missingRequiredDocuments = getMissingRequiredDocuments({
    documentSummaries,
    requestedDocuments,
    showRequestedDocuments,
  });
  const requiredDocumentsBlockerMessage =
    missingRequiredDocuments.length > 0
      ? formatMissingRequiredDocumentsMessage(missingRequiredDocuments)
      : null;
  const shouldShowRequestedDocuments =
    showRequestedDocuments && requestedDocuments.length > 0;

  function handleSelectFile(requirementKey: string) {
    const input = inputRefs.current[requirementKey];

    if (!input) {
      return;
    }

    input.value = "";
    input.click();
  }

  async function handleFileChange({
    requirement,
    files,
  }: {
    requirement: PublicFormRequestedDocument;
    files: File[];
  }) {
    if (files.length === 0) {
      return;
    }

    setPendingRequirementKey(requirement.requirementKey);
    setErrors((currentErrors) => ({
      ...currentErrors,
      [requirement.requirementKey]: null,
    }));

    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("requirementKey", requirement.requirementKey);
        formData.append("documentType", requirement.label);
        formData.append("file", file);
        formData.append("uploadId", crypto.randomUUID());

        const response = await fetch(
          `${getPublicCompletionPath(formSlug)}/documents`,
          {
            method: "POST",
            body: formData,
          },
        );
        const payload = (await response
          .json()
          .catch(() => ({}))) as UploadResponse;

        if (
          !response.ok ||
          !isPublicSubmissionDocumentSummary(payload.document)
        ) {
          const fallbackError =
            typeof payload.error === "string"
              ? payload.error
              : "Document could not be uploaded.";

          setErrors((currentErrors) => ({
            ...currentErrors,
            [requirement.requirementKey]:
              files.length > 1
                ? `${file.name}: ${fallbackError}`
                : fallbackError,
          }));
          return;
        }

        onDocumentSaved(payload.document);
      }
    } catch {
      setErrors((currentErrors) => ({
        ...currentErrors,
        [requirement.requirementKey]: "Document could not be uploaded.",
      }));
    } finally {
      setPendingRequirementKey(null);
    }
  }

  return (
    <>
      <div className="p-5 sm:p-6">
        <div className="mb-6">
          <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
            Upload documents
          </h2>
          <p className="text-[13px] text-[#536170]">
            Upload the supporting documents requested for this package.
          </p>
        </div>

        {shouldShowRequestedDocuments ? (
          <div className="space-y-4">
            {requestedDocuments.map((requirement) => {
              const summaries = getSummariesForRequirement({
                documentSummaries,
                requirementKey: requirement.requirementKey,
              });

              return (
                <div key={requirement.requirementKey}>
                  <DocumentCard
                    documentRequirement={requirement}
                    summaries={summaries}
                    error={errors[requirement.requirementKey] ?? null}
                    isPending={
                      pendingRequirementKey === requirement.requirementKey
                    }
                    onSelectFile={() =>
                      handleSelectFile(requirement.requirementKey)
                    }
                  />
                  <input
                    ref={(node) => {
                      inputRefs.current[requirement.requirementKey] = node;
                    }}
                    aria-label={`Upload ${requirement.label}`}
                    className="sr-only"
                    type="file"
                    multiple
                    accept={acceptedDocumentFileTypes}
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = "";

                      void handleFileChange({
                        requirement,
                        files,
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-[#E5EAF0] bg-[#FBFCFD] px-4 py-3">
            <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
              No supporting documents are requested for this package yet.
            </p>
          </div>
        )}

        <div className="mt-8 hidden border-t border-[#EEF2F6] pt-6 lg:block">
          {requiredDocumentsBlockerMessage ? (
            <div className="mb-4">
              <RequiredDocumentsBlocker
                id="public-form-documents-required-error"
                message={requiredDocumentsBlockerMessage}
              />
            </div>
          ) : null}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onContinueToReview}
              disabled={!hasRequiredDocuments}
              aria-describedby={
                requiredDocumentsBlockerMessage
                  ? "public-form-documents-required-error"
                  : undefined
              }
              className={`order-2 flex h-[44px] items-center gap-2 rounded-xl px-6 text-[14px] font-semibold transition-all ${
                hasRequiredDocuments
                  ? "bg-[#0F766E] text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
                  : "cursor-not-allowed bg-[#DCE3EA] text-[#7A8696] shadow-none"
              }`}
            >
              Save and continue
              <ArrowRight className="size-4" />
            </button>
            <button
              type="button"
              onClick={onBackToBank}
              className="order-1 flex items-center gap-2 text-[14px] font-medium text-[#536170] transition-colors hover:text-[#172033]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>
      </div>

      <PublicFormStickyActionBar
        formId={documentFormId}
        submitLabel="Save and continue"
        pendingLabel="Uploading..."
        showBack
        onBack={onBackToBank}
        onSubmitClick={onContinueToReview}
        isPending={Boolean(pendingRequirementKey)}
        disabled={!hasRequiredDocuments}
        helper={
          requiredDocumentsBlockerMessage ? (
            <RequiredDocumentsBlocker
              message={requiredDocumentsBlockerMessage}
            />
          ) : null
        }
      />
    </>
  );
}
