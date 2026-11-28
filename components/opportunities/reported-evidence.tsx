"use client";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  evidencePageSize,
  evidenceTitles,
  type EvidenceGroup,
  type EvidencePage,
  type ReportedEvidence,
} from "@/modules/opportunities/reported-evidence";
import type { WorkspaceActions } from "./use-workspace";

export function EvidenceRows({ page }: { page: EvidencePage }) {
  return (
    <div className="flex flex-col gap-2">
      {page.rows.map((row, index) => (
        <div key={`${page.offset}:${index}`} className="break-words">
          <p className="text-pretty">{row.value}</p>
          {row.source ? (
            <p className="text-[12px] leading-relaxed text-[#66727F]">
              Source: {row.source}
            </p>
          ) : null}
        </div>
      ))}
      {page.notice ? (
        <p className="text-[13px] text-[#66727F]">{page.notice}</p>
      ) : null}
    </div>
  );
}

/** Bounded pages retain every report without filling the Overview with inventory. */
export function EvidenceGroupView({
  initial,
  group,
  sourceKey,
  load,
  render,
  empty,
  fullWidth = false,
}: {
  initial: EvidencePage;
  group: EvidenceGroup;
  sourceKey: string;
  load?: WorkspaceActions["evidence"];
  render?: (page: EvidencePage) => ReactNode;
  empty?: string;
  fullWidth?: boolean;
}) {
  const [page, setPage] = useState(initial),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function go(offset: number) {
    if (!load || pending) return;
    setPending(true);
    setError("");
    try {
      const next = await load({ key: sourceKey, group, offset });
      if (next) setPage(next);
      else
        setError(
          "Reports could not be refreshed. Reload to check current access and evidence.",
        );
    } catch {
      setError("Reports could not be refreshed. Try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className={`${fullWidth ? "min-w-0" : "max-w-[62ch]"} text-[14px] leading-relaxed text-[#36424F]`}>
      {render ? <>{render(page)}{page.notice ? <p className="mt-2 text-[13px] text-[#66727F]">{page.notice}</p> : null}</> : <EvidenceRows page={page} />}
      {!page.total && !page.notice ? (
        <p className="text-[13px] text-[#66727F]">
          {empty ?? "No reports in this category."}
        </p>
      ) : null}
      {page.total > evidencePageSize ? (
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
          <span aria-live="polite">
            {page.offset + 1}–{page.offset + page.rows.length} of {page.total}
          </span>
          <button
            type="button"
            onClick={() => void go(page.offset - evidencePageSize)}
            disabled={pending || page.offset === 0 || !load}
            className="min-h-8 rounded-sm font-medium text-[#0F766E] hover:underline focus-visible:outline-[#0F766E] disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => void go(page.offset + evidencePageSize)}
            disabled={
              pending || page.offset + page.rows.length >= page.total || !load
            }
            className="min-h-8 rounded-sm font-medium text-[#0F766E] hover:underline focus-visible:outline-[#0F766E] disabled:opacity-40"
          >
            Next
          </button>
          {pending ? <span role="status">Loading reports…</span> : null}
        </div>
      ) : null}
      {error ? (
        <p role="status" className="mt-2 text-[13px] text-[#66727F]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ReportedBusinessEvidence({
  evidence,
  load,
  owners = false,
}: {
  evidence: ReportedEvidence;
  load?: WorkspaceActions["evidence"];
  owners?: boolean;
}) {
  const groups: EvidenceGroup[] = owners
    ? ["people"]
    : ["activities", "formation", "addresses", "people"];
  return (
    <details className="group mt-4" aria-label="Reported business evidence">
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] hover:underline focus-visible:outline-[#0F766E]">
        Reported business evidence{" "}
        <ChevronDown className="size-3.5 group-open:rotate-180" />
      </summary>
      <div className="mt-3 flex flex-col gap-5">
        {groups.map((group) => (
          <section key={group} aria-label={evidenceTitles[group]}>
            <h3 className="mb-2 text-[13px] font-medium text-[#36424F]">
              {evidenceTitles[group]} · {evidence.groups[group].total}
            </h3>
            {group === "people" && evidence.groups.people.total ? (
              <p className="mb-2 text-[12px] text-[#66727F]">
                Reported roles do not establish ownership percentages or a
                primary contact.
              </p>
            ) : null}
            <EvidenceGroupView
              key={`${evidence.key}:${group}`}
              initial={evidence.groups[group]}
              group={group}
              sourceKey={evidence.key}
              load={load}
            />
          </section>
        ))}
      </div>
    </details>
  );
}
