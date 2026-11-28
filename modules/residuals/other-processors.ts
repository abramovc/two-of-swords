import { decimal, decimalText } from "./decimal";
/** Versioned source evidence, not Merchant ownership or an account-wide entitlement. */
export const OTHER_PROCESSORS = "other-processors";
export const OTHER_POLICY = "other-processors-retained-v1";
export type OtherProcessorEvidence = {
  version: 1;
  reportedProcessor: string;
  processorKey: string;
  policy: typeof OTHER_POLICY;
  dba: string;
  volume: string;
  transactions: string;
};
// Lookup protocol: ECMAScript whitespace plus ASCII case folding. Preserve all
// other codepoints literally; locale/Unicode-version casing must not decide
// financial identity differently in JavaScript and PostgreSQL.
export const processorKey = (value: string) =>
  value.trim().replace(/[A-Z]/g, letter => letter.toLowerCase()).replace(/\s+/g, " ");
export const processorNamespace = (key: string) =>
  `other-processors:${key}:mid`;
export function validOtherProcessor(
  value: unknown,
): value is OtherProcessorEvidence {
  if (!value || typeof value !== "object") return false;
  const v = value as OtherProcessorEvidence;
  return (
    v.version === 1 &&
    v.policy === OTHER_POLICY &&
    typeof v.reportedProcessor === "string" &&
    v.reportedProcessor.trim().length > 0 &&
    v.reportedProcessor.length <= 120 &&
    v.processorKey === processorKey(v.reportedProcessor) &&
    [v.dba, v.volume, v.transactions].every((x) => typeof x === "string")
  );
}
export type SourceIdentity = {
  family: string;
  provider: string;
  checksum: string;
  arrival?: string;
  identifiers: { namespace: string; value: string; eligible: boolean }[];
  other?: OtherProcessorEvidence;
  matchEvidence?: (string | number | null)[][];
};
export type SourceLine = {
  id: string;
  source_id: string;
  coordinate: string;
  amount: string | null;
  account_id: string | null;
  merchant_id: string | null;
  disposition: string;
  sourceIdentity?: SourceIdentity;
};
export type SourceDecision = {
  contribution_id: string | null;
  source_id?: string | null;
  kind?: string;
  evidence: Record<string, unknown>;
};
/** Stable across same-month revision copying; exact bytes/coordinate and effective association. */
export function sourceExcluded(line: SourceLine, decisions: SourceDecision[]) {
  return (
    line.disposition === "excluded" ||
    decisions.some(
      (d) =>
        d.kind === "exclude" &&
        d.evidence.scope !== "allocation" &&
        (d.contribution_id === line.id ||
          (!d.contribution_id && d.source_id === line.source_id)),
    )
  );
}
export function sourceFingerprint(
  line: SourceLine,
  decisions: SourceDecision[] = [],
) {
  const source = line.sourceIdentity,
    other = source?.other;
  const amounts = decisions
    .filter(
      (d) =>
        (d.contribution_id === line.id ||
          (!d.contribution_id && d.source_id === line.source_id)) &&
        d.kind === "amount",
    )
    .map((d) => String(d.evidence.amount))
    .sort();
  return JSON.stringify([
    source?.family,
    source?.provider,
    source?.checksum,
    source?.identifiers?.map((i) => [i.namespace, i.value, i.eligible]),
    other
      ? [
          other.version,
          other.reportedProcessor,
          other.processorKey,
          other.policy,
          other.dba,
          other.volume,
          other.transactions,
        ]
      : null,
    source?.matchEvidence ?? null,
    line.coordinate,
    line.amount === null ? null : decimalText(decimal(line.amount)),
    line.account_id,
    line.merchant_id,
    line.disposition,
    amounts,
    sourceExcluded(line, decisions),
  ]);
}
export function possibleSourceOverlap(a: SourceLine, b: SourceLine) {
  if (
    a.source_id === b.source_id ||
    !a.sourceIdentity ||
    !b.sourceIdentity ||
    ![a.sourceIdentity.family, b.sourceIdentity.family].includes(
      OTHER_PROCESSORS,
    )
  )
    return false;
  if (a.account_id && a.account_id === b.account_id) return true;
  const ai = a.sourceIdentity.identifiers?.[0],
    bi = b.sourceIdentity.identifiers?.[0];
  return !!(
    ai?.eligible &&
    bi?.eligible &&
    ai.value === bi.value &&
    (a.sourceIdentity.family !== OTHER_PROCESSORS ||
      b.sourceIdentity.family !== OTHER_PROCESSORS ||
      processorKey(a.sourceIdentity.provider) ===
        processorKey(b.sourceIdentity.provider))
  );
}
export type SourceReview = {
  version: 1;
  action: "retained" | "merchant_terms" | "distinct" | "duplicate";
  fingerprint: string;
  counterparts: string[];
  authority?: string;
};
function reviewEvidence(line: SourceLine, lines: SourceLine[], decisions: SourceDecision[]) {
  const candidates = lines.filter(l => possibleSourceOverlap(line, l));
  const counterparts = candidates.map(c => sourceFingerprint(c, decisions)).sort();
  const recorded = decisions.filter(d => d.contribution_id === line.id)
    .map(d => d.evidence.sourceReview as SourceReview | undefined).filter((r): r is SourceReview => !!r);
  const reviews = recorded.filter(r => r.version === 1 && r.fingerprint === sourceFingerprint(line, decisions));
  const overlap = reviews.filter(r => (r.action === "distinct" || r.action === "duplicate") &&
    JSON.stringify(r.counterparts) === JSON.stringify(counterparts));
  const choice = overlap.length === 1 ? overlap[0] : null;
  const duplicate = choice?.action === "duplicate" && candidates.some(c =>
    !sourceExcluded(c, decisions) && sourceFingerprint(c, decisions) === choice.authority);
  return { candidates, counterparts, recorded, reviews, choice, duplicate: !!duplicate };
}
export function sourceReview(line: SourceLine, lines: SourceLine[], decisions: SourceDecision[]) {
  const other = line.sourceIdentity?.family === OTHER_PROCESSORS;
  const state = reviewEvidence(line, lines, decisions);
  if (!other && !state.candidates.length && !state.recorded.length) return null;
  const payout = state.reviews.filter(r => r.action === "retained" || r.action === "merchant_terms");
  const resolved = state.choice?.action === "distinct" || state.duplicate;
  // Arrival is durable contribution order, not query/array order or category priority.
  // A reviewed pair may be resolved from either side. Unknown/tied order fails closed.
  const pending = !resolved && state.candidates.some(candidate => {
    if (sourceExcluded(candidate, decisions)) return false;
    const peer = reviewEvidence(candidate, lines, decisions);
    if (peer.choice?.action === "distinct" || peer.duplicate) return false;
    return !line.sourceIdentity?.arrival || !candidate.sourceIdentity?.arrival ||
      line.sourceIdentity.arrival >= candidate.sourceIdentity.arrival;
  });
  return {
    other,
    valid: !other || validOtherProcessor(line.sourceIdentity?.other),
    candidates: state.candidates,
    counterparts: state.counterparts,
    retained: other && !(payout.length === 1 && payout[0].action === "merchant_terms"),
    duplicate: state.duplicate,
    pending,
    invalidReview: state.recorded.length !== state.reviews.length ||
      (state.reviews.some(r => r.action === "distinct" || r.action === "duplicate") && !state.choice),
  };
}

export function sourceTreatmentLabel(t?: {
  retained: boolean;
  duplicate: boolean;
  pending: boolean;
}) {
  return !t
    ? "Source treatment unavailable"
    : t.pending
      ? "Source evidence needs review · held from revenue and payout"
      : t.duplicate
        ? "Duplicate · revenue and payout use the reviewed authoritative source"
        : t.retained
          ? "Two of Swords retained · no Partner payout on this contribution"
          : "Merchant terms apply · source payout rights preserved";
}
