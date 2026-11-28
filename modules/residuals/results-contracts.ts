import type { CalculationInput, calculateResiduals } from "./calculator";
import type { SourceView } from "./intake-contracts";
export type ResultCalculation = ReturnType<typeof calculateResiduals>;
export type ResultRecipient = ResultCalculation["recipients"][number] & {
  roundedCents: string | null;
  name: string;
};
export type ResultEvidence = {
  id: string;
  sourceId: string;
  coordinate: string;
  rawAmount: string | null;
  rawIdentifiers: {
    otherProcessor?: import("./other-processors").OtherProcessorEvidence;
    identifiers?: { namespace: string; value: string; eligible: boolean }[];
  };
  sourcePeriod: unknown;
  provider: string;
  catalogId: string | null;
  accountKind: "processor" | "gateway";
  identifier: string;
  merchantId: string | null;
  accountId: string | null;
  originalMerchantId: string | null;
  originalAccountId: string | null;
};
export type ResultSource = Pick<
  SourceView,
  | "id"
  | "provider"
  | "reportScope"
  | "role"
  | "disposition"
  | "reason"
  | "filename"
  | "artifactId"
  | "checksum"
>;
/** One authorized revision/as-of result. Consumers must not independently requery
 * recipients or round detail lines. A null package means recalculation is required. */
export type ResidualResult = {
  version: 1;
  revisionId: string;
  revision: number;
  month: string;
  status: "draft" | "approved";
  approval?: { requestId: string; userId: string; name: string; at: string };
  generation: number;
  asOf: string;
  dependencyDigest: string;
  calculationVersion: string | null;
  calculationRequestId: string | null;
  current: boolean;
  summary: ResultCalculation["summary"];
  recipients: ResultRecipient[];
  inputs: CalculationInput;
  evidence: ResultEvidence[];
  sources: ResultSource[];
  merchants: { id: string; name: string; revision: number }[];
  accounts: {
    id: string;
    merchantId: string;
    provider: string;
    kind: string;
    identifier: string;
    namespace: string;
    sourceReferences?: { namespace: string; identifier: string }[];
  }[];
  partners: { id: string; name: string; kind: string }[];
  decisions: (CalculationInput["decisions"][number] & {
    actor: string;
    at: string;
  })[];
  history: {
    id: string;
    operation: string;
    reason: string | null;
    actor: string;
    at: string;
    input: Record<string, unknown>;
    result: Record<string, unknown>;
  }[];
  termConflicts: string[];
  reviewRequired?: string[];
  payoutReviews?: import("./payout-review").PayoutReview[];
  termBaselines: { scheduleId: string; termVersionId: string | null }[];
  readiness: {
    ready: boolean;
    blockers: string[];
    partial: boolean;
    received: number;
    expected: number;
    excludedSources: number;
  };
  package: {
    version: 1;
    revisionId: string;
    generation: number;
    asOf: string;
    dependencyDigest: string;
    calculationRequestId: string;
    calculationVersion: string;
  } | null;
};
export type MonthResults = {
  /** Live display projection; never inserted into an immutable approval review/package. */
  historyByRevision?: Record<string, ResidualResult["history"]>;
  draft: ResidualResult | null;
  published: ResidualResult | null;
  previous: ResidualResult | null;
};
