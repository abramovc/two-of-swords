import type { LucideIcon } from "lucide-react";
import type {
  PackageDocumentRequirement,
  RuntimePacketPackageKey,
} from "@/modules/package-policy";

export type PacketPackageId = RuntimePacketPackageKey;

export type PricingMode = "template" | "custom";

export type SignatureRequired = boolean | null;

export type PacketState = "draft" | "ready" | "sent" | "signed";

export type PacketPackageOption = {
  id: PacketPackageId;
  name: string;
  description: string;
  products: string[];
  sections: string[];
  documents: number;
  icon: LucideIcon;
  futureImpact: string;
};

export type PricingTemplateOption = {
  id: string;
  name: string;
  description: string;
};

export type RecipientSignerDraft = {
  firstName: string;
  lastName: string;
  email: string;
};

export type OwnerPrincipalDraft = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  country: string;
  ownershipPct: string;
  title: string;
};

export type BusinessInformationDraft = {
  legalName: string;
  dbaName: string;
  taxFilingName: string;
  taxIdEin: string;
  typeOfOwnership: string;
  industryMcc: string;
  businessDescription: string;
  quasiCashIndustry: string;
  businessStartDate: string;
  website: string;
  businessPhone: string;
  businessAddress: string;
  city: string;
  state: string;
  zip: string;
  legalMailingAddress: string;
  legalCity: string;
  legalState: string;
  legalZip: string;
};

export type DocumentRequirementLevel = PackageDocumentRequirement;

export type DocumentRequirementStatus = "needed" | "satisfied";

export type DocumentRequirementSource = "package" | "agent_added";

export type DocumentRequirementDraft = {
  id: string;
  name: string;
  requirementLevel: DocumentRequirementLevel;
  source: DocumentRequirementSource;
  status: DocumentRequirementStatus;
  placeholderFileName: string;
};

export type DocumentsDraft = {
  requirements: DocumentRequirementDraft[];
  newRequirementName: string;
  newRequirementLevel: DocumentRequirementLevel;
};

export type ProcessingInformationDraft = {
  averageMonthlyCardVolume: string;
  averageTransactionAmount: string;
  deliveryTiming: string;
  cardPresentPct: string;
  ecommercePct: string;
  motoKeyedPct: string;
  usesTppCardholderData: string;
};

export type ReadinessItem = {
  label: string;
  isComplete: boolean;
  detail: string;
};

export type ReviewVisualStatus =
  | "ready_to_review"
  | "started"
  | "needs_attention"
  | "not_started";

export type ReviewSetupSummaryItem = {
  label: string;
  value: string;
  status: ReviewVisualStatus;
  detail?: string;
};

export type ReviewSectionStatusItem = {
  label: string;
  status: ReviewVisualStatus;
  detail: string;
};

export type PreviewPricingTerm = {
  label: string;
  value: string;
};

export type PreviewPacketDocumentRow = {
  id: string;
  name: string;
  status: string;
};

export type PreviewPacketSummary = {
  packetName: string;
  assignedAgentName: string;
  recipientName: string;
  recipientEmail: string;
  signatureRequiredLabel: string;
  pricingTitle: string;
  pricingDescription: string;
  pricingTerms: PreviewPricingTerm[];
  documentRows: PreviewPacketDocumentRow[];
};

export type DebugPacketStateItem = {
  label: string;
  value: string;
};
