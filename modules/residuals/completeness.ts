import type { ResidualResult } from "./results-contracts";

type Contribution = ResidualResult["summary"]["contributions"][number];
type EarningLine =
  ResidualResult["recipients"][number]["detail"]["lines"][number];
export const settledDuplicate = (c: Contribution | undefined) =>
  !!c?.sourceTreatment?.duplicate && !c.sourceTreatment.pending;

/** Display facts only. Recorded scope is not missing money; unknown evidence remains unknown. */
export const revenueIncomplete = (cs: (Contribution | undefined)[]) =>
  cs.some(
    (c) =>
      !c ||
      (!settledDuplicate(c) &&
        (c.amount === null || c.sourceTreatment?.pending)),
  );

export function earningLineIncomplete(r: ResidualResult, line: EarningLine) {
  if (!line.excluded) return line.amount === null;
  if (!line.contributionId)
    return !!line.issue && line.issue !== "Excluded this month";
  const c = r.summary.contributions.find((c) => c.id === line.contributionId);
  return !c || (!settledDuplicate(c) && !c.noResidual && c.amount === null);
}

/** Settlement qualifies money only; a renewed replacement decision is still unresolved. */
export const settledScope = (r: ResidualResult, c: Contribution | undefined) =>
  !!c &&
  !r.inputs.decisions.some((d) => c.decisionIds.includes(d.id) && d.evidence.replacementReview) &&
  (settledDuplicate(c) || (!c.sourceTreatment?.pending && !c.included && c.amount !== null));
