import { adminCompleteness } from "./overview-projection";
import { earningLineIncomplete } from "./completeness";
import type { ResidualResult, ResultEvidence } from "./results-contracts";
import {
  compare,
  population,
  revenueFor,
  totalEarnings,
} from "./results-presentation";
import { decimalText, fromCents } from "./decimal";
import { formatMonth } from "./intake-contracts";

export type RowStatus =
  | "Calculated"
  | "Amount missing"
  | "Needs review"
  | "Needs allocation"
  | "Allocation excluded"
  | "Linked"
  | "No Partner earnings";
export type Comparison =
  | {
      kind: "approved" | "provisional";
      label: string;
      basis: string;
      completeness: ReturnType<typeof adminCompleteness>;
      figures: {
        revenue: string | null;
        earnings: string | null;
        processorMids: number;
      };
    }
  | { kind: "none"; label: string; reason: string };
export function monthComparison(
  month: string,
  previous: ResidualResult | null,
): Comparison {
  const [year, m] = month.split("-").map(Number);
  const id =
    m === 1
      ? `${year - 1}-12-01`
      : `${year}-${String(m - 1).padStart(2, "0")}-01`;
  const label = formatMonth(id);
  if (!previous || previous.month !== id || !previous.current)
    return {
      kind: "none",
      label,
      reason: `${label} has no approved or current calculated result.`,
    };
  return {
    kind: previous.status === "approved" ? "approved" : "provisional",
    label,
    basis:
      previous.status === "approved"
        ? `approved r${previous.revision}`
        : `draft r${previous.revision}, current calculation`,
    completeness: adminCompleteness(previous),
    figures: {
      revenue: revenueFor(previous, previous.evidence).value,
      earnings: totalEarnings(previous),
      processorMids: population(previous).mids,
    },
  };
}
/** Recipient-month cents are authoritative. Stale previews carry precise, explicitly provisional values. */
export function partnerTotals(r: ResidualResult) {
  return r.recipients
    .map((p) => ({
      id: p.payeeId,
      name: p.name,
      availability: p.availability,
      incomplete: p.detail.lines.some((l) => earningLineIncomplete(r, l)),
      value: r.current
        ? p.roundedCents === null
          ? null
          : decimalText(fromCents(p.roundedCents))
        : p.preciseAmount,
    }))
    .sort(
      (a, b) =>
        (a.value === null || b.value === null
          ? a.value === b.value
            ? 0
            : a.value === null
              ? 1
              : -1
          : compare(b.value, a.value)) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
export function rowStatus(
  r: ResidualResult,
  lines: ResultEvidence[],
  merchantId: string,
): RowStatus {
  const contributions = r.summary.contributions.filter((c) =>
    lines.some((l) => l.id === c.id),
  );
  if (
    r.termConflicts.includes(merchantId) ||
    r.reviewRequired?.includes(merchantId)
  )
    return "Needs review";
  if (contributions.some((c) => c.included && c.amount === null))
    return "Amount missing";
  if (
    r.summary.issues.some((i) => lines.some((l) => l.id === i.contributionId))
  )
    return "Needs allocation";
  if (
    contributions.length &&
    contributions.every((c) => c.included && c.allocationExcluded)
  )
    return "Allocation excluded";
  if (
    contributions.length &&
    contributions.every((c) => c.included && c.noResidual)
  )
    return "No Partner earnings";
  if (
    r.recipients.some((p) =>
      p.detail.lines.some(
        (l) => l.merchantId === merchantId && !l.excluded && !!l.issue,
      ),
    )
  )
    return "Needs allocation";
  if (!r.current) return "Needs review";
  return "Calculated";
}
export const historyOperation: Record<string, string> = {
  startIntake: "Opened draft",
  addIntakeScope: "Added source",
  commitOriginal: "Uploaded original file",
  normalizeOriginal: "Validated source file",
  confirmReplacement: "Replaced source file",
  setSourceDisposition: "Updated source disposition",
  resolveResidual: "Resolved residual evidence",
  saveDraftAllocation: "Saved draft allocation",
  adjustment: "Adjusted earnings",
  stageMerchantCorrection: "Staged Merchant correction",
  persistCalculation: "Saved calculation",
  reviewCalculation: "Reviewed updated result",
  publish: "Approved revision",
};

/** A successful receipt can still record a failed validation or an already-normalized source. */
export function historyLabel(h: ResidualResult["history"][number]) {
  if (h.operation === "normalizeOriginal") {
    if (h.result.alreadyNormalized) return "Source file already normalized";
    return h.result.disposition === "ready"
      ? "Validated source file"
      : "Source validation needs attention";
  }
  return historyOperation[h.operation] ?? "Recorded update";
}
