export const FISERV_APPLICATION_FIELD_CONTRACT_VERSION_KEY =
  "fiservApplicationFieldContractVersion" as const;
export const CURRENT_FISERV_APPLICATION_FIELD_CONTRACT_VERSION = 3 as const;

export const SUPPORTED_FISERV_APPLICATION_FIELD_CONTRACT_VERSIONS = [
  2,
  3,
] as const;

export type FiservApplicationFieldContractVersion =
  | "legacy"
  | (typeof SUPPORTED_FISERV_APPLICATION_FIELD_CONTRACT_VERSIONS)[number];

export class InvalidFiservApplicationFieldContractError extends Error {
  constructor(message = "The Full Standard field contract is incompatible.") {
    super(message);
    this.name = "InvalidFiservApplicationFieldContractError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getFiservApplicationFieldContractVersion(
  value: unknown,
): FiservApplicationFieldContractVersion {
  if (!isRecord(value)) {
    return "legacy";
  }

  const marker = value[FISERV_APPLICATION_FIELD_CONTRACT_VERSION_KEY];
  if (marker === undefined) {
    return "legacy";
  }
  if (
    SUPPORTED_FISERV_APPLICATION_FIELD_CONTRACT_VERSIONS.some(
      (version) => version === marker,
    )
  ) {
    return marker as FiservApplicationFieldContractVersion;
  }

  throw new InvalidFiservApplicationFieldContractError();
}

export function withCurrentFiservApplicationFieldContract<
  Value extends Record<string, unknown>,
>(
  value: Value,
): Value & {
  fiservApplicationFieldContractVersion: 3;
} {
  return {
    ...value,
    [FISERV_APPLICATION_FIELD_CONTRACT_VERSION_KEY]:
      CURRENT_FISERV_APPLICATION_FIELD_CONTRACT_VERSION,
  };
}

export function withFiservApplicationFieldContractVersion<
  Value extends Record<string, unknown>,
>(
  value: Value,
  version: FiservApplicationFieldContractVersion,
): Value | (Value & { fiservApplicationFieldContractVersion: 2 | 3 }) {
  if (version === "legacy") {
    const nextValue = { ...value };
    delete nextValue[FISERV_APPLICATION_FIELD_CONTRACT_VERSION_KEY];
    return nextValue;
  }

  return {
    ...value,
    [FISERV_APPLICATION_FIELD_CONTRACT_VERSION_KEY]: version,
  };
}

export function usesModernFiservProcessingContract(
  version: FiservApplicationFieldContractVersion,
) {
  return version === 2 || version === 3;
}

export function assertMatchingFiservApplicationFieldContractVersions({
  authority,
  mirrors,
}: {
  authority: unknown;
  mirrors: readonly unknown[];
}): FiservApplicationFieldContractVersion {
  const authorityVersion = getFiservApplicationFieldContractVersion(authority);

  for (const mirror of mirrors) {
    if (getFiservApplicationFieldContractVersion(mirror) !== authorityVersion) {
      throw new InvalidFiservApplicationFieldContractError(
        "Full Standard field-contract lineage does not match.",
      );
    }
  }

  return authorityVersion;
}
