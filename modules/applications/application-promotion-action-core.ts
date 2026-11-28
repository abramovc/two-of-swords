import type { AppContext } from "@/lib/visibility";
import { isAdmin } from "@/lib/visibility";
import type {
  ApplicationPromotionEconomicsInput,
  ApplicationPromotionFieldErrors
} from "@/modules/applications/application-promotion";
import {
  promoteApplicationWithEconomics,
  type ApplicationPromotionWriteFailureCode,
  type ApplicationPromotionWriteInput,
  type ApplicationPromotionWriteResult
} from "@/modules/applications/application-promotion-write";

export type PromoteApplicationToMerchantInput =
  ApplicationPromotionEconomicsInput & {
    applicationId: string;
  };

export type PromoteApplicationToMerchantResult = {
  error: string | null;
  errorCode: ApplicationPromotionWriteFailureCode | null;
  fieldErrors: ApplicationPromotionFieldErrors;
  merchantId: string | null;
  merchantPath: string | null;
  status: "already_linked" | "created" | null;
};

type ApplicationPromotionActionDependencies = {
  getCurrentAppContext: () => Promise<AppContext>;
  promote: (
    input: ApplicationPromotionWriteInput
  ) => Promise<ApplicationPromotionWriteResult>;
};

function failureMessage(code: ApplicationPromotionWriteFailureCode) {
  switch (code) {
    case "not_authorized":
      return "Only admins can promote Applications.";
    case "not_found":
      return "Application not found.";
    case "ineligible_status":
      return "This application status is no longer eligible for promotion.";
    case "missing_identity":
      return "Add the merchant legal name before promoting this application.";
    case "already_linked_conflict":
      return "This Application is linked to a Merchant, but its Payment Processing economics are incomplete or conflicting.";
    case "existing_merchant_selection_not_supported":
      return "Existing Merchant selection is not available in this promotion flow.";
    case "merchant_exists":
      return "A Merchant with this legal name already exists. Promotion did not link it automatically.";
    case "product_conflict":
      return "The Merchant already has a Payment Processing product. Nothing was overwritten.";
    case "profile_conflict":
      return "A Payment Processing economics profile already exists. Nothing was overwritten.";
    case "write_conflict":
      return "The Application changed while promotion was in progress. Refresh and try again.";
    case "invalid_economics":
      return null;
    case "write_failed":
      return "Application could not be promoted. Try again.";
  }
}

function emptyResult(
  overrides: Partial<PromoteApplicationToMerchantResult> = {}
): PromoteApplicationToMerchantResult {
  return {
    error: null,
    errorCode: null,
    fieldErrors: {},
    merchantId: null,
    merchantPath: null,
    status: null,
    ...overrides
  };
}

export async function promoteApplicationToMerchantActionCore(
  input: PromoteApplicationToMerchantInput,
  dependencies: ApplicationPromotionActionDependencies
): Promise<PromoteApplicationToMerchantResult> {
  try {
    const appContext = await dependencies.getCurrentAppContext();

    if (!isAdmin(appContext)) {
      return emptyResult({
        error: failureMessage("not_authorized"),
        errorCode: "not_authorized"
      });
    }

    if (Object.prototype.hasOwnProperty.call(input, "selectedMerchantId")) {
      return emptyResult({
        error: failureMessage("existing_merchant_selection_not_supported"),
        errorCode: "existing_merchant_selection_not_supported"
      });
    }

    const result = await dependencies.promote({
      ...input,
      organizationId: appContext.organization.id,
      actorUserId: appContext.user.id,
      actorIsAdmin: true
    });

    if (!result.ok) {
      return emptyResult({
        error: failureMessage(result.code),
        errorCode: result.code,
        fieldErrors: result.fieldErrors ?? {}
      });
    }

    return emptyResult({
      merchantId: result.merchantId,
      merchantPath: `/merchants/${result.merchantId}`,
      status: result.status
    });
  } catch {
    return emptyResult({
      error: failureMessage("write_failed"),
      errorCode: "write_failed"
    });
  }
}

export const productionApplicationPromotionDependencies = {
  promote: promoteApplicationWithEconomics
};
