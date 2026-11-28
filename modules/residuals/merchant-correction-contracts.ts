import { uuid } from "@/modules/merchants/accounts";
import { validMonth } from "./intake-contracts";

export type MerchantCorrection = {
  operation: "stageMerchantCorrection";
  requestId: string;
  month: string;
  merchantId: string;
  payeeId: string;
  cents: string;
  reason: string;
  revisionId: string;
  expectedGeneration: number;
  calculationRequestId: string | null;
  dependencyDigest: string;
};
export function validMerchantCorrection(v: unknown): v is MerchantCorrection {
  if (!v || typeof v !== "object") return false;
  const x = v as MerchantCorrection;
  return (
    x.operation === "stageMerchantCorrection" &&
    [x.requestId, x.revisionId, x.merchantId, x.payeeId].every(uuid) &&
    validMonth(x.month) &&
    Number.isSafeInteger(x.expectedGeneration) &&
    x.expectedGeneration >= 0 &&
    (x.calculationRequestId === null || uuid(x.calculationRequestId)) &&
    typeof x.dependencyDigest === "string" &&
    /^[a-f0-9]{64}$/.test(x.dependencyDigest) &&
    typeof x.cents === "string" &&
    /^-?\d{1,18}$/.test(x.cents) &&
    typeof x.reason === "string" &&
    !!x.reason.trim() &&
    x.reason.length <= 2000
  );
}
