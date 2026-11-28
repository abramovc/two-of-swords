import { uuid } from "@/modules/merchants/accounts";
import { validMonth, validTerms, type TermValues } from "./economics-contracts";
/** Explicit historical setup command. Does not relax interactive saveMerchantTerms. */
export type AccountSetup = {
  operation: "configureAccountTerms";
  requestId: string;
  merchantId: string;
  accountId: string;
  kind: "recipient" | "company";
  payeeId: string | null;
  effectiveMonth: string;
  preserveFromMonth: string | null;
  terms: TermValues;
  reason: string;
  /** Product continuation must have prior explicit company authority. */
  continueExisting?: boolean;
  expectedScheduleId: string | null;
  expectedGeneration: number;
  expectedTimelineDigest: string;
};
export function validAccountSetup(i: AccountSetup) {
  return (
    !!i &&
    uuid(i.requestId) &&
    uuid(i.merchantId) &&
    uuid(i.accountId) &&
    (i.kind === "company"
      ? i.payeeId === null && ["no_residual", "follow"].includes(i.terms?.mode)
      : i.kind === "recipient" &&
        uuid(i.payeeId) &&
        i.terms?.mode !== "fixed") &&
    (i.continueExisting === undefined ||
      (i.continueExisting === true &&
        i.kind === "company" &&
        i.terms.mode === "no_residual" &&
        i.preserveFromMonth === null)) &&
    validTerms(i.terms) &&
    validMonth(i.effectiveMonth) &&
    (i.preserveFromMonth === null ||
      (validMonth(i.preserveFromMonth) &&
        i.preserveFromMonth > i.effectiveMonth)) &&
    (i.expectedScheduleId === null || uuid(i.expectedScheduleId)) &&
    Number.isSafeInteger(i.expectedGeneration) &&
    i.expectedGeneration >= 0 &&
    /^[a-f0-9]{64}$/.test(i.expectedTimelineDigest) &&
    typeof i.reason === "string" &&
    !!i.reason.trim() &&
    i.reason.length <= 2000
  );
}
