"use client";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  eyebrowClass,
  hintClass,
  inputClass,
  labelClass,
  PercentInput,
  primaryButton,
  quietButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import {
  DialogBody,
  DialogCancel,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./pinned/dialog";
import { percentage } from "@/modules/residuals/decimal";
import { validRate } from "@/modules/residuals/economics-contracts";
export type Allocation = {
  partnerId: string;
  rate: string;
  description?: string;
};
export type AllocationChange = {
  scope: "month" | "recurring";
  allocations: Allocation[];
  reason: string;
  by?: string;
  at?: string;
};
export type TermInfo = {
  applicable: Allocation[];
  later: { allocations: Allocation[]; effectiveFrom: string }[];
};
type DemoDetail = {
  terms: Record<string, TermInfo>;
  conflicts: {
    merchantId: string;
    merchantName: string;
    reviewed: Allocation[] | null;
    current: Allocation[];
    proposed: Allocation[] | null;
    note?: string;
  }[];
};
const formatResidualMonth = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
export const allocationLabel = (rows: Allocation[]) =>
  rows.length
    ? rows
        .map(
          (r) =>
            `${r.partnerId} ${r.description ?? (r.rate === "" ? "Not available" : `${r.rate}%`)}`,
        )
        .join(", ")
    : "No applicable terms";
export function EditAllocationDialog({
  options,
  merchantName,
  month,
  info,
  existing,
  onCancel,
  onSave,
}: {
  options: { value: string; label: string }[];
  merchantName: string;
  month: string;
  info: DemoDetail["terms"][string];
  existing: AllocationChange | undefined;
  onCancel: () => void;
  onSave: (c: Omit<AllocationChange, "by" | "at"> | null) => void;
}) {
  const id = useId();
  const start = existing?.allocations ?? info.applicable;
  const [rows, setRows] = useState<Allocation[]>(
    start.length ? start : [{ partnerId: "", rate: "" }],
  );
  const [scope, setScope] = useState<AllocationChange["scope"]>(
    existing?.scope ?? "month",
  );
  const [reason, setReason] = useState(existing?.reason ?? "");
  const [error, setError] = useState<string | null>(null);
  const monthLabel = formatResidualMonth(month);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = rows.filter((r) => r.partnerId);
    if (
      clean.some(
        (r) =>
          !(r.rate === "" && r.description) &&
          (!/^\d{1,3}(\.\d{1,38})?$/.test(r.rate) ||
            !validRate(percentage(r.rate))),
      )
    )
      return setError("Enter a rate from 0% to 100% for each Partner.");
    if (new Set(clean.map((r) => r.partnerId)).size !== clean.length)
      return setError("Each Partner can appear once.");
    if (!reason.trim()) return setError("Add a reason for the history.");
    onSave({ scope, allocations: clean, reason: reason.trim() });
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle>Edit allocation · {merchantName}</DialogTitle>
        <DialogDescription>
          Applicable for {monthLabel}:{" "}
          {allocationLabel(
            info.applicable.map((r) => ({
              ...r,
              partnerId:
                options.find((o) => o.value === r.partnerId)?.label ??
                "Partner",
            })),
          )}
          . Draft earnings recalculate immediately.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className={cn(labelClass, "mb-2")}>Partners and rates</legend>
          {rows.map((r, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="sr-only" id={`${id}-p${i}`}>
                  Partner {i + 1}
                </span>
                <AppSelect
                  aria-label={`Partner ${i + 1}`}
                  value={r.partnerId}
                  onValueChange={(v) =>
                    setRows(
                      rows.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              partnerId: v,
                              description: undefined,
                              rate: x.description ? "" : x.rate,
                            }
                          : x,
                      ),
                    )
                  }
                  options={options}
                  placeholder="Choose a Partner"
                />
              </div>
              <div className="w-28">
                <PercentInput
                  id={`${id}-r${i}`}
                  label="Rate"
                  value={r.rate}
                  hint={
                    r.description
                      ? `${r.description} · retained unless replaced`
                      : undefined
                  }
                  onChange={(v) =>
                    setRows(
                      rows.map((x, j) =>
                        j === i ? { ...x, rate: v, description: undefined } : x,
                      ),
                    )
                  }
                />
              </div>
              <button
                type="button"
                className={cn(
                  quietButton,
                  "h-10 px-2.5 text-[#66727F] hover:text-[#172033]",
                )}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className={cn(quietButton, "h-9 self-start px-3")}
            onClick={() => setRows([...rows, { partnerId: "", rate: "" }])}
          >
            Add Partner
          </button>
          <p className={hintClass}>
            Remove every Partner for no Partner earnings on this Merchant.
          </p>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className={cn(labelClass, "mb-2")}>Applies to</legend>
          {(
            [
              [
                "month",
                "This month only",
                `Recalculates ${monthLabel}. Recurring terms don't change.`,
              ],
              [
                "recurring",
                "This month and future months",
                `Effective from ${monthLabel}. Staged now and applied to recurring terms when the month is approved.`,
              ],
            ] as const
          ).map(([value, title, hint]) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer gap-3 rounded-[8px] border px-3 py-2.5",
                scope === value ? "border-[#0F766E]" : "border-[#E3E8EE]",
              )}
            >
              <input
                type="radio"
                name={`${id}-scope`}
                value={value}
                checked={scope === value}
                onChange={() => setScope(value)}
                className="mt-1 accent-[#0F766E]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] font-medium text-[#172033]">
                  {title}
                </span>
                <span className={hintClass}>{hint}</span>
              </span>
            </label>
          ))}
          {scope === "recurring" && info.later.length > 0 && (
            <p className={hintClass}>
              Later scheduled terms stay in place:{" "}
              {info.later
                .map(
                  (t) =>
                    `${allocationLabel(t.allocations.map((r) => ({ ...r, partnerId: options.find((o) => o.value === r.partnerId)?.label ?? "Partner" })))} from ${formatResidualMonth(t.effectiveFrom)}`,
                )
                .join("; ")}
              .
            </p>
          )}
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-reason`} className={labelClass}>
            Reason
          </label>
          <input
            id={`${id}-reason`}
            className={inputClass}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="text-[12px] text-[#B42318]">
            {error}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        {existing && (
          <button
            type="button"
            className={cn(
              quietButton,
              "mr-auto h-9 px-3 text-[#66727F] hover:text-[#172033]",
            )}
            onClick={() => onSave(null)}
          >
            Remove change
          </button>
        )}
        <DialogCancel onClick={onCancel}>Cancel</DialogCancel>
        <button type="submit" className={primaryButton}>
          Save allocation
        </button>
      </DialogFooter>
    </form>
  );
}

/* ---------- Terms changed since review ---------- */

export function TermsConflictPanel({
  d,
  editable,
  onUseCurrent,
  onKeep,
  onRevise,
  embedded = false,
}: {
  d: DemoDetail;
  editable: boolean;
  onUseCurrent: (merchantId: string, name: string) => void;
  onKeep: (merchantId: string, name: string) => void;
  onRevise: (merchantId: string) => void;
  embedded?: boolean;
}) {
  if (!d.conflicts.length) return null;
  const content = (
    <DrawerList>
      {d.conflicts.map((c) => (
        <li key={c.merchantId} className="flex flex-col gap-3 py-3">
          <p className="text-[14px] font-medium text-[#172033]">
            {c.merchantName}
          </p>
          <dl className="grid gap-2 text-[13px] sm:grid-cols-3">
            <TermCell
              label="Reviewed"
              value={
                c.reviewed ? allocationLabel(c.reviewed) : "Not calculated yet"
              }
            />
            <TermCell
              label="Current"
              value={allocationLabel(c.current)}
              note={c.note}
            />
            <TermCell
              label="Proposed in this draft"
              value={c.proposed ? allocationLabel(c.proposed) : "No proposal"}
            />
          </dl>
          {editable && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={() => onUseCurrent(c.merchantId, c.merchantName)}
                >
                  Use current terms
                </button>
                {c.proposed && (
                  <button
                    type="button"
                    className={secondaryButton}
                    onClick={() => onKeep(c.merchantId, c.merchantName)}
                  >
                    Reconfirm proposal
                  </button>
                )}
                <button
                  type="button"
                  className={cn(quietButton, "h-9 px-3")}
                  onClick={() => onRevise(c.merchantId)}
                >
                  Revise proposal
                </button>
              </div>
              <p className={hintClass}>
                {c.proposed
                  ? "Use current drops this draft's proposal. Reconfirm keeps it against the current baseline and recalculates; review the updated result before approval."
                  : "Use current adopts the current terms as the reviewed baseline."}
              </p>
            </div>
          )}
        </li>
      ))}
    </DrawerList>
  );
  return embedded ? (
    content
  ) : (
    <DrawerSection
      title={`Terms changed since review · ${d.conflicts.length}`}
      note="Recurring terms for these Merchants changed after this draft was reviewed. Nothing is overwritten silently."
    >
      {content}
    </DrawerSection>
  );
}

function DrawerSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={eyebrowClass}>{title}</h3>
      {note && (
        <p className="text-pretty text-[12px] leading-relaxed text-[#66727F]">
          {note}
        </p>
      )}
      {children}
    </section>
  );
}

function DrawerList({ children }: { children: ReactNode }) {
  return (
    <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
      {children}
    </ul>
  );
}

function TermCell({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string | null;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[11px] text-[#66727F]">{label}</dt>
      <dd className="text-[#172033]">
        {value}
        {note && (
          <span className="block text-[11px] text-[#66727F]">{note}</span>
        )}
      </dd>
    </div>
  );
}
