"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  formatMonth as formatResidualMonth,
  monthHref as residualMonthHref,
  type MonthSummary,
} from "@/modules/residuals/intake-contracts";
import { useIntakeSave } from "./save-state";

import {
  eyebrowClass,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  Dialog,
  DialogBody,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  dialogInputClass,
  dialogPrimaryClass,
} from "@/components/residuals/pinned/dialog";
import { cn } from "@/lib/utils";

const MONTHS = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
];

export function ResidualStartDialog({
  open,
  onOpenChange,
  rows,
  currentMonth,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rows: MonthSummary[];
  currentMonth: string;
}) {
  const id = useId();
  const router = useRouter();
  const save = useIntakeSave();
  const [month, setMonth] = useState(currentMonth.slice(5, 7));
  const [year, setYear] = useState(currentMonth.slice(0, 4));
  const YEARS = Array.from(
    new Set([
      ...Array.from({ length: 5 }, (_, i) =>
        String(Number(currentMonth.slice(0, 4)) - 2 + i),
      ),
      ...rows.map((r) => r.month.slice(0, 4)),
    ]),
  ).sort();
  const monthId = `${year}-${month}`;
  const existing = rows.find((r) => r.month.slice(0, 7) === monthId);
  const approved = existing?.approvedRevision;
  const drafts = rows.filter((r) => r.draftRevision !== null);
  const go = async () => {
    if (!existing) {
      const result = await save.run({
        operation: "startIntake",
        requestId: crypto.randomUUID(),
        month: monthId + "-01",
        change: false,
      });
      if (!result.ok) return;
    }
    onOpenChange(false);
    router.push(`${residualMonthHref(monthId)}?tab=files`);
  };

  const status = !existing
    ? {
        tone: "bg-[#C9D1DB]",
        text: "Not started yet. Starting creates draft revision 1.",
      }
    : existing.draftRevision
      ? {
          tone: "bg-[#B45309]",
          text: `Draft revision ${existing.draftRevision} already in progress.`,
        }
      : {
          tone: "bg-[#0F766E]",
          text: `Approved revision ${approved}. Opening it doesn't start a change.`,
        };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="form">
        <DialogHeader>
          <DialogTitle>Start or resume a month</DialogTitle>
          <DialogDescription>
            New months inherit the expected-source checklist.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="gap-6">
          {drafts.length > 0 && (
            <section
              aria-labelledby={`${id}-progress`}
              className="flex flex-col gap-3"
            >
              <h3 id={`${id}-progress`} className={eyebrowClass}>
                In progress
              </h3>
              <ul className="flex flex-col rounded-xl border border-[#E5EAF0]">
                {drafts.map((s, i) => (
                  <li
                    key={s.month}
                    className={cn(
                      "flex items-center justify-between gap-4 px-5 py-4",
                      i > 0 && "border-t border-[#EEF2F6]",
                    )}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-serif text-[18px] font-medium leading-snug text-[#172033]">
                        {formatResidualMonth(s.month)}
                      </span>
                      <span className="text-[13px] text-[#B45309]">
                        Draft r{s.draftRevision}
                      </span>
                    </div>
                    <Link
                      href={residualMonthHref(s.month)}
                      onClick={() => onOpenChange(false)}
                      className={secondaryButton}
                    >
                      Resume
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <fieldset className="flex flex-col gap-3">
            <legend className={cn(eyebrowClass, "mb-3")}>
              {drafts.length > 0 ? "Or start a new month" : "Reporting month"}
            </legend>
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${id}-m`}
                  className="text-[13px] font-medium text-[#172033]"
                >
                  Month
                </label>
                <AppSelect
                  id={`${id}-m`}
                  value={month}
                  onValueChange={setMonth}
                  options={MONTHS.map((m) => ({
                    value: m,
                    label: formatResidualMonth(`2026-${m}`).split(" ")[0],
                  }))}
                  className={dialogInputClass}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${id}-y`}
                  className="text-[13px] font-medium text-[#172033]"
                >
                  Year
                </label>
                <AppSelect
                  id={`${id}-y`}
                  value={year}
                  onValueChange={setYear}
                  options={YEARS.map((y) => ({ value: y, label: y }))}
                  className={dialogInputClass}
                />
              </div>
            </div>
            <p
              className="flex items-center gap-2 text-[13px] text-[#66727F]"
              aria-live="polite"
            >
              <span
                className={cn("size-1.5 shrink-0 rounded-full", status.tone)}
                aria-hidden="true"
              />
              {status.text}
            </p>
          </fieldset>
        </DialogBody>

        <div className="px-8">{save.feedback}</div>
        <DialogFooter>
          <DialogCancel onClick={() => onOpenChange(false)}>
            Cancel
          </DialogCancel>
          <button
            type="button"
            onClick={go}
            disabled={save.busy}
            className={dialogPrimaryClass}
          >
            {!existing
              ? `Start ${formatResidualMonth(monthId)}`
              : existing.draftRevision
                ? "Resume draft"
                : "Open month"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
