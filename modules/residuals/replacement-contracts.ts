import { uuid } from "@/modules/merchants/accounts";
import type { OriginalTarget } from "./intake-contracts";
import type { NormalizedReport } from "./report-adapters";
import type { TermValues } from "./economics-contracts";
export type ReplacementTarget = OriginalTarget & { requestId: string };
export type ReplacementMutation =
  | (ReplacementTarget & {
      operation: "startReplacement";
      retainedArtifactId: string | null;
    })
  | (ReplacementTarget & {
      operation: "prepareReplacement";
      candidateId: string;
      artifactId: string;
      checksum: string;
      report: NormalizedReport | null;
      failure: string | null;
    })
  | (ReplacementTarget & {
      operation: "confirmReplacement";
      preparationId: string;
    });
export function validReplacementTarget(v: ReplacementTarget) {
  return (
    [v.requestId, v.revisionId, v.sourceId].every(uuid) &&
    Number.isSafeInteger(v.expectedGeneration) &&
    v.expectedGeneration >= 0
  );
}
export type ReplacementLine = {
  contributionId: string;
  coordinate: string;
  identifiers: { namespace: string; value: string }[];
  accountId: string | null;
  merchantId: string | null;
  amount: string | null;
  sourcePeriod: unknown;
  terms?: {
    recipientId: string;
    recipientName: string;
    component: string;
    scheduleId: string;
    termVersionId: string | null;
    agreementVersionId: string | null;
    changeId: string | null;
    effectiveMonth: string | null;
    values: TermValues | null;
    appliedRate: string | null;
    riskTier: string | null;
    knownEarnings: string | null;
    issue: string | null;
  }[];
  calculationIssues?: string[];
};
export type ReplacementComparison = {
  candidateId: string;
  preparationId: string;
  generation: number;
  oldFile: string;
  newFile: string;
  beforeRevenue: string | null;
  afterRevenue: string | null;
  revenueDelta: string | null;
  beforeEarningsCents: string | null;
  afterEarningsCents: string | null;
  earningsDeltaCents: string | null;
  unknownRevenue: boolean;
  unknownEarnings: boolean;
  added: number;
  removed: number;
  changed: number;
  unidentified: number;
  rows: {
    identity: string;
    state: "added" | "removed" | "changed" | "unchanged";
    before: ReplacementLine[];
    after: ReplacementLine[];
  }[];
};
export type ReplacementSummary = Omit<ReplacementComparison, "rows"> & {
  rowCount: number;
};
export type ReplacementDetail = {
  identity: string;
  state: string;
  side: "Current" | "Replacement";
  line: ReplacementLine;
};
