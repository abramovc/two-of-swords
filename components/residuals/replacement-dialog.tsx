"use client";
// ReplaceForm/UploadLine and history composition from pinned3e0e901.
import { useId, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogCancel,
  dialogPrimaryClass,
  dialogSecondaryClass,
} from "./pinned/dialog";
import {
  eyebrowClass,
  focusRing,
  quietButton,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";
import {
  monthHref,
  sourceUploadFormats,
  ORIGINAL_MAX_BYTES,
  type SourceView,
  type RevisionView,
} from "@/modules/residuals/intake-contracts";
import type {
  ReplacementSummary,
  ReplacementDetail,
} from "@/modules/residuals/replacement-contracts";
import {
  formatUsd,
  decimalText,
  fromCents,
  asPercent,
} from "@/modules/residuals/decimal";
import { errorText, type SaveResult } from "./save-state";
const percent = (value: string) => `${asPercent(value)}%`;
const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;
const money = (v: string | null) => (v === null ? "Unknown" : formatUsd(v));
const cents = (v: string | null) =>
  v === null ? "Unknown" : formatUsd(decimalText(fromCents(v)));
export function ReplacementDialog({
  source,
  revision,
  month,
  onClose,
  onSaved,
}: {
  source: SourceView;
  revision: RevisionView;
  month: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const id = useId(),
    router = useRouter(),
    pending = useRef<FormData | null>(null);
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const [generation, setGeneration] = useState(revision.generation);
  const [comparison, setComparison] = useState<ReplacementSummary | null>(null);
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [next, setNext] = useState<{ name: string; size?: number } | null>(null);
  const [duplicate, setDuplicate] = useState<{
    id: string;
    name: string;
    committed: boolean;
  } | null>(null);
  const [detail, setDetail] = useState<{
    rows: ReplacementDetail[];
    total: number;
    offset: number;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const data = (operation: string) => {
    const f = new FormData();
    f.set("operation", operation);
    f.set("requestId", crypto.randomUUID());
    f.set("revisionId", revision.id);
    f.set("sourceId", source.id);
    f.set(
      "expectedGeneration",
      String(Math.max(generation, revision.generation)),
    );
    return f;
  };
  const post = async (f: FormData): Promise<SaveResult> => {
    try {
      return await (
        await fetch(`${monthHref(month)}/replacements`, {
          method: "POST",
          body: f,
        })
      ).json();
    } catch {
      return { ok: false, error: "unconfirmed" };
    }
  };
  const run = async (f: FormData) => {
    pending.current = f;
    setBusy(true);
    setStatus(
      f.get("operation") === "confirm"
        ? "Saving replacement…"
        : "Validating replacement and calculating impact…",
    );
    const r = await post(f);
    setBusy(false);
    if (!r.ok) {
      setStatus(errorText(r.error));
      if (r.error !== "unconfirmed") {
        pending.current = null;
        setComparison(null);
        router.refresh();
      }
      return;
    }
    pending.current = null;
    if (typeof r.value.generation === "number")
      setGeneration(r.value.generation);
    if (f.get("operation") === "confirm") {
      // Calculation state belongs to the refreshed month banner, so this receipt
      // acknowledgment cannot contradict a later successful recovery.
      onSaved("Replacement saved. Earlier files remain in history.");
      return;
    }
    if (r.value.duplicate) {
      setDuplicate({
        id: String(r.value.artifactId),
        name: String(r.value.filename),
        committed: r.value.status === "committed",
      });
      setStatus(
        String(r.value.reason ?? "This file is already retained. Review its upload status before retrying."),
      );
      router.refresh();
      return;
    }
    setDuplicate(null);
    setCandidateId(String(r.value.candidateId));
    setComparison((r.value.comparison ?? null) as ReplacementSummary | null);
    setDetail(null);
    setStatus(
      r.value.comparison
        ? "Comparison ready. Nothing is replaced until you confirm."
        : String(
            r.value.reason ??
              "Original retained. Validation needs attention; nothing was replaced.",
          ),
    );
    router.refresh();
  };
  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCandidateId(null);
    setComparison(null);
    setDuplicate(null);
    setDetail(null);
    setNext({ name: file.name, size: file.size });
    if (!file.size || file.size > ORIGINAL_MAX_BYTES) {
      setStatus("Choose a supported original up to 4 MB.");
      return;
    }
    const f = data("upload");
    f.set("file", file);
    await run(f);
  };
  const review = async (candidate: string) => {
    const retained = revision.candidates.find(c => c.id === candidate);
    setNext(retained ? { name: retained.filename } : null);
    setDuplicate(null);
    setComparison(null);
    setDetail(null);
    setCandidateId(null);
    const f = data("review");
    f.set("candidateId", candidate);
    await run(f);
  };
  const details = async (offset: number) => {
    if (!comparison) return;
    setChecking(true);
    const f = data("detail");
    f.set("preparationId", comparison.preparationId);
    f.set("offset", String(offset));
    const r = await post(f);
    setChecking(false);
    if (r.ok)
      setDetail({
        rows: r.value.rows as ReplacementDetail[],
        total: Number(r.value.total),
        offset,
      });
    else setStatus(errorText(r.error));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent size="form">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            if (pending.current) {
              void run(pending.current);
              return;
            }
            if (!comparison) {
              setStatus("Choose and validate the replacement file.");
              return;
            }
            const f = data("confirm");
            f.set("preparationId", comparison.preparationId);
            f.set("expectedGeneration", String(comparison.generation));
            void run(f);
          }}
        >
          <DialogHeader>
            <DialogTitle>Replace {source.provider} file</DialogTitle>
            <DialogDescription>
              The current file stays in history. The replacement needs
              validation before approval.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-xl border border-[#E5EAF0] px-5 py-4 text-[13px] sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <dt className={eyebrowClass}>Current</dt>
                <dd className="break-all font-mono text-[12px] text-[#172033]">
                  {source.filename}
                </dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className={eyebrowClass}>
                  <label htmlFor={`${id}-file`}>Replacement</label>
                </dt>
                <dd className="flex flex-col gap-1">
                  <input
                    id={`${id}-file`}
                    type="file"
                    disabled={busy || !!pending.current}
                    accept={sourceUploadFormats(source)
                      .map((f) => `.${f}`)
                      .join(",")}
                    onChange={choose}
                    className={cn(
                      "text-[12px] text-[#3A4655] file:mr-2 file:rounded-[6px] file:border file:border-[#C9D1DB] file:bg-white file:px-2 file:py-1 file:text-[12px]",
                      focusRing,
                    )}
                  />
                  {next && (
                    <span className="break-all text-[12px] text-[#66727F]">
                      {next.name}{next.size !== undefined ? ` · ${size(next.size)}` : ""}
                    </span>
                  )}
                  {comparison && !next && (
                    <span className="break-all font-mono text-[12px] text-[#66727F]">
                      {comparison.newFile}
                    </span>
                  )}
                  {duplicate && (
                    <span className="text-[12px] text-[#B45309]">
                      Identical to {duplicate.name}
                      {duplicate.id === source.artifactId ? (
                        " · current file"
                      ) : duplicate.committed ? (
                        <button
                          type="button"
                          disabled={busy}
                          className={quietButton}
                          onClick={() => {
                            const f = data("retain");
                            f.set("artifactId", duplicate.id);
                            void run(f);
                          }}
                        >
                          Review retained original
                        </button>
                      ) : (
                        " · finish the pending upload first"
                      )}
                    </span>
                  )}
                  {revision.candidates
                    .filter(
                      (c) => c.sourceId === source.id && c.id !== candidateId,
                    )
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={busy || !!pending.current}
                        className={cn(
                          quietButton,
                          "justify-start break-all text-left text-[12px]",
                        )}
                        onClick={() => review(c.id)}
                      >
                        Review retained {c.filename} · {new Date(c.receivedAt).toLocaleString()}
                      </button>
                    ))}
                </dd>
              </div>
            </dl>
            <div className="flex flex-col gap-1.5 text-[13px]">
              <span className="font-medium text-[#172033]">
                Revenue and earnings impact
              </span>
              {comparison ? (
                <>
                  <span className="text-[12px] leading-relaxed text-[#66727F]">
                    Whole-month before and after, using reporting-month terms.
                    Nothing is replaced until you confirm.
                  </span>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
                    <div>
                      <dt>Known revenue</dt>
                      <dd>
                        {money(comparison.beforeRevenue)} →{" "}
                        {money(comparison.afterRevenue)} · Change{" "}
                        {money(comparison.revenueDelta)}
                      </dd>
                    </div>
                    <div>
                      <dt>Known earnings</dt>
                      <dd>
                        {cents(comparison.beforeEarningsCents)} →{" "}
                        {cents(comparison.afterEarningsCents)} · Change{" "}
                        {cents(comparison.earningsDeltaCents)}
                      </dd>
                    </div>
                  </dl>
                  <span className="text-[12px] text-[#66727F]">
                    Accounts: {comparison.added} added · {comparison.removed}{" "}
                    removed · {comparison.changed} changed
                    {comparison.unidentified
                      ? ` · ${comparison.unidentified} unidentified groups`
                      : ""}
                    .
                  </span>
                  {(comparison.unknownRevenue ||
                    comparison.unknownEarnings) && (
                    <p className="text-[12px] leading-relaxed text-[#B45309]">
                      {comparison.unknownRevenue
                        ? "Revenue includes unknown or unvalidated inputs. "
                        : ""}
                      {comparison.unknownEarnings
                        ? "Earnings impact is not fully known. "
                        : ""}
                      Shown changes compare known amounts only.
                    </p>
                  )}
                </>
              ) : (
                <span className="text-[12px] leading-relaxed text-[#66727F]">
                  Available after validation. Nothing is replaced until you
                  confirm.
                </span>
              )}
              <details
                className="group"
                onToggle={(e) => {
                  if (e.currentTarget.open && !detail && !checking)
                    void details(0);
                }}
              >
                <summary
                  className={cn(
                    "cursor-pointer rounded-sm text-[12px] font-medium text-[#0F766E]",
                    focusRing,
                  )}
                >
                  Row detail
                </summary>
                {!comparison ? (
                  <p className="pt-1.5 text-[12px] leading-relaxed text-[#66727F]">
                    Current: {source.reportScope}, {source.mapping.field}.
                    Replacement: row comparison available after validation.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 pt-1.5 text-[12px] text-[#66727F]">
                    <p>
                      Exact source amounts and associations; repeated financial
                      lines remain separate. Known earnings above include
                      whole-month terms and rounding.
                    </p>
                    {checking && <p role="status">Loading row detail…</p>}
                    {detail?.rows.map((r, i) => (
                      <div
                        key={i}
                        className="min-w-0 break-words border-b border-[#EEF2F6] pb-2"
                      >
                        <span className="font-medium text-[#172033]">
                          {r.side} · {r.state} · {r.identity}
                        </span>
                        <div className="whitespace-pre-wrap font-mono">
                          {r.line.coordinate} ·{" "}
                          {r.line.amount ?? "Unknown amount"}
                          <br />
                          {JSON.stringify(r.line.identifiers)}
                          <br />
                          Account {r.line.accountId ?? "Unresolved"} · Merchant{" "}
                          {r.line.merchantId ?? "Unresolved"}
                          <br />
                          {JSON.stringify(r.line.sourcePeriod)}
                        </div>
                        <div className="mt-2 flex flex-col gap-2">
                          <span className="font-medium text-[#172033]">
                            Reporting-month terms
                          </span>
                          {r.line.calculationIssues?.map((issue) => (
                            <p key={issue}>{issue}</p>
                          ))}
                          {!r.line.terms?.length && (
                            <p>
                              No applicable recipient terms are evidenced for
                              this line.
                            </p>
                          )}
                          {r.line.terms?.map((term) => (
                            <div
                              key={`${term.recipientId}:${term.scheduleId}`}
                              className="break-words"
                            >
                              <p className="font-medium text-[#172033]">
                                {term.recipientName} · {term.component}
                              </p>
                              <p>
                                {!term.values
                                  ? "Applicable terms unknown"
                                  : term.values.mode === "fixed"
                                    ? `${cents(term.values.monthly_cents)} per business month; counted once per recipient/business/month, not per account or financial line.`
                                    : term.values.mode === "no_residual"
                                      ? "Explicit no downstream residual"
                                      : term.values.mode === "percent"
                                        ? `${percent(term.values.rate!)} of Two of Swords top-line revenue`
                                        : term.values.mode === "risk_rates"
                                          ? `Risk shares: low ${percent(term.values.low_rate!)}, moderate ${percent(term.values.moderate_rate!)}, high ${percent(term.values.high_rate!)}. Risk: ${term.riskTier ?? "Unknown"}; applied share: ${term.appliedRate === null ? "Unknown" : percent(term.appliedRate)}.`
                                          : "Applicable agreement unknown"}
                              </p>
                              <p>
                                {term.values?.mode === "fixed"
                                  ? "Business-month earnings"
                                  : "Precise earnings for this line"}
                                : {term.knownEarnings ?? "Unknown"}.{" "}
                                {term.issue}
                              </p>
                              <p className="break-all text-[11px]">
                                Effective{" "}
                                {term.effectiveMonth?.slice(0, 7) ?? "Unknown"}{" "}
                                · Term {term.termVersionId ?? "Not set"}
                                {term.agreementVersionId
                                  ? ` · Agreement ${term.agreementVersionId}`
                                  : ""}
                                {term.changeId
                                  ? ` · Draft change ${term.changeId}`
                                  : ""}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                    {comparison.rowCount > 0 && (
                      <span className="flex items-center gap-2">
                        {detail
                          ? `${detail.offset + 1}–${Math.min(detail.offset + 20, detail.total)} of ${detail.total} lines`
                          : `${comparison.rowCount} lines`}
                        <button
                          type="button"
                          className={quietButton}
                          disabled={checking || !detail || detail.offset === 0}
                          onClick={() =>
                            details(Math.max(0, (detail?.offset ?? 0) - 20))
                          }
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          className={quietButton}
                          disabled={
                            checking ||
                            !detail ||
                            detail.offset + 20 >= detail.total
                          }
                          onClick={() => details((detail?.offset ?? 0) + 20)}
                        >
                          Next
                        </button>
                      </span>
                    )}
                  </div>
                )}
              </details>
            </div>
            {status && (
              <p
                role="status"
                className="text-[12px] leading-relaxed text-[#66727F]"
              >
                {status}
              </p>
            )}
            {pending.current && !busy && (
              <button
                type="button"
                className={quietButton}
                onClick={() => pending.current && run(pending.current)}
              >
                Check saved state / retry exact request
              </button>
            )}
            {candidateId && !busy && !pending.current && (
              <button
                type="button"
                className={quietButton}
                onClick={() => review(candidateId)}
              >
                Refresh comparison
              </button>
            )}
          </DialogBody>
          <DialogFooter>
            <DialogCancel disabled={busy} onClick={onClose}>
              Cancel
            </DialogCancel>
            <button
              type="submit"
              disabled={busy || !comparison || !!pending.current}
              className={dialogPrimaryClass}
            >
              Replace file
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function SourceHistoryDialog({
  source,
  month,
  onClose,
}: {
  source: SourceView;
  month: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="confirm">
        <DialogHeader>
          <DialogTitle>{source.provider} files</DialogTitle>
          <DialogDescription>
            Earlier uploads are kept, never overwritten.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="py-3">
          <ul className="flex flex-col divide-y divide-[#EEF2F6] text-[13px]">
            {[
              {
                artifactId: source.artifactId!,
                filename: source.filename!,
                sizeBytes: source.sizeBytes!,
                receivedAt: source.receivedAt!,
                replacedAt: null,
                actor: null,
              },
              ...source.previous,
            ].map((u, i) => (
              <li
                key={`${u.artifactId}:${i}`}
                className="flex flex-col gap-0.5 py-2.5"
              >
                <a
                  href={`${monthHref(month)}/originals/${u.artifactId}/download`}
                  className={cn(
                    "break-all font-mono text-[12px] text-[#172033] hover:underline",
                    focusRing,
                  )}
                >
                  {u.filename}
                </a>
                <span className="text-[12px] text-[#66727F]">
                  {i === 0
                    ? "Current"
                    : `Replaced ${new Date(u.replacedAt!).toLocaleString()} by ${u.actor}`}{" "}
                  · {new Date(u.receivedAt).toLocaleString()} ·{" "}
                  {size(Number(u.sizeBytes))}
                </span>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            className={dialogSecondaryClass}
          >
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
