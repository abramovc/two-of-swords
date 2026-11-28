"use client";

import { getFiservV3ProcessingReviewSummary } from "@/modules/applications/fiserv-v3-processing-review";
import type { FiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Download,
  FileText,
  Landmark,
  Loader2,
  Users,
  X,
} from "lucide-react";

import { FiservAdvancedPricingToggle } from "@/components/online-forms/fiserv-advanced-pricing-toggle";
import { PublicFormHelpCopy } from "@/components/online-forms/public-form-help-copy";
import type { FiservMerchantReviewBusinessRow } from "@/modules/applications/fiserv-merchant-review-business";
import type { FiservSignedReviewDisplayRow } from "@/modules/online-forms/fiserv-signed-review";
import { FISERV_SIGNED_JOURNEY_STEPS } from "@/modules/online-forms/fiserv-signed-journey-steps";
import type {
  FiservSignedExecutionCompletionModel,
  FiservSignedExecutionFieldErrors,
  FiservSignedExecutionReadModel,
} from "@/modules/online-forms/fiserv-signed-execution";
import type { FiservSignedReviewResourceDisplay } from "@/modules/online-forms/fiserv-signed-review-resources";
import type { FiservCompletedCopyDownloadResult } from "@/modules/online-forms/fiserv-signed-review-actions";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";
import type { FiservPublicPricingDisclosure } from "@/modules/pricing/fiserv-v2-pricing-contract";

type SignedReviewReadModel = {
  application: {
    fieldContractVersion?: FiservApplicationFieldContractVersion;
    businessRows: FiservMerchantReviewBusinessRow[];
    ownerRows: FiservSignedReviewDisplayRow[];
    processingRows: FiservSignedReviewDisplayRow[];
    bankRows: FiservSignedReviewDisplayRow[];
    requiredDocuments: Array<{
      requirementKey: string;
      label: string;
      received: boolean;
      filename: string | null;
    }>;
    reviewAcknowledged: boolean;
  };
  pricing: FiservPublicPricingDisclosure;
  resources: FiservSignedReviewResourceDisplay[];
  presentationFingerprint: string;
};

type ContinueAction = (input: {
  routeToken: string;
  presentedFingerprint: string;
}) => Promise<{ ok: true } | { ok: false; code: string; message: string }>;

type SubmitSigningAction = (input: {
  routeToken: string;
  presentedSnapshot: { id: string; revision: number };
  typedLegalName: string;
  confirmedInitials: string;
  acknowledgmentAccepted: boolean;
}) => Promise<
  | { ok: true; replayed: boolean }
  | {
      ok: false;
      code: string;
      message: string;
      fieldErrors?: FiservSignedExecutionFieldErrors;
    }
>;

type JourneyStep = "review" | "pricing" | "signing";

type ProgressStep = {
  id: string;
  label: string;
  status: "complete" | "current" | "incomplete";
};

type HistoryView = {
  step: JourneyStep;
  viewerResourceId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveFiservSignedReviewHistoryView(
  state: unknown,
  fallbackStep: JourneyStep = "review",
): HistoryView {
  if (!isRecord(state)) {
    return { step: fallbackStep, viewerResourceId: null };
  }

  if (state.fiservSignedReviewStep === "signing") {
    return { step: "signing", viewerResourceId: null };
  }

  if (state.fiservSignedReviewStep !== "pricing") {
    return { step: fallbackStep, viewerResourceId: null };
  }

  return {
    step: "pricing",
    viewerResourceId:
      typeof state.fiservSignedReviewResource === "string" &&
      state.fiservSignedReviewResource.length > 0
        ? state.fiservSignedReviewResource
        : null,
  };
}

export function getFiservSignedReviewPricingHistoryState(state: unknown) {
  return {
    ...(isRecord(state) ? state : {}),
    fiservSignedReviewStep: "pricing",
    fiservSignedReviewResource: null,
  };
}

export function getFiservSignedReviewViewerHistoryState({
  state,
  resourceId,
}: {
  state: unknown;
  resourceId: string;
}) {
  return {
    ...(isRecord(state) ? state : {}),
    fiservSignedReviewStep: "pricing",
    fiservSignedReviewResource: resourceId,
  };
}

export function buildFiservSignedReviewProgressSteps(
  active: JourneyStep,
): ProgressStep[] {
  const currentIndex = FISERV_SIGNED_JOURNEY_STEPS.findIndex(
    (step) => step.id === active,
  );

  return FISERV_SIGNED_JOURNEY_STEPS.map((step, index) => ({
    ...step,
    status:
      index < currentIndex
        ? "complete"
        : index === currentIndex
          ? "current"
          : "incomplete",
  }));
}

function ProgressRailDesktop({ steps }: { steps: ProgressStep[] }) {
  return (
    <nav
      aria-label="Application progress"
      className="rounded-xl border border-[#E5EAF0] bg-white px-5 py-5"
      data-testid="signed-review-progress-rail"
    >
      <ol className="relative">
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          const isComplete = step.status === "complete";
          const isCurrent = step.status === "current";

          return (
            <li key={step.id} className="relative flex gap-3 pb-5 last:pb-0">
              {!isLast ? (
                <span
                  aria-hidden="true"
                  className={`absolute left-3 top-6 h-[calc(100%-1.5rem)] w-px -translate-x-1/2 ${
                    isComplete ? "bg-[#0F766E]/35" : "bg-[#E5EAF0]"
                  }`}
                />
              ) : null}
              <span className="relative z-[1] flex h-6 w-6 shrink-0 items-center justify-center">
                {isCurrent ? (
                  <span className="flex size-6 items-center justify-center rounded-full bg-[#0F766E] text-white ring-4 ring-[#0F766E]/[0.12]">
                    <span className="text-[11px] font-semibold">
                      {index + 1}
                    </span>
                  </span>
                ) : isComplete ? (
                  <span className="flex size-5 items-center justify-center rounded-full bg-[#0F766E] text-white">
                    <Check className="size-3" strokeWidth={2.75} />
                  </span>
                ) : (
                  <span className="flex size-5 items-center justify-center rounded-full border border-[#D5DCE4] bg-white text-[#9AA6B4]">
                    <span className="text-[10.5px] font-semibold">
                      {index + 1}
                    </span>
                  </span>
                )}
              </span>
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={`min-w-0 flex-1 break-words pt-0.5 [overflow-wrap:anywhere] ${
                  isCurrent
                    ? "text-[13.5px] font-semibold text-[#0F766E]"
                    : isComplete
                      ? "text-[13px] font-medium text-[#172033]"
                      : "text-[13px] font-medium text-[#9AA6B4]"
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ProgressCardMobile({ steps }: { steps: ProgressStep[] }) {
  const currentIndex = steps.findIndex((step) => step.status === "current");
  const current = steps[currentIndex];
  const number = currentIndex + 1;

  return (
    <div
      className="overflow-hidden rounded-xl border border-[#E5EAF0] bg-white lg:hidden"
      data-testid="signed-review-mobile-progress"
    >
      <div className="flex min-w-0 items-center gap-3 p-4">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0F766E]">
          <span className="text-[12px] font-bold">{number}</span>
        </div>
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
            Step {number} of {steps.length}
          </p>
          <p className="min-w-0 break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]">
            {current?.label}
          </p>
        </div>
      </div>
    </div>
  );
}

function NeedHelpCard({
  publicContact,
}: {
  publicContact?: PublicFormContact | null;
}) {
  return (
    <aside className="rounded-xl border border-[#E5EAF0] bg-white p-5">
      <p className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
        Need help?
      </p>
      <p className="mt-2 break-words text-[13px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
        <PublicFormHelpCopy
          publicContact={publicContact}
          emailClassName="font-semibold text-[#172033]"
        />
      </p>
    </aside>
  );
}

function JourneyFooter() {
  return (
    <footer className="hidden px-6 pb-16 pt-2 text-center text-[12px] text-[#94A3B8] lg:block">
      <p>© 2026 Two of Swords</p>
    </footer>
  );
}

function JourneyFrame({
  step,
  publicContact,
  children,
  mobileAction,
}: {
  step: JourneyStep;
  publicContact?: PublicFormContact | null;
  children: ReactNode;
  mobileAction?: ReactNode;
}) {
  const steps = buildFiservSignedReviewProgressSteps(step);

  return (
    <div
      className="flex min-h-[calc(100dvh-56px)] flex-col bg-[#F4F6F8] font-sans"
      data-testid="signed-review-journey-shell"
    >
      <div className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-6 pb-28 sm:px-6 sm:py-10 lg:pb-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
          <div className="lg:hidden">
            <ProgressCardMobile steps={steps} />
          </div>
          <aside className="hidden w-[248px] shrink-0 flex-col gap-4 lg:flex">
            <ProgressRailDesktop steps={steps} />
            <NeedHelpCard publicContact={publicContact} />
          </aside>
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
      {mobileAction ? (
        <div
          className="sticky bottom-0 z-10 border-t border-[#E5EAF0] bg-white px-4 py-3 lg:hidden"
          data-testid="signed-review-mobile-actions"
        >
          <div className="mx-auto w-full max-w-[1120px]">{mobileAction}</div>
        </div>
      ) : null}
      <JourneyFooter />
    </div>
  );
}

function ScreenCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      className="min-w-0 max-w-full rounded-2xl border border-[#E6EAEF] bg-white p-5 sm:p-6"
      data-testid="signed-review-screen-card"
    >
      <div className="mb-6 min-w-0">
        <h1 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
          {title}
        </h1>
        <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
          {description}
        </p>
      </div>
      {children}
    </section>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
      {children}
    </h2>
  );
}

export function SummaryRows({
  rows,
  testId,
}: {
  rows: FiservSignedReviewDisplayRow[];
  testId?: string;
}) {
  return (
    <dl
      className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]"
      data-testid={testId}
    >
      {rows.map((row) => (
        <div
          key={`${row.label}-${row.value}`}
          className="flex min-w-0 flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
        >
          <dt className="text-[13px] text-[#536170] sm:shrink-0">
            {row.label}
          </dt>
          <dd className="min-w-0 max-w-full whitespace-normal break-words text-left text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere] sm:text-right">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DocumentRows({
  documents,
}: {
  documents: SignedReviewReadModel["application"]["requiredDocuments"];
}) {
  return (
    <ul className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]">
      {documents.map((document) => (
        <li key={document.requirementKey} className="min-w-0 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 max-w-full">
              <span className="block min-w-0 break-words text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                {document.label}
              </span>
              {document.filename ? (
                <p className="mt-1 max-w-full break-words text-[12px] text-[#536170] [overflow-wrap:anywhere]">
                  {document.filename}
                </p>
              ) : null}
            </div>
            <span className="inline-flex shrink-0 self-start rounded-full bg-[#EAF6F4] px-2.5 py-1 text-[11px] font-medium text-[#0B5E59] sm:self-auto">
              Uploaded
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function valueForLabel(rows: FiservSignedReviewDisplayRow[], label: string) {
  return rows.find((row) => row.label === label)?.value ?? "";
}

function joinedSummary(values: string[]) {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .join(" · ");
}

function ReviewSection({
  icon,
  title,
  summary,
  rows,
  documents,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  rows?: FiservSignedReviewDisplayRow[];
  documents?: SignedReviewReadModel["application"]["requiredDocuments"];
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="min-w-0 max-w-full rounded-xl border border-[#E5EAF0] bg-white">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left"
      >
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9] text-[#7A8696]">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[#172033]">
            {title}
          </span>
          <span className="mt-0.5 block max-w-full break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
            {summary}
          </span>
        </span>
        <ChevronDown
          className={`mt-1 size-4 shrink-0 text-[#7A8696] transition-transform ${open ? "rotate-180" : ""}`}
          strokeWidth={1.5}
        />
      </button>
      {open ? (
        <div className="border-t border-[#EEF2F6] p-3">
          {documents ? (
            <DocumentRows documents={documents} />
          ) : (
            <SummaryRows rows={rows ?? []} />
          )}
        </div>
      ) : null}
    </section>
  );
}

function BackButton({
  onClick,
  disabled = false,
  full = false,
}: {
  onClick?: () => void;
  disabled?: boolean;
  full?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center justify-center gap-2 rounded-xl border px-5 text-[14px] font-medium transition-colors ${
        full ? "h-[48px] shrink-0" : "h-[44px]"
      } ${
        disabled
          ? "cursor-not-allowed border-[#E5EAF0] bg-[#F5F7F9] text-[#9AA6B4]"
          : "border-[#DCE3EA] bg-white text-[#3B4A5C] hover:bg-[#F5F7F9]"
      }`}
    >
      <ArrowLeft className="size-4" strokeWidth={2} />
      Back
    </button>
  );
}

function ContinueButton({
  label,
  onClick,
  disabled = false,
  full = false,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  full?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold transition-all ${
        full ? "min-w-0 flex-1" : ""
      } ${
        disabled
          ? "cursor-not-allowed bg-[#DCE3EA] text-[#7A8696] shadow-none"
          : "bg-[#0F766E] text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
      }`}
    >
      <span className="min-w-0 truncate">{label}</span>
      <ArrowRight className="size-4 shrink-0" strokeWidth={2} />
    </button>
  );
}

function SavedIndicator() {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#536170]">
      <Check className="size-3.5 text-[#3F7D52]" strokeWidth={2.5} />
      Saved
    </span>
  );
}

function ReviewApplication({
  model,
  onContinue,
}: {
  model: SignedReviewReadModel;
  onContinue: () => void;
}) {
  const businessSummary = joinedSummary([
    model.application.businessRows.find(
      (row) => row.canonicalFieldId === "business_legal_name",
    )?.value ?? "",
    valueForLabel(model.application.businessRows, "DBA Name"),
    valueForLabel(model.application.businessRows, "Website"),
  ]);
  const ownerSummary = joinedSummary([
    [
      valueForLabel(model.application.ownerRows, "First Name"),
      valueForLabel(model.application.ownerRows, "Last Name"),
    ]
      .filter(Boolean)
      .join(" "),
    valueForLabel(model.application.ownerRows, "Title"),
    valueForLabel(model.application.ownerRows, "Email"),
  ]);
  const processingSummary = model.application.fieldContractVersion === 3
    ? getFiservV3ProcessingReviewSummary(model.application.processingRows)
    : joinedSummary([
        model.application.processingRows[0]?.value ?? "",
        valueForLabel(
          model.application.processingRows,
          "Gross Monthly Sales Volume",
        ),
        valueForLabel(model.application.processingRows, "Highest Ticket Amount"),
      ]);
  const bankSummary = joinedSummary([
    valueForLabel(model.application.bankRows, "Bank name"),
    valueForLabel(model.application.bankRows, "Account"),
  ]);
  const receivedDocumentCount = model.application.requiredDocuments.filter(
    (document) => document.received,
  ).length;

  return (
    <ScreenCard
      title="Review your application"
      description="Confirm your information before continuing. Changes are not available on this signing path."
    >
      <div className="min-w-0" data-testid="signed-review-display-only">
        <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <SectionHeading>Application details</SectionHeading>
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-[#3F7D52]">
              <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={2} />
              All required information is complete
            </span>
            {model.application.reviewAcknowledged ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-[#3F7D52]">
                <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={2} />
                Application accuracy acknowledged
              </span>
            ) : null}
          </div>
        </div>
        <div className="space-y-3" data-testid="signed-review-accordions">
          <ReviewSection
            icon={<Building2 className="size-4" strokeWidth={1.5} />}
            title="Business details"
            summary={businessSummary}
            rows={model.application.businessRows}
          />
          <ReviewSection
            icon={<Users className="size-4" strokeWidth={1.5} />}
            title="Owner information"
            summary={ownerSummary}
            rows={model.application.ownerRows}
          />
          <ReviewSection
            icon={<CreditCard className="size-4" strokeWidth={1.5} />}
            title="Processing profile"
            summary={processingSummary}
            rows={model.application.processingRows}
          />
          <ReviewSection
            icon={<Landmark className="size-4" strokeWidth={1.5} />}
            title="Bank account"
            summary={bankSummary}
            rows={model.application.bankRows}
          />
          <ReviewSection
            icon={<FileText className="size-4" strokeWidth={1.5} />}
            title="Documents received"
            summary={`${receivedDocumentCount}/${model.application.requiredDocuments.length} required received`}
            documents={model.application.requiredDocuments}
          />
        </div>
        <div
          className="mt-6 hidden border-t border-[#EEF2F6] pt-6 lg:block"
          data-testid="signed-review-desktop-actions"
        >
          <div className="flex items-center justify-between gap-4">
            <BackButton disabled />
            <div className="flex items-center gap-4">
              <SavedIndicator />
              <ContinueButton
                label="Continue to pricing"
                onClick={onContinue}
              />
            </div>
          </div>
        </div>
      </div>
    </ScreenCard>
  );
}

function ResourceViewer({
  token,
  resource,
  onClose,
}: {
  token: string;
  resource: FiservSignedReviewResourceDisplay;
  onClose: () => void;
}) {
  const resourcePath = `/forms/packet/${encodeURIComponent(token)}/review/resources/${encodeURIComponent(resource.resourceId)}`;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-stretch justify-center sm:items-center sm:p-6 lg:p-8"
      data-testid="signed-review-resource-viewer"
    >
      <button
        type="button"
        aria-label="Back to pricing"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#0B1B2A]/45 sm:backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signed-review-viewer-title"
        className="relative z-10 flex h-full w-full flex-col overflow-hidden bg-[#F4F6F8] shadow-[0_24px_64px_rgba(6,17,30,0.34)] sm:h-[88vh] sm:max-h-[1100px] sm:w-[88vw] sm:max-w-[1040px] sm:rounded-2xl"
      >
        <header className="sticky top-0 z-10 shrink-0 border-b border-[#E5EAF0] bg-white">
          <div className="flex items-center justify-between gap-3 px-3 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back to pricing"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-[#3B4A5C] transition-colors hover:bg-[#F1F4F7] sm:hidden"
              >
                <ArrowLeft className="size-5" strokeWidth={2} />
              </button>
              <span className="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9] text-[#7A8696] sm:flex">
                <FileText className="size-4" strokeWidth={1.5} />
              </span>
              <div className="min-w-0">
                <h2
                  id="signed-review-viewer-title"
                  className="min-w-0 break-words text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere]"
                >
                  {resource.displayName}
                </h2>
                <p className="text-[12px] text-[#7A8696]">
                  {resource.version} · {resource.pageCount} pages
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onClose}
                className="hidden h-9 items-center gap-1.5 rounded-lg border border-[#DCE3EA] bg-white px-3 text-[13px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9] sm:flex"
              >
                <ArrowLeft className="size-4" strokeWidth={2} />
                Back to pricing
              </button>
              <a
                href={`${resourcePath}/download`}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE3EA] bg-white px-3 text-[13px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
              >
                <Download className="size-4" strokeWidth={2} />
                <span className="hidden sm:inline">Download</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${resource.displayName}`}
                className="flex size-9 items-center justify-center rounded-lg text-[#7A8696] transition-colors hover:bg-[#F1F4F7] hover:text-[#3B4A5C]"
              >
                <X className="size-5" strokeWidth={2} />
              </button>
            </div>
          </div>
        </header>
        <iframe
          src={resourcePath}
          title={resource.displayName}
          className="min-h-0 flex-1 border-0 bg-[#EEF2F5]"
        />
      </div>
    </div>
  );
}

export function FiservSignedReviewPricingAndTerms({
  model,
  token,
  pending = false,
  actionError = null,
  onBack,
  onContinue,
  onOpenViewer,
}: {
  model: SignedReviewReadModel;
  token: string;
  pending?: boolean;
  actionError?: string | null;
  onBack: () => void;
  onContinue: () => void;
  onOpenViewer: (resourceId: string, trigger: HTMLButtonElement) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const continueLabel = pending
    ? "Preparing signing packet…"
    : "Continue to sign";

  return (
    <ScreenCard
      title="Review pricing and terms"
      description="Review your rates and the agreements that apply before you continue to sign."
    >
      <div className="min-w-0 space-y-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
            Pricing model
          </span>
          <span className="inline-flex items-center rounded-full bg-[#EAF6F4] px-2.5 py-1 text-[12px] font-medium text-[#0B5E59]">
            {model.pricing.modeLabel}
          </span>
        </div>
        <section
          className="min-w-0"
          data-testid="signed-review-pricing-summary"
        >
          <div className="mb-3">
            <SectionHeading>Your pricing</SectionHeading>
          </div>
          <div className="space-y-3">
            <SummaryRows rows={model.pricing.coreRows} />
            {model.pricing.advancedRows.length > 0 ? (
              <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[#E5EAF0]">
                <FiservAdvancedPricingToggle
                  expanded={advancedOpen}
                  fieldCount={model.pricing.advancedRows.length}
                  onToggle={() => setAdvancedOpen((open) => !open)}
                />
                {advancedOpen ? (
                  <div className="border-t border-[#EEF2F6] p-3">
                    <SummaryRows
                      rows={model.pricing.advancedRows}
                      testId="signed-review-advanced-pricing"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
        <section className="min-w-0">
          <SectionHeading>Documents and terms</SectionHeading>
          <p className="mb-3 mt-2 break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
            These agreements apply to your application. Opening a document keeps
            your place here.
          </p>
          <ul
            className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]"
            data-testid="signed-review-resource-rows"
          >
            {model.resources.map((resource) => {
              const resourcePath = `/forms/packet/${encodeURIComponent(token)}/review/resources/${encodeURIComponent(resource.resourceId)}`;

              return (
                <li
                  key={resource.resourceId}
                  className="flex min-w-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9] text-[#7A8696]">
                      <FileText className="size-4" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="block min-w-0 break-words text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                        {resource.displayName}
                      </h3>
                      <p className="text-[12px] text-[#7A8696]">
                        {resource.version} · {resource.pageCount} pages
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 pl-11 sm:pl-0">
                    <button
                      type="button"
                      onClick={(event) =>
                        onOpenViewer(resource.resourceId, event.currentTarget)
                      }
                      className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[#0F766E] transition-colors hover:bg-[#EAF6F4] hover:text-[#0B5E59]"
                    >
                      View
                    </button>
                    <a
                      href={`${resourcePath}/download`}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
                    >
                      <Download className="size-3.5" strokeWidth={2} />
                      Download
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
        {actionError ? (
          <p
            role="alert"
            className="rounded-xl border border-[#F0C9C9] bg-[#FFF5F5] px-4 py-3 text-[13px] text-[#8A2D2D]"
          >
            {actionError}
          </p>
        ) : null}
        <div
          className="hidden border-t border-[#EEF2F6] pt-6 lg:block"
          data-testid="signed-review-desktop-actions"
        >
          <div className="flex items-center justify-between gap-4">
            <BackButton onClick={onBack} />
            <ContinueButton
              label={continueLabel}
              onClick={onContinue}
              disabled={pending}
            />
          </div>
        </div>
      </div>
    </ScreenCard>
  );
}

const SIGNING_INPUT_CLASS =
  "h-[48px] w-full rounded-xl border border-[#DCE3EA] bg-white px-4 text-[14px] text-[#172033] outline-none transition-all placeholder:text-[#9AA6B4] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15";

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-[13px] font-medium text-[#3B4A5C]"
    >
      {children}
    </label>
  );
}

function SignSubmitButton({
  pending,
  canSubmit,
  retry,
  onClick,
  full = false,
}: {
  pending: boolean;
  canSubmit: boolean;
  retry?: boolean;
  onClick: () => void;
  full?: boolean;
}) {
  const disabled = pending || !canSubmit;
  const label = pending
    ? "Signing and submitting…"
    : retry
      ? "Retry"
      : "Sign and submit";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={pending}
      className={`flex h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold transition-all ${
        full ? "min-w-0 flex-1" : ""
      } ${
        disabled
          ? "cursor-not-allowed bg-[#DCE3EA] text-[#7A8696] shadow-none"
          : "bg-[#0F766E] text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
      }`}
    >
      {pending ? (
        <Loader2 className="size-4 shrink-0 animate-spin" strokeWidth={2} />
      ) : null}
      <span className="min-w-0 truncate">{label}</span>
      {!pending && !retry ? (
        full ? (
          <ArrowRight className="size-4 shrink-0" strokeWidth={2} />
        ) : (
          <Check className="size-4 shrink-0" strokeWidth={2.5} />
        )
      ) : null}
    </button>
  );
}

function SigningBody({
  model,
  name,
  initials,
  acknowledgmentAccepted,
  nameError,
  initialsError,
  actionError,
  pending,
  canSubmit,
  onNameChange,
  onInitialsChange,
  onAcknowledgmentChange,
  onNameBlur,
  onInitialsBlur,
  onSubmit,
  onBack,
}: {
  model: FiservSignedExecutionReadModel;
  name: string;
  initials: string;
  acknowledgmentAccepted: boolean;
  nameError: string | null;
  initialsError: string | null;
  actionError: string | null;
  pending: boolean;
  canSubmit: boolean;
  onNameChange: (value: string) => void;
  onInitialsChange: (value: string) => void;
  onAcknowledgmentChange: (value: boolean) => void;
  onNameBlur: () => void;
  onInitialsBlur: () => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const signerRows = [
    { label: "Name", value: model.signer.name },
    { label: "Email", value: model.signer.email },
    { label: "Role", value: model.signer.title },
  ];

  return (
    <ScreenCard
      title="Adopt and sign"
      description="Confirm your signing details, then submit your application."
    >
      <div className="min-w-0 space-y-6" data-testid="signed-execution-form">
        <section className="min-w-0">
          <div className="mb-3">
            <SectionHeading>Signing as</SectionHeading>
          </div>
          <SummaryRows rows={signerRows} testId="signed-execution-signer" />
        </section>

        <section className="min-w-0">
          <SectionHeading>You are signing</SectionHeading>
          <div className="mt-3 flex min-w-0 items-start gap-3 rounded-xl border border-[#E5EAF0] bg-[#F7F9FB] px-4 py-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] ring-1 ring-inset ring-[#E5EAF0]">
              <FileText className="size-4" strokeWidth={1.75} />
            </span>
            <p className="min-w-0 break-words text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere]">
              {model.signingContext}
            </p>
          </div>
        </section>

        <section className="min-w-0">
          <div className="mb-3">
            <SectionHeading>Adopt your signature</SectionHeading>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_140px]">
            <div className="min-w-0">
              <FieldLabel htmlFor="fiserv-sign-name">Full legal name</FieldLabel>
              <input
                id="fiserv-sign-name"
                type="text"
                value={name}
                disabled={pending}
                onChange={(event) => onNameChange(event.target.value)}
                onBlur={onNameBlur}
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? "fiserv-sign-name-error" : undefined}
                placeholder="Your full legal name"
                autoComplete="name"
                className={`${SIGNING_INPUT_CLASS} ${
                  nameError
                    ? "border-[#C0392B] focus:border-[#C0392B] focus:ring-[#C0392B]/15"
                    : ""
                } disabled:cursor-not-allowed disabled:bg-[#F5F7F9] disabled:text-[#7A8696]`}
              />
              {nameError ? (
                <p
                  id="fiserv-sign-name-error"
                  className="mt-1.5 flex items-center gap-1 text-[12px] text-[#C0392B]"
                >
                  <AlertCircle className="size-3.5 shrink-0" strokeWidth={2} />
                  {nameError}
                </p>
              ) : null}
            </div>
            <div className="min-w-0">
              <FieldLabel htmlFor="fiserv-sign-initials">Initials</FieldLabel>
              <input
                id="fiserv-sign-initials"
                type="text"
                value={initials}
                disabled={pending}
                onChange={(event) => onInitialsChange(event.target.value)}
                onBlur={onInitialsBlur}
                aria-invalid={Boolean(initialsError)}
                aria-describedby={
                  initialsError ? "fiserv-sign-initials-error" : undefined
                }
                placeholder="e.g. JL"
                autoComplete="off"
                maxLength={12}
                className={`${SIGNING_INPUT_CLASS} ${
                  initialsError
                    ? "border-[#C0392B] focus:border-[#C0392B] focus:ring-[#C0392B]/15"
                    : ""
                } disabled:cursor-not-allowed disabled:bg-[#F5F7F9] disabled:text-[#7A8696]`}
              />
              {initialsError ? (
                <p
                  id="fiserv-sign-initials-error"
                  className="mt-1.5 flex items-center gap-1 text-[12px] text-[#C0392B]"
                >
                  <AlertCircle className="size-3.5 shrink-0" strokeWidth={2} />
                  {initialsError}
                </p>
              ) : null}
            </div>
          </div>

          <label
            htmlFor="fiserv-sign-acknowledgment"
            className={`mt-4 flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-[#E5EAF0] p-4 transition-colors ${
              pending ? "cursor-not-allowed opacity-70" : "hover:bg-[#F7F9FB]"
            }`}
          >
            <input
              id="fiserv-sign-acknowledgment"
              type="checkbox"
              checked={acknowledgmentAccepted}
              disabled={pending}
              onChange={(event) =>
                onAcknowledgmentChange(event.target.checked)
              }
              className="mt-0.5 size-4 shrink-0 rounded border-[#C4CDD7] text-[#0F766E] accent-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 disabled:cursor-not-allowed"
            />
            <span className="min-w-0 break-words text-[13px] leading-relaxed text-[#3B4A5C] [overflow-wrap:anywhere]">
              {model.acknowledgment}
            </span>
          </label>
        </section>

        {actionError ? (
          <div
            role="alert"
            className="flex min-w-0 items-start gap-3 rounded-xl border border-[#F0D2CD] bg-[#FCF3F1] p-4"
          >
            <AlertCircle
              className="mt-0.5 size-4 shrink-0 text-[#C0392B]"
              strokeWidth={2}
            />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#8C2D22]">
                We couldn&apos;t submit your application
              </p>
              <p className="mt-1 break-words text-[13px] leading-relaxed text-[#9A5048] [overflow-wrap:anywhere]">
                {actionError}
              </p>
            </div>
          </div>
        ) : null}

        <div className="hidden border-t border-[#EEF2F6] pt-6 lg:block">
          <div className="flex items-center justify-between gap-4">
            <BackButton onClick={onBack} disabled={pending} />
            <SignSubmitButton
              pending={pending}
              canSubmit={canSubmit}
              retry={Boolean(actionError)}
              onClick={onSubmit}
            />
          </div>
        </div>
      </div>
    </ScreenCard>
  );
}

export function FiservSignedReviewCompletion({
  model,
  signedCopyStatus,
  downloadSignedCopyAction,
  publicContact,
}: {
  model: FiservSignedExecutionCompletionModel;
  signedCopyStatus: "preparing" | "ready" | "issue";
  downloadSignedCopyAction: () => Promise<FiservCompletedCopyDownloadResult>;
  publicContact?: PublicFormContact | null;
}) {
  const rows = [
    { label: "Business", value: model.businessName },
    ...(model.applicationReference
      ? [
          {
            label: "Application reference",
            value: model.applicationReference,
          },
        ]
      : []),
    { label: "Signed by", value: model.signedBy },
    { label: "Signed", value: model.signedAt },
  ];

  return (
    <main className="flex min-h-[calc(100dvh-56px)] flex-col bg-[#F4F6F8] font-sans">
      <div className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <div className="mx-auto flex min-w-0 max-w-[600px] flex-col gap-4">
          <section
            className="order-1 min-w-0 rounded-2xl border border-[#E6EAEF] bg-white p-6 text-center sm:p-8"
            data-testid="signed-execution-completion"
          >
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0F766E] ring-8 ring-[#0F766E]/[0.06]">
              <CheckCircle2 className="size-7" strokeWidth={2} />
            </span>
            <h1 className="mt-5 text-balance text-[22px] font-semibold tracking-[-0.01em] text-[#172033]">
              Application signed and submitted
            </h1>
            <p className="mx-auto mt-2 max-w-[44ch] text-pretty text-[14px] leading-relaxed text-[#536170]">
              Your Full Standard Application for {model.businessName} has been
              signed and submitted to Two of Swords.
            </p>
          </section>

          <section className="order-2 min-w-0 rounded-2xl border border-[#E6EAEF] bg-white p-5 sm:p-6 lg:order-3">
            <div className="mb-3">
              <SectionHeading>Your signed copy</SectionHeading>
            </div>
            <SignedCopyState
              status={signedCopyStatus}
              downloadSignedCopyAction={downloadSignedCopyAction}
              publicContact={publicContact}
            />
          </section>

          <section className="order-3 min-w-0 rounded-2xl border border-[#E6EAEF] bg-white p-5 sm:p-6 lg:order-2">
            <div className="mb-3">
              <SectionHeading>Application details</SectionHeading>
            </div>
            <SummaryRows rows={rows} />
          </section>

          <section className="order-4 min-w-0 rounded-2xl border border-[#E6EAEF] bg-white p-5 sm:p-6">
            <div className="mb-2">
              <SectionHeading>Next steps</SectionHeading>
            </div>
            <p className="text-[14px] leading-relaxed text-[#536170]">
              Two of Swords will review your application and contact you with next
              steps.
            </p>
          </section>
        </div>
      </div>
      <JourneyFooter />
    </main>
  );
}

function SignedCopyState({
  status,
  downloadSignedCopyAction,
  publicContact,
}: {
  status: "preparing" | "ready" | "issue";
  downloadSignedCopyAction: () => Promise<FiservCompletedCopyDownloadResult>;
  publicContact?: PublicFormContact | null;
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function downloadSignedCopy() {
    setDownloading(true);
    setDownloadError(null);
    try {
      const result = await downloadSignedCopyAction();
      if (!result.ok) {
        setDownloadError(result.message);
        return;
      }
      // Fetch the protected attachment without navigating the App Router. Every
      // click still issues its credential and uses the existing verified GET.
      const response = await fetch(result.downloadPath, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (
        !response.ok ||
        response.headers.get("Content-Type") !== "application/pdf"
      ) {
        throw new Error("Signed copy unavailable");
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Full-Standard-Application.pdf";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // Keep the URL alive until the browser has consumed the download click.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setDownloadError(
        "We could not download your signed copy. Try again, or reload this page. If the problem continues, contact Two of Swords.",
      );
    } finally {
      setDownloading(false);
    }
  }

  if (status === "preparing") {
    return (
      <div className="flex min-w-0 items-start gap-3 rounded-xl border border-[#E5EAF0] bg-[#F7F9FB] p-4">
        <Loader2
          className="mt-0.5 size-5 shrink-0 animate-spin text-[#7A8696]"
          strokeWidth={2}
        />
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[#172033]">
            Preparing your signed copy
          </p>
          <p className="mt-1 break-words text-[13px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
            Your application is submitted. Your signed copy will be available
            shortly.
          </p>
        </div>
      </div>
    );
  }

  if (status === "ready") {
    return (
      <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-[#CDE9E3] bg-[#EFF9F6] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] ring-1 ring-inset ring-[#CDE9E3]">
            <FileText className="size-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <p className="min-w-0 break-words text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere]">
              Full Standard Application
            </p>
          </div>
        </div>
        <form action={downloadSignedCopy} className="min-w-0 sm:max-w-[280px]">
          <button
            type="submit"
            disabled={downloading}
            aria-busy={downloading}
            className="flex h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-5 text-[14px] font-semibold text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] transition-colors hover:bg-[#0B5E59] sm:w-auto"
          >
            <Download className="size-4 shrink-0" strokeWidth={2} />
            <span className="truncate">
              {downloading ? "Downloading…" : "Download signed copy"}
            </span>
          </button>
          {downloadError ? (
            <p role="alert" className="mt-3 text-[13px] leading-relaxed text-[#9F3030]">
              {downloadError}
            </p>
          ) : null}
        </form>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-[#F0E4C9] bg-[#FBF7EC] p-4">
      <Clock
        className="mt-0.5 size-5 shrink-0 text-[#9A6B12]"
        strokeWidth={2}
      />
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-[#7A5310]">
          Your signed copy is taking longer than expected
        </p>
        <p className="mt-1 break-words text-[13px] leading-relaxed text-[#8A6A2E] [overflow-wrap:anywhere]">
          Your application is still signed and submitted. Check back shortly to
          access your copy.
        </p>
        <p className="mt-2 break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
          <PublicFormHelpCopy
            publicContact={publicContact}
            emailClassName="font-semibold text-[#0F766E] underline underline-offset-2"
          />
        </p>
      </div>
    </div>
  );
}

export function FiservSignedReviewJourney({
  token,
  model,
  continueAction,
  signing,
  submitSigningAction,
  publicContact,
}: {
  token: string;
  model: SignedReviewReadModel;
  continueAction: ContinueAction;
  signing?: FiservSignedExecutionReadModel;
  submitSigningAction?: SubmitSigningAction;
  publicContact?: PublicFormContact | null;
}) {
  const initialStep: JourneyStep = signing ? "signing" : "review";
  const [step, setStep] = useState<JourneyStep>(initialStep);
  const [viewerResourceId, setViewerResourceId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [signName, setSignName] = useState(signing?.signer.name ?? "");
  const [signInitials, setSignInitials] = useState(
    signing?.suggestedInitials ?? "",
  );
  const [signAcknowledgment, setSignAcknowledgment] = useState(false);
  const [signNameTouched, setSignNameTouched] = useState(false);
  const [signInitialsTouched, setSignInitialsTouched] = useState(false);
  const [serverFieldErrors, setServerFieldErrors] =
    useState<FiservSignedExecutionFieldErrors>({});
  const [pending, startTransition] = useTransition();
  const lastViewerTrigger = useRef<HTMLButtonElement | null>(null);
  const previousViewerResourceId = useRef<string | null>(null);
  const viewerClosePending = useRef(false);
  const viewerResource =
    model.resources.find(
      (resource) => resource.resourceId === viewerResourceId,
    ) ?? null;

  const applyHistoryState = useCallback(
    (state: unknown) => {
      const view = resolveFiservSignedReviewHistoryView(state, initialStep);
      viewerClosePending.current = false;
      setStep(view.step);
      setViewerResourceId(view.viewerResourceId);
    },
    [initialStep],
  );

  const closeViewer = useCallback(() => {
    if (viewerClosePending.current) return;

    const currentView = resolveFiservSignedReviewHistoryView(
      window.history.state,
    );

    if (currentView.viewerResourceId) {
      viewerClosePending.current = true;
      window.history.back();
      return;
    }

    setViewerResourceId(null);
  }, []);

  useEffect(() => {
    applyHistoryState(window.history.state);

    const handlePopState = (event: PopStateEvent) => {
      applyHistoryState(event.state);
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [applyHistoryState]);

  useEffect(() => {
    const previousResourceId = previousViewerResourceId.current;
    previousViewerResourceId.current = viewerResourceId;

    if (
      previousResourceId &&
      !viewerResourceId &&
      lastViewerTrigger.current?.isConnected
    ) {
      lastViewerTrigger.current.focus();
    }
  }, [viewerResourceId]);

  useEffect(() => {
    if (!viewerResourceId) return;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeViewer();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [closeViewer, viewerResourceId]);

  const showPricing = () => {
    const historyState = getFiservSignedReviewPricingHistoryState(
      window.history.state,
    );
    window.history.pushState(historyState, "", window.location.href);
    applyHistoryState(historyState);
  };

  const showReview = () => {
    if (signing) {
      const historyState = {
        ...(isRecord(window.history.state) ? window.history.state : {}),
        fiservSignedReviewStep: "review",
        fiservSignedReviewResource: null,
      };
      window.history.replaceState(historyState, "", window.location.href);
      applyHistoryState(historyState);
      return;
    }

    const currentView = resolveFiservSignedReviewHistoryView(
      window.history.state,
    );

    if (currentView.step === "pricing") {
      window.history.back();
      return;
    }

    setStep("review");
  };

  const openViewer = (resourceId: string, trigger: HTMLButtonElement) => {
    lastViewerTrigger.current = trigger;
    const historyState = getFiservSignedReviewViewerHistoryState({
      state: window.history.state,
      resourceId,
    });
    window.history.pushState(historyState, "", window.location.href);
    applyHistoryState(historyState);
  };

  const continueToSign = () => {
    setActionError(null);

    if (signing) {
      const historyState = {
        ...(isRecord(window.history.state) ? window.history.state : {}),
        fiservSignedReviewStep: "signing",
        fiservSignedReviewResource: null,
      };
      window.history.pushState(historyState, "", window.location.href);
      applyHistoryState(historyState);
      return;
    }

    startTransition(async () => {
      const result = await continueAction({
        routeToken: token,
        presentedFingerprint: model.presentationFingerprint,
      });

      if (!result.ok) {
        setActionError(result.message);
        return;
      }

      window.history.replaceState(
        {
          ...(isRecord(window.history.state) ? window.history.state : {}),
          fiservSignedReviewStep: "signing",
          fiservSignedReviewResource: null,
        },
        "",
        window.location.href,
      );
      window.location.replace(
        `/forms/packet/${encodeURIComponent(token)}/review`,
      );
    });
  };

  const showPricingFromSigning = () => {
    const historyState = getFiservSignedReviewPricingHistoryState(
      window.history.state,
    );
    window.history.replaceState(historyState, "", window.location.href);
    applyHistoryState(historyState);
  };

  const submitSigning = () => {
    if (!signing || !submitSigningAction || pending) return;

    setSignNameTouched(true);
    setSignInitialsTouched(true);
    setActionError(null);
    setServerFieldErrors({});

    if (
      !signName.trim() ||
      !signInitials.trim() ||
      !signAcknowledgment
    ) {
      return;
    }

    startTransition(async () => {
      const result = await submitSigningAction({
        routeToken: token,
        presentedSnapshot: signing.snapshot,
        typedLegalName: signName,
        confirmedInitials: signInitials,
        acknowledgmentAccepted: signAcknowledgment,
      });

      if (!result.ok) {
        setServerFieldErrors(result.fieldErrors ?? {});
        setActionError(
          result.fieldErrors && Object.keys(result.fieldErrors).length > 0
            ? null
            : result.message,
        );
        return;
      }

      window.location.replace(
        `/forms/packet/${encodeURIComponent(token)}/review`,
      );
    });
  };

  const nameError =
    serverFieldErrors.typedLegalName ??
    (signNameTouched && !signName.trim()
      ? "Enter your full legal name."
      : null);
  const initialsError =
    serverFieldErrors.confirmedInitials ??
    (signInitialsTouched && !signInitials.trim()
      ? "Enter your initials."
      : null);
  const canSubmitSigning = Boolean(
    signName.trim() && signInitials.trim() && signAcknowledgment,
  );

  const mobileAction =
    step === "review" ? (
      <div className="flex min-w-0 gap-3">
        <BackButton disabled full />
        <div className="flex min-w-0 flex-1">
          <ContinueButton
            label="Continue to pricing"
            onClick={showPricing}
            full
          />
        </div>
      </div>
    ) : step === "pricing" ? (
      <div className="flex min-w-0 gap-3">
        <BackButton onClick={showReview} full />
        <div className="flex min-w-0 flex-1">
          <ContinueButton
            label={pending ? "Preparing signing packet…" : "Continue to sign"}
            onClick={continueToSign}
            disabled={pending}
            full
          />
        </div>
      </div>
    ) : (
      <div className="flex min-w-0 gap-3">
        <BackButton onClick={showPricingFromSigning} disabled={pending} full />
        <div className="flex min-w-0 flex-1">
          <SignSubmitButton
            pending={pending}
            canSubmit={canSubmitSigning}
            retry={Boolean(actionError)}
            onClick={submitSigning}
            full
          />
        </div>
      </div>
    );

  return (
    <JourneyFrame
      step={step}
      publicContact={publicContact}
      mobileAction={mobileAction}
    >
      {step === "review" ? (
        <ReviewApplication model={model} onContinue={showPricing} />
      ) : step === "pricing" ? (
        <FiservSignedReviewPricingAndTerms
          model={model}
          token={token}
          pending={pending}
          actionError={actionError}
          onBack={showReview}
          onContinue={continueToSign}
          onOpenViewer={openViewer}
        />
      ) : signing ? (
        <SigningBody
          model={signing}
          name={signName}
          initials={signInitials}
          acknowledgmentAccepted={signAcknowledgment}
          nameError={nameError}
          initialsError={initialsError}
          actionError={actionError}
          pending={pending}
          canSubmit={canSubmitSigning}
          onNameChange={(value) => {
            setSignName(value);
            setServerFieldErrors((current) => ({
              ...current,
              typedLegalName: undefined,
            }));
          }}
          onInitialsChange={(value) => {
            setSignInitials(value);
            setServerFieldErrors((current) => ({
              ...current,
              confirmedInitials: undefined,
            }));
          }}
          onAcknowledgmentChange={setSignAcknowledgment}
          onNameBlur={() => setSignNameTouched(true)}
          onInitialsBlur={() => setSignInitialsTouched(true)}
          onSubmit={submitSigning}
          onBack={showPricingFromSigning}
        />
      ) : null}
      {viewerResource ? (
        <ResourceViewer
          token={token}
          resource={viewerResource}
          onClose={closeViewer}
        />
      ) : null}
    </JourneyFrame>
  );
}
