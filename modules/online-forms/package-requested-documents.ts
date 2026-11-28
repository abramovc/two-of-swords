import "server-only";

import {
  getPackagePolicyByRuntimeKey,
  isRuntimePacketPackageKey,
} from "@/modules/package-policy";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";
import type { PackageDocumentRequirement } from "@/modules/package-policy";

type SessionWithFormSnapshot = {
  formSnapshot: Record<string, unknown>;
};

function getRecordString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function normalizePublicDocumentRequirement(
  requirement: PackageDocumentRequirement,
) {
  return requirement === "required" ? "required" : "requested";
}

function getRequestedDocumentPolicyProps(packetPackage: string) {
  const packagePolicy = isRuntimePacketPackageKey(packetPackage)
    ? getPackagePolicyByRuntimeKey(packetPackage)
    : null;
  const showRequestedDocuments = Boolean(
    packagePolicy?.visibility.showRequestedDocuments,
  );
  const requestedDocuments: PublicFormRequestedDocument[] = showRequestedDocuments
      ? (packagePolicy?.requestedDocuments ?? []).map((document) => ({
        requirementKey: document.documentKey,
        label: document.label,
        helperText: document.helperText ?? null,
        requirement: normalizePublicDocumentRequirement(document.requirement),
        requirementLabel:
          document.requirement === "required" ? "Required" : "Optional",
        required: document.requirement === "required",
      }))
    : [];

  return { requestedDocuments, showRequestedDocuments };
}

export function getPublicFormRequestedDocumentPolicyProps(packetPackage: string) {
  return getRequestedDocumentPolicyProps(packetPackage);
}

export function getPublicSubmissionRequestedDocumentPolicyProps(
  session: SessionWithFormSnapshot,
) {
  const packetPackage = getRecordString(session.formSnapshot, "packetPackage");

  return getRequestedDocumentPolicyProps(packetPackage);
}

export function getRequiredRequestedDocumentKeysForPublicSubmission(
  session: SessionWithFormSnapshot,
) {
  const { requestedDocuments } =
    getPublicSubmissionRequestedDocumentPolicyProps(session);

  return requestedDocuments
    .filter((document) => document.required)
    .map((document) => document.requirementKey);
}

export function getRequestedDocumentForPublicSubmission({
  session,
  requirementKey,
}: {
  session: SessionWithFormSnapshot;
  requirementKey: string;
}) {
  const { requestedDocuments } =
    getPublicSubmissionRequestedDocumentPolicyProps(session);

  return (
    requestedDocuments.find(
      (document) => document.requirementKey === requirementKey,
    ) ?? null
  );
}
