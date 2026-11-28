export type {
  PackageDocumentRequirement,
  PackageFieldCategory,
  PackageFieldPolicy,
  PackageFieldSensitivity,
  PackageFieldType,
  PackageFullStandardSetupPolicy,
  PackageId,
  PackagePolicy,
  PackagePrefillPolicy,
  PackagePricingDefaultMode,
  PackagePricingFieldKey,
  PackagePricingFieldPolicy,
  PackagePricingMode,
  PackagePricingPolicy,
  PackageRequestedDocumentPolicy,
  PackageReviewLinkPolicy,
  PackageVisibilityPolicy,
  RuntimePacketPackageKey,
} from "./types";

export {
  standardPreApplicationFields,
  standardPreApplicationPolicy,
} from "./standard-pre-application";
export { highRiskPreApplicationPolicy } from "./high-risk-pre-application";
export { cardconnectFields, cardconnectPolicy } from "./cardconnect";
export { fiservFields, fiservPolicy } from "./fiserv";

import { cardconnectPolicy } from "./cardconnect";
import { fiservPolicy } from "./fiserv";
import { highRiskPreApplicationPolicy } from "./high-risk-pre-application";
import { standardPreApplicationPolicy } from "./standard-pre-application";
import type {
  PackageId,
  PackagePolicy,
  RuntimePacketPackageKey,
} from "./types";

export const packagePolicies = [
  standardPreApplicationPolicy,
  highRiskPreApplicationPolicy,
  cardconnectPolicy,
  fiservPolicy,
] as const satisfies readonly PackagePolicy[];

export const packageIds = packagePolicies.map((policy) => policy.id);

export const packagePoliciesById: Record<PackageId, PackagePolicy> = {
  "standard-pre-application": standardPreApplicationPolicy,
  "high-risk-pre-application": highRiskPreApplicationPolicy,
  cardconnect: cardconnectPolicy,
  fiserv: fiservPolicy,
};

export const packagePoliciesByRuntimeKey: Record<
  RuntimePacketPackageKey,
  PackagePolicy
> = {
  pre_application: standardPreApplicationPolicy,
  high_risk: highRiskPreApplicationPolicy,
  cardconnect: cardconnectPolicy,
  fiserv: fiservPolicy,
};

const runtimePackageDisplayOrder = [
  "pre_application",
  "cardconnect",
  "fiserv",
  "high_risk",
] as const satisfies readonly RuntimePacketPackageKey[];

export function isPackageId(value: string): value is PackageId {
  return Object.hasOwn(packagePoliciesById, value);
}

export function getPackagePolicy(packageId: PackageId) {
  return packagePoliciesById[packageId];
}

export function isRuntimePacketPackageKey(
  value: string,
): value is RuntimePacketPackageKey {
  return Object.hasOwn(packagePoliciesByRuntimeKey, value);
}

export function getPackagePolicyByRuntimeKey(
  runtimePacketPackageKey: RuntimePacketPackageKey,
) {
  return packagePoliciesByRuntimeKey[runtimePacketPackageKey];
}

export function getRuntimePackageDisplayName(
  value: string | null | undefined,
  fallback = "Unknown package",
) {
  if (!value || !isRuntimePacketPackageKey(value)) {
    return fallback;
  }

  return getPackagePolicyByRuntimeKey(value).displayName;
}

export function getRuntimePackageOptions() {
  return runtimePackageDisplayOrder.map((value) => {
    const policy = getPackagePolicyByRuntimeKey(value);

    return {
      value,
      label: policy.displayName,
      description: policy.description,
    };
  });
}
