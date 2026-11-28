"use server";

import { loadApplicationDetail } from "./application-detail-data";
import {
  toApplicationLevel2Data,
  type ApplicationLevel2Data,
  type ApplicationSubject,
  type Level2Row,
} from "./application-level2";
import {
  updateApplicationFiservPricing,
  updateApplicationFiservEquipment,
  updateStandardPreApplicationDraftSection,
} from "./actions";
import type { FiservPricingPayload } from "@/modules/pricing/fiserv-v2-pricing-contract";
import type { FiservSetupData } from "./fiserv-setup";

type SaveInput = {
  applicationId: string;
  subject: ApplicationSubject;
  rows?: Level2Row[];
  expectedAnswers?: Record<string, unknown>;
  expectedSubmissionId?: string | null;
  expectedSigningAuthority?: string;
  pricing?: FiservPricingPayload;
  expectedPricingData?: Record<string, unknown> | null;
  equipment?: FiservSetupData["equipment"];
  expectedSetup?: Record<string, unknown> | null;
};
export type Level2SaveResult = {
  error: string | null;
  fieldErrors: Record<string, string>;
  data?: ApplicationLevel2Data;
};

export async function saveApplicationLevel2Section(
  input: SaveInput,
): Promise<Level2SaveResult> {
  // This projection enforces the same direct-read authorization as Overview.
  const { application } = await loadApplicationDetail(input.applicationId);
  if (
    application.archivedAt ||
    application.signedInputsLocked ||
    !application.canEditApplicationAnswers
  ) {
    return {
      error: "This Application is read-only. Reload to see its current state.",
      fieldErrors: {},
    };
  }
  if (!input.expectedSigningAuthority) {
    return {
      error: "Reload before editing this Application.",
      fieldErrors: {},
    };
  }
  let result: { error: string | null; fieldErrors?: Record<string, string> };
  if (
    input.subject === "Business" ||
    input.subject === "Owners" ||
    input.subject === "Processing"
  ) {
    if (
      !input.rows ||
      !input.expectedAnswers ||
      input.expectedSubmissionId === undefined
    ) {
      return { error: "Reload before editing this section.", fieldErrors: {} };
    }
    result = await updateStandardPreApplicationDraftSection({
      applicationId: input.applicationId,
      section: input.subject.toLowerCase() as
        "business" | "owners" | "processing",
      rows: input.rows,
      expectedAnswers: input.expectedAnswers,
      expectedSubmissionId: input.expectedSubmissionId,
      expectedSigningAuthority: input.expectedSigningAuthority,
    });
  } else if (
    input.subject === "Pricing" &&
    input.pricing &&
    input.expectedPricingData !== undefined
  ) {
    result = await updateApplicationFiservPricing({
      applicationId: input.applicationId,
      pricing: input.pricing,
      expectedPricingData: input.expectedPricingData,
      expectedSigningAuthority: input.expectedSigningAuthority,
    });
  } else if (
    input.subject === "Equipment" &&
    input.equipment &&
    input.expectedSetup !== undefined &&
    application.fiservSetup
  ) {
    result = await updateApplicationFiservEquipment({
      applicationId: input.applicationId,
      equipment: input.equipment,
      expectedSetup: input.expectedSetup,
      expectedSigningAuthority: input.expectedSigningAuthority,
    });
  } else {
    return { error: "This section cannot be edited.", fieldErrors: {} };
  }
  if (result.error || Object.keys(result.fieldErrors ?? {}).length)
    return { error: result.error, fieldErrors: result.fieldErrors ?? {} };
  // Report success using authoritative normalized values and new source tokens.
  return {
    error: null,
    fieldErrors: {},
    data: toApplicationLevel2Data(
      (await loadApplicationDetail(input.applicationId)).application,
    ),
  };
}
