import {
  InvalidFiservApplicationFieldContractError,
  assertMatchingFiservApplicationFieldContractVersions,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveFiservPublicSessionFieldContractVersion({
  applicationId,
  applicationDraftData,
  formSnapshot,
  autosaveData,
  setupSnapshot,
}: {
  applicationId?: string | null;
  applicationDraftData?: unknown;
  formSnapshot: unknown;
  autosaveData: unknown;
  setupSnapshot?: unknown;
}): FiservApplicationFieldContractVersion {
  if (!isRecord(formSnapshot) || !isRecord(autosaveData)) {
    throw new InvalidFiservApplicationFieldContractError();
  }

  const hasApplication = Boolean(applicationId);
  if (hasApplication && !isRecord(applicationDraftData)) {
    throw new InvalidFiservApplicationFieldContractError();
  }

  const mirrors: unknown[] = hasApplication
    ? [formSnapshot, autosaveData]
    : [autosaveData];
  if (isRecord(setupSnapshot)) {
    mirrors.push(setupSnapshot);
  }

  return assertMatchingFiservApplicationFieldContractVersions({
    authority: hasApplication ? applicationDraftData : formSnapshot,
    mirrors,
  });
}
