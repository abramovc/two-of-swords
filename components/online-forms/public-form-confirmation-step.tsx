import type { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import { formatOperationalTimestamp } from "@/lib/datetime";
import { Check, CheckCircle2, Clock, FileText, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";

import { PublicFormHeader } from "@/components/online-forms/public-form-header";
import { PublicFormHelpCopy } from "@/components/online-forms/public-form-help-copy";
import { PublicFormUnavailable } from "@/components/online-forms/public-form-unavailable";
import { PublicFormWorkflowAnalyticsMarker } from "@/components/online-forms/public-form-workflow-analytics-marker";
import type { PublicSubmissionSession } from "@/db/schema";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";
import { getFullStandardSubmittedByName } from "@/modules/online-forms/full-standard-public-application";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

type PublicFormConfirmationStepProps = {
  acceptedSubmission?: ReturnType<typeof getApplicationSubmissionOccurrence>;
  form: {
    slug: string;
    name: string;
    publicTitle: string | null;
    productType: string;
    packetPackage: string;
    pricingMode?: string | null;
    applicationReference?: string | null;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
    publicContact?: PublicFormContact | null;
  };
  currentSession: Pick<
    PublicSubmissionSession,
    "email" | "firstName" | "lastName" | "autosaveData" | "submittedAt"
  >;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(data: Record<string, unknown>, key: string) {
  const value = data[key];

  return typeof value === "string" ? value.trim() : "";
}

function formatLabel(value: string) {
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(value: Date | null) {
  if (!value) {
    return "Submitted";
  }

  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatSubmittedAt(value: Date | null) {
  if (!value) {
    return "Submitted";
  }

  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getBusinessData(autosaveData: Record<string, unknown>) {
  return isRecord(autosaveData.business) ? autosaveData.business : {};
}

function getSignerData(autosaveData: Record<string, unknown>) {
  const owners = autosaveData.owners;

  return Array.isArray(owners) && isRecord(owners[0]) ? owners[0] : {};
}

function getSignerName(signer: Record<string, unknown>) {
  const firstLastName = [
    getStringValue(signer, "firstName"),
    getStringValue(signer, "lastName"),
  ]
    .filter(Boolean)
    .join(" ");

  return firstLastName || getStringValue(signer, "fullName");
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="text-[13px] text-[#7A8696] sm:shrink-0">{label}</span>
      <span className="min-w-0 max-w-full break-words text-left text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere] sm:text-right">
        {value}
      </span>
    </div>
  );
}

function NextStepRow({
  icon,
  title,
  copy,
}: {
  icon: ReactNode;
  title: string;
  copy: string;
}) {
  return (
    <div className="flex min-w-0 gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#EAF6F4] text-[#0F766E]">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-[#172033]">{title}</p>
        <p className="mt-0.5 break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
          {copy}
        </p>
      </div>
    </div>
  );
}

export function PublicFormConfirmationStep({
  form,
  currentSession,
  acceptedSubmission,
}: PublicFormConfirmationStepProps) {
  const isApplicationDetailFullStandardUnsigned =
    form.isApplicationDetailFullStandard === true &&
    form.signatureRequired === false;

  if (
    form.isApplicationDetailFullStandard === true &&
    !isApplicationDetailFullStandardUnsigned
  ) {
    return <PublicFormUnavailable />;
  }

  const autosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};
  const business = getBusinessData(autosaveData);
  const signer = getSignerData(autosaveData);
  const businessName =
    getStringValue(business, "dba") ||
    getStringValue(business, "legalName") ||
    form.publicTitle ||
    form.name;
  const signerName = getSignerName(signer);
  const signerEmail =
    getStringValue(signer, "email") || currentSession.email || "";
  const signerLabel = [signerName, signerEmail].filter(Boolean).join(" / ");
  const applicationLabel = `${formatLabel(form.productType)} / ${getRuntimePackageDisplayName(
    form.packetPackage,
    formatLabel(form.packetPackage),
  )}`;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFBFC]">
      <PublicFormWorkflowAnalyticsMarker
        event="submit_succeeded"
        slug={form.slug}
        packetPackage={form.packetPackage}
        pricingMode={form.pricingMode}
      />
      <PublicFormHeader compact publicContact={form.publicContact} />

      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full max-w-[480px]">
          <div className="overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white shadow-[0_4px_24px_rgba(23,32,51,0.06)]">
            <div className="bg-gradient-to-b from-[#EAF6F4] via-[#F7FCFB] to-white px-6 pb-6 pt-8 text-center">
              <div className="mx-auto mb-5 flex size-20 items-center justify-center rounded-full bg-white shadow-[0_8px_24px_rgba(15,118,110,0.14)]">
                <div className="flex size-14 items-center justify-center rounded-full bg-[#0F766E] text-white">
                  <Check className="size-8" strokeWidth={3} />
                </div>
              </div>
              <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-[#172033]">
                Application submitted
              </h1>
              <p className="mx-auto mt-2 max-w-[340px] break-words text-[14px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
                {isApplicationDetailFullStandardUnsigned
                  ? `Your Full Standard Application for ${businessName} has been submitted to Two of Swords.`
                  : "Your application has been submitted for review."}
              </p>
            </div>

            <div className="px-5 pb-5">
              <div className="mb-5 divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]">
                <DetailRow label="Business" value={businessName} />
                <DetailRow
                  label={
                    isApplicationDetailFullStandardUnsigned
                      ? "Application reference"
                      : "Application"
                  }
                  value={
                    isApplicationDetailFullStandardUnsigned
                      ? form.applicationReference || "On file"
                      : applicationLabel
                  }
                />
                {isApplicationDetailFullStandardUnsigned ? (
                  <DetailRow
                    label="Submitted by"
                    value={acceptedSubmission ? ([acceptedSubmission.firstName, acceptedSubmission.lastName].filter(Boolean).join(" ") || "Merchant") : getFullStandardSubmittedByName({
                      autosaveData,
                      firstName: currentSession.firstName,
                      lastName: currentSession.lastName,
                    })}
                  />
                ) : null}
                <DetailRow
                  label="Submitted"
                  value={
                    isApplicationDetailFullStandardUnsigned
                      ? formatSubmittedAt(acceptedSubmission?.submittedAt ?? currentSession.submittedAt)
                      : formatDate(currentSession.submittedAt)
                  }
                />
                {!isApplicationDetailFullStandardUnsigned ? (
                  <DetailRow
                    label="Owner"
                    value={signerLabel || currentSession.email || "On file"}
                  />
                ) : null}
              </div>

              <div className="mb-5 rounded-xl border border-[#E5EAF0] p-4">
                <h2 className="mb-4 text-[14px] font-semibold text-[#172033]">
                  {isApplicationDetailFullStandardUnsigned
                    ? "Next steps"
                    : "What happens next"}
                </h2>
                <div className="space-y-4">
                  <NextStepRow
                    icon={<FileText className="size-4" strokeWidth={2} />}
                    title="Review"
                    copy="We'll review your application."
                  />
                  <NextStepRow
                    icon={<HelpCircle className="size-4" strokeWidth={2} />}
                    title="Follow up"
                    copy="The person who sent you this link may follow up if more information is needed."
                  />
                  <NextStepRow
                    icon={<Clock className="size-4" strokeWidth={2} />}
                    title="Close this page"
                    copy="You can close this page."
                  />
                </div>
              </div>

              <div className="rounded-xl bg-[#F5F7F9] p-4">
                <div className="flex min-w-0 items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-[#0F766E]"
                    strokeWidth={2}
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#172033]">
                      Need assistance?
                    </p>
                    <p className="mt-1 break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
                      <PublicFormHelpCopy publicContact={form.publicContact} />
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-6 text-center text-[11px] text-[#94A3B8]">
            &copy; 2026 Two of Swords
          </p>
        </div>
      </main>
    </div>
  );
}
