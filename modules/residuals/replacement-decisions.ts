import type { CalculationInput } from "./calculator";
import { decimal, decimalText } from "./decimal";
import { possibleSourceOverlap, sourceFingerprint, sourceReview, type SourceReview } from "./other-processors";
import { decisionScope } from "./resolution-contracts";

type Line = CalculationInput["lines"][number];
type Decision = CalculationInput["decisions"][number];
const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
function canonical(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify(value.map(canonical));
  if (value && typeof value === "object") return JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  return JSON.stringify(value ?? null);
}
const amount = (v: string | null) => v === null ? null : decimalText(decimal(v));
export function replacementPeriodAuthority(sourcePeriod: unknown, family?: string) {
  if (!sourcePeriod || typeof sourcePeriod !== "object" || Array.isArray(sourcePeriod)) return sourcePeriod;
  // normalizeStandard keeps wrapper provenance beside the native period fields.
  // The guarded writer already binds the reporting month; these five fields
  // locate the evidence but do not change its financial period. Retain every
  // other field (including unknown future fields) in the authority comparison.
  return Object.fromEntries(Object.entries(sourcePeriod).filter(([key]) =>
    // NMI's validated origin section/field distinguish commission, returns and
    // adjustments, so they remain authority rather than wrapper location.
    (family === "nmi" && ["sourceSheet", "sourceRevenueField"].includes(key)) ||
    !["sourceFile", "sourceSheet", "sourceRow", "sourceRevenueField", "reportingMonth"].includes(key)));
}
const rowIdentity = (l: Line) => [l.sourceIdentity?.family, l.sourceIdentity?.provider,
  l.sourceIdentity?.identifiers?.map(i => [i.namespace, i.value, i.eligible])];
const identity = (l: Line) => [...rowIdentity(l), replacementPeriodAuthority(l.sourcePeriod,l.sourceIdentity?.family)];
const association = (l: Line) => [l.account_id, l.merchant_id, l.sourceIdentity?.matchEvidence];
const payout = (l: Line) => l.source_payout ? [l.source_payout.version, l.source_payout.field,
  l.source_payout.amount === null ? null : amount(l.source_payout.amount), l.source_payout.rawAmount] : null;
const financial = (l: Line) => [amount(l.amount), payout(l), l.sourceIdentity?.other, l.disposition];
const applies = (d: Decision, l: Line) => d.contribution_id === l.id || (!d.contribution_id && d.source_id === l.source_id);

/** The existing whole-Merchant allocation editor reviews only that Merchant's
 * selected, resolved rows. Identity and other decision scopes remain separate. */
export function allocationReplacementReviews(input: CalculationInput, merchantId: string) {
  const lines = input.lines.filter(l => l.merchant_id === merchantId && l.account_id &&
    input.accounts.some(a => a.id === l.account_id && a.merchant_id === merchantId) &&
    !input.decisions.some(d => applies(d,l) && d.evidence.replacementReview && decisionScope(d) === "identity"));
  return input.decisions.filter(d => d.evidence.replacementReview && decisionScope(d) === "allocation" &&
    lines.some(l => l.id === d.contribution_id));
}

/** Only replacement may establish new provenance for equivalent evidence. Never
 * weaken the persisted source fingerprint or treat an account total as a row. */
export function replacementDecisions(
  before: CalculationInput,
  after: CalculationInput,
  oldSource: string,
  newSource: string,
  idFor: (prior: string, line: string) => string,
) {
  const oldLines = before.lines.filter(l => l.source_id === oldSource);
  const newLines = after.lines.filter(l => l.source_id === newSource);
  const pairs = new Map<string, Line>();
  for (const old of oldLines) {
    if (before.month !== after.month || !old.sourceIdentity?.identifiers.some(i => i.eligible && i.value) || old.sourcePeriod === undefined) continue;
    const candidates = newLines.filter(l => same(identity(old), identity(l)));
    // A repeated identifier/period must not inherit a decision by row position.
    if (candidates.length === 1 && oldLines.filter(l => same(identity(old), identity(l))).length === 1)
      pairs.set(old.id, candidates[0]);
  }
  const carried: Decision[] = [], superseded: Decision[] = [];
  const reviews: { oldContributionId: string; newContributionId: string | null; reason: string }[] = [];
  // A coordinate may locate an affected row for a review marker, never grant
  // authority. Removed rows have no new decision to bind.
  const affected = (old: Line) => {
    const identified = newLines.filter(l => same(rowIdentity(old), rowIdentity(l)));
    if (identified.length === 1) return identified[0];
    const at = newLines.filter(l => l.coordinate.split(":")[0] === old.coordinate.split(":")[0]);
    return at.length === 1 ? at[0] : undefined;
  };
  const lineage = (d: Decision, old: Line, next: Line, evidence: Decision["evidence"]) => ({
    ...evidence,
    affectedContributionIds: [next.id],
    replacement: { version: 1, priorDecision: d, priorContributionId: old.id,
      priorSourceId: old.source_id, sourceId: next.source_id,
      priorFingerprint: sourceFingerprint(old, before.decisions) },
  });
  const add = (d: Decision, old: Line, next: Line, valid: boolean) => {
    const scope = decisionScope(d);
    const evidence = valid ? d.evidence : {
      scope,
      replacementReview: { version: 1, scope },
    };
    const copy: Decision = { ...d, id: idFor(d.id, next.id), contribution_id: next.id, source_id: null,
      kind: valid ? d.kind : "allocation", evidence: lineage(d, old, next, evidence) };
    carried.push(copy);
    if (!valid) reviews.push({oldContributionId:old.id,newContributionId:next.id,
      reason: `${scope === "identity" ? "Identity" : scope === "revenue" ? "Revenue" : "Allocation"} decision requires review after replacement`});
  };
  // Scope-specific financial/identity decisions first: overlap fingerprints also
  // include the resulting amount/exclusion decisions.
  for (const old of oldLines) {
    const next = pairs.get(old.id) ?? affected(old);
    if (!next) continue;
    for (const d of before.decisions.filter(d => applies(d, old) && !d.evidence.sourceReview)) {
      const associated = !!old.account_id && !!old.merchant_id && same(association(old), association(next));
      const valid = pairs.has(old.id) && !d.evidence.replacementReview && associated &&
        (decisionScope(d) === "identity" || same(financial(old), financial(next)));
      add(d, old, next, valid);
    }
  }
  const active = after.decisions.filter(d => !oldLines.some(l => applies(d, l)));
  const proposed = [...active, ...carried];
  // Every reviewed relationship touching either side of this replacement is
  // reconciled. Unchanged-source decisions are replaced atomically, with their
  // complete prior record retained in lineage and the confirmation receipt.
  for (const d of before.decisions.filter(d => !!d.evidence.sourceReview && !!d.contribution_id)) {
    const old = before.lines.find(l => l.id === d.contribution_id);
    if (!old) continue;
    const review = d.evidence.sourceReview as SourceReview;
    const neighbors = before.lines.filter(l => possibleSourceOverlap(old, l));
    if (old.source_id !== oldSource && !neighbors.some(l => l.source_id === oldSource)) continue;
    const next = old.source_id === oldSource ? pairs.get(old.id) ?? affected(old) : after.lines.find(l => l.id === old.id);
    if (!next) continue;
    const mapped = neighbors.map(l => l.source_id === oldSource ? pairs.get(l.id) : after.lines.find(n => n.id === l.id));
    const nextNeighbors = after.lines.filter(l => possibleSourceOverlap(next, l));
    const state = sourceReview(old, before.lines, before.decisions);
    const overlap = ["distinct", "duplicate"].includes(review.action);
    const equivalent = (a: Line, b: Line) => same(identity(a), identity(b)) && same(association(a), association(b)) &&
      same(financial(a), financial(b)) &&
      same(before.decisions.filter(d => applies(d, a) && ["amount", "exclude"].includes(d.kind)).map(d => [d.kind, decisionScope(d), d.evidence.amount]),
        proposed.filter(d => applies(d, b) && ["amount", "exclude"].includes(d.kind)).map(d => [d.kind, decisionScope(d), d.evidence.amount]));
    const authority = neighbors.find(l => sourceFingerprint(l, before.decisions) === review.authority);
    const nextAuthority = authority && (authority.source_id === oldSource ? pairs.get(authority.id) : after.lines.find(l => l.id === authority.id));
    const valid = review.version === 1 && state?.valid &&
      review.fingerprint === sourceFingerprint(old, before.decisions) && equivalent(old, next) &&
      (!overlap || (!state.invalidReview && !state.pending && mapped.every((l, i) => l && equivalent(neighbors[i], l)) &&
        same(mapped.map(l => l?.id).sort(), nextNeighbors.map(l => l.id).sort()) &&
        (review.action !== "duplicate" || (state.duplicate && nextAuthority))));
    const newReview: SourceReview = valid ? { ...review,
      fingerprint: sourceFingerprint(next, proposed),
      counterparts: nextNeighbors.map(l => sourceFingerprint(l, proposed)).sort(),
      ...(nextAuthority ? { authority: sourceFingerprint(nextAuthority, proposed) } : {}),
    } : { ...review, fingerprint: "replaced:" + review.fingerprint };
    const copy = { ...d, id: idFor(d.id, next.id), contribution_id: next.id, source_id: null,
      evidence: lineage(d, old, next, { ...d.evidence, sourceReview: newReview }) };
    carried.push(copy);
    if (old.source_id !== oldSource) superseded.push(d);
    if (!valid) for (const affected of old.source_id === oldSource ? [old] : neighbors.filter(l => l.source_id === oldSource))
      reviews.push({oldContributionId:affected.id,newContributionId:pairs.get(affected.id)?.id ?? null,
        reason:`${overlap ? "Duplicate/distinct source" : "Source payout"} decision requires review after replacement (${old.coordinate})`});
  }
  after.decisions = [...active.filter(d => !superseded.some(s => s.id === d.id)), ...carried];
  return { carried, superseded, reviews };
}
