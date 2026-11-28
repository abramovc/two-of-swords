import "server-only";

import { createHash } from "node:crypto";

import { del, get, put } from "@vercel/blob";
import sharp from "sharp";
import {
  abandonDocumentUploadAttempt,
  getCommittedUploadDocument,
  prepareDocumentUploadAttempt,
  type DocumentUploadContext,
  type DocumentUploadOwner,
} from "./document-upload-attempts";

export const PUBLIC_FORM_DOCUMENT_STORAGE_PROVIDER = "vercel_blob";

const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
// Covers high-resolution document photos while bounding decoded memory/work.
const MAX_DOCUMENT_IMAGE_PIXELS = 64_000_000;
const DOCUMENT_IMAGE_DECODE_SECONDS = 10;
const ACCEPTED_UPLOAD_MIME_TYPES = new Set([
  "application/pdf",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/png",
]);
const MIME_TYPE_CATEGORIES = {
  "application/pdf": "pdf",
  "image/heic": "image",
  "image/heif": "image",
  "image/jpeg": "image",
  "image/png": "image",
} as const;
const MIME_TYPES_BY_EXTENSION: Record<string, keyof typeof MIME_TYPE_CATEGORIES> = {
  heic: "image/heic",
  heif: "image/heif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
};

const HEIC_MAJOR_BRANDS = new Set(["heic", "heix", "hevc", "hevx"]);
const HEIF_MAJOR_BRANDS = new Set(["mif1", "msf1"]);
const HEIF_COMPATIBLE_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
]);

export type PublicSubmissionDocumentSummary = {
  id: string;
  requirementKey: string;
  documentType: string;
  safeDisplayFilename: string;
  status: string;
  uploadedAt: string;
  sizeBytes: number;
  sizeLabel: string;
  mimeCategory: "pdf" | "image" | "file";
};

export type ValidatedPublicSubmissionDocumentFile = {
  safeDisplayFilename: string;
  mimeType: keyof typeof MIME_TYPE_CATEGORIES;
  sizeBytes: number;
  checksumSha256: string;
  body: Buffer;
};

export type ValidatedPublicSubmissionDocumentFields = {
  requirementKey: string;
  documentType: string;
};

export type DirectUploadedPrivateDocument = {
  safeDisplayFilename: string;
  mimeType: keyof typeof MIME_TYPE_CATEGORIES;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: string;
  storageVersion: string | null;
};

export function getBlobReadWriteToken() {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();

  if (!token) {
    throw new Error("BLOB_READ_WRITE_TOKEN is required.");
  }

  return token;
}

export function getPublicFormDocumentMaxUploadBytes() {
  const configuredLimit = process.env.PUBLIC_FORM_DOCUMENT_MAX_UPLOAD_BYTES;

  if (!configuredLimit) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }

  const parsedLimit = Number(configuredLimit);

  if (!Number.isInteger(parsedLimit) || parsedLimit <= 0) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }

  return parsedLimit;
}

export function normalizePublicSubmissionDocumentFields({
  requirementKey,
  documentType,
}: {
  requirementKey: unknown;
  documentType: unknown;
}): { ok: true; fields: ValidatedPublicSubmissionDocumentFields } | {
  ok: false;
  error: string;
} {
  if (typeof requirementKey !== "string" || typeof documentType !== "string") {
    return {
      ok: false,
      error: "Document requirement and type are required.",
    };
  }

  const normalizedRequirementKey = requirementKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const normalizedDocumentType = documentType.replace(/\s+/g, " ").trim();

  if (!normalizedRequirementKey) {
    return {
      ok: false,
      error: "Document requirement is required.",
    };
  }

  if (!normalizedDocumentType || normalizedDocumentType.length > 120) {
    return {
      ok: false,
      error: "Document type is required.",
    };
  }

  return {
    ok: true,
    fields: {
      requirementKey: normalizedRequirementKey,
      documentType: normalizedDocumentType,
    },
  };
}

function getFilenameExtension(filename: string) {
  const extension = filename.split(".").pop()?.toLowerCase();

  return extension && extension !== filename.toLowerCase() ? extension : "";
}

export function getExpectedDocumentMimeTypeForFilename(filename: string) {
  const safeDisplayFilename = sanitizeDocumentFilename(filename || "document");
  const extension = getFilenameExtension(safeDisplayFilename);

  return MIME_TYPES_BY_EXTENSION[extension] ?? null;
}

export function isAcceptedDocumentMimeType(mimeType: string) {
  return ACCEPTED_UPLOAD_MIME_TYPES.has(
    mimeType.toLowerCase() as keyof typeof MIME_TYPE_CATEGORIES,
  );
}

export function sanitizeDocumentFilename(filename: string) {
  const normalizedFilename = filename
    .split(/[\\/]/)
    .pop()
    ?.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const safeFilename = normalizedFilename || "document";

  return safeFilename.slice(0, 120);
}

function getIsoBmffBrands(fileBuffer: Buffer) {
  if (
    fileBuffer.length < 12 ||
    fileBuffer.subarray(4, 8).toString("ascii") !== "ftyp"
  ) {
    return null;
  }

  const boxSize = fileBuffer.readUInt32BE(0);
  const brandBytesEnd =
    boxSize >= 16 && boxSize <= fileBuffer.length ? boxSize : fileBuffer.length;
  const majorBrand = fileBuffer.subarray(8, 12).toString("ascii");
  const compatibleBrands: string[] = [];

  for (let index = 16; index + 4 <= brandBytesEnd; index += 4) {
    compatibleBrands.push(fileBuffer.subarray(index, index + 4).toString("ascii"));
  }

  return { compatibleBrands, majorBrand };
}

function detectMimeType(fileBuffer: Buffer) {
  if (
    fileBuffer.length >= 5 &&
    fileBuffer.subarray(0, 5).toString("ascii") === "%PDF-"
  ) {
    return "application/pdf";
  }

  if (
    fileBuffer.length >= 8 &&
    fileBuffer[0] === 0x89 &&
    fileBuffer[1] === 0x50 &&
    fileBuffer[2] === 0x4e &&
    fileBuffer[3] === 0x47 &&
    fileBuffer[4] === 0x0d &&
    fileBuffer[5] === 0x0a &&
    fileBuffer[6] === 0x1a &&
    fileBuffer[7] === 0x0a
  ) {
    return "image/png";
  }

  if (
    fileBuffer.length >= 3 &&
    fileBuffer[0] === 0xff &&
    fileBuffer[1] === 0xd8 &&
    fileBuffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  const isoBmffBrands = getIsoBmffBrands(fileBuffer);

  if (
    isoBmffBrands &&
    (HEIF_COMPATIBLE_BRANDS.has(isoBmffBrands.majorBrand) ||
      isoBmffBrands.compatibleBrands.some((brand) =>
        HEIF_COMPATIBLE_BRANDS.has(brand),
      ))
  ) {
    if (HEIC_MAJOR_BRANDS.has(isoBmffBrands.majorBrand)) {
      return "image/heic";
    }

    if (HEIF_MAJOR_BRANDS.has(isoBmffBrands.majorBrand)) {
      return "image/heif";
    }

    return "image/heif";
  }

  return null;
}

async function validateDocumentImage(body: Buffer, mimeType: string) {
  if (mimeType !== "image/png" && mimeType !== "image/jpeg") return true;

  if (mimeType === "image/png") {
    // libvips decodes only APNG's default image, even with pages/animated set.
    // Reject animation chunks so an uninspected frame cannot pass validation.
    for (let offset = 8; offset + 12 <= body.length;) {
      const length = body.readUInt32BE(offset);
      const type = body.toString("ascii", offset + 4, offset + 8);
      if (type === "acTL" || type === "fcTL" || type === "fdAT") return false;
      if (length > body.length - offset - 12) return false;
      offset += length + 12;
    }
  }

  try {
    // Materialize every pixel, without resizing or re-encoding the stored input.
    // A metadata read alone does not detect truncated/corrupt pixel streams.
    await sharp(body, {
      failOn: "warning",
      limitInputPixels: MAX_DOCUMENT_IMAGE_PIXELS,
      limitInputChannels: 4,
      pages: 1,
      sequentialRead: true,
    })
      .timeout({ seconds: DOCUMENT_IMAGE_DECODE_SECONDS })
      .raw()
      .toBuffer();
    return true;
  } catch {
    // Decoder errors may contain input metadata; expose only a controlled error.
    return false;
  }
}

export async function validatePublicSubmissionDocumentFile(
  file: File,
): Promise<
  | { ok: true; file: ValidatedPublicSubmissionDocumentFile }
  | { ok: false; error: string }
> {
  const maxUploadBytes = getPublicFormDocumentMaxUploadBytes();

  if (file.size <= 0) {
    return {
      ok: false,
      error: "Choose a non-empty document file.",
    };
  }

  if (file.size > maxUploadBytes) {
    return {
      ok: false,
      error: `Document must be ${formatDocumentSizeLabel(maxUploadBytes)} or smaller.`,
    };
  }

  const safeDisplayFilename = sanitizeDocumentFilename(file.name || "document");
  const extension = getFilenameExtension(safeDisplayFilename);
  const expectedMimeType = MIME_TYPES_BY_EXTENSION[extension];

  if (!expectedMimeType) {
    return {
      ok: false,
      error: "Upload a PDF, PNG, JPG, JPEG, HEIC, or HEIF document.",
    };
  }

  const body = Buffer.from(await file.arrayBuffer());
  const detectedMimeType = detectMimeType(body);

  if (!detectedMimeType || !ACCEPTED_UPLOAD_MIME_TYPES.has(detectedMimeType)) {
    return {
      ok: false,
      error: "Upload a valid PDF, PNG, JPG, JPEG, HEIC, or HEIF document.",
    };
  }

  if (detectedMimeType !== expectedMimeType) {
    return {
      ok: false,
      error: "The file extension does not match the document contents.",
    };
  }

  if (
    file.type &&
    ACCEPTED_UPLOAD_MIME_TYPES.has(file.type) &&
    file.type !== detectedMimeType
  ) {
    return {
      ok: false,
      error: "The file type does not match the document contents.",
    };
  }

  if (!(await validateDocumentImage(body, detectedMimeType))) {
    return { ok: false, error: "Upload a valid PNG or JPEG image within supported image limits." };
  }

  return {
    ok: true,
    file: {
      safeDisplayFilename,
      mimeType: detectedMimeType,
      sizeBytes: file.size,
      checksumSha256: createHash("sha256").update(body).digest("hex"),
      body,
    },
  };
}

async function readDocumentStreamToBuffer(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    chunks.push(value);
    totalLength += value.length;
  }

  const buffer = Buffer.alloc(totalLength);
  let offset = 0;

  chunks.forEach((chunk) => {
    buffer.set(chunk, offset);
    offset += chunk.length;
  });

  return buffer;
}

export async function validateDirectUploadedPrivateDocument({
  storageKey,
  storageVersion,
  originalFilename,
  expectedStoragePrefix,
  expectedSizeBytes,
  expectedContentType,
}: {
  storageKey: string;
  storageVersion?: string | null;
  originalFilename: string;
  expectedStoragePrefix: string;
  expectedSizeBytes: number;
  expectedContentType?: string | null;
}): Promise<
  | { ok: true; file: DirectUploadedPrivateDocument }
  | { ok: false; error: string }
> {
  if (!storageKey.startsWith(expectedStoragePrefix)) {
    return { ok: false, error: "Document upload path is not valid." };
  }

  const maxUploadBytes = getPublicFormDocumentMaxUploadBytes();

  if (expectedSizeBytes <= 0) {
    return { ok: false, error: "Choose a non-empty document file." };
  }

  if (expectedSizeBytes > maxUploadBytes) {
    return {
      ok: false,
      error: `Document must be ${formatDocumentSizeLabel(maxUploadBytes)} or smaller.`,
    };
  }

  const safeDisplayFilename = sanitizeDocumentFilename(originalFilename || "document");
  const expectedMimeType =
    getExpectedDocumentMimeTypeForFilename(safeDisplayFilename);

  if (!expectedMimeType) {
    return {
      ok: false,
      error: "Upload a PDF, PNG, JPG, JPEG, HEIC, or HEIF document.",
    };
  }

  const blob = await getPrivateDocumentAttachment(storageKey);

  if (!blob || blob.statusCode !== 200 || !blob.stream) {
    return { ok: false, error: "Document could not be loaded securely." };
  }

  if (blob.blob.size <= 0) {
    return { ok: false, error: "Choose a non-empty document file." };
  }

  if (blob.blob.size > maxUploadBytes) {
    return {
      ok: false,
      error: `Document must be ${formatDocumentSizeLabel(maxUploadBytes)} or smaller.`,
    };
  }

  if (blob.blob.size !== expectedSizeBytes) {
    return { ok: false, error: "Document size does not match the upload." };
  }

  if (storageVersion && blob.blob.etag !== storageVersion) {
    return { ok: false, error: "Document upload version is not valid." };
  }

  const body = await readDocumentStreamToBuffer(blob.stream);
  const detectedMimeType = detectMimeType(body);

  if (!detectedMimeType || !ACCEPTED_UPLOAD_MIME_TYPES.has(detectedMimeType)) {
    return {
      ok: false,
      error: "Upload a valid PDF, PNG, JPG, JPEG, HEIC, or HEIF document.",
    };
  }

  if (detectedMimeType !== expectedMimeType) {
    return {
      ok: false,
      error: "The file extension does not match the document contents.",
    };
  }

  const normalizedExpectedContentType = expectedContentType?.toLowerCase() ?? "";
  const normalizedBlobContentType = blob.blob.contentType.toLowerCase();

  if (
    normalizedExpectedContentType &&
    isAcceptedDocumentMimeType(normalizedExpectedContentType) &&
    normalizedExpectedContentType !== detectedMimeType
  ) {
    return {
      ok: false,
      error: "The file type does not match the document contents.",
    };
  }

  if (
    normalizedBlobContentType &&
    isAcceptedDocumentMimeType(normalizedBlobContentType) &&
    normalizedBlobContentType !== detectedMimeType
  ) {
    return {
      ok: false,
      error: "The uploaded file type does not match the document contents.",
    };
  }

  if (!(await validateDocumentImage(body, detectedMimeType))) {
    return { ok: false, error: "Upload a valid PNG or JPEG image within supported image limits." };
  }

  return {
    ok: true,
    file: {
      safeDisplayFilename,
      mimeType: detectedMimeType,
      sizeBytes: blob.blob.size,
      checksumSha256: createHash("sha256").update(body).digest("hex"),
      storageKey,
      storageVersion: blob.blob.etag,
    },
  };
}

export function formatDocumentSizeLabel(sizeBytes: number) {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getPublicSubmissionDocumentMimeCategory(mimeType: string) {
  return MIME_TYPE_CATEGORIES[
    mimeType as keyof typeof MIME_TYPE_CATEGORIES
  ] ?? "file";
}

export function toPublicSubmissionDocumentSummary(document: {
  id: string;
  requirementKey: string;
  documentType: string;
  safeDisplayFilename: string;
  status: string;
  uploadedAt: Date | string;
  sizeBytes: number;
  mimeType: string;
}): PublicSubmissionDocumentSummary {
  return {
    id: document.id,
    requirementKey: document.requirementKey,
    documentType: document.documentType,
    safeDisplayFilename: document.safeDisplayFilename,
    status: document.status,
    uploadedAt:
      document.uploadedAt instanceof Date
        ? document.uploadedAt.toISOString()
        : document.uploadedAt,
    sizeBytes: document.sizeBytes,
    sizeLabel: formatDocumentSizeLabel(document.sizeBytes),
    mimeCategory: getPublicSubmissionDocumentMimeCategory(document.mimeType),
  };
}

export async function uploadPrivatePublicSubmissionDocument({
  file,
  uploadContext,
}: {
  sessionId: string;
  requirementKey: string;
  file: ValidatedPublicSubmissionDocumentFile;
  uploadContext: DocumentUploadContext & {
    requestId: string;
    supporting?: boolean;
  };
}) {
  return uploadPrivateDocumentAttachment({ file, uploadContext });
}

export async function uploadPrivateApplicationDocument({
  file,
  uploadContext,
}: {
  applicationId: string;
  requirementKey: string;
  file: ValidatedPublicSubmissionDocumentFile;
  uploadContext: DocumentUploadContext & {
    requestId: string;
    supporting?: boolean;
  };
}) {
  return uploadPrivateDocumentAttachment({ file, uploadContext });
}

async function uploadPrivateDocumentAttachment({
  file,
  uploadContext,
}: {
  file: ValidatedPublicSubmissionDocumentFile;
  uploadContext: DocumentUploadContext & {
    requestId: string;
    supporting?: boolean;
  };
}) {
  const token = getBlobReadWriteToken();
  const attempt = await prepareDocumentUploadAttempt({
    ...uploadContext,
    safeDisplayFilename: file.safeDisplayFilename,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    checksumSha256: file.checksumSha256,
  });
  const storageKey = attempt.storageKey;
  const committed = await getCommittedUploadDocument(attempt.id);
  if (committed)
    return {
      storageKey,
      storageVersion: committed.storageVersion,
      attemptId: attempt.id,
      supportingRowId: attempt.supportingRowId,
    };
  // A prior PUT may have succeeded without acknowledgment. Never overwrite it.
  const existing = await getPrivateDocumentAttachment(storageKey);
  if (existing?.statusCode === 200) {
    const bytes = Buffer.from(
      await new Response(existing.stream).arrayBuffer(),
    );
    if (
      createHash("sha256").update(bytes).digest("hex") !== file.checksumSha256
    ) {
      throw new Error("Upload contents do not match.");
    }
    return {
      storageKey,
      storageVersion: existing.blob.etag,
      attemptId: attempt.id,
      supportingRowId: attempt.supportingRowId,
    };
  }
  const blob = await put(storageKey, file.body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: file.mimeType,
    token,
  });

  return {
    storageKey: blob.pathname,
    storageVersion: blob.etag,
    attemptId: attempt.id,
    supportingRowId: attempt.supportingRowId,
  };
}

export async function deletePrivatePublicSubmissionDocument(input: {
  attemptId: string;
  owner: DocumentUploadOwner;
}) {
  const storageKey = await abandonDocumentUploadAttempt(
    input.attemptId,
    input.owner,
  );
  if (!storageKey) return;
  await del(storageKey, {
    token: getBlobReadWriteToken(),
  });
}

export async function getPrivateDocumentAttachment(storageKey: string) {
  return get(storageKey, {
    access: "private",
    token: getBlobReadWriteToken(),
    useCache: false,
  });
}
