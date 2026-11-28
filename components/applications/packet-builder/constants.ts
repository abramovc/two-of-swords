import { CreditCard, FileText, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { FullStandardApplicationIcon } from "@/components/icons/full-standard-application-icon";
import {
  getPackagePolicyByRuntimeKey,
  type RuntimePacketPackageKey,
} from "@/modules/package-policy";

import type { PacketPackageId, PacketPackageOption, PricingTemplateOption } from "./types";

export const packetSections = [
  { id: "start", label: "Start" },
  { id: "business", label: "Business" },
  { id: "owners", label: "Owners" },
  { id: "processing", label: "Processing" },
  { id: "documents", label: "Documents" },
  { id: "review", label: "Review & Send" }
];

const packetPackageOrder: RuntimePacketPackageKey[] = [
  "pre_application",
  "cardconnect",
  "fiserv",
  "high_risk"
];

const packetPackageIcons: Record<PacketPackageId, LucideIcon> = {
  pre_application: FileText,
  cardconnect: CreditCard,
  fiserv: FullStandardApplicationIcon,
  high_risk: Settings
};

const fieldSectionLabels = {
  business: "Business",
  owner_principal: "Owners",
  processing: "Processing",
  banking: "Bank"
} as const;

function getPolicySectionLabels(packageId: PacketPackageId) {
  const policy = getPackagePolicyByRuntimeKey(packageId);
  const fieldSections = policy.visibility.visibleSections.map(
    (section) => fieldSectionLabels[section]
  );

  if (
    policy.visibility.showRequestedDocuments &&
    policy.requestedDocuments.length > 0
  ) {
    return [...fieldSections, "Documents"];
  }

  return fieldSections;
}

function getPackageFutureImpact(packageId: PacketPackageId) {
  const policy = getPackagePolicyByRuntimeKey(packageId);
  const documentCount = policy.visibility.showRequestedDocuments
    ? policy.requestedDocuments.length
    : 0;
  const pricingLabel =
    policy.pricing.allowEmpty && policy.pricing.requirement !== "required"
      ? "pricing optional"
      : "pricing required";

  return `Policy defines ${getPolicySectionLabels(packageId).length} visible sections, ${documentCount} requested documents, and ${pricingLabel}.`;
}

export const packetPackageOptions: PacketPackageOption[] =
  packetPackageOrder.map((packageId) => {
    const policy = getPackagePolicyByRuntimeKey(packageId);

    return {
      id: packageId,
      name: policy.displayName,
      description: policy.description,
      products: ["Payment Processing"],
      sections: getPolicySectionLabels(packageId),
      documents: policy.visibility.showRequestedDocuments
        ? policy.requestedDocuments.length
        : 0,
      icon: packetPackageIcons[packageId],
      futureImpact: getPackageFutureImpact(packageId)
    };
  });

export const pricingTemplateOptions: PricingTemplateOption[] = [
  {
    id: "standard-payment-processing",
    name: "Standard payment processing pricing",
    description:
      "Baseline pricing foundation for common payment-processing packets."
  },
  {
    id: "cardconnect-starter",
    name: "CardConnect starter pricing",
    description:
      "Starter pricing foundation for packets following the CardConnect path."
  },
  {
    id: "fiserv-starter",
    name: "FiServ starter pricing",
    description:
      "Starter pricing foundation for packets following the FiServ path."
  }
];
