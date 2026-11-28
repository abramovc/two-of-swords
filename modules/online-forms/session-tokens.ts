import "server-only";

import { createHash, randomBytes } from "node:crypto";

const PUBLIC_SESSION_TOKEN_BYTES = 32;
const PUBLIC_SESSION_TOKEN_TTL_DAYS = 30;
const COMPLETED_COPY_TOKEN_TTL_DAYS = 30;
export const DOCUMENT_PUBLIC_UPLOAD_LINK_TTL_DAYS = 30;
export const COMPLETED_COPY_COOKIE_NAME = "tn_completed_copy";

export function generatePublicSessionToken() {
  return randomBytes(PUBLIC_SESSION_TOKEN_BYTES).toString("base64url");
}

export function generatePublicCompletionLinkToken() {
  return randomBytes(PUBLIC_SESSION_TOKEN_BYTES).toString("base64url");
}

export function generateDocumentPublicUploadToken() {
  return randomBytes(PUBLIC_SESSION_TOKEN_BYTES).toString("base64url");
}

export function generateCompletedCopyToken() {
  return randomBytes(PUBLIC_SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashPublicSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPublicCompletionLinkToken(token: string) {
  return hashPublicSessionToken(token);
}

export function hashDocumentPublicUploadToken(token: string) {
  return hashPublicSessionToken(token);
}

export function hashCompletedCopyToken(token: string) {
  return hashPublicSessionToken(token);
}

export function isCompletedCopyToken(value: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return false;

  const decoded = Buffer.from(value, "base64url");
  return (
    decoded.byteLength === PUBLIC_SESSION_TOKEN_BYTES &&
    decoded.toString("base64url") === value
  );
}

export function getPublicSessionCookieName(slug: string) {
  if (slug.startsWith("packet/")) {
    const token = slug.slice("packet/".length);
    const tokenKey = hashPublicSessionToken(token).slice(0, 32);

    return `tn_public_packet_session_${tokenKey}`;
  }

  const normalizedSlug =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "_")
      .slice(0, 80) || "form";

  return `tn_public_session_${normalizedSlug}`;
}

export function getPublicSessionTokenExpiry(now = new Date()) {
  const expiresAt = new Date(now);
  expiresAt.setDate(expiresAt.getDate() + PUBLIC_SESSION_TOKEN_TTL_DAYS);

  return expiresAt;
}

export function getDocumentPublicUploadLinkExpiry(now = new Date()) {
  const expiresAt = new Date(now);
  expiresAt.setDate(expiresAt.getDate() + DOCUMENT_PUBLIC_UPLOAD_LINK_TTL_DAYS);

  return expiresAt;
}

export function getCompletedCopyTokenExpiry(now = new Date()) {
  return new Date(
    now.getTime() + COMPLETED_COPY_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
}
