import {
  getPackagePolicyByRuntimeKey,
  isRuntimePacketPackageKey,
  type PackageRequestedDocumentPolicy,
} from "@/modules/package-policy";

type MerchantFacingDocumentRow = {
  requestKey: string;
  label: string;
  requirementLevel: "requested" | "required";
  source: "package_default" | "agent_added" | "supporting_other";
  sourcePackageDocumentKey?: string | null;
};

export type DocumentDisplayRequirement = "required" | "optional" | "supporting";
export type DocumentDisplayStatus = "received" | "optional" | "pending" | "supporting";

export type DocumentRequirementDisplay = {
  label: string;
  helperText: string | null;
  requirement: DocumentDisplayRequirement;
  requirementLabel: "Required" | "Optional" | "Supporting";
  status: DocumentDisplayStatus;
  statusLabel: "Received" | "Optional" | "Supporting" | null;
  showStatusPill: boolean;
};

function findPackageDocumentPolicy({
  packetPackage,
  row,
}: {
  packetPackage: string | null | undefined;
  row: MerchantFacingDocumentRow;
}): PackageRequestedDocumentPolicy | null {
  if (
    row.source !== "package_default" ||
    !packetPackage ||
    !isRuntimePacketPackageKey(packetPackage)
  ) {
    return null;
  }

  const policy = getPackagePolicyByRuntimeKey(packetPackage);
  const packageDocumentKey = row.sourcePackageDocumentKey || row.requestKey;

  return (
    policy.requestedDocuments.find(
      (document) => document.documentKey === packageDocumentKey,
    ) ?? null
  );
}

export function getDocumentRequirementDisplay({
  packetPackage,
  row,
  hasFiles,
}: {
  packetPackage: string | null | undefined;
  row: MerchantFacingDocumentRow;
  hasFiles: boolean;
}): DocumentRequirementDisplay {
  if (row.source === "supporting_other") {
    return {
      label: row.label,
      helperText: null,
      requirement: "supporting",
      requirementLabel: "Supporting",
      status: "supporting",
      statusLabel: "Supporting",
      showStatusPill: true,
    };
  }

  const packageDocument = findPackageDocumentPolicy({ packetPackage, row });
  const requirement =
    row.requirementLevel === "required" ? "required" : "optional";

  if (hasFiles) {
    return {
      label: packageDocument?.label ?? row.label,
      helperText: packageDocument?.helperText ?? null,
      requirement,
      requirementLabel: requirement === "required" ? "Required" : "Optional",
      status: "received",
      statusLabel: "Received",
      showStatusPill: true,
    };
  }

  if (requirement === "optional") {
    return {
      label: packageDocument?.label ?? row.label,
      helperText: packageDocument?.helperText ?? null,
      requirement,
      requirementLabel: "Optional",
      status: "optional",
      statusLabel: "Optional",
      showStatusPill: true,
    };
  }

  return {
    label: packageDocument?.label ?? row.label,
    helperText: packageDocument?.helperText ?? null,
    requirement,
    requirementLabel: "Required",
    status: "pending",
    statusLabel: null,
    showStatusPill: false,
  };
}
