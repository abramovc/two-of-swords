"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- Shared record header preserves full-document editor exit guards. */

import { useInspectionPresentation } from "@/components/partner-access/inspection-presentation";
import { ApplicationStatusBadge } from "./application-status-badge";

import Link from "next/link";
import { Inter } from "next/font/google";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Copy,
  Check,
  Download,
  FileText,
  Archive,
  Eye,
  Store,
  RefreshCw,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  RecordHeader,
  StandingStrip,
  StripField,
  recordPageClassName,
} from "@/components/workspace/record-presentation";
import {
  OperationalDetailsEditor,
  SourceCard,
  RecordCard,
  type ApplicationDetailWorkspaceData,
} from "@/app/dashboard/applications/[id]/application-detail-workspace";
import { getApplicationRecordRows, getApplicationSupportCopy } from "@/modules/applications/record-details";
import recordStyles from "@/components/workspace/record-tabs.module.css";
import { RecordTabs, type RecordTab } from "@/components/workspace/record-tabs";
import { ApplicationActivity } from "./application-activity";
import { ApplicationStatusControl } from "./application-status-control";
import {
  ApplicationAssigneeControl,
  ApplicationWaitingOnControl,
} from "./application-responsibility-controls";
import { ArchiveApplicationModal } from "./archive-application-modal";
import { PromoteToMerchantModal } from "./promote-to-merchant-modal";
import { SensitiveDataRevealModal } from "./sensitive-data-reveal-modal";
import {
  addApplicationSignatureAction,
  archiveApplicationAction,
  ensureFullStandardCompletionLinkAction,
  promoteApplicationToMerchantAction,
} from "@/modules/applications/actions";
import {
  getApplicationPromotionEligibility,
  type ApplicationPromotionFieldErrors,
} from "@/modules/applications/application-promotion";
import { getOverviewReceivedFiles } from "@/modules/applications/application-overview";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { createAssistantPageContextSnapshot } from "@/modules/assistant/page-context-snapshot";
import { captureWorkflowEvent } from "@/modules/workflow/client-analytics";

const overviewFont = Inter({ subsets: ["latin"], display: "swap" });
const focusRing =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const quietAction = cn(
  "group inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#0B5E58] disabled:opacity-50",
  focusRing,
);
const sectionHeading =
  "text-[16px] font-semibold tracking-[-0.005em] text-[#172033]";
const primaryButton = cn(
  "inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#0F766E] text-[14px] font-medium text-white transition-colors hover:bg-[#0B5E58] disabled:opacity-50",
  focusRing,
);
const arrow = (
  <ArrowRight
    className="size-3.5 transition-transform group-hover:translate-x-0.5"
    strokeWidth={1.75}
    aria-hidden
  />
);
function ApplicationLink({
  application,
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const headingId = useId();
  const router = useRouter();
  const [url, setUrl] = useState(application.completionLinkLabel);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    setUrl(application.completionLinkLabel);
    setCopied(false);
  }, [application.id, application.completionLinkLabel]);
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => setCopied(false), 2200);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  const usable =
    !application.archivedAt && !application.completionLinkUnavailable;
  const copyable = usable && /^https?:\/\//i.test(url);
  async function copy() {
    setFeedback(null);
    setCopied(false);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setFeedback("The link could not be copied. Try again.");
    }
  }
  function prepare() {
    setFeedback(null);
    start(async () => {
      try {
        const result = await ensureFullStandardCompletionLinkAction({
          applicationId: application.id,
        });
        if (result.url) setUrl(result.url);
        else setFeedback("The merchant link is not available yet. Try again.");
      } catch {
        setFeedback("The merchant link could not be prepared. Try again.");
      }
      router.refresh();
    });
  }
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col rounded-xl border border-[#E3E8EE] bg-white"
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className={sectionHeading}>
            {application.view === "draft"
              ? "Send to merchant"
              : "Merchant link"}
          </h2>
          <p className="text-pretty text-[14px] leading-relaxed text-[#66727F]">
            {application.archivedAt || application.completionLinkUnavailable
              ? "No active application link"
              : application.view === "draft"
                ? "Share with the merchant to review, update, and submit."
                : "The merchant can reopen this link to view what they submitted."}
          </p>
        </div>
        {copyable ? (
          <div className="flex min-h-11 min-w-0 items-center justify-between gap-4 rounded-lg border border-[#D5DCE4] bg-white py-1.5 pl-4 pr-3">
            <p className="min-w-0 flex-1 truncate font-mono text-[13px] text-[#36424F]">
              {url.replace(/^https?:\/\//, "")}
            </p>
            <button
              type="button"
              aria-label={
                copied ? "Application link copied" : "Copy application link"
              }
              onClick={copy}
              className={quietAction}
            >
              {copied ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <Copy className="size-3.5" aria-hidden />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
            <span className="sr-only" aria-live="polite">
              {copied ? "Application link copied to clipboard" : ""}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2 text-[13px] text-[#66727F]">
            <p>
              {application.archivedAt
                ? "Archived Applications are preserved for history."
                : application.completionLinkUnavailable
                  ? "The completion link is unavailable for this record."
                  : "The Application is saved. Prepare its merchant link to continue."}
            </p>
            {!application.archivedAt &&
              application.canEnsureFullStandardCompletionLink && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={prepare}
                  className={quietAction}
                >
                  {pending
                    ? "Preparing merchant link…"
                    : "Prepare merchant link"}
                </button>
              )}
          </div>
        )}
        {feedback && (
          <p role="alert" className="text-[13px] text-[#B42318]">
            {feedback}
          </p>
        )}
      </div>
      <OverviewSignature application={application} />
    </section>
  );
}

export function OverviewSignature({
  application,
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const inspection = useInspectionPresentation();
  const signatureLabelId = useId();
  const signatureHelpId = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const state = application.overview?.signatureState ?? "unspecified";
  const signedDate = application.overview?.signedAtLabel;
  const value =
    state === "available"
      ? `Signed${signedDate ? ` · ${signedDate}` : ""}`
      : state === "failed"
        ? "Signed documents are temporarily unavailable. The application has been signed and submitted."
        : state === "finalizing"
          ? "Signature completed"
          : state === "awaiting"
            ? "Awaiting signature"
            : state === "added"
              ? "Signature page included"
              : state === "none"
                ? "No signature page"
                : "Signature requirement not specified";
  const canAdd =
    !inspection && application.canAddSignature &&
    !application.signedInputsLocked &&
    !application.archivedAt &&
    state === "none";
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-b-xl border-t p-5 transition-colors sm:p-6",
        state !== "none" && state !== "unspecified"
          ? "border-transparent bg-[#F5FAF9]"
          : "border-[#EEF2F6] bg-white",
      )}
    >
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3
            id={signatureLabelId}
            className="text-[15px] font-medium text-[#172033]"
          >
            Electronic signature
          </h3>
          {!canAdd && state !== "added" ? (
            <p className="text-[13px] text-[#66727F]">{value}</p>
          ) : null}
          {state === "finalizing" && !inspection ? (
            <p className="text-pretty text-[14px] leading-relaxed text-[#4A5868]">
              Signed documents are being prepared. The accepted signature
              remains valid.
            </p>
          ) : canAdd ? (
            <p
              id={signatureHelpId}
              className="text-pretty text-[14px] leading-relaxed text-[#8A4B0F]"
            >
              Online form only. Turn on any time, even after submission, when
              you need a signed PDF.
            </p>
          ) : state === "added" ? (
            <p
              id={signatureHelpId}
              className="text-pretty text-[14px] leading-relaxed text-[#4A5868]"
            >
              Merchant adopts a signature and signs. Signed PDF is available to
              download once they sign.
            </p>
          ) : null}
        </div>
        {!inspection && (canAdd || state === "added") ? (
          <button
            type="button"
            role="switch"
            aria-checked={state === "added"}
            aria-labelledby={signatureLabelId}
            aria-describedby={signatureHelpId}
            aria-busy={pending}
            disabled={!canAdd || pending}
            className={cn(
              "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-default",
              state === "added" ? "bg-[#0F766E]" : "bg-[#D5DCE4]",
              pending && "opacity-50",
              focusRing,
            )}
            onClick={() => {
              if (!canAdd || pending) return;
              setError(null);
              start(async () => {
                try {
                  const result = await addApplicationSignatureAction(
                    application.id,
                  );
                  if (result.error) setError(result.error);
                } catch {
                  setError(
                    "Signature could not be added. Refresh and check the current state.",
                  );
                }
                router.refresh();
              });
            }}
          >
            <span
              aria-hidden
              className={cn(
                "size-5 rounded-full bg-white shadow-sm transition-transform",
                state === "added" ? "translate-x-[22px]" : "translate-x-0.5",
              )}
            />
          </button>
        ) : null}
      </div>
      <span className="sr-only" role="status">
        {pending ? "Adding signature…" : ""}
      </span>
      {state === "available" && (
        <ul
          aria-label="Signed artifacts"
          className="flex flex-col divide-y divide-[#F1F4F7] border-y border-[#F1F4F7]"
        >
          {[
            {
              name: "Signed application",
              href: application.fiservFinalArtifacts?.signedPdfDownloadUrl,
            },
            {
              name: "Electronic signature certificate",
              href: application.fiservFinalArtifacts?.certificateDownloadUrl,
            },
          ].map((file) => (
            <li key={file.name} className="flex items-center gap-3 py-3">
              <FileText
                className="size-4 shrink-0 text-[#C2CAD4]"
                strokeWidth={1.5}
                aria-hidden
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-medium text-[#172033]">
                  {file.name}
                </span>
                {signedDate && (
                  <span className="text-[13px] text-[#66727F]">
                    Signed {signedDate}
                  </span>
                )}
              </span>
              {file.href && (
                <a href={file.href} download className={quietAction} onClick={inspection ? (event) => { event.preventDefault(); void inspection.download(file.href!).catch(() => setError("Download unavailable. Try again.")); } : undefined}>
                  Download
                  <Download className="size-3" strokeWidth={1.75} aria-hidden />
                  <span className="sr-only"> {file.name}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {inspection && application.inspectionStatus && <p className="text-sm text-[#66727F]">Artifacts: {application.inspectionStatus.artifactState.replaceAll("_", " ")}{application.inspectionStatus.signingDisposition ? ` · Signature ${application.inspectionStatus.signingDisposition}` : ""}</p>}
      {error && (
        <p role="alert" className="text-[13px] text-[#B42318]">
          {error}
        </p>
      )}
    </div>
  );
}

function Actions({
  application, blocked = false, copyLink,
}: {
  blocked?: boolean;
  copyLink?: { available: boolean; copied: boolean; copy: () => void };
  application: ApplicationDetailWorkspaceData;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<"archive" | "promote" | "reveal" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<ApplicationPromotionFieldErrors>({});
  const [revealAvailable, setRevealAvailable] = useState(
    application.canOfferSensitiveDataReveal,
  );
  const [pending, start] = useTransition();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(
    () => setRevealAvailable(application.canOfferSensitiveDataReveal),
    [application.canOfferSensitiveDataReveal],
  );
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function show(next: typeof modal) {
    close();
    setError(null);
    setFields({});
    setModal(next);
  }
  const eligibility = getApplicationPromotionEligibility({
    isAdmin: application.canPromoteApplications,
    status: application.status,
    merchantId: application.merchantId,
    hasLegalName: application.promotionHasLegalName,
  });
  const retry =
    !application.archivedAt &&
    application.overview?.signatureState === "failed" &&
    !application.fiservFinalArtifacts?.isSyntheticFixture;
  const itemClass = cn(
    "flex w-full items-center gap-2 rounded px-2 py-2 text-left text-[13px] text-[#536170] hover:bg-[#F7F9FB] focus:bg-[#F7F9FB] disabled:opacity-50",
    focusRing,
  );
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-label="Admin actions"
        disabled={blocked}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-[#D5DCE4] bg-white text-[#4A5868] transition-colors hover:border-[#9FD5CC] hover:text-[#0F766E]",
          open && "border-[#9FD5CC] text-[#0F766E]",
          focusRing,
        )}
      >
        <MoreHorizontal
          className="size-[18px]"
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label="Application actions"
          className="absolute right-0 top-10 z-40 w-60 rounded-lg border border-[#E3E8EE] bg-white p-1.5 shadow-lg"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
              event.preventDefault();
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  '[role="menuitem"]:not(:disabled)',
                ),
              );
              const index = items.indexOf(
                document.activeElement as HTMLElement,
              );
              items[
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? items.length - 1
                    : (index +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        items.length) %
                      items.length
              ]?.focus();
            }
          }}
        >
          {copyLink && <button type="button" role="menuitem" disabled={!copyLink.available}
            className={cn(itemClass, recordStyles.mobileCopy)} onClick={() => { close(); copyLink.copy(); }}>
            <Copy className="size-4" aria-hidden />{copyLink.copied ? "Link copied" : "Copy application link"}
          </button>}
          {revealAvailable && !application.archivedAt && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => show("reveal")}
            >
              <Eye className="size-4" aria-hidden />
              Reveal sensitive data
            </button>
          )}
          {application.merchantPath ? (
            <Link
              role="menuitem"
              href={application.merchantPath}
              className={itemClass}
            >
              <Store className="size-4" aria-hidden />
              Open merchant
            </Link>
          ) : eligibility.state === "available" && !application.archivedAt ? (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => show("promote")}
            >
              <Store className="size-4" aria-hidden />
              Promote to merchant
            </button>
          ) : null}
          {retry && (
            <button
              type="button"
              role="menuitem"
              disabled={pending}
              className={itemClass}
              onClick={() => {
                close();
                setError(null);
                start(async () => {
                  try {
                    const response = await fetch(
                      `/applications/${encodeURIComponent(application.id)}/fiserv-artifacts/finalize`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: "{}",
                      },
                    );
                    const result = await response.json();
                    if (!response.ok || !result.ok)
                      setError(
                        "Signed documents could not be prepared. Refresh and try again.",
                      );
                  } catch {
                    setError(
                      "The preparation result could not be confirmed. Refresh to check its state.",
                    );
                  }
                  router.refresh();
                });
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
              Retry finalization
            </button>
          )}
          {application.overview?.canArchive && !application.archivedAt && (
            <>
              <hr className="my-1.5 border-[#EEF2F6]" />
              <button
                type="button"
                role="menuitem"
                className={cn(itemClass, "text-[#B42318]")}
                onClick={() => show("archive")}
              >
                <Archive className="size-4" aria-hidden />
                Archive application
              </button>
            </>
          )}
        </div>
      )}
      {error && !modal && (
        <p role="alert" className="mt-2 max-w-60 text-[13px] text-[#B42318]">
          {error}
        </p>
      )}
      <ArchiveApplicationModal
        open={modal === "archive"}
        pending={pending}
        error={error}
        onClose={() => {
          if (!pending) {
            setModal(null);
            trigger.current?.focus();
          }
        }}
        onConfirm={() =>
          start(async () => {
            try {
              const result = await archiveApplicationAction({
                applicationId: application.id,
              });
              if (result.error) {
                setError(result.error);
                return;
              }
              setModal(null);
              router.refresh();
            } catch {
              setError(
                "Archive could not be confirmed. Refresh and check the current state.",
              );
            }
          })
        }
      />
      <PromoteToMerchantModal
        open={modal === "promote"}
        details={application.promoteDetails}
        pending={pending}
        error={error}
        fieldErrors={fields}
        disabledReason={
          application.archivedAt
            ? "Archived Applications cannot be promoted."
            : application.promoteDisabledReason
        }
        onInputChange={() => {
          setError(null);
          setFields({});
        }}
        onClose={() => {
          if (!pending) {
            setModal(null);
            trigger.current?.focus();
          }
        }}
        onConfirm={(input) =>
          start(async () => {
            try {
              const result = await promoteApplicationToMerchantAction({
                applicationId: application.id,
                ...input,
              });
              if (result.errorCode) {
                setError(result.error);
                setFields(result.fieldErrors);
                return;
              }
              setModal(null);
              if (result.merchantPath) router.push(result.merchantPath);
            } catch {
              setError(
                "Promotion could not be confirmed. Refresh and check the current state.",
              );
            }
          })
        }
      />
      <SensitiveDataRevealModal
        open={modal === "reveal"}
        applicationId={application.id}
        onClose={() => {
          setModal(null);
          trigger.current?.focus();
        }}
        onNoRevealableValues={() => setRevealAvailable(false)}
      />
    </div>
  );
}

/** Same identity, actions and tabs on every record surface; native editor exits remain guarded. */
export function ApplicationRecordHeader({ application, current, blocked = false }: {
  application: ApplicationDetailWorkspaceData; current: RecordTab; blocked?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const link = !application.archivedAt && !application.completionLinkUnavailable && /^https?:\/\//.test(application.completionLinkLabel)
    ? application.completionLinkLabel : null;
  useEffect(() => { if (copied) { const timer = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(timer); } }, [copied]);
  async function copy() {
    if (!link) return;
    setCopyError(null);
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { setCopyError("The application link could not be copied. Try again."); }
  }
  return <RecordHeader
    breadcrumb={<a href="/applications" className={cn("-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[14px] text-[#66727F] hover:text-[#0F766E]", focusRing)}><ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />Applications</a>}
    action={<>
      <button type="button" disabled={!link} onClick={() => void copy()}
        className={cn("h-10 items-center gap-2 rounded-md border border-[#D5DDE5] px-4 text-[14px] font-medium text-[#16212E] hover:border-[#0F766E] hover:text-[#0F766E] disabled:cursor-not-allowed disabled:text-[#98A2AE]", recordStyles.desktopCopy, focusRing)}>
        {copied ? <Check className="size-4 text-[#0F766E]" aria-hidden /> : <Copy className="size-4" strokeWidth={1.75} aria-hidden />}
        <span aria-live="polite">{!link ? "No active application link" : copied ? "Link copied" : "Copy application link"}</span>
      </button>
      <Actions application={application} blocked={blocked} copyLink={{ available: !!link, copied, copy: () => void copy() }} />
    </>}
    title={application.displayName}
    identity={application.recipientEmail && application.recipientEmail !== "Not provided" ? <a href={`mailto:${application.recipientEmail}`}
      className={cn("-mx-1 max-w-full self-start break-all rounded-sm px-1 text-[15px] text-[#4A5868] underline-offset-4 hover:text-[#0F766E] hover:underline", focusRing)}>{application.recipientEmail}</a> : undefined}>
    {copyError && <p role="alert" className="text-[13px] text-[#B42318]">{copyError}</p>}
    <RecordTabs current={current} base={`/applications/${application.id}`} label="Application sections" />
  </RecordHeader>;
}

export function ApplicationOverview({
  application, tab = "overview",
}: {
  tab?: "overview" | "activity";
  application: ApplicationDetailWorkspaceData;
}) {
  const inspection = useInspectionPresentation();
  const [recordOpen, setRecordOpen] = useState(false);
  const [supportCopied, setSupportCopied] = useState(false);
  const [pageCopied, setPageCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const recordId = useId();
  const files = getOverviewReceivedFiles(application);
  const active = !application.archivedAt;
  const detailsHref = inspection?.applicationPath(application.id, true) ?? `/applications/${application.id}/details`;
  const documentHref = `/documents/${application.id}`;
  const pagePath = inspection?.applicationPath(application.id) ?? `/applications/${application.id}`;
  const recordRows = [...getApplicationRecordRows(application), ["Page URL", pagePath]];
  useEffect(() => {
    if (!pageCopied) return;
    const timer = setTimeout(() => setPageCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [pageCopied]);
  useEffect(() => {
    if (supportCopied) {
      const timer = setTimeout(() => setSupportCopied(false), 1800);
      return () => clearTimeout(timer);
    }
  }, [supportCopied]);
  const pageContext = useMemo(
    () =>
      createAssistantPageContextSnapshot({
        route: `/applications/${application.id}${tab === "activity" ? "/activity" : ""}`,
        routePattern: tab === "activity" ? "/applications/[id]/activity" : "/applications/[id]",
        pageType: "application_detail",
        pageTitle: tab === "activity" ? "Application Activity" : "Application Overview",
        workspace: "applications",
        activeTab: tab === "activity" ? "Activity" : "Overview",
        sections: tab === "activity" ? [{ label: "Activity", summary: "Existing record history, including Notes." }] : [
          { label: "Status", summary: application.statusLabel },
          { label: "Lifecycle", summary: application.progressStatusLabel },
          {
            label: "Electronic signature",
            summary: application.overview?.signatureState ?? "unspecified",
          },
          {
            label: "Documents",
            summary: `${application.activeDocumentFileCount} received files; management is in Documents workspace.`,
          },
        ],
        currentRecord: {
          type: "application",
          id: application.id,
          title: "Current application",
          status: application.statusLabel,
          lifecycle: application.progressStatusLabel,
          package: application.packageName,
          source: application.sourceLabel,
          href: `/applications/${application.id}`,
          fields: [
            {
              label: "Owner",
              value: application.ownerName.includes("@")
                ? "Owner assigned"
                : application.ownerName,
            },
            {
              label: "Assignee",
              value:
                !application.assignee.name ||
                application.assignee.name.includes("@")
                  ? "Assignee assigned"
                  : application.assignee.name,
            },
            { label: "Waiting On", value: application.waitingOn ?? "Complete" },
            {
              label: "Can reassign Assignee",
              value:
                !inspection && active &&
                application.responsibilityCapabilities.canReassignAssignee
                  ? "Yes"
                  : "No",
            },
            {
              label: "Can update Waiting On",
              value:
                !inspection && active &&
                application.responsibilityCapabilities.canUpdateWaitingOn
                  ? "Yes"
                  : "No",
            },
            {
              label: "Can edit operational details",
              value:
                active && application.canEditOperationalDetails ? "Yes" : "No",
            },
          ],
        },
        links: application.merchantPath
          ? [
              {
                label: "Linked merchant",
                href: application.merchantPath,
                kind: "internal",
              },
            ]
          : [],
        actions: [
          { label: "Review details", kind: "open", href: detailsHref },
          {
            label: "Manage in Documents workspace",
            kind: "open",
            href: documentHref,
          },
          ...(tab === "overview" ? [{ label: "Add note", kind: "create_note", disabled: !active }] : []),
          {
            label: "Reassign Assignee",
            kind: "modify_responsibility",
            disabled:
              !active ||
              !application.responsibilityCapabilities.canReassignAssignee,
          },
          {
            label: "Update Waiting On",
            kind: "modify_responsibility",
            disabled:
              !active ||
              !application.responsibilityCapabilities.canUpdateWaitingOn,
          },
        ],
      }),
    [application, active, detailsHref, documentHref, inspection, tab],
  );
  useAssistantPageContextRegistration(inspection ? null : pageContext);
  useEffect(() => {
    if (inspection) return;
    captureWorkflowEvent("workflow_application_opened", {
      workflow_area: "internal_application",
      route: "/applications/[id]",
      application_id: application.id,
      package_key: application.packageName,
      source_type: application.sourceLabel,
    });
  }, [application.id, application.packageName, application.sourceLabel, inspection]);
  return (
    <div className={recordStyles.root}><main className={cn(overviewFont.className, recordPageClassName, !inspection && "gap-0")}>
      {!inspection && <ApplicationRecordHeader application={application} current={tab} />}
      <div className={cn(!inspection && recordStyles.content, "flex flex-col gap-8")} >
      {tab === "overview" ? <>
      {inspection && <RecordHeader
        breadcrumb={
          <Link
            href={inspection?.listPath ?? "/applications"}
            className={cn(
              "-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[14px] text-[#66727F] transition-colors hover:text-[#0F766E]",
              focusRing,
            )}
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
            Applications
          </Link>
        }
        action={
          <>
            {/* Native navigation preserves 816's unsaved-history guard. */}
            <a
              href={detailsHref}
              className={cn(primaryButton, "group h-10 px-4")}
            >
              Review details
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5"
                strokeWidth={1.75}
                aria-hidden
              />
            </a>
            {!inspection && <Actions
              application={application}
            />}
          </>
        }
        title={application.displayName}
        identity={
          application.recipientEmail &&
          application.recipientEmail !== "Not provided" ? (
            <a
              href={`mailto:${application.recipientEmail}`}
              className={cn(
                "-mx-1 max-w-full self-start break-all rounded-sm px-1 text-[15px] text-[#4A5868] underline-offset-4 transition-colors hover:text-[#0F766E] hover:underline",
                focusRing,
              )}
            >
              {application.recipientEmail}
            </a>
          ) : undefined
        }
      >
      </RecordHeader>}
      <div>
        {application.archivedAt && (
          <p role="status" className="text-[14px] text-[#66727F]">
            Application archived. History and documents remain available; active
            work is unavailable.
          </p>
        )}
        <StandingStrip label="Application standing" className={!inspection ? "mt-0" : undefined}>
          <StripField
            index={0}
            label="Status"
            meta={
              application.overview?.statusSinceLabel
                ? `Since ${application.overview.statusSinceLabel}`
                : null
            }
          >
            {inspection ? <ApplicationStatusBadge status={application.status} /> : <ApplicationStatusControl
              strip
              applicationId={application.id}
              value={application.status}
              statusChangedAt={application.statusChangedAt}
              align="left"
              showSince={false}
              disabled={!active}
              disabledReason="Archived Applications are preserved for historical inspection."
            />}
          </StripField>
          <StripField
            index={1}
            label="Waiting on"
            meta={
              application.overview?.waitingSinceLabel
                ? `Since ${application.overview.waitingSinceLabel}`
                : null
            }
          >
            <ApplicationWaitingOnControl
              strip
              applicationId={application.id}
              value={application.waitingOn}
              editable={
                !inspection && active &&
                application.responsibilityCapabilities.canUpdateWaitingOn
              }
            />
          </StripField>
          <StripField index={2} label="Assignee">
            <ApplicationAssigneeControl
              strip
              applicationId={application.id}
              assignee={application.assignee}
              options={application.eligibleAssignees}
              editable={
                !inspection && active &&
                application.responsibilityCapabilities.canReassignAssignee
              }
            />
          </StripField>
          <StripField
            index={3}
            label="Last activity"
            meta={application.overview?.lastActivityLabel ?? "Not available"}
          >
            <span className="truncate text-[15px] leading-8 text-[#172033]">
              Updated
            </span>
          </StripField>
        </StandingStrip>
      </div>
      <div className="flex flex-col border-b border-[#C9D1DB]">
        {inspection ? <OverviewSignature application={application} /> : <ApplicationLink application={application} />}
        <section
          aria-labelledby="application-documents-heading"
          className="flex flex-col gap-4 pb-10 pt-12"
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 id="application-documents-heading" className={sectionHeading}>
              Documents
            </h2>
            {!inspection && <Link href={documentHref} className={quietAction}>
              Manage in Documents workspace{arrow}
            </Link>}
          </div>
          {files.length === 0 ? (
            <p className="text-pretty text-[14px] leading-relaxed text-[#4A5868]">
              {application.archivedAt || application.completionLinkUnavailable
                ? "Nothing uploaded yet."
                : "Nothing uploaded yet. The merchant uploads from the application link."}
            </p>
          ) : null}
          {files.length > 0 && (
            <ul
              aria-label="Received documents"
              className="flex flex-col divide-y divide-[#F1F4F7] border-y border-[#F1F4F7]"
            >
              {files.map((file) => (
                <li key={file.id} className="flex items-center gap-3 py-3">
                  <FileText
                    className="size-4 shrink-0 text-[#C2CAD4]"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-medium text-[#172033]">
                      {file.safeDisplayFilename}
                    </span>
                    <span className="text-[13px] text-[#66727F]">
                      Received {file.uploadedAt} · {file.uploadedByLabel}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="border-t border-[#EEF2F6] py-2">
          {!inspection && <ApplicationActivity key={application.noteScope ?? application.id} application={application} variant="notes" />}
        </div>
        <section aria-label="Record details" className="flex flex-col gap-5 border-t border-[#EEF2F6] py-8">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <h2>
                <button type="button" aria-expanded={recordOpen} aria-controls={recordId}
                  onClick={() => setRecordOpen(!recordOpen)}
                  className={cn("group -mx-1 inline-flex min-h-8 items-center gap-1.5 rounded px-1 text-[16px] font-semibold tracking-[-0.005em] text-[#172033]", focusRing)}>
                  Record details
                  <ChevronDown className={cn("size-4 text-[#8A95A3] transition-transform group-hover:text-[#36424F]", recordOpen && "rotate-180")} strokeWidth={1.75} aria-hidden />
                </button>
              </h2>
              {recordOpen && <button type="button" className={cn("-mx-1 inline-flex items-center gap-1.5 rounded px-1 text-[14px] font-medium text-[#0F766E] hover:text-[#0B5E58]", focusRing)}
                onClick={async () => {
                  setCopyError(null);
                  try {
                    await navigator.clipboard.writeText(getApplicationSupportCopy(application, window.location.origin + window.location.pathname));
                    setSupportCopied(true);
                  } catch {
                    setCopyError("Record details could not be copied. Try again.");
                  }
                }}>
                {supportCopied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {supportCopied ? "Copied" : "Copy for support"}
                <span className="sr-only" aria-live="polite">{supportCopied ? "Record details copied" : ""}</span>
              </button>}
            </div>
            <p className="text-[13px] text-[#66727F]">IDs, links and timestamps</p>
          </div>
          {recordOpen && <div id={recordId} className="flex min-w-0 flex-col gap-4">
            <dl className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-[180px_1fr]">
              {recordRows.map(([label, value]) => <div key={label} className="group contents">
                <dt className="flex min-h-7 items-center text-[13px] text-[#66727F]">{label}</dt>
                <dd className="flex min-h-7 min-w-0 items-center gap-1.5 break-words text-[14px] text-[#172033]">
                  <span className={label === "Page URL" ? "break-all font-mono text-[13px]" : ""}>{value}</span>
                  {label === "Page URL" && <button type="button" aria-label={pageCopied ? "Page URL copied" : "Copy page URL"} className={cn("shrink-0 rounded p-1 text-[#0F766E]", focusRing)} onClick={async () => {
                    setCopyError(null);
                    try { await navigator.clipboard.writeText(window.location.origin + pagePath); setPageCopied(true); }
                    catch { setCopyError("Page URL could not be copied. Try again."); }
                  }}>{pageCopied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}</button>}
                </dd>
              </div>)}
            </dl>
            <details>
              <summary className={quietAction}>Source and support references</summary>
              <div className="mt-4 flex flex-col gap-4">
                <SourceCard application={application} />
                <RecordCard application={application} />
                {!inspection && <OperationalDetailsEditor key={application.id} application={application} />}
              </div>
            </details>
            {copyError && <p role="alert">{copyError}</p>}
          </div>}
        </section>

      </div>
      </> : <ApplicationActivity key={application.noteScope ?? application.id} application={application} variant="feed" />}
      </div>
    </main></div>
  );
}
