"use client";
import { useEffect, useId, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCompactOperationalTimestamp, formatOperationalTimestamp } from "@/lib/datetime";
import { workingOpportunityReference } from "@/modules/opportunities/working-state";
import {
  CLOSURE_REASONS,
  OPPORTUNITY_STATUSES,
  STATUS_VALUE,
  type OpportunityStatus,
  type OperationalChange,
} from "@/modules/opportunities/operations";
import {
  workspaceResearch,
  type OpportunityWorkspaceData,
} from "@/modules/opportunities/workspace-view";
import {
  useOpportunityWorkspace,
  type WorkspaceActions,
} from "./use-workspace";
import recordStyles from "@/components/workspace/record-tabs.module.css";
import { OpportunityRecordHeader } from "./record-header";
import { useOpportunityApplicationAction } from "./application-action";
import { OpportunityNotes } from "./notes";
import styles from "./workspace.module.css";
import { StandingSelect, StandingStatus } from "./standing-select";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";
import { OpportunityOverview } from "./overview";

import {
  StandingStrip,
  StripField,
  recordPageClassName,
  recordSectionHeading,
} from "@/components/workspace/record-presentation";

const quiet =
  "group inline-flex min-h-8 items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] hover:text-[#0B5E58] focus-visible:outline-[#0F766E]";
const arrow = (
  <ArrowRight
    className="size-3.5 transition-transform group-hover:translate-x-0.5"
    strokeWidth={1.75}
    aria-hidden
  />
);
export function OpportunityWorkspace({
  noteScope,
  initial,
  actions,
  tab = "overview",
}: {
  tab?: "overview" | "activity";
  noteScope?: string;
  initial: OpportunityWorkspaceData;
  actions: WorkspaceActions;
}) {
  const [frozen, setFrozen] = useState(false);
  const [operating, setOperating] = useState(false),
    [feedback, setFeedback] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const { data, setData, unavailable } = useOpportunityWorkspace(
    initial,
    actions.read,
    operating,
  );
  const application = useOpportunityApplicationAction({
    initialApplication: data.application,
    create: () => actions.create(data.revision), check: actions.check,
    blocked: operating || unavailable || frozen || !data.editable,
    navigationBlocked: operating || unavailable,
    onLinked: () => setFrozen(true),
    onOpen: href => location.assign(href),
  });
  const [closing, setClosing] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const recordPanelId = useId();
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [initial.id]);
  const reference = workingOpportunityReference(data.context, data.state);
  const value = (id: string) =>
    reference.Business.find((row) => row.id === id)?.value ?? "";
  const historical = frozen || !!data.application;
  const research = workspaceResearch(data, now);
  const settled = !!data.research?.settled;
  const status =
    OPPORTUNITY_STATUSES.find((s) => STATUS_VALUE[s] === data.status) ?? "New";
  async function operate(change: OperationalChange) {
    if (operating || unavailable) return;
    setOperating(true);
    setFeedback("");
    try {
      const result = await actions.operate({
        expectedRevision: data.operationalRevision,
        change,
      });
      if (!result.ok) setFeedback(result.message);
      else {
        const next = await actions.read();
        if (next) setData(next);
        else setFeedback("Reload to confirm current Opportunity state.");
        setClosing(false);
      }
    } catch {
      setFeedback(
        "Couldn’t confirm the change. Reload to check current state before continuing.",
      );
    } finally {
      setOperating(false);
    }
  }
  const evidence = data.reported ?? reportedEvidence(data.enrichment.evidence, "legacy");
  const events = (data.activity ?? []).filter((row) => row.sourceType !== "note_added").map((row) => ({
    id: row.id,
    at: row.occurredAt,
    who: row.actorDisplay,
    text: row.activityLabel,
    href: row.sourceType === "application_created" ? row.destination ?? undefined : undefined,
  }));
  const recordRows = [
    ["Opportunity ID", data.id],
    ["Middesk business", data.execution?.businessId ?? "—"],
    [
      "Source",
      data.context.source === "payline_website"
        ? "Two of Swords lead form"
        : `Created in Two of Swords by ${data.context.creatorName || data.context.creatorEmail || "Former user"}`,
    ],
    ["Created", formatCompactOperationalTimestamp(data.createdAt) === null
      ? "Not available" : formatOperationalTimestamp(data.createdAt)],
    ["Last updated", formatCompactOperationalTimestamp(data.updatedAt) === null
      ? "Not available" : formatOperationalTimestamp(data.updatedAt)],
  ];
  return (
    <main className={cn(recordPageClassName, "gap-0")}>
      <OpportunityRecordHeader data={data} current={tab} action={application.action} notice={application.notice} />
      <div className={recordStyles.content}>
      {tab === "overview" ? <>
      <div className="border-b border-[#C9D1DB] pb-8">
        <StandingStrip label="Opportunity standing" className="mt-0">
          {[
            {
              label: "Status",
              child:
                data.capabilities.status && !historical ? (
                  <StandingSelect
                    label="Status"
                    value={status}
                    status
                    disabled={operating || unavailable || !!feedback}
                    options={OPPORTUNITY_STATUSES.filter(
                      (s) => s !== "Application created",
                    ).map((s) => ({ value: s, label: s }))}
                    onChange={(value) =>
                      value === "Closed"
                        ? setClosing(true)
                        : void operate({
                            kind: "status",
                            status: value as Exclude<
                              OpportunityStatus,
                              "Application created"
                            >,
                          })
                    }
                  />
                ) : (
                  <StandingStatus value={historical ? "Application created" : status} />
                ),
              meta: data.closureReason || data.application ? (
                <>
                  {data.closureReason ? <span className="block">{data.closureReason}</span> : null}
                  {data.application ? (
                    <>
                      {data.application.accessible ? (
                        <a href={`/applications/${data.application.id}`} className={cn(quiet, "w-fit")}>
                          View application{arrow}
                        </a>
                      ) : <span className="block">Application linked · Access unavailable</span>}
                      <span className="block"><span className="font-mono">{data.application.reference}</span>{data.application.status ? ` · ${data.application.status}` : ""}</span>
                    </>
                  ) : null}
                </>
              ) : null,
            },
            {
              label: "Assignee",
              child:
                data.capabilities.assign && !historical ? (
                  <StandingSelect
                    label="Assignee"
                    value={data.assigneeId ?? ""}
                    disabled={operating || unavailable || !!feedback}
                    options={[
                      { value: "", label: "Unassigned" },
                      ...(data.assigneeId &&
                      !data.people.some((p) => p.id === data.assigneeId)
                        ? [{ value: data.assigneeId, label: data.assignee }]
                        : []),
                      ...data.people.map((p) => ({
                        value: p.id,
                        label: p.name,
                      })),
                    ]}
                    onChange={(value) =>
                      void operate({
                        kind: "assignee",
                        userId: value || null,
                      })
                    }
                  />
                ) : (
                  <span className="text-[15px]">{data.assignee}</span>
                ),
            },
            {
              label: "Owner",
              child: (
                <span
                  className="block truncate text-[15px] font-medium"
                  title={data.owner}
                >
                  {data.owner}
                </span>
              ),
            },
            {
              label: "Last activity",
              child: (
                <span className="block text-[13px]">
                  Updated{" "}
                  {formatCompactOperationalTimestamp(data.updatedAt) ?? "Not available"}
                </span>
              ),
            },
          ].map((field, index) => (
            <StripField key={field.label} index={index as 0 | 1 | 2 | 3} label={field.label} meta={field.meta}>
              {field.child}
            </StripField>
          ))}
        </StandingStrip>
        {closing ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm">
              Close reason{" "}
              <select
                aria-label="Close reason"
                defaultValue=""
                disabled={operating}
                onChange={(e) => {
                  if (e.target.value)
                    void operate({
                      kind: "status",
                      status: "Closed",
                      reason: e.target
                        .value as (typeof CLOSURE_REASONS)[number],
                    });
                }}
                className="ml-2 rounded border p-2"
              >
                <option value="" disabled>
                  Choose a reason
                </option>
                {CLOSURE_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <button onClick={() => setClosing(false)} className={quiet}>
              Cancel
            </button>
          </div>
        ) : null}
        {feedback || unavailable ? (
          <p role="alert" className="text-[13px] text-[#B4472E]">
            {feedback ||
              "Current authority could not be refreshed. Reload before continuing."}
            <a href={`/opportunities/${data.id}`} className="ml-2 underline">
              Reload Opportunity
            </a>
          </p>
        ) : null}
      </div>
      <div className="flex flex-col divide-y divide-[#EEF2F6] border-b border-[#C9D1DB]">
        {!settled && !historical ? <div role="status" className="py-8 text-[15px] leading-relaxed text-[#536170]">
          {research.label ? <p className={cn(styles.pulse, "text-[13px] font-medium text-[#0F766E]")}>{research.label}</p> : null}
          <p className="font-medium text-[#172033]">{research.primary}</p><p>{research.supporting}</p>
        </div> : research.supporting ? <p className="pt-6 text-[13px] text-[#66727F]">{research.supporting}</p> : null}
        <OpportunityOverview data={data} evidence={evidence} load={actions.evidence} />
        <OpportunityNotes
          key={noteScope}
          noteScope={noteScope}
          embedded
          variant="notes"
          events={events}
          opportunityId={data.id}
          name={value("business_legal_name")}
          notes={data.notes}
          editable={data.editable && !historical}
          applicationHref={
            data.application?.accessible
              ? `/applications/${data.application.id}`
              : undefined
          }
          saveAction={actions.note}
        />
        <section aria-label="Record details" className="flex flex-col py-8">
          <div>
            <h2>
              <button type="button" aria-expanded={recordOpen} aria-controls={recordPanelId}
                onClick={() => setRecordOpen((open) => !open)}
                className={cn(recordSectionHeading, "group -mx-1 inline-flex items-center gap-1.5 rounded px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40")}>
                Record details
                <ChevronDown className={cn("size-4 text-[#8A95A3] transition-transform group-hover:text-[#36424F]", recordOpen && "rotate-180")} strokeWidth={1.75} aria-hidden />
              </button>
            </h2>
            <p className="mt-1 text-[13px] text-[#66727F]">IDs, source and timestamps</p>
          </div>
          <dl id={recordPanelId} hidden={!recordOpen} className={cn("mt-2 grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[180px_1fr]", recordOpen ? "grid" : "hidden")}>
            {recordRows.map(([label, v]) => (
              <div key={label} className="contents">
                <dt className="text-[13px] text-[#66727F]">{label}</dt>
                <dd
                  className={cn(
                    "break-words text-[14px] text-[#172033]",
                    label.includes("ID") && "font-mono text-[13px]",
                  )}
                >
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      </> : <OpportunityNotes key={noteScope} noteScope={noteScope} embedded variant="feed"
        events={events} opportunityId={data.id} name={value("business_legal_name")} notes={data.notes}
        editable={data.editable && !historical} applicationHref={data.application?.accessible ? `/applications/${data.application.id}` : undefined}
        saveAction={actions.note} />}
      </div>
    </main>
  );
}
