"use client";
import type { MonthReturnView } from "@/modules/residuals/merchant-return";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import type { DraftEconomicsView } from "@/modules/residuals/economics-queries";
import {
  population,
  revenueFor,
  totalEarnings,
  sum,
} from "@/modules/residuals/results-presentation";
import { readDraftEditorAction } from "@/modules/residuals/resolution-actions";
import { cn } from "@/lib/utils";
import { MonthResults, linkButton } from "./residual-month-results";
import { adminCompleteness } from "@/modules/residuals/overview-projection";
import { monthComparison } from "@/modules/residuals/month-workspace-presentation";
import { Sheet, SheetContent } from "./pinned/sheet";
import { IssuesDrawer } from "./residual-issues-drawer";
import { MonthMerchantTable } from "./residual-month-table";
import {
  ComparisonsDrawer,
  HistoryDrawer,
  PartnerTotalsDrawer,
} from "./residual-month-drawers";
import { DraftAllocation } from "./draft-allocation";
export function ResidualResults({
  result: r,
  returnView,
  onReturnViewChange,
  previous,
  history,
  onOpenFiles,
  provider,
  onProviderChange,
  comparisonsOpen,
  onComparisonsOpenChange,
  issuesOpen,
  onIssuesOpenChange,
}: {
  returnView: MonthReturnView;
  onReturnViewChange: Dispatch<SetStateAction<MonthReturnView>>;
  comparisonsOpen: boolean;
  onComparisonsOpenChange: (open: boolean) => void;
  issuesOpen: boolean;
  onIssuesOpenChange: (open: boolean) => void;
  result: ResidualResult;
  previous: ResidualResult | null;
  history?: ResidualResult["history"];
  onOpenFiles: (id?: string) => void;
  provider: string;
  onProviderChange: (p: string) => void;
}) {
  const [locked, setLocked] = useState(false);
  const openingFile = useRef(false);
  const [drawer, setDrawer] = useState<"partners" | "history" | null>(null),
    [editor, setEditor] = useState<DraftEconomicsView | null>(null),
    [mode, setMode] = useState<"allocation" | "adjustment" | "conflict" | null>(
      null,
    ),
    [status, setStatus] = useState("");
  async function edit(
    id: string,
    m: "allocation" | "adjustment" | "conflict" = "allocation",
  ) {
    setStatus("Loading reporting-month terms…");
    try {
      const v = await readDraftEditorAction(r.month, id);
      if (v) {
        setEditor(v);
        setMode(m);
        setDrawer(null);
        onIssuesOpenChange(m === "conflict");
        setStatus("");
      } else
        setStatus(
          "This draft is no longer available. Refresh to review current inputs.",
        );
    } catch {
      setStatus("Unable to load the editor. Retry after refreshing.");
    }
  }
  const p = population(r),
    revenue = revenueFor(r, r.evidence);
  const completeness = adminCompleteness(r);
  return (
    <>
      <MonthResults
        revenue={revenue.value}
        revenueQualifier={
          revenue.value === null ? "" : completeness.revenue.partial ? "Known subtotal" : "Known"
        }
        earnings={totalEarnings(r)}
        earningsQualifier={[
          "All allocated Partners",
          completeness.earnings.partial && totalEarnings(r) !== null
            ? "Known subtotal"
            : null,
          !r.current ? "provisional preview · calculation required" : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        notAllocated={sum(
          r.summary.contributions
            .filter((c) => c.included && c.allocationExcluded)
            .map((c) => c.amount),
        )}
        processorMids={p.mids}
        completeness={completeness}
        current={r.current}
        comparison={monthComparison(r.month, previous)}
        onOpenPartners={() => setDrawer("partners")}
        links={
          <>
            <button
              type="button"
              className={linkButton}
              onClick={() => onComparisonsOpenChange(true)}
              aria-haspopup="dialog"
            >
              Compare with final reports
            </button>
            <button
              type="button"
              className={linkButton}
              onClick={() => setDrawer("history")}
              aria-haspopup="dialog"
            >
              History
            </button>
          </>
        }
      />
      <MonthMerchantTable
        view={returnView}
        onViewChange={onReturnViewChange}
        result={r}
        provider={provider}
        onProviderChange={onProviderChange}
        onReviewAttention={() => onIssuesOpenChange(true)}
        onEdit={(id, m) => void edit(id, m)}
      />
      <p role="status" className="text-[13px] text-[#B42318]">
        {status}
      </p>
      {editor && mode !== "conflict" && (
        <DraftAllocation
          key={editor.revisionId + editor.generation + editor.merchantId}
          view={editor}
          mode={mode}
          onModeChange={setMode}
        />
      )}
      <Sheet
        open={issuesOpen || comparisonsOpen || drawer !== null}
        onOpenChange={(v) => {
          if (!v && !locked) {
            setDrawer(null);
            onIssuesOpenChange(false);
            onComparisonsOpenChange(false);
          }
        }}
      >
        <SheetContent
          showCloseButton={!locked}
          onCloseAutoFocus={(e) => {
            if (openingFile.current) {
              e.preventDefault();
              openingFile.current = false;
            }
          }}
          className={cn(
            "w-full gap-0 overflow-y-auto bg-white",
            issuesOpen ? "sm:max-w-[720px]" : "sm:max-w-[520px]",
          )}
        >
          {comparisonsOpen ? (
            <ComparisonsDrawer result={r} />
          ) : issuesOpen ? (
            <IssuesDrawer
              locked={locked}
              onPendingChange={setLocked}
              conflictPanel={
                editor &&
                mode === "conflict" &&
                r.termConflicts.includes(editor.merchantId) ? (
                  <DraftAllocation
                    key={
                      editor.revisionId + editor.generation + editor.merchantId
                    }
                    view={editor}
                    mode={mode}
                    onModeChange={setMode}
                    conflictEmbedded
                  />
                ) : null
              }
              conflictMerchantId={
                mode === "conflict" ? editor?.merchantId : undefined
              }
              result={r}
              onOpenFiles={(id) => {
                openingFile.current = true;
                setDrawer(null);
                onIssuesOpenChange(false);
                onOpenFiles(id);
              }}
              onFinalReview={() => {
                onIssuesOpenChange(false);
                setDrawer("partners");
              }}
              onEditTerms={(id, m) => void edit(id, m)}
            />
          ) : drawer === "partners" ? (
            <PartnerTotalsDrawer result={r} />
          ) : drawer === "history" ? (
            <HistoryDrawer result={r} history={history ?? r.history} />
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
