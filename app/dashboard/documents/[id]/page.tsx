import { formatOperationalTimestamp } from "@/lib/datetime";
import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import { getFiservFinalArtifactStatus } from "@/modules/applications/fiserv-final-artifacts";
import { getDocumentWorkspaceForAppContext } from "@/modules/documents/queries";

import { DocumentWorkspaceClient } from "./document-workspace-client";

type DocumentWorkspacePageProps = {
  params: Promise<{
    id: string;
  }>;
};

function getValidDate(value: unknown) {
  if (!value) {
    return null;
  }

  const date =
    value instanceof Date
      ? value
      : typeof value === "string" || typeof value === "number"
        ? new Date(value)
        : null;

  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function formatDateTime(value: unknown, fallback = "Not available") {
  const date = getValidDate(value);

  if (!date) {
    return fallback;
  }

  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function getFiservFinalArtifactDownloadUrl({
  applicationId,
  artifactVersionId,
  kind
}: {
  applicationId: string;
  artifactVersionId: string;
  kind: "signed_pdf" | "esignature_certificate";
}) {
  return `/applications/${encodeURIComponent(applicationId)}/fiserv-artifacts/${encodeURIComponent(artifactVersionId)}/${kind}/download`;
}

export default async function DocumentWorkspacePage({
  params
}: DocumentWorkspacePageProps) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const workspace = await getDocumentWorkspaceForAppContext({
    appContext,
    applicationId: id
  });

  if (!workspace) {
    notFound();
  }

  const fiservFinalArtifactStatus = await getFiservFinalArtifactStatus({
    appContext,
    applicationId: workspace.applicationId
  });
  const finalizedArtifact =
    fiservFinalArtifactStatus?.versions.find(
      (version) => version.status === "finalized"
    ) ?? null;
  const signedAgreement = finalizedArtifact
    ? {
        artifactVersion: finalizedArtifact.artifactVersion,
        finalizedLabel: finalizedArtifact.finalizedAt
          ? formatDateTime(finalizedArtifact.finalizedAt)
          : null,
        isSyntheticFixture: finalizedArtifact.isSyntheticFixture,
        signedApplicationDownloadUrl: getFiservFinalArtifactDownloadUrl({
          applicationId: workspace.applicationId,
          artifactVersionId: finalizedArtifact.id,
          kind: "signed_pdf"
        }),
        signatureCertificateDownloadUrl: getFiservFinalArtifactDownloadUrl({
          applicationId: workspace.applicationId,
          artifactVersionId: finalizedArtifact.id,
          kind: "esignature_certificate"
        })
      }
    : null;

  return (
    <DocumentWorkspaceClient
      workspace={workspace}
      signedAgreement={signedAgreement}
    />
  );
}
