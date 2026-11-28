import { uuid, type AccountCreation } from "@/modules/merchants/accounts";
import { validRate } from "./economics-contracts";
export type ResolutionCommand = {
  operation: "resolveResidual";
  requestId: string;
  revisionId: string;
  expectedGeneration: number;
  dependencyDigest: string;
  contributionIds: string[];
  reason: string;
} & (
  | { action: "amount"; amount: string }
  | {
      action: "review_duplicates";
      counterparts: { contributionId: string; counterpartId: string }[];
    }
  | {
      action: "review_source";
      treatment: "retained" | "merchant_terms" | "distinct" | "duplicate";
      counterpartId?: string;
    }
  | {
      action:
        | "exclude_revenue"
        | "exclude_allocation"
        | "no_residual"
        | "clear_revenue"
        | "clear_allocation";
    }
  | {
      action: "link";
      account: { id: string } | { merchant: AccountCreation["merchant"] };
      earnings: "merchant-terms" | "change" | "no-residual" | "term";
      term?: { payeeId: string; rate: string; effectiveMonth: string };
    }
  | {
      action: "terms";
      payeeId: string;
      mode: "follow" | "percent";
      rate: string | null;
      effectiveMonth: string;
    }
);
export function validResolution(i: ResolutionCommand): boolean {
  if (
    !i ||
    !uuid(i.requestId) ||
    !uuid(i.revisionId) ||
    !Number.isSafeInteger(i.expectedGeneration) ||
    i.expectedGeneration < 0 ||
    typeof i.dependencyDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(i.dependencyDigest) ||
    !Array.isArray(i.contributionIds) ||
    !i.contributionIds.length ||
    i.contributionIds.length > 2000 ||
    !i.contributionIds.every(uuid) ||
    new Set(i.contributionIds).size !== i.contributionIds.length ||
    typeof i.reason !== "string" ||
    !i.reason.trim() ||
    i.reason.length > 2000
  )
    return false;
  if (i.action === "amount")
    return (
      i.contributionIds.length === 1 &&
      typeof i.amount === "string" &&
      /^-?\d{1,15}(\.\d{1,2})?$/.test(i.amount)
    );
  if (i.action === "review_duplicates")
    return (
      Array.isArray(i.counterparts) &&
      i.counterparts.length === i.contributionIds.length &&
      new Set(i.counterparts.map((x) => x.contributionId)).size ===
        i.counterparts.length &&
      i.counterparts.every(
        (x) =>
          uuid(x.contributionId) &&
          uuid(x.counterpartId) &&
          i.contributionIds.includes(x.contributionId) &&
          !i.contributionIds.includes(x.counterpartId),
      )
    );
  if (i.action === "review_source")
    return (
      i.contributionIds.length === 1 &&
      ["retained", "merchant_terms", "distinct", "duplicate"].includes(
        i.treatment,
      ) &&
      (i.treatment !== "duplicate" || uuid(i.counterpartId))
    );
  if (i.action === "terms")
    return (
      uuid(i.payeeId) &&
      ["follow", "percent"].includes(i.mode) &&
      (i.mode === "follow" ? i.rate === null : validRate(i.rate)) &&
      /^\d{4}-(0[1-9]|1[0-2])-01$/.test(i.effectiveMonth)
    );
  if (i.action === "link") {
    if (
      !i.account ||
      typeof i.account !== "object" ||
      !["merchant-terms", "change", "no-residual", "term"].includes(i.earnings)
    )
      return false;
    if (
      i.earnings === "term" &&
      (!i.term ||
        !uuid(i.term.payeeId) ||
        !validRate(i.term.rate) ||
        !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(i.term.effectiveMonth))
    )
      return false;
    if ("id" in i.account) return uuid(i.account.id);
    const m = i.account.merchant;
    return (
      !!m &&
      typeof m === "object" &&
      ("id" in m
        ? uuid(m.id) &&
          Number.isSafeInteger(m.expectedRevision) &&
          m.expectedRevision >= 0
        : typeof m.displayName === "string" &&
          !!m.displayName.trim() &&
          m.displayName.length <= 500 &&
          [null, "low", "moderate", "high"].includes(m.tier))
    );
  }
  return [
    "exclude_revenue",
    "exclude_allocation",
    "no_residual",
    "clear_revenue",
    "clear_allocation",
  ].includes(i.action);
}
/** Legacy decisions keep their original revenue-exclusion meaning. */
export function decisionScope(d: {
  kind: string;
  evidence: Record<string, unknown>;
}) {
  const renewed = d.evidence.replacementReview as { scope?: string } | undefined;
  if (renewed && ["identity", "revenue", "allocation"].includes(renewed.scope ?? ""))
    return renewed.scope!;
  const review = d.evidence.sourceReview as { action?: string } | undefined;
  if (review)
    return ["distinct", "duplicate"].includes(review.action ?? "")
      ? "overlap"
      : "source_policy";
  if (d.kind === "allocation" && typeof d.evidence.accountId === "string")
    return "identity";
  return d.evidence.scope === "allocation" ||
    d.kind === "allocation" ||
    d.kind === "no_residual"
    ? "allocation"
    : "revenue";
}
