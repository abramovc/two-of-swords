import { uuid } from "@/modules/merchants/accounts";
import type { ResidualResult } from "./results-contracts";
import type { ResidualSupersessions } from "./foundation";

export type ApprovalCommand = {
  requestId: string;
  revisionId: string;
  expectedGeneration: number;
  calculationRequestId: string;
  dependencyDigest: string;
};
export type ApprovalPreparation = {
  review: ResidualResult;
  inputDigest: string;
  supersessions: ResidualSupersessions;
  supersededUserIds: string[];
};
export function validApproval(v: unknown): v is ApprovalCommand {
  if (!v || typeof v !== "object") return false;
  const x = v as ApprovalCommand;
  return (
    [x.requestId, x.revisionId, x.calculationRequestId].every(uuid) &&
    Number.isSafeInteger(x.expectedGeneration) &&
    x.expectedGeneration >= 0 &&
    typeof x.dependencyDigest === "string" &&
    /^[a-f0-9]{64}$/.test(x.dependencyDigest)
  );
}
export function matchesReview(r: ResidualResult, x: ApprovalCommand) {
  return (
    r.revisionId === x.revisionId &&
    r.generation === x.expectedGeneration &&
    r.calculationRequestId === x.calculationRequestId &&
    r.dependencyDigest === x.dependencyDigest
  );
}
