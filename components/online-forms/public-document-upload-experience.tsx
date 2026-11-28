"use client";

import {
  AlertCircle,
  Check,
  Loader2,
  RotateCcw,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";

import {
  PublicDocumentUploadView,
  type PublicDocumentUploadRequest,
  type PublicDocumentUploadViewProps,
} from "@/components/online-forms/public-document-upload-view";

type PublicDocumentUploadExperienceProps = Omit<
  PublicDocumentUploadViewProps,
  "documentActions" | "documentFeedback" | "state" | "submitAction" | "submitHint"
> & {
  documents: PublicDocumentUploadRequest[];
};

type MutationResponse = {
  error?: unknown;
};

const acceptedDocumentFileTypes =
  ".pdf,.png,.jpg,.jpeg,.heic,.heif,application/pdf,image/png,image/jpeg,image/heic,image/heif";

function isReceivedDocument(status: PublicDocumentUploadRequest["status"]) {
  return ["uploaded", "under_review", "accepted"].includes(status);
}

function getMutationError(payload: MutationResponse, fallback: string) {
  return typeof payload.error === "string" ? payload.error : fallback;
}

function getRouteEndpoint(endpoint: "documents" | "submit") {
  const routePath = window.location.pathname.replace(/\/$/, "");

  return `${routePath}/${endpoint}`;
}

export function PublicDocumentUploadExperience({
  documents,
  ...viewProps
}: PublicDocumentUploadExperienceProps) {
  const router = useRouter();
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [pendingDocumentKey, setPendingDocumentKey] = useState<string | null>(
    null,
  );
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const hasPendingMutation =
    Boolean(pendingDocumentKey) || isSubmitting || isRefreshing;
  const requiredDocuments = documents.filter((document) => document.required);
  const requiredDocumentsReady = requiredDocuments.every((document) =>
    isReceivedDocument(document.status),
  );
  const canSubmit = documents.length > 0 && requiredDocumentsReady;
  const missingRequiredCount = requiredDocuments.filter(
    (document) => !isReceivedDocument(document.status),
  ).length;

  function refreshServerState() {
    startRefresh(() => {
      router.refresh();
    });
  }

  function handleSelectFile(documentKey: string) {
    inputRefs.current[documentKey]?.click();
  }

  async function handleUpload({
    document,
    files,
  }: {
    document: PublicDocumentUploadRequest;
    files: File[];
  }) {
    if (files.length === 0) {
      return;
    }

    setPendingDocumentKey(document.viewKey);
    setSubmitError(null);
    setErrors((currentErrors) => ({
      ...currentErrors,
      [document.viewKey]: null,
    }));

    try {
      for (const file of files) {
        const formData = new FormData();

        formData.append("documentKey", document.viewKey);
        formData.append("file", file);
        formData.append("uploadId", crypto.randomUUID());

        const response = await fetch(getRouteEndpoint("documents"), {
          method: "POST",
          body: formData,
        });
        const payload = (await response
          .json()
          .catch(() => ({}))) as MutationResponse;

        if (!response.ok) {
          const fallbackError =
            files.length > 1
              ? `${file.name}: Document could not be uploaded.`
              : "Document could not be uploaded.";

          setErrors((currentErrors) => ({
            ...currentErrors,
            [document.viewKey]: getMutationError(payload, fallbackError),
          }));
          return;
        }
      }

      refreshServerState();
    } catch {
      setErrors((currentErrors) => ({
        ...currentErrors,
        [document.viewKey]: "Document could not be uploaded.",
      }));
    } finally {
      setPendingDocumentKey(null);
    }
  }

  async function handleSubmit() {
    if (!canSubmit || hasPendingMutation) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const response = await fetch(getRouteEndpoint("submit"), {
        method: "POST",
      });
      const payload = (await response
        .json()
        .catch(() => ({}))) as MutationResponse;

      if (!response.ok) {
        setSubmitError(
          getMutationError(payload, "Documents could not be submitted."),
        );
        return;
      }

      refreshServerState();
    } catch {
      setSubmitError("Documents could not be submitted.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const documentActions: Partial<Record<string, ReactNode>> = {};

  documents.forEach((document) => {
    const isPending = pendingDocumentKey === document.viewKey;
    const hasFile = isReceivedDocument(document.status);
    const actionLabel = hasFile ? "Upload another" : "Upload file";

    documentActions[document.viewKey] = (
      <div key={document.viewKey} className="flex flex-col items-start gap-2">
        <input
          ref={(node) => {
            inputRefs.current[document.viewKey] = node;
          }}
          aria-label={`Upload ${document.label}`}
          className="sr-only"
          type="file"
          multiple
          accept={acceptedDocumentFileTypes}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);

            event.currentTarget.value = "";
            void handleUpload({ document, files });
          }}
        />
        <button
          type="button"
          disabled={hasPendingMutation}
          onClick={() => handleSelectFile(document.viewKey)}
          className={`inline-flex items-center gap-1.5 rounded-[9px] px-3 py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#9FB4B1] disabled:text-white ${
            hasFile
              ? "border border-[#D7DEE6] bg-white text-[#3B4A5C] hover:bg-[#F7F9FB] disabled:border-[#D7DEE6] disabled:bg-white disabled:text-[#94A3B8]"
              : "bg-[#0F766E] text-white hover:bg-[#0B5E59]"
          }`}
        >
          {isPending ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={2.1} />
          ) : hasFile ? (
            <RotateCcw className="size-4" strokeWidth={2.1} />
          ) : (
            <Upload className="size-4" strokeWidth={2.1} />
          )}
          {isPending ? "Uploading..." : actionLabel}
        </button>
      </div>
    );
  });

  const documentFeedback: Partial<Record<string, ReactNode>> = {};

  documents.forEach((document) => {
    const error = errors[document.viewKey];

    if (!error) {
      return;
    }

    documentFeedback[document.viewKey] = (
      <p
        key={document.viewKey}
        className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[#B42318]"
      >
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        <span className="break-words [overflow-wrap:anywhere]">{error}</span>
      </p>
    );
  });
  const submitHint = submitError ? (
    <p className="-mt-2 text-right text-[12px] text-[#B42318]">
      {submitError}
    </p>
  ) : !canSubmit ? (
    <p className="-mt-2 text-right text-[12px] text-[#94A3B8]">
      {documents.length === 0
        ? "No requested documents are available for this link."
        : missingRequiredCount > 0
          ? "Upload all required documents to submit."
          : null}
    </p>
  ) : null;

  return (
    <PublicDocumentUploadView
      {...viewProps}
      state="active"
      documents={documents}
      documentActions={documentActions}
      documentFeedback={documentFeedback}
      submitAction={
        <button
          type="button"
          disabled={!canSubmit || hasPendingMutation}
          onClick={() => void handleSubmit()}
          className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#0F766E] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#0B5E59] disabled:cursor-not-allowed disabled:bg-[#9FB4B1]"
        >
          {isSubmitting ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={2.4} />
          ) : (
            <Check className="size-4" strokeWidth={2.4} />
          )}
          {isSubmitting ? "Submitting..." : "Submit documents"}
        </button>
      }
      submitHint={submitHint}
    />
  );
}
