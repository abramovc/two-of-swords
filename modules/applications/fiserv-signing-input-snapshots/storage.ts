import "server-only";

import { del, get, list, put } from "@vercel/blob";

import { sha256Hex } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";

function snapshotPrefix(applicationId: string, snapshotId: string) {
  return `applications/${applicationId}/fiserv-signing-input-snapshots/${snapshotId}/`;
}

function applicationPrefix(applicationId: string) {
  return `applications/${applicationId}/fiserv-signing-input-snapshots/`;
}

export function legacySignableFiservSnapshotPdfStorageKey(
  applicationId: string,
  snapshotId: string,
) {
  return `${snapshotPrefix(applicationId, snapshotId)}signable-fiserv-mpa.pdf`;
}

export function signableFiservSnapshotAttemptPdfStorageKey({
  applicationId,
  snapshotId,
  buildToken,
}: {
  applicationId: string;
  snapshotId: string;
  buildToken: string;
}) {
  return `${snapshotPrefix(applicationId, snapshotId)}attempts/${buildToken}/signable-fiserv-mpa.pdf`;
}

async function readStreamToBuffer(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks);
}

export async function storeSignableFiservSnapshotPdf({
  applicationId,
  snapshotId,
  buildToken,
  bytes,
}: {
  applicationId: string;
  snapshotId: string;
  buildToken: string;
  bytes: Buffer;
}) {
  const token = getBlobReadWriteToken();
  const storageKey = signableFiservSnapshotAttemptPdfStorageKey({
    applicationId,
    snapshotId,
    buildToken,
  });
  const checksumSha256 = sha256Hex(bytes);
  const existing = await get(storageKey, {
    access: "private",
    token,
    useCache: false,
  });

  if (existing?.statusCode === 200 && existing.stream) {
    const existingBytes = await readStreamToBuffer(existing.stream);
    if (sha256Hex(existingBytes) !== checksumSha256) {
      throw new Error("Existing frozen signable PDF checksum mismatch.");
    }

    return {
      storageKey,
      storageVersion: existing.blob.etag,
      checksumSha256,
      sizeBytes: bytes.byteLength,
      reusedExisting: true,
    };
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

export async function deleteSignableFiservSnapshotPdf(storageKey: string) {
  await del(storageKey, { token: getBlobReadWriteToken() });
}

export async function verifySignableFiservSnapshotPdf({
  storageKey,
  checksumSha256,
  sizeBytes,
}: {
  storageKey: string;
  checksumSha256: string;
  sizeBytes: number;
}) {
  return (
    (await readVerifiedSignableFiservSnapshotPdf({
      storageKey,
      checksumSha256,
      sizeBytes,
    })) !== null
  );
}

export async function readVerifiedSignableFiservSnapshotPdf({
  storageKey,
  checksumSha256,
  sizeBytes,
}: {
  storageKey: string;
  checksumSha256: string;
  sizeBytes: number;
}) {
  try {
    const existing = await get(storageKey, {
      access: "private",
      token: getBlobReadWriteToken(),
      useCache: false,
    });
    if (existing?.statusCode !== 200 || !existing.stream) return null;
    const bytes = await readStreamToBuffer(existing.stream);
    if (bytes.byteLength !== sizeBytes || sha256Hex(bytes) !== checksumSha256) {
      return null;
    }

    return bytes;
  } catch {
    return null;
  }
}

export async function listSignableFiservSnapshotPdfKeys({
  applicationId,
  snapshotId,
}: {
  applicationId: string;
  snapshotId?: string;
}) {
  const token = getBlobReadWriteToken();
  const prefix = snapshotId
    ? snapshotPrefix(applicationId, snapshotId)
    : applicationPrefix(applicationId);
  const keys: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await list({ prefix, cursor, token, limit: 1000 });
    keys.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  return keys;
}

export async function sweepSignableFiservSnapshotPdfs({
  applicationId,
  snapshotId,
  retainStorageKeys = [],
}: {
  applicationId: string;
  snapshotId: string;
  retainStorageKeys?: readonly string[];
}) {
  const retain = new Set(retainStorageKeys);
  const keys = await listSignableFiservSnapshotPdfKeys({
    applicationId,
    snapshotId,
  });
  const staleKeys = keys.filter((key) => !retain.has(key));

  if (staleKeys.length > 0) {
    await del(staleKeys, { token: getBlobReadWriteToken() });
  }

  return { deletedCount: staleKeys.length };
}
