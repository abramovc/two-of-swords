import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { fingerprint, sha256Hex } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";
import type {
  SignedReviewProvenance,
  SignedReviewResourceProvenance,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";

export const FISERV_SIGNED_REVIEW_CONTRACT_VERSION = "fiserv_signed_review_v1";

type RegisteredSignedReviewResource = SignedReviewResourceProvenance & {
  repositoryPath: string;
  downloadFilename: string;
};

const REGISTERED_RESOURCES = [
  {
    resourceId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    displayName: "Merchant Processing Application",
    legalTitle: "Merchant Processing Application",
    version: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    pageCount: FISERV_PDF_TEMPLATE_IDENTITY.pageCount,
    checksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
    repositoryPath:
      "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf",
    downloadFilename: "fiserv-merchant-processing-application-v2905-2026.pdf",
  },
  {
    resourceId: "fiserv_program_guide",
    displayName: "Program Guide",
    legalTitle: "Merchant Services Program Terms and Conditions",
    version: "GenCP-KB-2907_PG_07.01.26",
    pageCount: 38,
    checksumSha256:
      "57f0d95c1fc0520d4f2fbae1cfcb2d1741553936f3d3a03f3cb5233405ec0ce3",
    repositoryPath:
      "assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf",
    downloadFilename: "fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf",
  },
] as const satisfies readonly RegisteredSignedReviewResource[];

export type FiservSignedReviewResourceId =
  (typeof REGISTERED_RESOURCES)[number]["resourceId"];

export type FiservSignedReviewResourceDisplay = SignedReviewResourceProvenance;

function toProvenance(
  resource: RegisteredSignedReviewResource,
): SignedReviewResourceProvenance {
  return {
    resourceId: resource.resourceId,
    displayName: resource.displayName,
    legalTitle: resource.legalTitle,
    version: resource.version,
    pageCount: resource.pageCount,
    checksumSha256: resource.checksumSha256,
  };
}

export function getFiservSignedReviewProvenance(): SignedReviewProvenance {
  return {
    contractVersion: FISERV_SIGNED_REVIEW_CONTRACT_VERSION,
    resources: REGISTERED_RESOURCES.map(toProvenance),
  };
}

export function getFiservSignedReviewManifest() {
  const provenance = getFiservSignedReviewProvenance();

  return {
    ...provenance,
    fingerprint: fingerprint(provenance),
  };
}

export function getFiservSignedReviewResource(
  resourceId: string,
): RegisteredSignedReviewResource | null {
  return (
    REGISTERED_RESOURCES.find(
      (resource) => resource.resourceId === resourceId,
    ) ?? null
  );
}

export async function readVerifiedFiservSignedReviewResource(
  resourceId: string,
) {
  const resource = getFiservSignedReviewResource(resourceId);

  if (!resource) {
    return null;
  }

  const bytes = await readFile(path.join(process.cwd(), resource.repositoryPath));

  if (
    !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
    sha256Hex(bytes) !== resource.checksumSha256
  ) {
    return null;
  }

  return { resource, bytes };
}

/** Availability is checked from exact bytes, never inferred from registered metadata. */
export async function hasVerifiedFiservSignedReviewResources(): Promise<boolean> {
  const resources = await Promise.all(REGISTERED_RESOURCES.map((resource) =>
    readVerifiedFiservSignedReviewResource(resource.resourceId).catch(() => null),
  ));
  return resources.every((resource) => resource !== null);
}
