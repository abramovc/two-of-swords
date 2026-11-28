import "server-only";

import { del, get, list, put } from "@vercel/blob";

import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";

import { sha256Hex } from "./crypto";
import type { FiservFinalArtifactDownloadKind } from "./types";

export const FISERV_FINAL_ARTIFACT_STORAGE_PROVIDER = "vercel_blob";

function storageKeyFor({
  applicationId,
  artifactVersionId,
  kind,
}: {
  applicationId: string;
  artifactVersionId: string;
  kind: FiservFinalArtifactDownloadKind;
}) {
  const filename =
    kind === "signed_pdf"
      ? "signed-fiserv-mpa.pdf"
      : "esignature-certificate.pdf";

  return `applications/${applicationId}/fiserv-final-artifacts/${artifactVersionId}/${filename}`;
}

function attemptPrefix({
  applicationId,
  artifactVersionId,
  attemptId,
}: {
  applicationId: string;
  artifactVersionId: string;
  attemptId: string;
}) {
  return `applications/${applicationId}/fiserv-final-artifacts/${artifactVersionId}/attempts/${attemptId}/`;
}

export function fiservFinalArtifactAttemptStorageKey({
  applicationId,
  artifactVersionId,
  attemptId,
  kind,
}: {
  applicationId: string;
  artifactVersionId: string;
  attemptId: string;
  kind: FiservFinalArtifactDownloadKind;
}) {
  const filename =
    kind === "signed_pdf"
      ? "signed-fiserv-mpa.pdf"
      : "esignature-certificate.pdf";

  return `${attemptPrefix({ applicationId, artifactVersionId, attemptId })}${filename}`;
}

export function safeArtifactFilename({
  applicationId,
  version,
  kind,
}: {
  applicationId: string;
  version: number;
  kind: FiservFinalArtifactDownloadKind;
}) {
  const prefix = kind === "signed_pdf" ? "fiserv-signed" : "fiserv-certificate";
  return `${prefix}-${applicationId.slice(0, 8)}-v${version}.pdf`;
}

export async function readStreamToBuffer(stream: ReadableStream<Uint8Array>, maximumBytes = Infinity) {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let size = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maximumBytes) { await reader.cancel(); throw new Error("Artifact size mismatch."); }
    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks);
}

async function uploadPrivatePdf({
  storageKey,
  bytes,
}: {
  storageKey: string;
  bytes: Buffer;
}) {
  const token = getBlobReadWriteToken();
  const checksumSha256 = sha256Hex(bytes);
  const existing = await getFiservFinalArtifactObject(storageKey);
  if (existing) {
    const existingBytes = await readStreamToBuffer(existing.stream);
    if (
      existingBytes.byteLength === bytes.byteLength &&
      sha256Hex(existingBytes) === checksumSha256
    ) {
      return {
        storageKey,
        storageVersion: existing.etag,
        checksumSha256,
        sizeBytes: bytes.byteLength,
        reusedExisting: true,
      };
    }

    throw new Error("Existing artifact object checksum mismatch.");
  }

  const blob = await put(storageKey, bytes, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: "application/pdf",
    token,
  });

  return {
    storageKey: blob.pathname,
    storageVersion: blob.etag,
    checksumSha256,
    sizeBytes: bytes.byteLength,
    reusedExisting: false,
  };
}

export async function uploadFiservFinalArtifactObject({
  applicationId,
  artifactVersionId,
  kind,
  bytes,
}: {
  applicationId: string;
  artifactVersionId: string;
  kind: FiservFinalArtifactDownloadKind;
  bytes: Buffer;
}) {
  const storageKey = storageKeyFor({ applicationId, artifactVersionId, kind });
  return uploadPrivatePdf({ storageKey, bytes });
}

export async function uploadFiservFinalArtifactAttemptObject({
  applicationId,
  artifactVersionId,
  attemptId,
  kind,
  bytes,
}: {
  applicationId: string;
  artifactVersionId: string;
  attemptId: string;
  kind: FiservFinalArtifactDownloadKind;
  bytes: Buffer;
}) {
  return uploadPrivatePdf({
    storageKey: fiservFinalArtifactAttemptStorageKey({
      applicationId,
      artifactVersionId,
      attemptId,
      kind,
    }),
    bytes,
  });
}

export async function getFiservFinalArtifactObject(storageKey: string, abortSignal?: AbortSignal) {
  try {
    const blob = await get(storageKey, {
      access: "private",
      token: getBlobReadWriteToken(),
      useCache: false,
      abortSignal,
    });

    if (!blob || blob.statusCode !== 200 || !blob.stream) {
      return null;
    }

    return {
      stream: blob.stream,
      etag: blob.blob.etag,
      contentType: blob.blob.contentType,
      size: blob.blob.size,
    };
  } catch {
    return null;
  }
}

export async function readVerifiedFiservFinalArtifactObject({
  storageKey,
  checksumSha256,
  sizeBytes,
  abortSignal,
}: {
  storageKey: string;
  checksumSha256: string;
  sizeBytes: number;
  abortSignal?: AbortSignal;
}) {
  const blob = await getFiservFinalArtifactObject(storageKey, abortSignal);
  if (!blob) return null;
  const bytes = await readStreamToBuffer(blob.stream, sizeBytes);
  if (bytes.byteLength !== sizeBytes || sha256Hex(bytes) !== checksumSha256) {
    return null;
  }

  return { bytes, etag: blob.etag, contentType: blob.contentType };
}

export async function deleteFiservFinalArtifactAttemptObjects({
  applicationId,
  artifactVersionId,
  attemptId,
}: {
  applicationId: string;
  artifactVersionId: string;
  attemptId: string;
}) {
  const token = getBlobReadWriteToken();
  const prefix = attemptPrefix({ applicationId, artifactVersionId, attemptId });
  const keys: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await list({ prefix, cursor, token, limit: 1000 });
    keys.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  if (keys.length > 0) await del(keys, { token });
  return { deletedKeys: keys };
}
