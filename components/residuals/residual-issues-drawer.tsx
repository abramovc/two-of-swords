"use client";
import { MonthMerchantLink } from "./month-return";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { reviewCalculationAction } from "@/modules/residuals/approval-actions";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import {
  sum,
  usd,
  earningsFor,
} from "@/modules/residuals/results-presentation";
import {
  reviewTasks,
  evidencedAccount,
  type AccountTask,
} from "@/modules/residuals/review-tasks";
import { decisionScope } from "@/modules/residuals/resolution-contracts";
import { historyLabel } from "@/modules/residuals/month-workspace-presentation";
import { sourceTreatmentLabel } from "@/modules/residuals/other-processors";
import { decimal } from "@/modules/residuals/decimal";
import { DrawerList, DrawerSection } from "./residual-month-shared";
import { ResolveDialog } from "./residual-resolve-dialog";
import { DuplicateReview } from "./duplicate-review";
import { SheetHeader, SheetTitle, SheetDescription } from "./pinned/sheet";
import {
  quietButton,
  primaryButton,
  hintClass,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";
export function IssuesDrawer({
  result: r,
  onOpenFiles,
  onEditTerms,
  onFinalReview,
  onPendingChange,
  locked,
  conflictPanel,
  conflictMerchantId,
}: {
  result: ResidualResult;
  onOpenFiles: (id?: string) => void;
  onEditTerms: (id: string, mode?: "conflict" | "allocation") => void;
  onFinalReview: () => void;
  onPendingChange: (pending: boolean) => void;
  locked: boolean;
  conflictPanel?: React.ReactNode;
  conflictMerchantId?: string;
}) {
  const router = useRouter(),
    [resolving, setResolving] = useState<string | null>(null),
    [reviewStatus, setReviewStatus] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const pendingReviews = useRef<
    Parameters<typeof reviewCalculationAction>[0][] | null
  >(null);
  const editable = r.status === "draft",
    tasks = reviewTasks(r);
  const allocation = r.evidence.filter((l) =>
    r.summary.issues.some(
      (i) =>
        i.contributionId === l.id && i.reason !== "Source amount is unknown",
    ),
  );
  const duplicateZeros = tasks.duplicates
    .flatMap((t) => t.lines)
    .filter((l) => {
      const c = r.summary.contributions.find((c) => c.id === l.id);
      return c?.amount != null && decimal(c.amount).units === BigInt(0);
    });
  async function reviewGroup() {
    pendingReviews.current ??= (r.reviewRequired ?? []).map((merchantId) => ({
      requestId: crypto.randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
      calculationRequestId: r.calculationRequestId,
      dependencyDigest: r.dependencyDigest,
      merchantId,
    }));
    onPendingChange(true);
    try {
      while (pendingReviews.current.length) {
        const saved = await reviewCalculationAction(pendingReviews.current[0]);
        if (!saved.ok) {
          setReviewStatus(
            "Review not confirmed. Refresh to check current results before continuing.",
          );
          if (saved.error !== "unconfirmed") pendingReviews.current = null;
          return;
        }
        pendingReviews.current.shift();
      }
      pendingReviews.current = null;
      setConfirmed(false);
      setReviewStatus(
        "Listed changes reviewed.",
      );
    } catch {
      setReviewStatus(
        "Outcome unconfirmed. Check the same review before continuing.",
      );
    } finally {
      onPendingChange(false);
      router.refresh();
    }
  }
  const item = (
    task: AccountTask,
    kind: "match" | "amount" | "setup" | "duplicate",
  ) => {
    const { lines, key } = task,
      first = lines[0],
      merchant = r.merchants.find((m) => m.id === first.merchantId),
      candidate = kind === "match" ? evidencedAccount(r, lines) : null;
    const contribution = lines.map((l) =>
      r.summary.contributions.find((c) => c.id === l.id),
    );
    const included = contribution.filter((c) => c?.included),
      known = sum(included.map((c) => c?.amount ?? null)),
      unknown = included.filter((c) => c?.amount === null).length;
    const action =
      kind === "match"
        ? candidate
          ? `Use ${r.merchants.find((m) => m.id === candidate.merchantId)?.name ?? "existing Merchant"}`
          : "Find Merchant"
        : kind === "amount"
          ? "Enter amount"
          : kind === "setup"
            ? "Review setup"
            : "Compare sources";
    const active = `${kind}-${key}`;
    return (
      <li key={active} className="flex flex-col gap-3 py-2.5">
        <div className="flex items-start justify-between gap-4">
          <span className="flex min-w-0 flex-col gap-0.5">
            {merchant && (
              <span className="text-[14px] font-medium text-[#172033]">
                {merchant.name}
              </span>
            )}
            <span className="text-[14px] text-[#172033]">
              {first.provider} {first.accountKind}{" "}
              <span className="break-all font-mono text-[12px] text-[#3A4655]">
                {first.identifier}
              </span>
            </span>
            <span className="text-pretty text-[13px] text-[#3A4655]">
              {kind === "match"
                ? "Merchant connection needs review."
                : kind === "amount"
                  ? "Source amount unknown."
                  : kind === "duplicate"
                    ? "Possible duplicate revenue."
                    : task.reasons.join(" · ")}
            </span>
            <span className="text-[12px] text-[#66727F]">
              {included.length
                ? `${known === null ? "Revenue unknown" : `Included revenue ${usd(known)}`}${known !== null && unknown ? ` · ${unknown} amount${unknown === 1 ? "" : "s"} unknown` : ""}`
                : "Revenue not included"}{" "}
              ·{" "}
              {kind === "match" || kind === "setup" || kind === "amount"
                ? "Partner earnings may be incomplete."
                : `Partner earnings ${usd(earningsFor(r, lines, first.merchantId ?? "").value)}`}
            </span>
          </span>
          <button
            type="button"
            className={cn(quietButton, "shrink-0")}
            disabled={locked}
            aria-expanded={resolving === active}
            onClick={() => setResolving(resolving === active ? null : active)}
          >
            {action}
          </button>
        </div>
        <details>
          <summary className="cursor-pointer text-[12px] text-[#66727F]">
            Source details · {lines.length} row{lines.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-2 text-[12px] text-[#66727F]">
            {lines.map((l) => (
              <li key={l.id}>
                {r.sources.find((s) => s.id === l.sourceId)?.filename ??
                  "Source file"}{" "}
                · {l.coordinate} ·{" "}
                {usd(
                  r.summary.contributions.find((c) => c.id === l.id)?.amount ??
                    null,
                )}
              </li>
            ))}
          </ul>
        </details>
        {resolving === active && (
          <div className="flex flex-col gap-4 rounded-[8px] border border-[#E3E8EE] px-3 py-3">
            {kind === "setup" && first.merchantId ? (
              <>
                <MonthMerchantLink
                  className={quietButton}
                  id={first.merchantId}
                  tab="economics"
                >
                  Review continuing setup and Risk
                </MonthMerchantLink>
                <button
                  type="button"
                  className={quietButton}
                  onClick={() => onEditTerms(first.merchantId!, "allocation")}
                >
                  Review this month’s allocation
                </button>
              </>
            ) : kind === "amount" || kind === "duplicate" ? (
              lines.map((l) => (
                <div key={l.id} className="flex flex-col gap-2">
                  <span className="text-[12px] text-[#66727F]">
                    {l.coordinate}
                  </span>
                  <ResolveDialog
                    result={r}
                    lines={[l]}
                    kind={kind === "amount" ? "amount" : "allocation"}
                    intent={kind === "duplicate" ? "source" : undefined}
                    onCancel={() => setResolving(null)}
                    onPendingChange={onPendingChange}
                    onEditTerms={onEditTerms}
                  />
                </div>
              ))
            ) : (
              <ResolveDialog
                result={r}
                lines={lines}
                kind="allocation"
                intent="match"
                suggestedAccount={candidate ?? undefined}
                onCancel={() => setResolving(null)}
                onPendingChange={onPendingChange}
                onEditTerms={onEditTerms}
              />
            )}
          </div>
        )}
      </li>
    );
  };
  if (!editable) return <RecordedLimitations result={r} />;
  return (
    <>
      <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
        <SheetTitle className="text-[17px] font-medium text-[#172033]">
          Issues
        </SheetTitle>
        <SheetDescription className="text-pretty text-[13px] text-[#66727F]">
          {tasks.summary}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-7 px-5 py-5">
        {(!!tasks.files.length || !!tasks.sourceCoverage.length) && (
          <DrawerSection
            title={`Missing files${tasks.files.length ? ` · ${tasks.files.length}` : ""}${tasks.sourceCoverage.length ? ` · ${tasks.sourceCoverage.length} source coverage check${tasks.sourceCoverage.length === 1 ? "" : "s"}` : ""}`}
            note="Upload each expected revenue file or record why it is not expected. Selected files needing validation remain tasks."
          >
            <DrawerList>
              {tasks.files.map((s) => (
                <li
                  key={s.id}
                  className="flex items-start justify-between gap-4 py-3"
                >
                  <span className="text-pretty text-[14px] text-[#172033]">
                    {s.provider} · {s.reportScope}
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    className={cn(quietButton, "h-8 shrink-0 px-2.5")}
                    onClick={() => onOpenFiles(s.id)}
                  >
                    Upload file
                  </button>
                </li>
              ))}
            </DrawerList>
            {tasks.sourceCoverage.map((merchantId) => (
              <div key={merchantId ?? "source-coverage"} className="flex flex-col gap-2">
                <p className="text-[14px] text-[#172033]">
                  {r.merchants.find((m) => m.id === merchantId)?.name ?? "Merchant"}
                  {" · Check source revenue"}
                </p>
                <p className={hintClass}>
                  Monthly payout recorded.
                </p>
                <button type="button" disabled={locked}
                  className={cn(quietButton, "self-start")}
                  onClick={() => onOpenFiles()}>
                  Review source files
                </button>
              </div>
            ))}
          </DrawerSection>
        )}
        {!!tasks.matching.length && (
          <DrawerSection title={`Match accounts · ${tasks.matching.length}`}>
            <DrawerList>
              {tasks.matching.map((t) => item(t, "match"))}
            </DrawerList>
          </DrawerSection>
        )}
        {!!tasks.amounts.length && (
          <DrawerSection
            title={`Missing amounts · ${tasks.amounts.length} account${tasks.amounts.length === 1 ? "" : "s"}`}
          >
            <DrawerList>
              {tasks.amounts.map((t) => item(t, "amount"))}
            </DrawerList>
          </DrawerSection>
        )}
        {(!!tasks.setup.length || !!tasks.business.length) && (
          <DrawerSection
            title={`Check Partner setup · ${tasks.setup.length} account${tasks.setup.length === 1 ? "" : "s"}${tasks.business.length ? ` · ${tasks.business.length} monthly checks` : ""}`}
          >
            <DrawerList>{tasks.setup.map((t) => item(t, "setup"))}</DrawerList>
            {tasks.business.map((reason) => (
              <div key={reason} className="flex flex-col gap-2">
                <p className={hintClass}>{reason}</p>
                {[
                  ...new Set(
                    r.recipients
                      .flatMap((p) => p.detail.lines)
                      .filter(
                        (l) =>
                          l.contributionId === null &&
                          l.merchantId &&
                          l.issue === reason,
                      )
                      .map((l) => l.merchantId),
                  ),
                ].map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={locked}
                    className={cn(quietButton, "self-start")}
                    onClick={() => onEditTerms(id, "allocation")}
                  >
                    Review setup ·{" "}
                    {r.merchants.find((m) => m.id === id)?.name ?? "Merchant"}
                  </button>
                ))}
              </div>
            ))}
          </DrawerSection>
        )}
        {!!tasks.duplicates.length && (
          <DrawerSection
            title={`Check duplicate revenue · ${tasks.duplicates.length} account${tasks.duplicates.length === 1 ? "" : "s"}`}
          >
            <DrawerList>
              {tasks.duplicates.map((t) => item(t, "duplicate"))}
            </DrawerList>
            {duplicateZeros.length > 1 &&
              (resolving === "duplicates" ? (
                <DuplicateReview
                  result={r}
                  lines={duplicateZeros}
                  onCancel={() => setResolving(null)}
                  onPendingChange={onPendingChange}
                />
              ) : (
                <button
                  className={cn(quietButton, "self-start")}
                  disabled={locked}
                  onClick={() => setResolving("duplicates")}
                >
                  Review zero-dollar duplicates together
                </button>
              ))}
          </DrawerSection>
        )}
        {!!tasks.changed.length && (
          <DrawerSection
            title={`Review changed payouts · ${tasks.changed.length} Merchant${tasks.changed.length === 1 ? "" : "s"}`}
          >
            {conflictPanel}
            <DrawerList>
              {tasks.changed.map((id) => (
                <li key={id} className="flex flex-col gap-3 py-3">
                  <span className="text-[14px] font-medium text-[#172033]">
                    {r.merchants.find((m) => m.id === id)?.name ?? "Merchant"}
                  </span>
                  {[
                    ...new Map(
                      r.history
                        .filter((h) => h.input.merchantId === id && h.reason)
                        .map((h) => [`${historyLabel(h)}:${h.reason}`, h]),
                    ).values(),
                  ]
                    .slice(-3)
                    .map((h) => (
                      <p key={h.id} className={hintClass}>
                        {historyLabel(h)} · {h.reason}
                      </p>
                    ))}
                  {r.termConflicts.includes(id) ? (
                    <>
                      {id !== conflictMerchantId && (
                        <button
                          className={cn(quietButton, "self-start")}
                          disabled={locked}
                          onClick={() => onEditTerms(id, "conflict")}
                        >
                          Review changes
                        </button>
                      )}
                      <p className={hintClass}>
                        Terms changed. Resolve changes and recalculate before reviewing payouts.
                      </p>
                    </>
                  ) : (
                    <details>
                      <summary className="cursor-pointer text-[13px] text-[#0F766E]">
                        Review changes
                      </summary>
                      {(() => {
                        const change = r.payoutReviews?.find(
                          (c) => c.merchantId === id,
                        );
                        return (
                          <div className="mt-3 grid gap-4 text-[13px] sm:grid-cols-2">
                            {(["before", "after"] as const).map((side) => (
                              <div key={side}>
                                <p className="text-[11px] text-[#66727F]">
                                  {side === "before"
                                    ? `Before · ${change?.beforeAt ? new Date(change.beforeAt).toLocaleString() : "prior result unavailable"}`
                                    : "After · current calculation"}
                                </p>
                                {change?.[side]?.map((p) => (
                                  <p
                                    key={p.payeeId}
                                    className="mt-1 text-[#172033]"
                                  >
                                    {r.partners.find((n) => n.id === p.payeeId)
                                      ?.name ?? "Recorded recipient"}{" "}
                                    · {p.rates.join(" / ")} · {usd(p.amount)}
                                    {p.incomplete ? " · incomplete" : ""}
                                  </p>
                                ))}
                                {change?.[side]?.length === 0 && (
                                  <p>No recipient payout recorded.</p>
                                )}
                              </div>
                            ))}
                            <p className={cn(hintClass, "sm:col-span-2")}>
                              Includes monthly adjustments; before monthly rounding per recipient.
                            </p>
                          </div>
                        );
                      })()}
                    </details>
                  )}
                </li>
              ))}
            </DrawerList>
            {!!r.reviewRequired?.length &&
              r.current &&
              !r.termConflicts.length && (
                <>
                  <label className="flex items-start gap-2.5 text-[13px] text-[#172033]">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={locked}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    I reviewed the listed recipient, rate and payout changes.
                  </label>
                  <button
                    type="button"
                    disabled={locked || (!confirmed && !pendingReviews.current)}
                    className={cn(primaryButton, "self-start")}
                    onClick={() => void reviewGroup()}
                  >
                    {pendingReviews.current
                      ? "Check remaining reviews"
                      : "Mark listed changes reviewed"}
                  </button>
                </>
              )}
            <p role="status" className={hintClass}>
              {reviewStatus}
            </p>
          </DrawerSection>
        )}
        {!r.current && (
          <DrawerSection
            title="Calculation needs updating"
            note="Use Retry calculation in the month header after resolving changed terms. Saved previews are not current results."
          />
        )}
        {!tasks.files.length &&
          !tasks.sourceCoverage.length &&
          !tasks.matching.length &&
          !tasks.amounts.length &&
          !tasks.setup.length &&
          !tasks.duplicates.length &&
          !tasks.changed.length &&
          !tasks.business.length &&
          !r.readiness.ready && (
            <DrawerSection title="Remaining readiness requirements">
              {r.readiness.blockers.map((b, i) => (
                <p key={i} className={hintClass}>
                  {b}
                </p>
              ))}
            </DrawerSection>
          )}
        {r.current && r.readiness.ready && (
          <DrawerSection
            title="Ready for final review"
          >
            <button
              type="button"
              className={cn(quietButton, "self-start")}
              onClick={onFinalReview}
            >
              Review Partner payouts and profit
            </button>
          </DrawerSection>
        )}
        <details>
          <summary className="cursor-pointer text-[14px] text-[#172033]">
            View resolved items and history
          </summary>
          <div className="mt-4 flex flex-col gap-7">
            {r.evidence.some((l) => l.catalogId === "other-processors") && (
              <details>
                <summary className="cursor-pointer text-[14px] text-[#172033]">
                  Source contribution review
                </summary>
                <DrawerList>
                  {r.evidence
                    .filter(
                      (l) =>
                        r.summary.contributions.find((c) => c.id === l.id)
                          ?.sourceTreatment,
                    )
                    .map((l) => (
                      <li
                        key={l.id}
                        className="flex flex-col gap-2 py-2.5 text-[13px]"
                      >
                        <span>
                          {l.provider} · {l.identifier} · {l.coordinate}
                        </span>
                        <span>
                          {sourceTreatmentLabel(
                            r.summary.contributions.find((c) => c.id === l.id)
                              ?.sourceTreatment,
                          )}
                        </span>
                        {resolving !== `source-${l.id}` ? (
                          <button
                            type="button"
                            className={cn(quietButton, "self-start")}
                            disabled={locked}
                            onClick={() => setResolving(`source-${l.id}`)}
                          >
                            Review source treatment
                          </button>
                        ) : (
                          <ResolveDialog
                            result={r}
                            lines={[l]}
                            kind="allocation"
                            onPendingChange={onPendingChange}
                            onCancel={() => setResolving(null)}
                            onEditTerms={onEditTerms}
                          />
                        )}
                      </li>
                    ))}
                </DrawerList>
              </details>
            )}
            <details>
              <summary className="cursor-pointer text-[14px] text-[#172033]">
                Current dispositions · {r.decisions.length}
              </summary>
              <DrawerList>
                {r.decisions.map((d) => {
                  const l = r.evidence.find((l) => l.id === d.contribution_id);
                  return (
                    <li
                      key={d.id}
                      className="flex flex-col gap-1 py-2.5 text-[13px]"
                    >
                      <span className="text-[#0F766E]">
                        {d.evidence.sourceReview
                          ? "Reviewed source treatment"
                          : d.kind === "exclude"
                            ? `${decisionScope(d) === "allocation" ? "Allocation" : "Revenue"} excluded`
                            : d.kind === "amount"
                              ? "Month-only revenue correction"
                              : d.kind === "no_residual"
                                ? "Explicit no downstream residual"
                                : "Persistent account link"}{" "}
                        · {l?.identifier ?? "Source"}
                      </span>
                      <span>{d.reason}</span>
                      <span className="text-[12px] text-[#66727F]">
                        {d.actor} · {d.at}
                      </span>
                      {editable && l && resolving !== d.id && (
                        <button
                          type="button"
                          className={cn(quietButton, "self-start")}
                          onClick={() => setResolving(d.id)}
                          disabled={locked}
                        >
                          Change
                        </button>
                      )}
                      {l && resolving === d.id && (
                        <ResolveDialog
                          onPendingChange={onPendingChange}
                          result={r}
                          lines={[l]}
                          kind={
                            decisionScope(d) === "revenue"
                              ? "amount"
                              : "allocation"
                          }
                          onCancel={() => setResolving(null)}
                          onEditTerms={(id) => onEditTerms(id)}
                        />
                      )}
                    </li>
                  );
                })}
              </DrawerList>
            </details>
            <details>
              <summary className="cursor-pointer text-[14px] text-[#172033]">
                Coverage
              </summary>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] tabular-nums">
                {[
                  ["Financial lines", r.evidence.length],
                  ["Allocation issues", allocation.length],
                  [
                    "Explicit no residual",
                    r.summary.contributions.filter((c) => c.noResidual).length,
                  ],
                  [
                    "Allocation excluded",
                    r.summary.contributions.filter((c) => c.allocationExcluded)
                      .length,
                  ],
                  [
                    "Revenue excluded",
                    r.summary.contributions.filter((c) => !c.included).length,
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-col">
                    <dt className="text-[12px] text-[#66727F]">{label}</dt>
                    <dd className="text-[#172033]">{value}</dd>
                  </div>
                ))}
              </dl>
            </details>
            <details>
              <summary className="cursor-pointer text-[14px] text-[#172033]">
                Not supplied
              </summary>
              <p className="mt-2 text-[13px] text-[#66727F]">
                Optional reference and comparison reports do not automatically
                block readiness. Missing comparisons remain unavailable.
              </p>
            </details>{" "}
            <DrawerSection title="Recorded history">
              <DrawerList>
                {r.history.map((h) => (
                  <li key={h.id} className="py-2 text-[12px] text-[#66727F]">
                    {historyLabel(h)} · {h.reason} · {h.actor} · {h.at}
                  </li>
                ))}
              </DrawerList>
            </DrawerSection>
          </div>
        </details>
      </div>
    </>
  );
}
function RecordedLimitations({ result: r }: { result: ResidualResult }) {
  const sourceExclusions = r.sources.filter(
    (s) => s.disposition === "excluded",
  );
  return (
    <>
      <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
        <SheetTitle className="text-[17px] font-medium text-[#172033]">
          Recorded limitations
        </SheetTitle>
        <SheetDescription className="text-[13px] text-[#66727F]">
          Approved revision {r.revision} has no unresolved approval blockers.
          Recorded exclusions and corrections remain part of this approved
          result.
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-7 px-5 py-5">
        <DrawerSection title="Recorded dispositions">
          <DrawerList>
            {sourceExclusions.map((s) => (
              <li key={s.id} className="flex flex-col gap-1 py-2.5 text-[13px]">
                <span className="text-[#172033]">
                  {s.provider} · {s.reportScope} · Source not expected this
                  month
                </span>
                <span className="text-[#66727F]">{s.reason}</span>
              </li>
            ))}
            {r.decisions.map((d) => (
              <li key={d.id} className="flex flex-col gap-1 py-2.5 text-[13px]">
                <span className="text-[#172033]">
                  {d.evidence.sourceReview
                    ? "Reviewed source treatment"
                    : d.kind === "exclude"
                      ? `${decisionScope(d) === "allocation" ? "Allocation" : "Revenue"} excluded`
                      : d.kind === "amount"
                        ? "Month-only revenue correction"
                        : d.kind === "no_residual"
                          ? "No Partner earnings"
                          : "Persistent account link"}{" "}
                  ·{" "}
                  {r.evidence.find((l) => l.id === d.contribution_id)
                    ?.identifier ?? "Source"}
                </span>
                <span>{d.reason}</span>
                <span className="text-[#66727F]">
                  {d.actor} · {d.at}
                </span>
              </li>
            ))}
          </DrawerList>
          {!sourceExclusions.length && !r.decisions.length && (
            <p className="text-[13px] text-[#66727F]">
              No exclusions or corrections recorded.
            </p>
          )}
        </DrawerSection>
        <p className="text-[12px] text-[#66727F]">
          Original source amounts remain unchanged. Unknown amounts are never
          counted as zero.
        </p>
      </div>
    </>
  );
}
