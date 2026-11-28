"use client";
// Port of residual-files-tab.tsx at3e0e901; persistence replaces session-store callbacks.
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { ReplacementDialog, SourceHistoryDialog } from "./replacement-dialog";
import { FileUp, History } from "lucide-react";
import {
  SectionHeader,
  eyebrowClass,
  focusRing,
  hintClass,
  labelClass,
  primaryButton,
  quietButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  dialogInputClass,
} from "@/components/residuals/pinned/dialog";
import { DialogButtons, Field, AddScopeForm } from "./file-controls";
import { useIntakeSave, errorText, type SaveResult } from "./save-state";
import { money } from "./residual-months-page";
import {
  monthHref,
  sourceUploadFormats,
  ORIGINAL_MAX_BYTES,
  type RevisionView,
  type SourceView,
  type PendingOriginal,
} from "@/modules/residuals/intake-contracts";
import { cn } from "@/lib/utils";
import type { UploadPreview, UploadPreviewResult } from "@/modules/residuals/upload-preview-contracts";
type Upload = {
  name: string;
  size: number;
  receivedAt: string;
  hash: string;
  href: string;
  simulated?: boolean;
};
type Entry = {
  catalogId: string;
  role: string;
  catalog: {
    id: string;
    provider: string;
    scope: string;
    format: string;
    field: string;
    expectedPeriod: string | null;
  };
  upload: Upload | null;
  exclusion: { reason: string } | null;
  missingAmounts: number;
  state: SourceView["disposition"];
  knownRevenue: string | null;
  sourcePeriods: unknown[];
  reason: string | null;
  previousCount: number;
};
type Pending = {
  file: File;
  hash: string | null;
  duplicateOf: string | null;
  target: string;
  requestId: string;
  expectedGeneration?: number;
  resumeId?: string;
  pendingBlocked?: boolean;
};
const SKIP = "skip";
const COLS =
  "sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]";
const size = (n: number | null) =>
  n === null
    ? null
    : n < 1024 * 1024
      ? `${Math.max(1, Math.round(n / 1024))} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;
const entryState = (e: Entry) => e.state;
const digest = async (f: File) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await f.arrayBuffer()),
    ),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
import type { ResidualResult } from "@/modules/residuals/results-contracts";
export function FilesTab({
  revision,
  month,
  pendingAttempts,
  editable,
  onViewResults,
  onOpenAttention,
  result,
}: {
  revision: RevisionView;
  month: string;
  pendingAttempts: PendingOriginal[];
  editable: boolean;
  onViewResults: (provider?: string) => void;
  onOpenAttention: () => void;
  result?: ResidualResult | null;
}) {
  const [openDetails, setOpenDetails] = useState<string | null>(null),
    inputRef = useRef<HTMLInputElement>(null),
    [presetTarget, setPresetTarget] = useState<string | null>(null),
    [pending, setPending] = useState<Pending[] | null>(null),
    [replacing, setReplacing] = useState<string | null>(null),
    [historyOf, setHistoryOf] = useState<string | null>(null),
    [excluding, setExcluding] = useState<string | null>(null),
    [adding, setAdding] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    save = useIntakeSave(),
    router = useRouter();
  const entries: Entry[] = revision.sources.map((s) => ({
    catalogId: s.id,
    role: s.role,
    catalog: {
      id: s.id,
      provider: s.provider,
      scope: s.reportScope,
      format: sourceUploadFormats(s).join(" / ").toUpperCase(),
      field: s.mapping.field ?? "Not configured",
      expectedPeriod: s.mapping.period ?? null,
    },
    upload: s.artifactId
      ? {
          name: s.filename!,
          size: Number(s.sizeBytes),
          receivedAt: s.receivedAt!,
          hash: s.checksum!,
          href: `${monthHref(month)}/originals/${s.artifactId}/download`,
        }
      : null,
    exclusion: s.disposition === "excluded" ? { reason: s.reason! } : null,
    missingAmounts: s.missingAmounts,
    state: s.disposition,
    knownRevenue: s.knownRevenue,
    sourcePeriods: s.sourcePeriods,
    reason: s.reason,
    previousCount: s.previous.length,
  }));
  const pick = (target: string | null) => {
    setPresetTarget(target);
    inputRef.current?.click();
  };
  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setMessage("Checking files…");
    const seen = new Map<string, string>(),
      rows: Pending[] = [];
    try {
      for (const file of files) {
        if (file.size > ORIGINAL_MAX_BYTES || file.size === 0)
          throw Error("Choose nonempty files up to 4 MB each.");
        const hash = await digest(file),
          prior = revision.sources.find((s) => s.checksum === hash),
          attempt = pendingAttempts.find(
            (a) => a.checksum === hash && a.status === "pending",
          ),
          seenName = seen.get(hash),
          resumable =
            attempt?.canResume &&
            attempt.revisionId === revision.id &&
            revision.sources.some(
              (s) =>
                s.id === attempt.sourceId &&
                !s.artifactId &&
                s.disposition !== "excluded",
            ),
          resumeId = !prior && !seenName && resumable ? attempt?.id : undefined,
          pendingBlocked = !!attempt && !resumable && !prior && !seenName,
          duplicateOf =
            prior?.filename ??
            seenName ??
            (pendingBlocked ? attempt?.filename : null) ??
            null;
        seen.set(hash, file.name);
        rows.push({
          file,
          hash,
          duplicateOf,
          resumeId,
          pendingBlocked,
          target: resumeId
            ? `entry:${attempt!.sourceId}`
            : duplicateOf
              ? SKIP
              : files.length === 1 && presetTarget
                ? presetTarget
                : "",
          requestId: crypto.randomUUID(),
        });
      }
      setPending(rows);
      setMessage("");
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Could not read the selected files.",
      );
    }
  };
  const post = async (data: FormData): Promise<SaveResult> => {
    try {
      const response = await fetch(`${monthHref(month)}/originals`, {
        method: "POST",
        body: data,
      });
      return await response.json();
    } catch {
      return { ok: false, error: "unconfirmed" };
    }
  };
  const attach = async (rows: Pending[]) => {
    setBusy(true);
    setMessage("Saving originals…");
    let generation = revision.generation;
    const remaining = [...rows];
    let duplicates = 0,
      attention = 0,
      notCalculated = 0,
      saved = 0,
      unfinished = 0;
    const skipped = rows.filter((r) => r.target === SKIP).length;
    for (const row of rows.filter((r) => r.target && r.target !== SKIP)) {
      const data = new FormData();
      if (row.resumeId) {
        data.set("operation", "resend");
        data.set("artifactId", row.resumeId);
      }
      data.set("requestId", row.requestId);
      data.set("revisionId", revision.id);
      row.expectedGeneration ??= generation;
      data.set("expectedGeneration", String(row.expectedGeneration));
      data.set("sourceId", row.target.slice(6));
      data.set("file", row.file);
      const result = await post(data);
      if (!result.ok) {
        setMessage(
          errorText(result.error) +
            " Saved files remain retained; resume unfinished uploads below.",
        );
        setPending(remaining);
        setBusy(false);
        router.refresh();
        return;
      }
      if (result.value.duplicate) {
        if (result.value.status === "pending") unfinished++;
        else duplicates++;
      } else {
        saved++;
        if (result.value.disposition === "attention") attention++;
        if (result.value.calculated === false) notCalculated++;
      }
      if (typeof result.value.generation === "number")
        generation = result.value.generation;
      remaining.splice(remaining.indexOf(row), 1);
    }
    setPending(null);
    setBusy(false);
    setMessage(
      [
        saved
          ? `${saved} original(s) saved. ${attention ? `${attention} need attention; their revenue was not added.` : "Validation complete."}${notCalculated ? " Calculation is not confirmed; check validation to retry." : ""}`
          : "No files attached.",
        duplicates
          ? `${duplicates} identical original(s) already retained; no duplicate sources attached.`
          : "",
        unfinished
          ? `${unfinished} matching unfinished upload(s) remain. Use recovery below.`
          : "",
        skipped ? `${skipped} file(s) skipped.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    router.refresh();
  };
  const disposition = async (e: Entry, excluded: boolean, reason = "") => {
    const r = await save.run({
      operation: "setSourceDisposition",
      requestId: crypto.randomUUID(),
      revisionId: revision.id,
      expectedGeneration: revision.generation,
      sourceId: e.catalogId,
      excluded,
      reason,
    });
    if (r.ok) setExcluding(null);
  };
  const recovery = async (
    a: PendingOriginal,
    operation: "resume" | "cleanup",
  ) => {
    setBusy(true);
    setMessage(
      operation === "resume"
        ? "Checking retained original…"
        : "Cleaning abandoned upload…",
    );
    const data = new FormData();
    data.set("operation", operation);
    data.set("artifactId", a.id);
    data.set("expectedGeneration", String(revision.generation));
    const r = await post(data);
    setMessage(
      r.ok
        ? operation === "resume"
          ? r.value.replacementCandidate
            ? "Candidate original retained. Open Replace to review its impact."
            : r.value.disposition === "attention"
              ? "Original retained. Needs attention; no revenue added."
              : r.value.calculated === false
                ? "Original saved. Calculation not confirmed; check validation to retry."
                : "Original saved and validated."
          : "Abandoned upload cleaned."
        : errorText(r.error),
    );
    setBusy(false);
    router.refresh();
  };
  const validate = async (e: Entry) => {
    setBusy(true);
    setMessage("Checking retained original…");
    const data = new FormData();
    data.set("operation", "normalize");
    data.set("requestId", crypto.randomUUID());
    data.set("revisionId", revision.id);
    data.set("sourceId", e.catalogId);
    data.set("expectedGeneration", String(revision.generation));
    const result = await post(data);
    setMessage(
      result.ok
        ? result.value.calculated === false
          ? "Original retained. Calculation not confirmed; retry after refreshing."
          : result.value.disposition === "attention"
            ? "Original retained. Needs attention; no revenue added."
            : "Validation and calculation saved."
        : errorText(result.error),
    );
    setBusy(false);
    router.refresh();
  };
  const excludeEntry = entries.find((e) => e.catalogId === excluding);
  const feedback = (
    <p role="status" className={hintClass}>
      {message}
    </p>
  );
  return (
    <div className="flex flex-col gap-10">
      {replacing && revision.sources.find((s) => s.id === replacing) && (
        <ReplacementDialog
          source={revision.sources.find((s) => s.id === replacing)!}
          revision={revision}
          month={month}
          onClose={() => {
            setReplacing(null);
            router.refresh();
          }}
          onSaved={(text) => {
            setMessage(text);
            setReplacing(null);
            router.refresh();
          }}
        />
      )}
      {historyOf && revision.sources.find((s) => s.id === historyOf) && (
        <SourceHistoryDialog
          source={revision.sources.find((s) => s.id === historyOf)!}
          month={month}
          onClose={() => setHistoryOf(null)}
        />
      )}

      <section
        aria-labelledby="expected-sources"
        className="flex flex-col gap-4"
      >
        <SectionHeader
          id="expected-sources"
          title="Files"
          description={
            editable
              ? "Upload a file for each expected source."
              : "Files used for the approved result."
          }
          action={
            editable ? (
              <span className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  type="button"
                  className={secondaryButton}
                  onClick={() => setAdding(true)}
                >
                  Add report scope
                </button>
                <button
                  disabled={busy}
                  type="button"
                  className={primaryButton}
                  onClick={() => pick(null)}
                >
                  <FileUp className="size-4" aria-hidden />
                  Upload files
                </button>
              </span>
            ) : undefined
          }
        />
        {editable && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".csv,.xlsx,.xls"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={onFiles}
            />
            <p className={hintClass}>
              Review the candidate checklist for this month. Mark a source not
              expected only with a reason. CSV, XLSX or XLS · up to 4 MB per file.
            </p>
          </>
        )}
        <div className="flex flex-col border-y border-[#C9D1DB]">
          <div
            aria-hidden
            className={cn(
              "hidden gap-4 border-b border-[#E3E8EE] px-3 py-2.5 sm:grid",
              COLS,
            )}
          >
            <span className={eyebrowClass}>Provider</span>
            <span className={eyebrowClass}>File</span>
            <span className={eyebrowClass}>Status</span>
            <span className="w-48" />
          </div>
          <ul className="flex flex-col divide-y divide-[#EEF2F6]">
            {entries
              .filter((e) => e.role === "revenue")
              .map((e) => (
                <EntryRow
                  key={e.catalogId}
                  e={e}
                  expanded={openDetails === e.catalogId}
                  onToggleDetails={() =>
                    setOpenDetails((o) =>
                      o === e.catalogId ? null : e.catalogId,
                    )
                  }
                  editable={editable && !busy && !save.busy}
                  onValidate={() => validate(e)}
                  onReplace={() => setReplacing(e.catalogId)}
                  onHistory={() => setHistoryOf(e.catalogId)}
                  onUpload={() => pick(`entry:${e.catalogId}`)}
                  onExclude={() => setExcluding(e.catalogId)}
                  onRestore={() => disposition(e, false)}
                  onOpenAttention={onOpenAttention}
                  openMissing={
                    result
                      ? result.evidence.filter(
                          (l) =>
                            l.sourceId === e.catalogId &&
                            result.summary.contributions.some(
                              (c) =>
                                c.id === l.id &&
                                c.included &&
                                c.amount === null,
                            ),
                        ).length
                      : e.missingAmounts
                  }
                  onViewResults={() => onViewResults(revision.sources.find(s => s.id === e.catalogId)?.mapping.catalogId === "other-processors" ? "category:other-processors" : e.catalog.provider)}
                />
              ))}
          </ul>
        </div>
        {feedback}
        {save.feedback}
      </section>
      <section aria-labelledby="references" className="flex flex-col gap-4">
        <SectionHeader
          id="references"
          title="References and comparisons"
          description={
            editable
              ? "Optional. These add no revenue and don't block approval."
              : "These add no revenue."
          }
        />
        {entries.filter((e) => e.role !== "revenue").length === 0 ? (
          <p className="border-y border-[#C9D1DB] py-5 text-[14px] text-[#66727F]">
            None attached.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#C9D1DB]">
            {entries
              .filter((e) => e.role !== "revenue")
              .map((e) => (
                <EntryRow
                  key={e.catalogId}
                  e={e}
                  expanded={openDetails === e.catalogId}
                  onToggleDetails={() =>
                    setOpenDetails((o) =>
                      o === e.catalogId ? null : e.catalogId,
                    )
                  }
                  editable={editable && !busy && !save.busy}
                  onValidate={() => validate(e)}
                  onReplace={() => setReplacing(e.catalogId)}
                  onHistory={() => setHistoryOf(e.catalogId)}
                  onUpload={() => pick(`entry:${e.catalogId}`)}
                  onExclude={() => setExcluding(e.catalogId)}
                  onRestore={() => disposition(e, false)}
                  onOpenAttention={onOpenAttention}
                  openMissing={
                    result
                      ? result.evidence.filter(
                          (l) =>
                            l.sourceId === e.catalogId &&
                            result.summary.contributions.some(
                              (c) =>
                                c.id === l.id &&
                                c.included &&
                                c.amount === null,
                            ),
                        ).length
                      : e.missingAmounts
                  }
                />
              ))}
          </ul>
        )}
      </section>
      {editable && pendingAttempts.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Upload recovery">
          <SectionHeader
            id="upload-recovery"
            title="Unfinished uploads"
            description="A pending receipt is not a saved source. Check storage, re-select the same file with Upload files to resend missing bytes, or abandon and clean the attempt."
          />
          {pendingAttempts.map((a) => (
            <div
              key={a.id}
              className="flex flex-col gap-2 border-b border-[#EEF2F6] py-3 text-[13px] sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="min-w-0 break-all">
                {a.filename} ·{" "}
                {a.status === "pending" ? "Save not confirmed" : "Abandoned"}
              </span>
              <span className="flex shrink-0 gap-2">
                {a.canResume &&
                  a.status === "pending" &&
                  a.revisionId === revision.id && (
                    <button
                      type="button"
                      disabled={busy}
                      className={quietButton}
                      onClick={() => recovery(a, "resume")}
                    >
                      Check and resume
                    </button>
                  )}
                <button
                  type="button"
                  disabled={busy}
                  className={quietButton}
                  onClick={() => recovery(a, "cleanup")}
                >
                  {a.status === "pending" ? "Abandon upload" : "Retry cleanup"}
                </button>
              </span>
            </div>
          ))}
        </section>
      )}
      <Dialog
        open={!!pending}
        onOpenChange={(o) => !o && !busy && setPending(null)}
      >
        <DialogContent size="form">
          {pending && (
            <AssignForm
              key={pending.map((r) => r.requestId).join()}
              rows={pending}
              entries={entries}
              busy={busy}
              generation={revision.generation}
              onPreview={async (row) => {
                const data = new FormData();
                data.set("revisionId", revision.id);
                data.set("expectedGeneration", String(revision.generation));
                data.set("sourceId", row.target.slice(6));
                data.set("file", row.file);
                const response = await fetch(`${monthHref(month)}/originals/preview`, {
                  method: "POST", body: data,
                });
                return response.json();
              }}
              feedback={feedback}
              onCancel={() => setPending(null)}
              onSave={attach}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!excludeEntry}
        onOpenChange={(o) => !o && !save.busy && setExcluding(null)}
      >
        <DialogContent>
          {excludeEntry && (
            <ReasonForm
              title={`${excludeEntry.catalog.provider} not expected this month`}
              description="The entry stays in the checklist as Excluded with your reason. It adds no revenue."
              submitLabel="Mark not expected"
              onCancel={() => setExcluding(null)}
              onSave={(reason) => disposition(excludeEntry, true, reason)}
              busy={save.busy}
              feedback={save.feedback}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent size="form">
          <AddScopeForm
            target={{
              revisionId: revision.id,
              expectedGeneration: revision.generation,
            }}
            onClose={() => setAdding(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
function EntryRow({
  e,
  expanded,
  onToggleDetails,
  editable,
  onUpload,
  onValidate,
  onReplace,
  onHistory,
  onExclude,
  onRestore,

  onOpenAttention,
  openMissing,
  onViewResults,
}: {
  e: Entry;
  expanded: boolean;
  onToggleDetails: () => void;
  editable: boolean;
  onUpload: () => void;
  onValidate: () => void;
  onReplace: () => void;
  onHistory: () => void;
  onExclude: () => void;
  onRestore: () => void;

  onOpenAttention: () => void;
  openMissing: number;
  onViewResults?: () => void;
}) {
  const c = e.catalog;
  const st = entryState(e);
  const detailsId = `file-details-${e.catalogId}`;
  return (
    <li
      id={`file-entry-${e.catalogId}`}
      tabIndex={-1}
      className={cn(
        "grid scroll-mt-24 grid-cols-1 gap-x-4 gap-y-1.5 px-3 py-2.5 text-[14px] transition-colors focus:bg-[#0F766E]/[0.06] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#0F766E]/40 sm:items-center",
        COLS,
      )}
    >
      <span className="text-[15px] text-[#172033]">{c.provider}</span>
      <span className="min-w-0">
        {e.upload ? (
          <a
            href={e.upload.href}
            className={cn(
              "break-all font-mono text-[12px] text-[#3A4655] hover:underline",
              focusRing,
            )}
          >
            {e.upload.name}
          </a>
        ) : (
          <span className="text-[13px] text-[#66727F]">No file</span>
        )}
      </span>
      <span className="flex min-w-0 flex-col text-[13px]">
        {st === "ready" && (
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="font-medium text-[#0F766E]">Ready</span>
            {e.upload?.simulated && (
              <span className="text-[12px] text-[#66727F]">· demo check</span>
            )}
            {e.missingAmounts > 0 && (
              <button
                type="button"
                onClick={onOpenAttention}
                className={cn(
                  "rounded-sm underline-offset-2 hover:underline",
                  editable && openMissing ? "text-[#B45309]" : "text-[#66727F]",
                  focusRing,
                )}
              >
                ·{" "}
                {editable && openMissing
                  ? `${openMissing} missing amounts`
                  : "Recorded limitations"}
              </button>
            )}
          </span>
        )}
        {st === "attention" && (
          <span className="text-[12px] text-[#66727F]">
            {e.reason
              ? "Original retained · no revenue added"
              : "Original retained · validation pending"}
          </span>
        )}
        {e.knownRevenue !== null && (
          <span className="text-[12px] text-[#66727F]">
            Known revenue · {money(e.knownRevenue)}
            {st === "excluded" ? " · excluded" : ""}
          </span>
        )}
        {st === "awaiting" && (
          <span className="font-medium text-[#B45309]">Awaiting upload</span>
        )}
        {st === "attention" && (
          <span className="font-medium text-[#B45309]">Needs attention</span>
        )}
        {st === "excluded" && (
          <span className="text-pretty text-[#3A4655]">
            <span className="font-medium">Excluded</span>
            <span className="text-[12px] text-[#66727F]">
              {" "}
              · {e.exclusion?.reason}
            </span>
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-1 sm:w-48 sm:justify-end">
        {onViewResults && st === "ready" && (
          <button
            type="button"
            onClick={onViewResults}
            className={cn(quietButton, "text-[#66727F] hover:text-[#0F766E]")}
          >
            View results
          </button>
        )}
        <button
          type="button"
          onClick={onToggleDetails}
          aria-expanded={expanded}
          aria-controls={detailsId}
          className={cn(quietButton, "text-[#66727F] hover:text-[#0F766E]")}
        >
          Details
        </button>
        {e.previousCount > 0 && (
          <button
            type="button"
            onClick={onHistory}
            className={cn(quietButton, "text-[#66727F] hover:text-[#0F766E]")}
          >
            <History className="size-3.5" aria-hidden />
            {e.previousCount} earlier
          </button>
        )}
        {editable && e.upload && (st === "ready" || st === "attention") && (
          <button type="button" onClick={onReplace} className={quietButton}>
            Replace
          </button>
        )}
        {editable && st === "awaiting" && (
          <>
            <button type="button" onClick={onUpload} className={quietButton}>
              Upload
            </button>
          </>
        )}
        {editable && st !== "excluded" && (
          <button type="button" onClick={onExclude} className={quietButton}>
            Not expected
          </button>
        )}
        {editable && st === "excluded" && (
          <button type="button" onClick={onRestore} className={quietButton}>
            Restore
          </button>
        )}
      </span>
      {expanded && (
        <dl
          id={detailsId}
          className="col-span-full grid grid-cols-1 gap-x-6 gap-y-2 pb-1 pt-1 text-[12px] sm:grid-cols-4"
        >
          <Detail label="Scope" value={c.scope} />
          <Detail label="Role" value={e.role} />
          <Detail label="Format" value={c.format} />
          <Detail label="Amount column" value={c.field} />
          <Detail
            label="Period"
            value={c.expectedPeriod ?? "Reporting month"}
          />
          {e.upload && (
            <>
              <Detail
                label="Received"
                value={[e.upload.receivedAt, size(e.upload.size)]
                  .filter(Boolean)
                  .join(" · ")}
              />
              <Detail label="SHA-256" value={e.upload.hash} />
            </>
          )}
          {e.reason && <Detail label="Validation" value={e.reason} />}
          {editable && e.upload && st !== "excluded" && (
            <div className="flex items-end">
              <button
                type="button"
                className={quietButton}
                onClick={onValidate}
              >
                Check validation
              </button>
            </div>
          )}
          {e.sourcePeriods.length > 0 && (
            <Detail
              label="Source period"
              value={e.sourcePeriods
                .map((x) => (typeof x === "string" ? x : JSON.stringify(x)))
                .join(" · ")}
            />
          )}
        </dl>
      )}
    </li>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[#66727F]">{label}</dt>
      <dd className="break-words text-pretty text-[#172033]">{value}</dd>
    </div>
  );
}

function AssignForm({
  rows: initial,
  entries,
  onCancel,
  onSave,
  busy,
  feedback,
  generation,
  onPreview,
}: {
  rows: Pending[];
  entries: Entry[];
  onCancel: () => void;
  onSave: (rows: Pending[]) => Promise<void>;
  busy: boolean;
  feedback: ReactNode;
  generation: number;
  onPreview: (row: Pending) => Promise<UploadPreviewResult>;
}) {
  const id = useId();
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [previews, setPreviews] = useState<Record<string, { target: string; generation: number; value: UploadPreview }>>({});
  const previewFor = (row: Pending) => {
    const saved = previews[row.requestId];
    return saved?.target === row.target && saved.generation === generation ? saved.value : null;
  };
  const checked = rows.every((row) => row.target === SKIP || !!previewFor(row));
  const options = [
    ...entries.map((en) => {
      const c = en.catalog;
      const taken = !!en.upload;
      return {
        value: `entry:${c.id}`,
        label: taken
          ? `${c.provider} · already has a file`
          : `${c.provider} · ${c.scope}`,
        disabled: taken,
        group:
          en.role === "revenue"
            ? "Revenue reports"
            : "References and comparisons",
      };
    }),

    { value: SKIP, label: "Don't attach", group: "Other" },
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || checking) return;
    setError(null);
    if (rows.some((r) => !r.target))
      return setError("Choose where each file belongs, or Don't attach.");
    const targets = rows
      .filter((r) => r.target.startsWith("entry:"))
      .map((r) => r.target);
    if (new Set(targets).size !== targets.length)
      return setError(
        "Each report/account scope takes one file. Add another scope for a distinct report.",
      );
    if (!checked) {
      setChecking(true);
      try {
        for (const row of rows.filter((r) => r.target !== SKIP && !previewFor(r))) {
          const result = await onPreview(row);
          if (!result.ok) {
            setError(result.error === "denied"
              ? "Draft or access changed. Refresh to check again."
              : "File check failed. Check the file and retry.");
            return;
          }
          setPreviews((previous) => ({ ...previous, [row.requestId]: {
            target: row.target, generation, value: result.value,
          } }));
        }
      } catch {
        setError("File check failed. Check the file and retry.");
      } finally {
        setChecking(false);
      }
      return;
    }
    void onSave(rows);
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle>
          {rows.length === 1
            ? "Choose the provider"
            : `Choose providers for ${rows.length} files`}
        </DialogTitle>
        <DialogDescription>
          Choose the provider/report scope and role for every file. Each
          original is saved independently.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <ul className="flex flex-col gap-5">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-col gap-1.5">
              <label
                htmlFor={`${id}-${i}`}
                className={cn(labelClass, "break-all font-mono text-[12px]")}
              >
                {r.file.name}{" "}
                <span className="font-sans font-normal text-[#66727F]">
                  · {size(r.file.size)}
                </span>
              </label>
              <AppSelect
                id={`${id}-${i}`}
                value={r.target}
                placeholder="Choose provider or role"
                onValueChange={(v) =>
                  setRows((prev) =>
                    prev.map((x, j) => (j === i ? { ...x, target: v } : x)),
                  )
                }
                disabled={busy || checking}
                options={
                  r.resumeId
                    ? options.map((o) => ({
                        ...o,
                        disabled:
                          o.value !==
                            initial.find((x) => x.requestId === r.requestId)
                              ?.target && o.value !== SKIP,
                      }))
                    : r.duplicateOf
                      ? options.map((o) =>
                          o.value === SKIP ? o : { ...o, disabled: true },
                        )
                      : options
                }
                className={dialogInputClass}
              />
              {r.resumeId && (
                <p className="text-[12px] leading-relaxed text-[#66727F]">
                  Resume your unfinished upload in its original scope. The
                  server verifies identical bytes; the original filename is
                  retained.
                </p>
              )}
              {r.duplicateOf && (
                <p className="text-[12px] leading-relaxed text-[#B45309]">
                  {r.pendingBlocked
                    ? `An unfinished attempt for ${r.duplicateOf} is not a saved original. Close this dialog and check or abandon it below before retrying.`
                    : `Identical content to ${r.duplicateOf}. Attaching it again would add nothing.`}
                </p>
              )}
              {previewFor(r) && r.target !== SKIP && (
                <UploadPreviewDetails preview={previewFor(r)!} />
              )}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-[12px] text-[#B42318]">
            {error}
          </p>
        )}
      </DialogBody>
      <div className="px-8">{feedback}</div>
      <div role="status" className="px-8 text-[12px] text-[#66727F]">
        {checking ? "Checking…" : null}
      </div>
      <DialogButtons disabled={busy || checking} onCancel={onCancel} submitLabel={checking ? "Checking…" : checked ? "Attach" : "Check files"} />
    </form>
  );
}

function UploadPreviewDetails({ preview: p }: { preview: UploadPreview }) {
  return (
    <div className="mt-2 flex flex-col gap-1.5 rounded-[8px] border border-[#E3E8EE] px-3 py-3 text-[12px] text-[#66727F]">
      {p.referenceOnly ? <p>Reference/comparison only · no revenue or identifiers imported.</p> : <>
        <p className="font-medium text-[#172033]">Recognized columns</p>
        {p.columns ? <>
          <p>Revenue: {p.columns.revenue}</p>
          <p>Identifiers: {p.columns.identifiers.join(" · ")}</p>
        </> : <p>Columns not recognized.</p>}
        {p.rows !== null && <>
          <p>{p.rows} financial row{p.rows === 1 ? "" : "s"} · {p.missingAmounts} missing amount{p.missingAmounts === 1 ? "" : "s"} · {p.unresolvedIdentifiers} unusable account ID{p.unresolvedIdentifiers === 1 ? "" : "s"}</p>
        </>}
      </>}
      {p.error && <p className="text-[#B45309]">{p.error}</p>}
    </div>
  );
}

function ReasonForm({
  title,
  description,
  submitLabel,
  onCancel,
  onSave,
  busy,
  feedback,
}: {
  title: string;
  description: string;
  submitLabel: string;
  onCancel: () => void;
  onSave: (reason: string) => void;
  busy: boolean;
  feedback: ReactNode;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return setError("Enter a reason.");
        onSave(reason.trim());
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field id={`${id}-reason`} label="Reason" error={error}>
          <input
            id={`${id}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={!!error || undefined}
            className={dialogInputClass}
          />
        </Field>
      </DialogBody>
      <div className="px-8">{feedback}</div>
      <DialogButtons
        disabled={busy}
        onCancel={onCancel}
        submitLabel={submitLabel}
      />
    </form>
  );
}
