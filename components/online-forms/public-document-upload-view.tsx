import {
  AlertCircle,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Paperclip,
  RotateCcw,
  ShieldCheck,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

export type PublicDocumentUploadState =
  | "active"
  | "submitted"
  | "expired"
  | "invalid";

export type PublicDocumentRequestStatus =
  | "needed"
  | "uploaded"
  | "under_review"
  | "action_needed"
  | "accepted";

export type PublicDocumentUploadRequest = {
  viewKey: string;
  label: string;
  description?: string | null;
  required?: boolean;
  status: PublicDocumentRequestStatus;
  safeReceiptLabel?: string | null;
  acceptedFormatsLabel?: string | null;
  actionNeededCopy?: string | null;
};

export type PublicDocumentUploadViewProps = {
  state: PublicDocumentUploadState;
  businessName?: string | null;
  contactName?: string | null;
  requestTitle?: string | null;
  requestMessage?: string | null;
  requestedByLabel?: string | null;
  dueLabel?: string | null;
  submittedTitle?: string | null;
  submittedMessage?: string | null;
  expiredTitle?: string | null;
  expiredMessage?: string | null;
  invalidTitle?: string | null;
  invalidMessage?: string | null;
  supportCta?: ReactNode;
  documents?: PublicDocumentUploadRequest[];
  documentActions?: Partial<Record<string, ReactNode>>;
  documentFeedback?: Partial<Record<string, ReactNode>>;
  submitAction?: ReactNode;
  submitHint?: ReactNode;
};

const DOCUMENT_STATUS_META: Record<
  PublicDocumentRequestStatus,
  {
    label: string;
    icon: LucideIcon;
    className: string;
  }
> = {
  needed: {
    label: "Needs upload",
    icon: AlertCircle,
    className: "bg-[#FEF3F2] text-[#B42318] ring-[#FECDCA]",
  },
  uploaded: {
    label: "Uploaded",
    icon: CheckCircle2,
    className: "bg-[#EAF6F4] text-[#0B5E59] ring-[#BFE6DF]",
  },
  under_review: {
    label: "Under review",
    icon: Clock,
    className: "bg-[#EFF6FF] text-[#1D4ED8] ring-[#BFDBFE]",
  },
  action_needed: {
    label: "Action needed",
    icon: AlertCircle,
    className: "bg-[#FEF3F2] text-[#B42318] ring-[#FECDCA]",
  },
  accepted: {
    label: "Accepted",
    icon: CheckCircle2,
    className: "bg-[#EAF6F4] text-[#0B5E59] ring-[#BFE6DF]",
  },
};

function getFirstName(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] ?? "";
}

function getReadyCount(documents: PublicDocumentUploadRequest[]) {
  return documents.filter((document) =>
    ["uploaded", "under_review", "accepted"].includes(document.status),
  ).length;
}

function isActionableDocument(status: PublicDocumentRequestStatus) {
  return status === "needed" || status === "action_needed";
}

function isReceivedDocument(status: PublicDocumentRequestStatus) {
  return ["uploaded", "under_review", "accepted"].includes(status);
}

function StatusPill({ status }: { status: PublicDocumentRequestStatus }) {
  const meta = DOCUMENT_STATUS_META[status];
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset ${meta.className}`}
    >
      <Icon className="size-3.5" strokeWidth={2.2} />
      {meta.label}
    </span>
  );
}

function StatusScreen({
  icon: Icon,
  iconClassName,
  title,
  children,
}: {
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[520px] rounded-[16px] border border-[#E6EAEF] bg-white p-8 text-center shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
      <div
        className={`mx-auto flex size-14 items-center justify-center rounded-full ${iconClassName}`}
      >
        <Icon className="size-7" strokeWidth={2} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold text-[#16243C]">
        {title}
      </h1>
      <div className="mt-2.5 text-[14px] leading-relaxed text-[#536170]">
        {children}
      </div>
    </div>
  );
}

function DocumentRow({
  document,
  action,
  feedback,
}: {
  document: PublicDocumentUploadRequest;
  action?: ReactNode;
  feedback?: ReactNode;
}) {
  const hasReceipt =
    Boolean(document.safeReceiptLabel?.trim()) &&
    isReceivedDocument(document.status);
  const needsAction = isActionableDocument(document.status);

  return (
    <li className="border-t border-[#EEF2F6] px-4 py-4 first:border-t-0 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-[#F1F4F7] text-[#536170]">
            <FileText className="size-[18px]" strokeWidth={1.9} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="break-words text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere]">
                {document.label}
              </p>
              {document.required ? (
                <span className="rounded-[5px] bg-[#F1F4F7] px-1.5 py-px text-[10.5px] font-medium text-[#7A8696]">
                  Required
                </span>
              ) : null}
              <StatusPill status={document.status} />
            </div>

            {document.description ? (
              <p className="mt-1 max-w-[440px] break-words text-[12.5px] leading-relaxed text-[#7A8696] [overflow-wrap:anywhere]">
                {document.description}
              </p>
            ) : null}

            {hasReceipt ? (
              <div className="mt-2 inline-flex max-w-full items-center gap-2 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] py-1.5 pl-2.5 pr-3">
                <Paperclip
                  className="size-3.5 shrink-0 text-[#7A8696]"
                  strokeWidth={2}
                />
                <span className="min-w-0 truncate text-[12.5px] font-medium text-[#3B4A5C]">
                  {document.safeReceiptLabel}
                </span>
              </div>
            ) : null}

            {document.status === "action_needed" &&
            document.actionNeededCopy ? (
              <div className="mt-2 flex items-start gap-1.5 rounded-[8px] bg-[#FEF3F2] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#B42318]">
                <AlertCircle
                  className="mt-px size-3.5 shrink-0"
                  strokeWidth={2.1}
                />
                <span className="break-words [overflow-wrap:anywhere]">
                  {document.actionNeededCopy}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="shrink-0 sm:pl-3">
          {action ?? (needsAction ? (
            <span className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#0F766E] px-3 py-2 text-[13px] font-semibold text-white">
              {document.status === "action_needed" ? (
                <RotateCcw className="size-4" strokeWidth={2.1} />
              ) : (
                <Upload className="size-4" strokeWidth={2.1} />
              )}
              {document.status === "action_needed" ? "Re-upload" : "Upload file"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#D7DEE6] bg-white px-3 py-2 text-[13px] font-medium text-[#3B4A5C]">
              <CheckCircle2 className="size-3.5" strokeWidth={2} />
              Received
            </span>
          ))}
        </div>
      </div>
      {needsAction && document.acceptedFormatsLabel ? (
        <p className="mt-2 pl-12 text-[11.5px] text-[#94A3B8]">
          Accepts {document.acceptedFormatsLabel}
        </p>
      ) : null}
      {feedback ? <div className="mt-2 pl-12">{feedback}</div> : null}
    </li>
  );
}

function ActiveDocumentUploadView({
  businessName,
  contactName,
  requestTitle,
  requestMessage,
  requestedByLabel,
  dueLabel,
  documents,
  documentActions,
  documentFeedback,
  submitAction,
  submitHint,
}: Required<
  Pick<PublicDocumentUploadViewProps, "documents">
> &
  Pick<
    PublicDocumentUploadViewProps,
    | "businessName"
    | "contactName"
    | "requestTitle"
    | "requestMessage"
    | "requestedByLabel"
    | "dueLabel"
    | "documentActions"
    | "documentFeedback"
    | "submitAction"
    | "submitHint"
  >) {
  const safeBusinessName = businessName?.trim() || "Two of Swords";
  const firstName = getFirstName(contactName);
  const requiredDocuments = documents.filter((document) => document.required);
  const progressTargetDocuments =
    requiredDocuments.length > 0 ? requiredDocuments : documents;
  const readyCount = getReadyCount(progressTargetDocuments);
  const progressCount = progressTargetDocuments.length;
  const progressWidth =
    progressCount > 0
      ? `${Math.round((readyCount / progressCount) * 100)}%`
      : "0%";

  return (
    <div className="space-y-5">
      <section className="rounded-[16px] border border-[#E6EAEF] bg-white p-6 shadow-[0_1px_3px_rgba(16,24,40,0.05)] sm:p-7">
        <p className="text-[12.5px] font-medium uppercase tracking-[0.04em] text-[#0B5E59]">
          Document request
        </p>
        <h1 className="mt-2 text-[24px] font-semibold leading-tight text-[#16243C] sm:text-[27px]">
          {requestTitle ??
            `${firstName ? `Hi ${firstName}, ` : ""}${safeBusinessName} needs a few documents`}
        </h1>
        {requestMessage ? (
          <p className="mt-3 max-w-[560px] whitespace-pre-line break-words text-[14.5px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
            {requestMessage}
          </p>
        ) : null}

        {requestedByLabel || dueLabel ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#EEF2F6] pt-4 text-[12.5px] text-[#7A8696]">
            {requestedByLabel ? (
              <span>
                Requested by{" "}
                <span className="font-medium text-[#3B4A5C]">
                  {requestedByLabel}
                </span>
              </span>
            ) : null}
            {dueLabel ? (
              <span className="flex items-center gap-1.5">
                <CalendarClock className="size-3.5" strokeWidth={2} />
                {dueLabel}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex items-center justify-between gap-4 rounded-[12px] border border-[#E6EAEF] bg-white px-5 py-3.5">
        <p className="text-[13px] font-medium text-[#3B4A5C]">
          {readyCount} of {progressCount}{" "}
          {requiredDocuments.length > 0 ? "required " : ""}uploaded
        </p>
        <div className="flex flex-1 items-center gap-2.5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EEF2F6]">
            <div
              className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
              style={{ width: progressWidth }}
            />
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[14px] border border-[#E6EAEF] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04)]">
        <div className="flex items-center gap-2.5 border-b border-[#EEF2F6] px-4 py-3.5 sm:px-5">
          <FileText
            className="size-[18px] shrink-0 text-[#536170]"
            strokeWidth={1.9}
          />
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-[#172033]">
              Requested documents
            </p>
            <p className="break-words text-[12px] text-[#7A8696] [overflow-wrap:anywhere]">
              Upload each item below. Your progress is saved as you go.
            </p>
          </div>
        </div>
        {documents.length > 0 ? (
          <ul>
            {documents.map((document) => (
              <DocumentRow
                key={document.viewKey}
                document={document}
                action={documentActions?.[document.viewKey]}
                feedback={documentFeedback?.[document.viewKey]}
              />
            ))}
          </ul>
        ) : (
          <div className="px-5 py-4 text-[13px] text-[#7A8696]">
            No requested documents are available for this link.
          </div>
        )}
      </section>

      <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-1.5 text-[12.5px] text-[#7A8696]">
          <ShieldCheck className="size-3.5 shrink-0" strokeWidth={2} />
          <span className="break-words [overflow-wrap:anywhere]">
            Files are encrypted and shared only with {safeBusinessName}.
          </span>
        </p>
        {submitAction ?? (
          <span className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#0F766E] px-5 py-2.5 text-[14px] font-semibold text-white">
            <Check className="size-4" strokeWidth={2.4} />
            Submit documents
          </span>
        )}
      </div>
      {submitHint ? <div>{submitHint}</div> : null}
    </div>
  );
}

function SubmittedDocumentUploadView({
  submittedTitle,
  submittedMessage,
  documents,
}: Pick<
  PublicDocumentUploadViewProps,
  "submittedTitle" | "submittedMessage" | "documents"
>) {
  const receivedDocuments =
    documents?.filter((document) => isReceivedDocument(document.status)) ?? [];
  const message =
    submittedMessage ??
    "Thanks — your documents have been received. The Two of Swords team will review them and follow up if anything else is needed.";

  return (
    <div className="space-y-5">
      <div className="rounded-[16px] border border-[#BFE6DF] bg-white p-7 text-center shadow-[0_1px_3px_rgba(16,24,40,0.05)] sm:p-8">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0B5E59]">
          <CheckCircle2 className="size-7" strokeWidth={2} />
        </div>
        <h1 className="mt-5 text-[23px] font-semibold text-[#16243C]">
          {submittedTitle ?? "Documents submitted"}
        </h1>
        <p className="mx-auto mt-2.5 max-w-[460px] break-words text-[14px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
          {message}
        </p>
      </div>

      {receivedDocuments.length > 0 ? (
        <div className="overflow-hidden rounded-[14px] border border-[#E6EAEF] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04)]">
          <div className="border-b border-[#EEF2F6] px-5 py-3.5">
            <p className="text-[13px] font-semibold text-[#172033]">
              Documents received
            </p>
          </div>
          <ul>
            {receivedDocuments.map((document) => (
              <li
                key={document.viewKey}
                className="flex items-center justify-between gap-3 border-t border-[#F1F4F7] px-5 py-3 first:border-t-0"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CheckCircle2
                    className="size-4 shrink-0 text-[#0B5E59]"
                    strokeWidth={2.2}
                  />
                  <span className="truncate text-[13.5px] font-medium text-[#3B4A5C]">
                    {document.label}
                  </span>
                  {document.safeReceiptLabel ? (
                    <span className="hidden truncate text-[12px] text-[#94A3B8] sm:inline">
                      {document.safeReceiptLabel}
                    </span>
                  ) : null}
                </div>
                <StatusPill status={document.status} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

    </div>
  );
}

export function PublicDocumentUploadView({
  state,
  businessName,
  contactName,
  requestTitle,
  requestMessage,
  requestedByLabel,
  dueLabel,
  submittedTitle,
  submittedMessage,
  expiredTitle,
  expiredMessage,
  invalidTitle,
  invalidMessage,
  documents = [],
  documentActions,
  documentFeedback,
  submitAction,
  submitHint,
}: PublicDocumentUploadViewProps) {
  if (state === "expired") {
    return (
      <StatusScreen
        icon={CalendarClock}
        iconClassName="bg-[#FEF3F2] text-[#B42318]"
        title={expiredTitle ?? "This upload link has expired"}
      >
        <p>
          {expiredMessage ??
            "This secure document upload link is no longer active. For your security, document links expire after a set period."}
        </p>
      </StatusScreen>
    );
  }

  if (state === "invalid") {
    return (
      <StatusScreen
        icon={Ban}
        iconClassName="bg-[#F1F4F7] text-[#536170]"
        title={invalidTitle ?? "This link is not valid"}
      >
        <p>
          {invalidMessage ??
            "We could not find a document request for this link. It may have been mistyped, expired, or canceled."}
        </p>
      </StatusScreen>
    );
  }

  if (state === "submitted") {
    return (
      <SubmittedDocumentUploadView
        submittedTitle={submittedTitle}
        submittedMessage={submittedMessage}
        documents={documents}
      />
    );
  }

  return (
    <ActiveDocumentUploadView
      businessName={businessName}
      contactName={contactName}
      requestTitle={requestTitle}
      requestMessage={requestMessage}
      requestedByLabel={requestedByLabel}
      dueLabel={dueLabel}
      documents={documents}
      documentActions={documentActions}
      documentFeedback={documentFeedback}
      submitAction={submitAction}
      submitHint={submitHint}
    />
  );
}
