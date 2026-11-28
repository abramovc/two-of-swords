"use client";
import { MonthReturnScope } from "./month-return";
import { defaultMonthView, type MonthReturnView } from "@/modules/residuals/merchant-return";
import { reviewTasks } from "@/modules/residuals/review-tasks";
// Host composition: pinned 0c448e4; existing revision and mutation contracts retained.
import {
  ResidualApproveDialog,
  type ApprovalView,
} from "./residual-approve-dialog";
import { ResidualResults } from "./residual-results";
import type { MonthResults } from "@/modules/residuals/results-contracts";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { calculateDraftAction } from "@/modules/residuals/economics-actions";
import { errorText } from "./save-state";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  PanelRight,
  Download,
} from "lucide-react";
import {
  DetailHeader,
  pageMain,
} from "@/components/partners/pinned/page-shell";
import {
  focusRing,
  primaryButton,
  quietButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import {
  formatMonth,
  type MonthView,
} from "@/modules/residuals/intake-contracts";
import { cn } from "@/lib/utils";
import { OPERATIONAL_TIME_ZONE } from "@/lib/datetime";
import { linkButton } from "./residual-month-results";
import { FilesTab } from "./residual-files-tab";
export function ResidualMonthPage({
  view,
  initialTab,
  results,
  approval,
  initialView,
}: {
  initialView?: MonthReturnView;
  approval: ApprovalView;
  view: MonthView;
  results: MonthResults;
  initialTab: "results" | "files";
}) {
  const [approving, setApproving] = useState(false);
  const [returnView, setReturnView] = useState(() => initialView ?? defaultMonthView(
    initialTab, view.draft ? "draft" : "published", (view.draft ?? view.published!).revision,
  ));
  const { provider, tab, basis } = returnView;
  const setProvider = (provider: string) => setReturnView(v => ({ ...v, provider }));
  const setTab = (tab: MonthReturnView["tab"]) => setReturnView(v => ({ ...v, tab }));
  const setBasis = (basis: MonthReturnView["basis"]) => setReturnView(v => ({
    ...v, basis, revision: view[basis]!.revision, scroll: 0,
  }));
  const [downloading, setDownloading] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState("");
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [comparisonsOpen, setComparisonsOpen] = useState(false);
  const router = useRouter(),
    [calculating, setCalculating] = useState(false),
    [calculationStatus, setCalculationStatus] = useState("");
  const current =
    basis === "draft" && view.draft
      ? view.draft
      : (view.published ?? view.draft!);
  const result = current.status === "draft" ? results.draft : results.published;
  const calculated = result?.current ?? current.calculated;
  const editable = current.status === "draft";
  const received = current.sources.filter(
    (s) => s.role === "revenue" && s.artifactId && s.disposition !== "excluded",
  ).length;
  const expected = current.sources.filter(
    (s) => s.role === "revenue" && s.disposition !== "excluded",
  ).length;
  const fileBlockers = current.sources.filter(
    (s) =>
      s.disposition !== "ready" &&
      s.disposition !== "excluded" &&
      (s.role === "revenue" || !!s.artifactId || s.disposition !== "awaiting"),
  );
  const [focusFile, setFocusFile] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "files" || !focusFile) return;
    const el = document.getElementById(`file-entry-${focusFile}`);
    el?.scrollIntoView({ block: "center" });
    el?.focus();
    setFocusFile(null);
  }, [tab, focusFile]);
  const openFile = (id?: string) => {
    setIssuesOpen(false);
    setTab("files");
    setFocusFile(id ?? fileBlockers[0]?.id ?? null);
  };
  return (
    <MonthReturnScope month={view.month.slice(0, 7)} view={{ ...returnView, revision: current.revision, basis: editable ? "draft" : "published" }}>
    <main className={cn(pageMain, "max-w-[1200px] gap-6 pt-6 sm:pt-6")}>
      {editable && result && (
        <ResidualApproveDialog
          key={`${result.revisionId}:${result.generation}:${result.calculationRequestId}`}
          result={result}
          publishedRevision={view.published?.revision}
          identity={approval}
          open={approving}
          onOpenChange={setApproving}
          onReviewBlocker={(blocker) => {
            const source = fileBlockers.find((s) =>
              blocker.startsWith(`${s.provider} · ${s.reportScope}:`),
            );
            if (source) openFile(source.id);
            else {
              setTab("results");
              setIssuesOpen(true);
            }
          }}
        />
      )}
      <DetailHeader
        backHref="/residuals"
        backLabel="Residuals"
        eyebrow="Residual month"
        title={formatMonth(view.month)}
        meta={
          <div className="flex flex-col gap-0.5 text-[13px]" aria-live="polite">
            <span className="text-[#3A4655]">
              {view.draft ? (
                <span className="text-[#B45309]">
                  Draft r{view.draft.revision}
                </span>
              ) : (
                `Approved r${view.published!.revision}`
              )}
              {" · "}
              {view.published
                ? `Approved r${view.published.revision}${results.published?.approval ? ` by ${results.published.approval.name}` : ""}`
                : "Not approved"}
              {" · "}
              {editable
                ? `saved ${new Date(current.savedAt).toLocaleString("en-US", { timeZone: OPERATIONAL_TIME_ZONE })}`
                : results.published?.approval
                  ? new Date(results.published.approval.at).toLocaleString("en-US", { timeZone: OPERATIONAL_TIME_ZONE })
                  : "Viewing the approved snapshot"}
            </span>
            <span role="status" className="text-[12px] text-[#66727F]">
              {downloadStatus}
            </span>
          </div>
        }
        action={
          <>
            {(editable || result?.approval) && (
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={downloading}
                  onClick={async () => {
                    setDownloading(true);
                    setDownloadStatus("");
                    try {
                      const query = new URLSearchParams({
                        revision: result?.revisionId ?? current.id,
                        generation: String(
                          result?.generation ?? current.generation,
                        ),
                        dependencies: result?.dependencyDigest ?? "",
                        calculation: result?.calculationRequestId ?? "",
                      });
                      const response = await fetch(
                        `/residuals/${view.month.slice(0, 7)}/${editable ? "draft-package" : "approved-package"}?${query}`,
                        { cache: "no-store" },
                      );
                      if (
                        !response.ok ||
                        response.headers.get("Content-Type") !==
                          "application/zip"
                      ) {
                        setDownloadStatus(
                          response.status === 409
                            ? "The draft changed or needs calculation. Refresh, recalculate if needed, then download again."
                            : "Package unavailable. Refresh and check your access before retrying.",
                        );
                        router.refresh();
                        return;
                      }
                      const url = URL.createObjectURL(await response.blob());
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = `two-of-swords-residuals-${view.month.slice(0, 7)}-${editable ? "draft" : "approved"}-r${result?.revision ?? current.revision}.zip`;
                      document.body.appendChild(link);
                      link.click();
                      link.remove();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                      setDownloadStatus(
                        editable
                          ? "Draft package downloaded — not approved."
                          : "Approved package downloaded.",
                      );
                    } catch {
                      setDownloadStatus(
                        "Package download not confirmed. Retry when connected.",
                      );
                    } finally {
                      setDownloading(false);
                    }
                  }}
                >
                  <Download className="size-4" aria-hidden />
                  {editable ? "Download draft package" : "Download package"}
                </button>
                <span className="text-[12px] text-[#66727F]">
                  Summary and detailed CSVs for review.
                </span>
              </div>
            )}
            {editable && result && (
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <button
                  type="button"
                  className={primaryButton}
                  onClick={() => {
                    if (result.readiness.blockers.length) {
                      setTab("results");
                      setIssuesOpen(true);
                    } else setApproving(true);
                  }}
                >
                  Approve month
                </button>
                <span
                  className={cn(
                    "text-[12px]",
                    result.readiness.blockers.length
                      ? "text-[#B45309]"
                      : "text-[#66727F]",
                  )}
                >
                  {result.readiness.blockers.length
                    ? "Review required first"
                    : "Ready for final review"}
                </span>
              </div>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3 border-b border-[#E3E8EE] sm:flex-row sm:items-end sm:justify-between">
          <div
            role="tablist"
            aria-label="Month sections"
            className="flex gap-6"
          >
            {(["results", "files"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    setTab(t === "results" ? "files" : "results");
                    (
                      e.currentTarget.parentElement?.querySelector(
                        `[aria-selected="false"]`,
                      ) as HTMLButtonElement
                    )?.focus();
                  }
                }}
                className={cn(
                  "-mb-px rounded-t-sm border-b-2 pb-2.5 text-[14px] font-medium transition-colors",
                  tab === t
                    ? "border-[#0F766E] text-[#172033]"
                    : "border-transparent text-[#66727F] hover:text-[#172033]",
                  focusRing,
                )}
              >
                {t === "results" ? "Results" : "Files"}
              </button>
            ))}
          </div>
          {view.draft && view.published && (
            <div
              role="radiogroup"
              aria-label="Revision shown"
              className="flex gap-1 pb-2 text-[13px]"
            >
              {(["draft", "published"] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={basis === b}
                  onClick={() => setBasis(b)}
                  className={cn(
                    "h-7 rounded-[6px] px-2.5 font-medium transition-colors",
                    basis === b
                      ? "bg-sidebar-accent text-[#0F766E]"
                      : "text-[#66727F] hover:text-[#172033]",
                    focusRing,
                  )}
                >
                  {b === "draft"
                    ? `Draft r${view.draft!.revision}`
                    : `Published r${view.published!.revision}`}
                </button>
              ))}
            </div>
          )}
        </div>
      </DetailHeader>
      {editable && (
        <ul
          aria-label="Month guidance"
          className="flex flex-col gap-2 text-[14px] text-[#172033]"
        >
          <li className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <GuidanceIcon ok={!fileBlockers.length} />
            <span className="text-pretty">
              {result?.readiness.received ?? received} of{" "}
              {result?.readiness.expected ?? expected} expected files received
              {current.sources.some((s) => s.disposition === "excluded") && (
                <span className="text-[#66727F]">
                  {" "}
                  ·{" "}
                  {
                    current.sources.filter((s) => s.disposition === "excluded")
                      .length
                  }{" "}
                  sources marked not expected this month
                </span>
              )}
              {!!fileBlockers.length && (
                <span className="text-[#B45309]">
                  {" "}
                  · {fileBlockers.length}{" "}
                  {fileBlockers.length === 1 ? "file needs" : "files need"}{" "}
                  action
                </span>
              )}
            </span>
            <button
              type="button"
              className={linkButton}
              onClick={() => openFile()}
            >
              Go to Files
              <ChevronRight className="size-3.5" aria-hidden />
            </button>
          </li>
          <li className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <GuidanceIcon ok={!!result?.readiness.ready} />
            <span className="text-pretty">
              {result
                ? reviewTasks(result).summary
                : "Calculate this month to identify remaining tasks"}
            </span>
            <button
              type="button"
              className={linkButton}
              onClick={() => {
                setTab("results");
                setIssuesOpen(true);
              }}
              aria-haspopup="dialog"
            >
              Review issues
              <PanelRight className="size-3.5" aria-hidden />
              <span className="sr-only">(opens side panel)</span>
            </button>
            {current.parentApprovedRevisionId && (
              <span className="text-[13px] text-[#66727F]">
                Approved r{view.published?.revision} stays in effect until
                approval.
              </span>
            )}
          </li>
          {editable && (
            <li className="flex flex-wrap items-center gap-3 text-[13px] text-[#66727F]">
              <span>
                {calculated
                  ? "Calculation is current. Recalculate to apply the current calculation rules."
                  : "Calculation stale or not yet calculated. Current inputs must be recalculated before approval."}
              </span>
              {editable && (
                <button
                  type="button"
                  disabled={calculating}
                  className={cn(quietButton, "self-start")}
                  onClick={async () => {
                    setCalculating(true);
                    setCalculationStatus("Recalculating…");
                    try {
                      const r = await calculateDraftAction({
                        revisionId: current.id,
                        expectedGeneration: current.generation,
                        requestId: crypto.randomUUID(),
                        preparationRequestId: crypto.randomUUID(),
                      });
                      setCalculationStatus(
                        r.ok ? "Calculation saved" : errorText(r.error),
                      );
                    } catch {
                      setCalculationStatus(
                        "Calculation not confirmed. Refresh and retry; saved selection is unchanged.",
                      );
                    }
                    setCalculating(false);
                    router.refresh();
                  }}
                >
                  {calculated ? "Recalculate" : "Retry calculation"}
                </button>
              )}
              <span role="status" className="text-[12px] text-[#66727F]">
                {calculationStatus}
              </span>
            </li>
          )}
        </ul>
      )}
      {tab === "files" ? (
        <FilesTab
          key={current.id}
          revision={current}
          month={view.month}
          pendingAttempts={view.pending}
          editable={editable}
          result={result}
          onOpenAttention={() => {
            setTab("results");
            setIssuesOpen(true);
          }}
          onViewResults={(p) => {
            setProvider(p ?? "all");
            setTab("results");
          }}
        />
      ) : result ? (
        <ResidualResults
          key={result.revisionId}
          result={result}
          returnView={returnView}
          onReturnViewChange={setReturnView}
          comparisonsOpen={comparisonsOpen}
          onComparisonsOpenChange={setComparisonsOpen}
          issuesOpen={issuesOpen}
          onIssuesOpenChange={setIssuesOpen}
          previous={results.previous}
          history={results.historyByRevision?.[result.revisionId]}
          provider={provider}
          onProviderChange={setProvider}
          onOpenFiles={openFile}
        />
      ) : (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          Results are available after report validation and calculation.
          Original uploads remain available on the Files tab.
        </p>
      )}
    </main>
    </MonthReturnScope>
  );
}

function GuidanceIcon({ ok }: { ok: boolean }) {
  return ok ? (
    <CheckCircle2
      className="mt-0.5 size-4 shrink-0 text-[#0F766E]"
      strokeWidth={1.75}
      aria-label="Done"
    />
  ) : (
    <AlertCircle
      className="mt-0.5 size-4 shrink-0 text-[#B45309]"
      strokeWidth={1.75}
      aria-label="Needs action"
    />
  );
}
