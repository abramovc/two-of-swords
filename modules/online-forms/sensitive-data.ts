import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { PublicSubmissionSensitiveEncryptedPayload } from "@/db/schema";

export const SENSITIVE_DATA_ALGORITHM = "aes-256-gcm";
const SENSITIVE_DATA_KEY_BYTES = 32;
const SENSITIVE_DATA_IV_BYTES = 12;
export const SENSITIVE_DATA_KEY_ID = "public_form_sensitive_data_key_v1";
export const SENSITIVE_DATA_ENCRYPTION_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertSensitiveDataEncryptionMetadata({
  encryptedPayload,
  encryptionKeyId,
  encryptionVersion,
}: {
  encryptedPayload: unknown;
  encryptionKeyId: unknown;
  encryptionVersion: unknown;
}): PublicSubmissionSensitiveEncryptedPayload {
  if (
    encryptionKeyId !== SENSITIVE_DATA_KEY_ID ||
    encryptionVersion !== SENSITIVE_DATA_ENCRYPTION_VERSION ||
    !isRecord(encryptedPayload) ||
    encryptedPayload.algorithm !== SENSITIVE_DATA_ALGORITHM ||
    typeof encryptedPayload.iv !== "string" ||
    typeof encryptedPayload.authTag !== "string" ||
    typeof encryptedPayload.ciphertext !== "string"
  ) {
    throw new Error("Sensitive data encryption metadata is invalid.");
  }

  return encryptedPayload as PublicSubmissionSensitiveEncryptedPayload;
}

function decodeSensitiveDataKey() {
  const encodedKey = process.env.FORM_SENSITIVE_DATA_KEY ?? process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY;

  if (!encodedKey) {
    throw new Error("FORM_SENSITIVE_DATA_KEY is required.");
  }

  const trimmedKey = encodedKey.trim();
  const keyBuffer = /^[a-f0-9]{64}$/i.test(trimmedKey)
    ? Buffer.from(trimmedKey, "hex")
    : Buffer.from(trimmedKey, "base64");

  if (keyBuffer.length !== SENSITIVE_DATA_KEY_BYTES) {
    throw new Error(
      "FORM_SENSITIVE_DATA_KEY must decode to a 32-byte key.",
    );
  }

  return keyBuffer;
}

export function encryptSensitiveJsonPayload(payload: unknown) {
  const key = decodeSensitiveDataKey();
  const iv = randomBytes(SENSITIVE_DATA_IV_BYTES);
  const cipher = createCipheriv(SENSITIVE_DATA_ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const encryptedPayload = {
    algorithm: SENSITIVE_DATA_ALGORITHM,
    iv: iv.toString("base64url"),
    authTag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  } satisfies PublicSubmissionSensitiveEncryptedPayload;

  return {
    encryptedPayload,
    encryptionKeyId: SENSITIVE_DATA_KEY_ID,
    encryptionVersion: SENSITIVE_DATA_ENCRYPTION_VERSION,
  };
}

export function decryptSensitiveJsonPayload<T = unknown>(
  encryptedPayload: PublicSubmissionSensitiveEncryptedPayload,
): T {
  if (encryptedPayload.algorithm !== SENSITIVE_DATA_ALGORITHM) {
    throw new Error("Unsupported sensitive data encryption algorithm.");
  }

  const key = decodeSensitiveDataKey();
  const decipher = createDecipheriv(
    SENSITIVE_DATA_ALGORITHM,
    key,
    Buffer.from(encryptedPayload.iv, "base64url"),
  );

  decipher.setAuthTag(Buffer.from(encryptedPayload.authTag, "base64url"));

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encryptedPayload.ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");

  return JSON.parse(plaintext) as T;
}
