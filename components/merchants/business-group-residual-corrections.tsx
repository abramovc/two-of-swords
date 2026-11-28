"use client";
// Pinned BusinessGroupResiduals MonthRow/Breakdown/MonthDetails composition.
// 936/940's additive adjustment contract replaces the prototype amount setter.
import { ROUNDING_DISCLOSURE } from "@/components/partners/partner-earnings";
import { useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronDown, History, PencilLine } from "lucide-react";
import type { MerchantCorrectionMonth } from "@/modules/residuals/merchant-correction-queries";
import type { MerchantCorrection } from "@/modules/residuals/merchant-correction-contracts";
import { stageMerchantCorrectionAction } from "@/modules/residuals/merchant-correction-actions";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { usd } from "@/modules/residuals/results-presentation";
import {
  SectionHeader,
  eyebrowClass,
  focusRing,
  quietButton,
  secondaryButton,
  primaryButton,
} from "@/components/partners/pinned/term-controls";
import { Dialog, DialogContent } from "@/components/residuals/pinned/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/residuals/pinned/sheet";
import { AdjustmentForm } from "@/components/residuals/adjustment-form";
import { cn } from "@/lib/utils";
const COLS = "sm:grid-cols-[minmax(0,1fr)_11rem_10rem_8rem_1rem]";
const LINE_COLS =
  "sm:grid-cols-[minmax(0,1.5fr)_7rem_minmax(0,1fr)_4.5rem_7rem]";

export function BusinessGroupResidualCorrections({
  merchantId,
  months,
}: {
  merchantId: string;
  months: MerchantCorrectionMonth[];
}) {
  const router = useRouter();
  const self = months.some((m) => m.self);
  const [open, setOpen] = useState<string | null>(null),
    [details, setDetails] = useState<{
      month: string;
      focus: "details" | "history";
    } | null>(null),
    [correcting, setCorrecting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState("");
  const pending = useRef<MerchantCorrection | null>(null);
  const detailMonth = months.find((m) => m.month === details?.month),
    correctMonth = months.find((m) => m.month === correcting);
  const correctionEditing = correctMonth?.editing;
  async function save(command: MerchantCorrection) {
    if (busy) return;
    pending.current = command;
    setBusy(true);
    setFeedback("Saving the monthly draft…");
    try {
      const result = await stageMerchantCorrectionAction(command);
      if (result.ok) {
        pending.current = null;
        setCorrecting(null);
        setFeedback(
          `Correction staged in draft revision ${result.value.revision}. Review and recalculate the month before approval.`,
        );
        router.refresh();
      } else if (result.error === "unconfirmed")
        setFeedback(
          "Save not confirmed. Check this same request before editing.",
        );
      else {
        pending.current = null;
        setFeedback(
          result.error === "denied"
            ? "Correction unavailable. Active Admin access is required."
            : "The monthly draft changed. Close and reopen the correction to review current values.",
        );
        router.refresh();
      }
    } catch {
      setFeedback(
        "Save not confirmed. Check this same request before editing.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-labelledby="monthly-residuals"
      className="flex flex-col gap-5"
    >
      <SectionHeader
        id="monthly-residuals"
        title="Monthly residuals"
        description={
          self
            ? "Your approved residual earnings. Not payments."
            : "Partner earnings are account revenue × the recorded monthly rate."
        }
      />
      {months
        .filter((m) => m.stagedRevision !== null)
        .map((m) => (
          <p
            key={m.month}
            className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-[#3A4655]"
            aria-live="polite"
          >
            {formatMonth(m.month)} corrections are staged in draft revision{" "}
            {m.stagedRevision} and publish when the month is approved.
            <Link
              href={`/residuals/${m.month.slice(0, 7)}`}
              className={cn(
                "rounded-sm font-medium text-[#0F766E] hover:underline",
                focusRing,
              )}
            >
              Review month
            </Link>
          </p>
        ))}
      {feedback && (
        <p role="status" className="text-[13px] text-[#66727F]">
          {feedback}
        </p>
      )}
      {!months.length ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          No residual earnings for this Merchant.
        </p>
      ) : (
        <div className="flex flex-col border-y border-[#C9D1DB]">
          <div
            aria-hidden
            className={cn(
              "hidden items-center gap-4 border-b border-[#E3E8EE] px-3 py-2.5 sm:grid",
              COLS,
            )}
          >
            <span className={eyebrowClass}>Month</span>
            <span className={cn(eyebrowClass, "text-right")}>
              {self ? "" : "Two of Swords residual revenue"}
            </span>
            <span className={cn(eyebrowClass, "text-right")}>
              {self ? "Your earnings" : "Partner earnings"}
            </span>
            <span className={eyebrowClass}>Status</span>
            <span />
          </div>
          <ul className="flex flex-col divide-y divide-[#EEF2F6]">
            {months.map((m) => (
              <MonthRow
                key={m.month}
                m={m}
                open={open === m.month}
                onToggle={() => setOpen(open === m.month ? null : m.month)}
                onDetails={(focus) => setDetails({ month: m.month, focus })}
                onCorrect={() => {
                  pending.current = null;
                  setFeedback("");
                  setCorrecting(m.month);
                }}
              />
            ))}
          </ul>
        </div>
      )}
      <Sheet
        open={!!detailMonth}
        onOpenChange={(v) => {
          if (!v) setDetails(null);
        }}
      >
        <SheetContent className="w-full gap-0 overflow-y-auto bg-white sm:max-w-[520px]">
          {detailMonth && (
            <>
              <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
                <SheetTitle className="text-[17px] font-medium text-[#172033]">
                  {formatMonth(detailMonth.month)} details
                </SheetTitle>
                <SheetDescription className="text-[13px] text-[#66727F]">
                  {detailMonth.self
                    ? "Your revision history"
                    : "Sources and revisions"}{" "}
                  · {detailMonth.status} revision {detailMonth.revision}.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-7 px-5 py-5">
                {details?.focus === "history" && (
                  <RevisionHistory m={detailMonth} />
                )}
                {!detailMonth.self && (
                  <section className="flex flex-col gap-2">
                    <h3 className={eyebrowClass}>Sources</h3>
                    <p className="text-[12px] leading-relaxed text-[#66727F]">
                      Amounts are calculation values, not verified bank receipts
                      or payments.
                    </p>
                    <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
                      {detailMonth.sources.map((s) => (
                        <li
                          key={s.id}
                          className="flex flex-col gap-1 py-2.5 text-[13px] text-[#172033]"
                        >
                          <span>{s.name}</span>
                          <span className="text-[12px] text-[#66727F]">
                            {s.disposition}
                            {s.reason && ` · ${s.reason}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {details?.focus !== "history" && (
                  <RevisionHistory m={detailMonth} />
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
      <Dialog
        open={!!correctMonth}
        onOpenChange={(v) => {
          if (!v && !busy && !pending.current) setCorrecting(null);
        }}
      >
        <DialogContent showCloseButton={!busy && !pending.current}>
          {correctMonth && correctionEditing && (
            <>
              <fieldset
                disabled={busy || !!pending.current}
                className="contents"
              >
                <AdjustmentForm
                  key={`${correctionEditing.revisionId}:${correctionEditing.expectedGeneration}`}
                  month={correctMonth.month}
                  recipients={correctionEditing.recipients}
                  onCancel={() => setCorrecting(null)}
                  onSave={(value) =>
                    void save({
                      operation: "stageMerchantCorrection",
                      requestId: crypto.randomUUID(),
                      month: correctMonth.month,
                      merchantId,
                      revisionId: correctionEditing.revisionId,
                      expectedGeneration: correctionEditing.expectedGeneration,
                      calculationRequestId:
                        correctionEditing.calculationRequestId,
                      dependencyDigest: correctionEditing.dependencyDigest,
                      ...value,
                    })
                  }
                />
              </fieldset>
              {feedback && (
                <p
                  role="status"
                  className="px-8 pb-4 text-[13px] text-[#66727F]"
                >
                  {feedback}
                </p>
              )}
              {pending.current && !busy && (
                <button
                  type="button"
                  className={cn(primaryButton, "mx-8 mb-6")}
                  onClick={() => void save(pending.current!)}
                >
                  Check save
                </button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
function MonthRow({
  m,
  open,
  onToggle,
  onDetails,
  onCorrect,
}: {
  m: MerchantCorrectionMonth;
  open: boolean;
  onToggle: () => void;
  onDetails: (focus: "details" | "history") => void;
  onCorrect: () => void;
}) {
  const panelId = useId();
  return (
    <li>
      <div
        className={cn(
          "relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-3",
          COLS,
          open && "bg-sidebar-accent",
        )}
      >
        <span className="flex items-center gap-3">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={onToggle}
            className={cn(
              "rounded-sm text-left text-[15px] font-medium text-[#172033] after:absolute after:inset-0",
              focusRing,
            )}
          >
            {formatMonth(m.month)}
          </button>
          {!!m.history.length && (
            <button
              type="button"
              onClick={() => onDetails("history")}
              className={cn(
                "relative z-10 inline-flex items-center gap-1 rounded-sm text-[12px] font-medium text-[#0F766E] hover:underline",
                focusRing,
              )}
            >
              <History className="size-3.5" strokeWidth={1.75} aria-hidden />
              {m.status === "approved" ? "Approved" : "Pending"}
            </button>
          )}
        </span>
        <span className="text-[14px] tabular-nums text-[#66727F] sm:text-right">
          {!m.self && (
            <>
              <span className="sr-only">Two of Swords residual revenue </span>
              {usd(m.revenue)}
              {m.revenueIncomplete && m.revenue !== null && (
                <span className="block text-[12px] font-normal text-[#66727F]">
                  Known subtotal
                </span>
              )}
            </>
          )}
        </span>
        <span className="text-[14px] font-medium tabular-nums text-[#172033] sm:text-right">
          <span className="sr-only">
            {m.self ? "Your earnings " : "Partner earnings "}
          </span>
          {usd(m.earnings)}
          {m.earningsIncomplete && m.earnings !== null && (
            <span className="block text-[12px] font-normal text-[#66727F]">
              Known subtotal
            </span>
          )}
          <span className="block text-[11px] font-normal text-[#66727F]">
            Unrounded aggregate · informational
          </span>
        </span>
        <span className="text-[13px]">
          <span className="sr-only">Status </span>
          <span
            className={
              !m.current ? "font-medium text-[#B45309]" : "text-[#66727F]"
            }
          >
            {m.status === "approved"
              ? "Approved"
              : !m.current
                ? "Preview"
                : "Draft"}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "hidden size-4 text-[#66727F] transition-transform sm:block",
            open && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
      </div>
      {open && (
        <div id={panelId} className="flex flex-col gap-4 px-3 pb-5 pt-3">
          <div className="flex flex-col">
            <div
              aria-hidden
              className={cn(
                "hidden gap-4 border-b border-[#E3E8EE] pb-2 sm:grid",
                LINE_COLS,
              )}
            >
              {["Account", "Revenue", "Partner", "Rate", "Earnings"].map(
                (h, i) => (
                  <span
                    key={h}
                    className={cn(
                      eyebrowClass,
                      (i === 1 || i >= 3) && "text-right",
                    )}
                  >
                    {h}
                  </span>
                ),
              )}
            </div>
            <ul className="flex flex-col divide-y divide-[#EEF2F6]">
              {m.lines.map((l) => (
                <li
                  key={l.id}
                  className={cn(
                    "grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5 text-[14px] tabular-nums sm:items-baseline",
                    LINE_COLS,
                  )}
                >
                  <span className="col-span-2 sm:col-span-1">
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[#172033]">{l.title}</span>
                      {(l.identifier || l.note) && (
                        <span className="break-all font-mono text-[12px] text-[#66727F]">
                          {l.identifier ?? (
                            <span className="font-sans">{l.note}</span>
                          )}
                        </span>
                      )}
                    </span>
                  </span>
                  <Cell label="Revenue" className="sm:text-right">
                    {l.repeated
                      ? "Included above"
                      : l.note
                        ? "—"
                        : usd(l.revenue)}
                  </Cell>
                  <Cell label="Partner">{m.self ? "You" : l.partner}</Cell>
                  <Cell label="Rate" className="sm:text-right">
                    {l.rate}
                  </Cell>
                  <Cell label="Earnings" className="font-medium sm:text-right">
                    {l.excluded ? "Excluded" : usd(l.earnings)}
                  </Cell>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-[12px] leading-relaxed text-[#66727F]">
            {ROUNDING_DISCLOSURE}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={secondaryButton}
              onClick={() => onDetails("details")}
            >
              View details
            </button>
            {!!m.editing?.recipients.length && (
              <button
                type="button"
                className={cn(
                  quietButton,
                  "h-9 gap-1.5 px-3 text-[#3A4655] hover:text-[#0F766E]",
                )}
                onClick={onCorrect}
              >
                <PencilLine className="size-4" strokeWidth={1.75} aria-hidden />
                Correct month
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
function Cell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "col-span-2 flex justify-between gap-4 text-[#172033] sm:col-span-1 sm:block",
        className,
      )}
    >
      <span className="text-[12px] font-normal text-[#66727F] sm:sr-only">
        {label}
      </span>
      <span>{children}</span>
    </span>
  );
}
function RevisionHistory({ m }: { m: MerchantCorrectionMonth }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={eyebrowClass}>Revision history</h3>
      {!m.history.length ? (
        <p className="text-[13px] text-[#66727F]">
          No corrections for this month.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
          {[...m.history].reverse().map((h) => (
            <li key={h.id} className="flex flex-col gap-0.5 py-2.5 text-[13px]">
              <span className="text-[#172033]">
                {m.status === "approved" ? "Approved" : "Pending"} · {h.text}
              </span>
              <span className="text-[#66727F]">
                {h.actor} · {h.at} · {h.reason}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
