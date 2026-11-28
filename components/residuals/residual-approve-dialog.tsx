"use client";
// Port of the pinned ApproveDialog and ChangeSummary. Request identity replaces
// the prototype selector; the repository capability contract is authoritative.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import type { ApprovalCommand } from "@/modules/residuals/approval-contracts";
import { approveResidualAction } from "@/modules/residuals/approval-actions";
import {
  revenueFor,
  totalEarnings,
  usd,
} from "@/modules/residuals/results-presentation";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import {
  eyebrowClass,
  quietButton,
} from "@/components/partners/pinned/term-controls";
import { termText } from "./residual-result-evidence";
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogCancel,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  dialogPrimaryClass,
  dialogInputClass,
} from "./pinned/dialog";
import { cn } from "@/lib/utils";
import { adminCompleteness } from "@/modules/residuals/overview-projection";

export type ApprovalView = {
  name: string;
  authorized: boolean;
  pending: ApprovalCommand | null;
};
export function ResidualApproveDialog({
  result: r,
  publishedRevision,
  identity,
  open,
  onOpenChange,
  onReviewBlocker,
}: {
  result: ResidualResult;
  publishedRevision?: number;
  identity: ApprovalView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReviewBlocker: (blocker: string) => void;
}) {
  const router = useRouter();
  const reviewing = useRef(false);
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const [request, setRequest] = useState<ApprovalCommand | null>(
    identity.pending,
  );
  const blocked =
    !r.readiness.ready || !r.current || !r.package || !identity.authorized;
  const label = formatMonth(r.month);
  const completeness = adminCompleteness(r);
  const revenue = revenueFor(r, r.evidence).value;
  const earnings = totalEarnings(r);
  async function approve() {
    if (busy || blocked || !r.calculationRequestId) return;
    const command = request ?? {
      requestId: crypto.randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
      calculationRequestId: r.calculationRequestId,
      dependencyDigest: r.dependencyDigest,
    };
    setRequest(command);
    setBusy(true);
    setStatus("Saving and verifying the approved package…");
    try {
      const response = await approveResidualAction(command);
      if (response.ok) {
        setStatus("");
        onOpenChange(false);
        router.refresh();
      } else if (response.error === "unconfirmed")
        setStatus(
          "Approval not confirmed. Check and resume this same request; the published revision remains available.",
        );
      else {
        setStatus(
          response.error === "denied"
            ? "Approval authority is unavailable. Your verified identity, active Admin membership and approval capability are required."
            : "This reviewed draft changed. Refresh, resolve changed terms, recalculate and review again before approval.",
        );
        setRequest(null);
        router.refresh();
      }
    } catch {
      setStatus("Approval not confirmed. Check and resume this same request.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) onOpenChange(v);
      }}
    >
      <DialogContent
        size="confirm"
        showCloseButton={!busy}
        onCloseAutoFocus={(e) => {
          if (reviewing.current) {
            e.preventDefault();
            reviewing.current = false;
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            Approve {label} · revision {r.revision}
          </DialogTitle>
          <DialogDescription>
            Publishes this revision to Partner earnings and Merchant Residuals.
            {publishedRevision !== undefined &&
              ` Approved revision ${publishedRevision} stays in history.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-[#E5EAF0] px-5 py-4">
            <div className="flex flex-col gap-1">
              <dt className={eyebrowClass}>Two of Swords residual revenue</dt>
              <dd className="font-serif text-[22px] font-medium tabular-nums text-[#172033]">
                {usd(revenue)}
                {revenue !== null && completeness.revenue.partial && (
                  <span className="block font-sans text-[12px] font-normal text-[#66727F]">
                    Known subtotal
                  </span>
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className={eyebrowClass}>Partner earnings</dt>
              <dd className="font-serif text-[22px] font-medium tabular-nums text-[#172033]">
                {usd(earnings)}
                {earnings !== null && completeness.earnings.partial && (
                  <span className="block font-sans text-[12px] font-normal text-[#66727F]">
                    Known subtotal
                  </span>
                )}
              </dd>
            </div>
            <div className="col-span-2 border-t border-[#EEF2F6] pt-3 text-[13px] text-[#66727F]">
              {r.decisions.length + r.readiness.excludedSources} dispositions ·{" "}
              {r.inputs.changes.length + r.inputs.adjustments.length}{" "}
              corrections
            </div>
          </dl>
          <ChangeSummary result={r} />
          {r.readiness.blockers.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-medium text-[#B45309]">
                {r.readiness.blockers.length}{" "}
                {r.readiness.blockers.length === 1
                  ? "item blocks"
                  : "items block"}{" "}
                approval
              </p>
              <ul className="flex max-h-48 flex-col divide-y divide-[#EEF2F6] overflow-y-auto">
                {r.readiness.blockers.map((b, i) => (
                  <li
                    key={i}
                    className="flex items-start justify-between gap-3 py-2 text-[13px] text-[#172033]"
                  >
                    <span className="text-pretty">{b}</span>
                    <button
                      type="button"
                      className={cn(quietButton, "shrink-0")}
                      onClick={() => {
                        reviewing.current = true;
                        onOpenChange(false);
                        onReviewBlocker(b);
                      }}
                    >
                      Review
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <p className="text-[13px] font-medium text-[#172033]">
              Approving as
            </p>
            <p className={cn(dialogInputClass, "flex items-center")}>
              {identity.name}
            </p>
            <p
              className={
                identity.authorized
                  ? "text-[12px] leading-relaxed text-[#66727F]"
                  : "text-[12px] leading-relaxed text-[#B42318]"
              }
            >
              {identity.authorized
                ? "Your approval authority is checked again when publishing."
                : "Approval unavailable. A verified identity, active Admin membership and explicit approval capability are required."}
            </p>
          </div>
          {status && (
            <p
              role="status"
              className="text-[13px] leading-relaxed text-[#66727F]"
            >
              {status}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogCancel disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </DialogCancel>
          <button
            type="button"
            disabled={busy || blocked}
            onClick={() => void approve()}
            className={dialogPrimaryClass}
          >
            {busy
              ? "Verifying approval…"
              : request
                ? "Check and resume approval"
                : "Approve and publish"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function ChangeSummary({ result: r }: { result: ResidualResult }) {
  const recurring = r.inputs.changes.filter((c) => c.intent === "recurring"),
    monthOnly = r.inputs.changes.filter((c) => c.intent !== "recurring");
  const label = (c: (typeof recurring)[number]) => {
    const s = r.inputs.scopes.find((s) => s.id === c.schedule_id);
    return `${r.merchants.find((m) => m.id === s?.merchant_id)?.name ?? "Merchant"} · ${r.partners.find((p) => p.id === s?.payee_id)?.name ?? "Partner"}: ${termText(c)}`;
  };
  return (
    <dl className="flex flex-col gap-2 text-[13px]">
      {recurring.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <dt className="font-medium text-[#172033]">
            Recurring changes applied on approval · effective from{" "}
            {formatMonth(r.month)}
          </dt>
          {recurring.map((c) => (
            <dd key={c.id} className="text-[#66727F]">
              {label(c)}
            </dd>
          ))}
        </div>
      )}
      {monthOnly.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <dt className="font-medium text-[#172033]">
            This month only · recurring terms unchanged
          </dt>
          {monthOnly.map((c) => (
            <dd key={c.id} className="text-[#66727F]">
              {label(c)}
            </dd>
          ))}
        </div>
      )}
      {r.inputs.adjustments.length > 0 && (
        <div className="flex gap-1">
          <dt className="font-medium text-[#172033]">Earnings adjustments:</dt>
          <dd className="text-[#66727F]">
            {r.inputs.adjustments.length} · this month only
          </dd>
        </div>
      )}
      {r.readiness.excludedSources > 0 && (
        <div className="flex gap-1">
          <dt className="font-medium text-[#172033]">Exclusions:</dt>
          <dd className="text-[#66727F]">{r.readiness.excludedSources}</dd>
        </div>
      )}
    </dl>
  );
}
