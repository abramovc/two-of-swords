import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { ApplicationStatusBadge } from "@/components/applications/application-status-badge";
import { cn } from "@/lib/utils";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

type ApplicationRow = {
  id: string;
  status: string;
  productType: string;
  processorTarget: string | null;
  draftData?: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  merchantDbaName: string | null;
  createdByUserName: string | null;
  createdByUserEmail: string;
  packetPackage: string | null;
  signatureRequired: boolean | null;
  publicSubmissionSourceType: string | null;
  publicSubmissionEmail: string | null;
  publicSubmissionSubmittedAt: Date | null;
  publicSubmissionFormSnapshot: Record<string, unknown> | null;
  publicSubmissionAutosaveData: Record<string, unknown> | null;
};

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getPublicAutosaveBusiness(application: ApplicationRow) {
  return isRecord(application.publicSubmissionAutosaveData?.business)
    ? application.publicSubmissionAutosaveData.business
    : {};
}

function getInternalDraftBusiness(application: ApplicationRow) {
  return isRecord(application.draftData?.business)
    ? application.draftData.business
    : {};
}

function getPublicAutosaveOwner(application: ApplicationRow) {
  const owners = application.publicSubmissionAutosaveData?.owners;

  return Array.isArray(owners) && owners.length > 0 && isRecord(owners[0])
    ? owners[0]
    : {};
}

function formatSource(application: ApplicationRow) {
  if (application.publicSubmissionSourceType === "individual_packet") {
    return "Individual packet";
  }

  if (application.publicSubmissionSourceType === "evergreen_online_form") {
    return "Reusable online form";
  }

  return "Manual/internal";
}

function getPublicSubmissionContactEmail(application: ApplicationRow) {
  return (
    application.publicSubmissionEmail ||
    getRecordString(getPublicAutosaveOwner(application), "email") ||
    null
  );
}

function formatPacketPackage(application: ApplicationRow) {
  if (application.packetPackage) {
    return getRuntimePackageDisplayName(
      application.packetPackage,
      "Application packet"
    );
  }

  if (application.publicSubmissionFormSnapshot?.packetPackage) {
    const packetPackage = getRecordString(
      application.publicSubmissionFormSnapshot,
      "packetPackage"
    );

    return getRuntimePackageDisplayName(packetPackage, "Application packet");
  }

  if (application.productType === "payment_processing") {
    return "Application packet";
  }

  return "Packet not selected";
}

function formatSignature(application: ApplicationRow) {
  if (application.signatureRequired === true) {
    return {
      label: "Required",
      className: "text-[#087F7A] font-medium"
    };
  }

  if (application.signatureRequired === false) {
    return {
      label: "Not required",
      className: "text-[#536170]"
    };
  }

  return {
    label: "Not configured",
    className: "text-[#94A3B8]"
  };
}

function formatOwner(application: ApplicationRow) {
  return application.createdByUserName ?? application.createdByUserEmail;
}

function formatProcessor(processorTarget: string | null) {
  return processorTarget ?? "Not selected";
}

function formatApplicationName(application: ApplicationRow) {
  const draftBusiness = getInternalDraftBusiness(application);
  const draftName =
    getRecordString(draftBusiness, "dba") ||
    getRecordString(draftBusiness, "legalName");
  const publicBusiness = getPublicAutosaveBusiness(application);
  const publicName =
    getRecordString(publicBusiness, "dba") ||
    getRecordString(publicBusiness, "legalName");

  return (
    (application.merchantDisplayName?.trim() || null) ??
    application.merchantDbaName ??
    application.merchantLegalName ??
    (draftName || null) ??
    (publicName || "Not promoted to Merchant yet")
  );
}

function formatNextStep(application: ApplicationRow) {
  if (application.status === "submitted") {
    return "Review submitted packet";
  }

  if (application.status === "in_review") {
    return "Continue review";
  }

  if (!application.packetPackage) {
    return "Select packet";
  }

  if (application.signatureRequired === null) {
    return "Configure signature";
  }

  return "Continue draft";
}

export function ApplicationsTable({
  applications
}: {
  applications: ApplicationRow[];
}) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-[#E5EAF0] bg-white">
      <div className="overflow-x-auto">
        <table className="w-full" style={{ minWidth: "1080px" }}>
          <thead>
            <tr className="h-[38px] border-b border-[#EEF2F6] bg-[#FBFCFD]">
              <th className="w-[20%] py-0 pl-5 pr-3 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Business / Application
              </th>
              <th className="w-[11%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Status
              </th>
              <th className="w-[13%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Source
              </th>
              <th className="w-[14%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Packet
              </th>
              <th className="w-[10%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Signature
              </th>
              <th className="w-[12%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Owner/Agent
              </th>
              <th className="w-[10%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Processor
              </th>
              <th className="w-[9%] px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Updated
              </th>
              <th className="px-3 py-0 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7A8696]">
                Next step
              </th>
              <th className="w-[44px] py-0" />
            </tr>
          </thead>
          <tbody>
            {applications.map((application) => {
              const signature = formatSignature(application);
              const contactEmail = getPublicSubmissionContactEmail(application);

              return (
                <tr
                  key={application.id}
                  className="group h-[50px] border-b border-[#EEF2F6] transition-colors duration-75 last:border-b-0 hover:bg-[#F7FFFE]"
                >
                  <td className="py-0 pl-5 pr-3">
                    <Link
                      href={`/applications/${application.id}`}
                      className="block min-w-0"
                    >
                      <span className="block truncate text-[13.5px] font-semibold text-[#172033]">
                        {formatApplicationName(application)}
                      </span>
                      <span className="block truncate font-mono text-[11.5px] text-[#94A3B8]">
                        {contactEmail ?? application.id}
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-0">
                    <ApplicationStatusBadge status={application.status} />
                  </td>
                  <td className="px-3 py-0">
                    <span className="block truncate text-[13px] text-[#536170]">
                      {formatSource(application)}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span className="text-[13px] text-[#536170]">
                      {formatPacketPackage(application)}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span className={cn("text-[13px]", signature.className)}>
                      {signature.label}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span className="block truncate text-[13px] text-[#536170]">
                      {formatOwner(application)}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span
                      className={cn(
                        "block truncate text-[13px]",
                        application.processorTarget
                          ? "text-[#536170]"
                          : "text-[#94A3B8]"
                      )}
                    >
                      {formatProcessor(application.processorTarget)}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span className="whitespace-nowrap text-[13px] text-[#7A8696]">
                      {formatDate(application.updatedAt)}
                    </span>
                  </td>
                  <td className="px-3 py-0">
                    <span className="text-[13px] font-medium text-[#087F7A]">
                      {formatNextStep(application)}
                    </span>
                  </td>
                  <td className="py-0">
                    <Link
                      href={`/applications/${application.id}`}
                      aria-label={`Open application for ${formatApplicationName(application)}`}
                      className="flex size-[28px] items-center justify-center rounded-md text-[#94A3B8] opacity-100 transition-all duration-75 hover:bg-[#E6FFFA] hover:text-[#536170] xl:opacity-0 xl:group-hover:opacity-100"
                    >
                      <ArrowUpRight className="size-[15px]" strokeWidth={2} />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-[#EEF2F6] px-5 py-3">
        <span className="text-[13px] text-[#7A8696]">
          {applications.length} application{applications.length === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled
            className="flex h-[30px] cursor-not-allowed items-center rounded-md border border-[#E5EAF0] bg-white px-2.5 text-[12.5px] font-medium text-[#7A8696] opacity-60"
          >
            Previous
          </button>
          <button
            type="button"
            disabled
            className="flex h-[30px] cursor-not-allowed items-center rounded-md border border-[#E5EAF0] bg-white px-2.5 text-[12.5px] font-medium text-[#7A8696] opacity-60"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
