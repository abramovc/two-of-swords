import "server-only";

import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";
import type { Snapshot, SnapshotIdentity } from "./snapshot";

const MAX_BYTES = 1_000_000;
const STORE_IDS = { production: "SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION", preview: "SOFTWARE_INTELLIGENCE_BLOB_STORE_PREVIEW", development: "SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT" } as const;
export type StoredSnapshot = { value: unknown; etag: string };
export type SnapshotStorage = {
  read: (identity: SnapshotIdentity) => Promise<StoredSnapshot | null>;
  write: (snapshot: Snapshot, etag: string | null) => Promise<"written" | "conflict">;
};

export function snapshotEnvironment(): SnapshotIdentity["environment"] {
  const environment = process.env.VERCEL_ENV;
  if (environment === "production" || environment === "preview" || environment === "development") return environment;
  if (!environment && !process.env.VERCEL) return "development";
  throw new Error("Unsupported Software Intelligence environment.");
}

export function snapshotPath(identity: SnapshotIdentity) {
  if (!Object.hasOwn(STORE_IDS, identity.environment) || !/^[a-zA-Z0-9_-]{1,100}$/.test(identity.organizationId)) {
    throw new Error("Invalid Software Intelligence snapshot identity.");
  }
  return `software-intelligence/${identity.environment}/${identity.organizationId}/current.json`;
}

export function snapshotToken(identity: SnapshotIdentity) {
  const token = getBlobReadWriteToken();
  const store = /^vercel_blob_rw_([^_]+)_/.exec(token)?.[1];
  if (!store || store !== process.env[STORE_IDS[identity.environment]]?.trim()) throw new Error("Software Intelligence Blob environment mismatch.");
  return token;
}

function strongEtag(etag: string) {
  if (!/^"[^"\r\n]+"$/.test(etag)) throw new Error("Software Intelligence Blob validator unavailable.");
  return etag;
}

export const snapshotStorage: SnapshotStorage = {
  async read(identity) {
    const result = await get(snapshotPath(identity), {
      access: "private", token: snapshotToken(identity), useCache: false,
      headers: { "Accept-Encoding": "identity" }, abortSignal: AbortSignal.timeout(8_000),
    });
    if (!result) return null;
    if (result.statusCode !== 200) throw new Error("Software Intelligence snapshot read failed.");
    const etag = strongEtag(result.blob.etag);
    const reader = result.stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) throw new Error("Software Intelligence snapshot is too large.");
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    let value: unknown = null;
    try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { /* Reader shows unavailable; conditional refresh can repair corrupt JSON. */ }
    return { value, etag };
  },
  async write(snapshot, etag) {
    const body = JSON.stringify(snapshot);
    if (Buffer.byteLength(body) > MAX_BYTES) throw new Error("Software Intelligence snapshot is too large.");
    try {
      await put(snapshotPath(snapshot), body, {
        access: "private", token: snapshotToken(snapshot), addRandomSuffix: false,
        allowOverwrite: etag !== null, ...(etag === null ? {} : { ifMatch: strongEtag(etag) }),
        contentType: "application/json", cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(8_000),
      });
      return "written";
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return "conflict";
      // Create-without-overwrite can report an ordinary conflict error. Reconcile
      // existence (also covers a lost first-create acknowledgment); never PUT again.
      if (etag === null && await snapshotStorage.read(snapshot)) return "conflict";
      // A failed acknowledgment does not prove PUT failed. Never compensate or
      // retry here; the next scheduled run reconciles the actual object.
      throw error;
    }
  },
};
