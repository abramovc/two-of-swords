import {
  Building2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Landmark,
  Users,
  type LucideIcon,
} from "lucide-react";

import {
  FISERV_SIGNED_JOURNEY_STEPS,
  type FiservSignedJourneyStepId,
} from "@/modules/online-forms/fiserv-signed-journey-steps";

type PublicFormWelcomeSectionsProps = {
  form: {
    packetPackage: string;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
  };
};

const sections = [
  { id: "business", icon: Building2, label: "Business details" },
  { id: "owners", icon: Users, label: "Owner information" },
  { id: "processing", icon: CreditCard, label: "Processing profile" },
  { id: "bank", icon: Landmark, label: "Bank account" },
  { id: "documents", icon: FileText, label: "Documents" },
  { id: "review", icon: ClipboardCheck, label: "Review and submit" },
];

const standardPreApplicationSections = [
  { id: "business", icon: Building2, label: "Business profile" },
  { id: "owners", icon: Users, label: "Owner information" },
  { id: "processing", icon: CreditCard, label: "Processing profile" },
  { id: "documents", icon: FileText, label: "Requested documents" },
  { id: "review", icon: ClipboardCheck, label: "Review and submit" },
];

const signedSectionIcons: Record<FiservSignedJourneyStepId, LucideIcon> = {
  business: Building2,
  owners: Users,
  processing: CreditCard,
  bank: Landmark,
  documents: FileText,
  review: ClipboardCheck,
  pricing: CreditCard,
  signing: ClipboardCheck,
};

const signedSections = FISERV_SIGNED_JOURNEY_STEPS.map((step) => ({
  ...step,
  icon: signedSectionIcons[step.id],
}));

export function PublicFormWelcomeSections({
  form,
}: PublicFormWelcomeSectionsProps) {
  const visibleSections =
    form.packetPackage === "pre_application"
      ? standardPreApplicationSections
      : form.packetPackage === "fiserv" &&
          form.isApplicationDetailFullStandard &&
          form.signatureRequired === true
        ? signedSections
        : sections;

  return (
    <div className="space-y-2">
      {visibleSections.map((section) => {
        const Icon = section.icon;

        return (
          <div
            key={section.id}
            data-welcome-section-id={section.id}
            className="flex items-center gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2.5"
          >
            <div className="flex size-7 items-center justify-center rounded-md border border-[#E5EAF0] bg-white">
              <Icon className="size-3.5 text-[#7A8696]" strokeWidth={1.5} />
            </div>
            <span className="text-[13px] font-medium text-[#536170]">
              {section.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
