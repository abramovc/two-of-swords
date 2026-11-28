import type { CalculationInput, calculateResiduals } from "./calculator";
import { decimal } from "./decimal";

type Calculation = ReturnType<typeof calculateResiduals>;

/** A settled company zero has no payout decision left to acknowledge. Be
 * deliberately conservative around recipient configuration (including retired
 * rights), supplied payouts and adjustments: zero must not hide their review.
 * This only projects pending work; saved results and audit receipts stay intact. */
export function isSettledZeroCompanyResult(
  merchantId: string,
  input: CalculationInput,
  result: Calculation,
): boolean {
  const lines = input.lines.filter((line) => line.merchant_id === merchantId);
  if (
    !lines.length ||
    input.scopes.some((scope) => scope.merchant_id === merchantId) ||
    input.adjustments.some(
      (adjustment) => adjustment.merchant_id === merchantId,
    ) ||
    result.recipients.some(
      (recipient) =>
        recipient.detail.lines.some((line) => line.merchantId === merchantId) ||
        recipient.detail.adjustments.some(
          (adjustment) => adjustment.merchant_id === merchantId,
        ),
    )
  )
    return false;

  return lines.every((line) => {
    const calculated = result.summary.contributions.find(
      (item) => item.id === line.id,
    );
    return (
      !!line.account_id &&
      input.accounts.some(
        (account) =>
          account.id === line.account_id && account.merchant_id === merchantId,
      ) &&
      line.amount !== null &&
      decimal(line.amount).units === BigInt(0) &&
      !line.source_payout &&
      !!calculated?.companyRetained &&
      calculated.included &&
      !calculated.allocationExcluded &&
      !calculated.sourceTreatment?.pending &&
      calculated.amount !== null &&
      decimal(calculated.amount).units === BigInt(0) &&
      !result.summary.issues.some((issue) => issue.contributionId === line.id)
    );
  });
}
