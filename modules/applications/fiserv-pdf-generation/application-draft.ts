import "server-only";

import { operationalDayKey } from "@/lib/datetime";

import type { AppContext } from "@/lib/visibility";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import {
  getEffectiveFiservBillingAddress,
  getEffectiveFiservBillingAddressSource,
  getEffectiveFiservDraftData,
  projectFiservCompanyStructure,
  type FiservDraftData,
} from "@/modules/applications/fiserv-draft";
import {
  getFiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/fill-fiserv-pdf";
import type {
  FiservPdfCanonicalValue,
  FiservPdfGenerationOutput,
} from "@/modules/applications/fiserv-pdf-generation/types";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";
import { getFiservPricingValuesFromData } from "@/modules/pricing/fiserv-v2-pricing-contract";
import { allocateFiservAnnualNetworkVolumes } from "@/modules/applications/fiserv-pdf-generation/transforms";
import {
  getPrimaryFiservProtectedPrerequisiteIssue,
  getSafeFiservProtectedPrerequisiteStatus,
  loadFiservProtectedDraftPrerequisites,
  type FiservProtectedPrerequisiteSafeStatus,
} from "@/modules/applications/fiserv-pdf-generation/protected-prerequisites";

type AuthorizedApplication = NonNullable<
  Awaited<ReturnType<typeof getApplicationForOrganization>>
>;

export type FiservApplicationDraftPdfResult =
  | {
      ok: true;
      application: AuthorizedApplication;
      output: FiservPdfGenerationOutput & {
        pdfBytes: Uint8Array;
        filename: string;
      };
    }
  | {
      ok: false;
      status: 400 | 404 | 502 | 503;
      message: string;
      application: AuthorizedApplication | null;
      code?: string;
      protectedPrerequisites?: FiservProtectedPrerequisiteSafeStatus;
      report?: FiservPdfGenerationOutput["report"];
    };

const ADVANCED_PRICING_CANONICAL_KEYS: Record<string, string> = {
  authorization_fee: "pricing.authorizationFee",
  batch_fee: "pricing.batchFee",
  avs: "pricing.avsFee",
  voice_auth: "pricing.voiceAuthorizationFee",
  application_fee: "pricing.applicationFee",
  statement_fee: "pricing.statementFee",
  minimum_fee: "pricing.minimumFee",
  pci_program_cost: "pricing.pciProgramCost",
  etf: "pricing.earlyTerminationFee",
  chargeback_retrieval_fee: "pricing.chargebackRetrievalFee",
  wireless_activation_fee: "pricing.wirelessActivationFee",
  wireless_fee_monthly: "pricing.wirelessMonthlyFee",
};

function getOwnerFullName(owner: FiservDraftData["owners"][number]) {
  return [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim();
}

function setIfPresent(
  values: Record<string, FiservPdfCanonicalValue>,
  key: string,
  value: FiservPdfCanonicalValue,
) {
  values[key] = value;
}

function addPricingValues(
  values: Record<string, FiservPdfCanonicalValue>,
  pricingData: Record<string, unknown> | null | undefined,
) {
  const pricing = getFiservPricingValuesFromData(pricingData);

  values["pricing.mode"] = pricing.fiservPricingMode;
  if (pricing.fiservPricingMode === "ic_plus") {
    values["pricing.icPlus.transactionFee"] = pricing.values.transaction_fee;
    values["pricing.icPlus.visaRate"] = pricing.values.visa_qualified;
    values["pricing.icPlus.mastercardRate"] = pricing.values.mastercard_qualified;
    values["pricing.icPlus.discoverRate"] = pricing.values.discover_qualified;
    values["pricing.icPlus.amexRate"] = pricing.values.amex_qualified;
  } else if (pricing.fiservPricingMode === "flat_rate") {
    values["pricing.flatRate.transactionFee"] = pricing.values.transaction_fee;
    values["pricing.flatRate.visaRate"] = pricing.values.visa_qualified;
    values["pricing.flatRate.mastercardRate"] = pricing.values.mastercard_qualified;
    values["pricing.flatRate.discoverRate"] = pricing.values.discover_qualified;
    values["pricing.flatRate.amexRate"] = pricing.values.amex_qualified;
  }

  for (const [pricingKey, value] of Object.entries(pricing.values)) {
    const canonicalKey = ADVANCED_PRICING_CANONICAL_KEYS[pricingKey];
    if (canonicalKey) {
      values[canonicalKey] = value;
    }
  }
}

export function buildFiservCanonicalValues({
  draft,
  bank,
  ownerDateOfBirth,
  ownerSsn,
  primarySignerEmail,
  pricingData,
}: {
  draft: FiservDraftData;
  bank: {
    bankName: string;
    accountType: "checking" | "savings";
    routingNumber: string;
    accountNumber: string;
  };
  ownerDateOfBirth: string;
  ownerSsn: string;
  primarySignerEmail?: string;
  pricingData: Record<string, unknown> | null | undefined;
}) {
  const fieldContractVersion = getFiservApplicationFieldContractVersion(draft);
  const pricing = getFiservPricingValuesFromData(pricingData);
  if (fieldContractVersion !== 3 || pricing.pricingContract !== "fiserv_v3") {
    throw new Error("Fiserv PDF execution requires field contract 3 and pricing contract fiserv_v3.");
  }

  const owner = draft.owners[0];
  const values: Record<string, FiservPdfCanonicalValue> = {};
  const billingAddressSource = getEffectiveFiservBillingAddressSource(
    draft,
  );
  const billingAddress = getEffectiveFiservBillingAddress(draft);

  setIfPresent(values, "business.legalName", draft.business.legalName);
  setIfPresent(
    values,
    "business.merchantName",
    draft.business.dba.trim() || draft.business.legalName,
  );
  setIfPresent(values, "business.taxId", draft.business.taxId);
  setIfPresent(values, "business.taxFilingName", draft.business.legalName);
  const normalizedTaxId = draft.business.taxId.replace(/\D/g, "");
  const normalizedOwnerSsn = ownerSsn.replace(/\D/g, "");
  const taxIdIsSsn =
    draft.business.companyStructure === "Sole Proprietor" &&
    normalizedTaxId.length === 9 &&
    normalizedTaxId === normalizedOwnerSsn;
  setIfPresent(values, "business.taxIdType.ein", !taxIdIsSsn);
  setIfPresent(values, "business.taxIdType.ssn", taxIdIsSsn);
  setIfPresent(values, "business.phone", draft.business.phone);
  setIfPresent(values, "business.email", draft.business.email);
  setIfPresent(values, "contact.name", getOwnerFullName(owner));
  setIfPresent(values, "contact.phone", owner.phone);
  setIfPresent(values, "contact.email", primarySignerEmail ?? owner.email);
  setIfPresent(values, "business.address.street", draft.business.businessAddress.street);
  setIfPresent(values, "business.address.city", draft.business.businessAddress.city);
  setIfPresent(values, "business.address.state", draft.business.businessAddress.state);
  setIfPresent(values, "business.address.zip", draft.business.businessAddress.zip);
  setIfPresent(
    values,
    "business.legalAddress.sameAsBusiness",
    draft.business.legalAddressSameAsBusiness,
  );
  const projectedCompanyStructure = projectFiservCompanyStructure(
    draft.business.companyStructure,
    fieldContractVersion,
  );
  setIfPresent(values, "business.companyStructure.sole", projectedCompanyStructure === "Sole Proprietor");
  setIfPresent(values, "business.companyStructure.llc", projectedCompanyStructure === "LLC");
  setIfPresent(values, "business.companyStructure.partnership", projectedCompanyStructure === "Partnership");
  setIfPresent(values, "business.companyStructure.nonprofit", projectedCompanyStructure === "Non-profit");
  setIfPresent(values, "business.companyStructure.publicCorporation", projectedCompanyStructure === "Public Corporation");
  setIfPresent(values, "business.companyStructure.privateCorporation", projectedCompanyStructure === "Private Corporation");
  if (billingAddressSource && billingAddress) {
    setIfPresent(
      values,
      "business.billingAddress.source",
      billingAddressSource,
    );
    setIfPresent(
      values,
      "business.billingAddress.street",
      billingAddress.street,
    );
    setIfPresent(
      values,
      "business.billingAddress.city",
      billingAddress.city,
    );
    setIfPresent(
      values,
      "business.billingAddress.state",
      billingAddress.state,
    );
    setIfPresent(
      values,
      "business.billingAddress.zip",
      billingAddress.zip,
    );
  }
  setIfPresent(values, "business.startDate", draft.business.businessStartDate);
  setIfPresent(values, "business.website", draft.business.website);
  setIfPresent(values, "business.industry", draft.business.industry);
  setIfPresent(
    values,
    "business.productsServicesDescription",
    draft.business.productsServicesSold,
  );
  setIfPresent(values, "business.stateFiled", draft.business.stateFiled);

  setIfPresent(
    values,
    "ownerMeta.hasAdditionalOwners25Percent",
    draft.ownersMeta.hasAdditionalOwners25Pct,
  );
  setIfPresent(values, "owner[].firstName", owner.firstName);
  setIfPresent(values, "owner[].lastName", owner.lastName);
  setIfPresent(values, "owner[].fullName", getOwnerFullName(owner));
  setIfPresent(values, "owner[].email", owner.email);
  setIfPresent(values, "owner[].phone", owner.phone);
  setIfPresent(values, "owner[].homeAddress.street", owner.homeAddress.street);
  setIfPresent(values, "owner[].homeAddress.city", owner.homeAddress.city);
  setIfPresent(values, "owner[].homeAddress.state", owner.homeAddress.state);
  setIfPresent(values, "owner[].homeAddress.zip", owner.homeAddress.zip);
  setIfPresent(values, "owner[].title", owner.title);
  setIfPresent(values, "owner[].ownershipPercent", owner.ownershipPct);
  setIfPresent(values, "owner[].dateOfBirth", ownerDateOfBirth);
  setIfPresent(values, "owner[].ssn", ownerSsn);

  const networkVolumes = allocateFiservAnnualNetworkVolumes(
    draft.processing.grossMonthlySalesVolume,
  );
  setIfPresent(values, "processing.annualSales", networkVolumes.annual);
  setIfPresent(values, "processing.networkAnnualVolume.mcVisa", networkVolumes.mcVisa);
  setIfPresent(values, "processing.networkAnnualVolume.discover", networkVolumes.discover);
  setIfPresent(values, "processing.networkAnnualVolume.amex", networkVolumes.amex);
  setIfPresent(values, "processing.averageTicket", draft.processing.averageTicket);
  setIfPresent(
    values,
    "processing.highestTicketAmount",
    draft.processing.highestTicketAmount,
  );
  if (draft.processing.currentlyProcessesCreditCards === true) {
    setIfPresent(values, "processing.currentProcessor", draft.processing.currentProcessor);
  }

  const transactionProjection = ({
    in_person_only: ["100", "0", "100", "0", "0", "0"],
    phone_or_manually_keyed_only: ["0", "100", "0", "0", "100", "0"],
    online_ecommerce_only: ["0", "100", "0", "0", "0", "100"],
    in_person_and_phone_or_manually_keyed: ["50", "50", "50", "0", "50", "0"],
  } as Record<string, readonly string[]>)[draft.processing.cardAcceptanceMethod];
  if (!transactionProjection) {
    throw new Error("Fiserv PDF execution requires an approved card acceptance method.");
  }
  ["swiped", "keyed", "pos", "mail", "phone", "internet"].forEach((key, index) => {
    setIfPresent(values, `processing.transactionMethod.${key}`, transactionProjection[index]);
  });

  const fulfillment = draft.processing.averageTransactionToDeliveryTimeframe;
  setIfPresent(values, "processing.fulfillment.zeroToSeven", fulfillment === "0-7 days" ? "100" : "0");
  setIfPresent(values, "processing.fulfillment.eightToFourteen", fulfillment === "8-14 days" ? "100" : "0");
  setIfPresent(values, "processing.fulfillment.fifteenToThirty", fulfillment === "15-30 days" ? "100" : "0");
  setIfPresent(values, "processing.fulfillment.thirtyOneToNinety", fulfillment === "31+ days" ? "100" : "0");

  const refund = draft.processing.refundPolicyType;
  setIfPresent(values, "processing.refund.none", refund === "No refunds");
  setIfPresent(values, "processing.refund.exchange", refund === "Exchange only" || refund === "Store credit");
  setIfPresent(values, "processing.refund.full", refund === "Refund within 30 days");

  setIfPresent(values, "bank.name", bank.bankName);
  setIfPresent(values, "bank.accountType", bank.accountType);
  setIfPresent(values, "bank.routingNumber", bank.routingNumber);
  setIfPresent(values, "bank.accountNumber", bank.accountNumber);

  addPricingValues(values, pricingData);

  return values;
}

function makeDraftFilename(application: AuthorizedApplication) {
  const name =
    application.merchantLegalName ||
    application.merchantDbaName ||
    "application";
  const safeName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const date = operationalDayKey(new Date());

  return `fiserv-draft-${safeName || "application"}-${date}.pdf`;
}

function firstBlockingMessage(output: FiservPdfGenerationOutput) {
  return (
    output.report.rows.find((row) => row.result === "blocking_failure")
      ?.error ?? "Fiserv draft PDF generation failed."
  );
}

export async function generateFiservApplicationDraftPdf({
  applicationId,
}: {
  applicationId: string;
}): Promise<FiservApplicationDraftPdfResult> {
  const { getCurrentAppContext } = await import("@/lib/app-context");
  const appContext = await getCurrentAppContext();
  return generateFiservApplicationDraftPdfForAppContext({
    applicationId,
    appContext,
  });
}

export async function generateFiservApplicationDraftPdfForAppContext({
  applicationId,
  appContext,
}: {
  applicationId: string;
  appContext: AppContext;
}): Promise<FiservApplicationDraftPdfResult> {
  const application = await getApplicationForOrganization({
    applicationId,
    appContext,
  });

  if (!application) {
    return {
      ok: false,
      status: 404,
      message: "Application was not found.",
      application: null,
    };
  }

  if (application.packetSetup?.packetPackage !== "fiserv") {
    return {
      ok: false,
      status: 404,
      message: "Fiserv draft PDF generation is available only for Fiserv Applications.",
      application,
    };
  }

  const draft = getEffectiveFiservDraftData({
    draftData: application.draftData,
    autosaveData: application.publicSubmission?.autosaveData,
  });
  const currentPricing = getFiservPricingValuesFromData(
    application.pricing?.pricingData,
  );
  if (
    getFiservApplicationFieldContractVersion(draft) !== 3 ||
    currentPricing.pricingContract !== "fiserv_v3"
  ) {
    return {
      ok: false,
      status: 400,
      message:
        "Fiserv PDF execution requires field contract 3 and pricing contract fiserv_v3.",
      application,
    };
  }
  const blockers: string[] = [];

  if (!application.publicSubmission) {
    blockers.push(
      "A linked public submission session is required before protected Fiserv PDF values can be read.",
    );
  }

  const protectedPrerequisites = await loadFiservProtectedDraftPrerequisites({
    organizationId: appContext.organization.id,
    publicSubmissionSessionId: application.publicSubmission?.id,
  });
  const primaryProtectedIssue =
    getPrimaryFiservProtectedPrerequisiteIssue(protectedPrerequisites);

  if (primaryProtectedIssue) {
    blockers.push(primaryProtectedIssue.message);
  }

  const protectedValues = protectedPrerequisites.values;

  if (blockers.length > 0 || !protectedValues) {
    return {
      ok: false,
      status: primaryProtectedIssue?.status ?? 400,
      code: primaryProtectedIssue?.code,
      message: blockers[0] ?? "Required Fiserv draft PDF data is missing.",
      application,
      protectedPrerequisites: getSafeFiservProtectedPrerequisiteStatus(
        protectedPrerequisites,
      ),
    };
  }

  const output = await generateFiservPdfFromCanonicalValues({
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    scenarioId: `application-${application.id.slice(0, 8)}`,
    generationMode: "application_draft",
    valuesByCanonicalKey: buildFiservCanonicalValues({
      draft,
      bank: protectedValues.bank,
      ownerDateOfBirth: protectedValues.ownerDateOfBirth,
      ownerSsn: protectedValues.ownerSsn,
      primarySignerEmail: application.recipients[0]?.email,
      pricingData: application.pricing?.pricingData,
    }),
  });

  if (!output.report.success || !output.pdfBytes) {
    return {
      ok: false,
      status: output.report.rows.some((row) => row.canonicalKey === "template.pdfWorker")
        ? 502
        : 400,
      message: firstBlockingMessage(output),
      application,
      report: output.report,
    };
  }

  return {
    ok: true,
    application,
    output: {
      ...output,
      pdfBytes: output.pdfBytes,
      filename: makeDraftFilename(application),
    },
  };
}
