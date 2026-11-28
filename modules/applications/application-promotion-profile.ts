import "server-only";

import { getEffectiveFiservDraftData } from "@/modules/applications/fiserv-draft";
import { getEffectiveStandardPreApplicationDraftData } from "@/modules/applications/standard-pre-application-draft";

export type SafeMerchantPromotionProfile = {
  legalName: string;
  dbaName: string | null;
  businessPhone: string | null;
  businessEmail: string | null;
  website: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordStringValue(
  data: Record<string, unknown> | null | undefined,
  fieldName: string
) {
  const value = data?.[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getRecordObject(
  data: Record<string, unknown> | null | undefined,
  fieldName: string
) {
  const value = data?.[fieldName];

  return isRecord(value) ? value : {};
}

function firstNonBlank(...values: (string | null | undefined)[]) {
  for (const value of values) {
    const trimmed = value?.trim();

    if (trimmed) {
      return trimmed;
    }
  }

  return "";
}

function optionalString(value: string) {
  const trimmed = value.trim();

  return trimmed || null;
}

export function getSafeMerchantPromotionProfile({
  draftData,
  autosaveData
}: {
  draftData: Record<string, unknown>;
  autosaveData: Record<string, unknown> | null;
}): SafeMerchantPromotionProfile {
  const standardDraft = getEffectiveStandardPreApplicationDraftData({
    draftData,
    autosaveData
  });
  const fiservDraft = getEffectiveFiservDraftData({
    draftData,
    autosaveData
  });
  const draftBusiness = getRecordObject(draftData, "business");
  const autosaveBusiness = getRecordObject(autosaveData, "business");
  const legalName = firstNonBlank(
    standardDraft.business.legalName,
    fiservDraft.business.legalName,
    getRecordStringValue(draftBusiness, "legalName"),
    getRecordStringValue(autosaveBusiness, "legalName")
  );
  const dbaName = firstNonBlank(
    standardDraft.business.dba,
    fiservDraft.business.dba,
    getRecordStringValue(draftBusiness, "dba"),
    getRecordStringValue(autosaveBusiness, "dba")
  );
  const businessPhone = firstNonBlank(
    standardDraft.business.phone,
    fiservDraft.business.phone,
    getRecordStringValue(draftBusiness, "phone"),
    getRecordStringValue(autosaveBusiness, "phone")
  );
  const businessEmail = firstNonBlank(
    fiservDraft.business.email,
    getRecordStringValue(autosaveBusiness, "businessEmail")
  );
  const website = firstNonBlank(
    standardDraft.business.website,
    fiservDraft.business.website,
    getRecordStringValue(draftBusiness, "website"),
    getRecordStringValue(autosaveBusiness, "website")
  );

  return {
    legalName,
    dbaName: optionalString(dbaName),
    businessPhone: optionalString(businessPhone),
    businessEmail: optionalString(businessEmail),
    website: optionalString(website)
  };
}
