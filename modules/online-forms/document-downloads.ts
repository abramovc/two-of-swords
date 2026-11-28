import "server-only";

import { Buffer } from "node:buffer";

import { and, eq, inArray, isNull, or } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  documentRequestRows,
  publicSubmissionDocuments,
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import { getApplicationDocumentStateWithFiles } from "@/modules/online-forms/document-request-rows";
import {
  getPrivateDocumentAttachment,
  sanitizeDocumentFilename,
} from "@/modules/online-forms/document-storage";

export type ApplicationDocumentDownloadFile = {
  id: string;
  safeDisplayFilename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  rowLabel: string;
  rowSource: "package_default" | "agent_added" | "supporting_other";
  uploadedAt: Date | string;
};

type ZipEntry = {
  filename: string;
  data: Buffer;
  date: Date;
};

type ApplicationDocumentsZipResult =
  | { ok: true; zip: Buffer }
  | {
      ok: false;
      reason: "missing_blob";
      failedFiles: string[];
      failedFileCount: number;
    };

const CRC32_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }

  return value >>> 0;
});

function getCrc32(buffer: Buffer) {
  let crc = 0xffffffff;

  for (const byte of buffer) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date: Date) {
  const safeDate =
    Number.isNaN(date.getTime()) || date.getFullYear() < 1980
      ? new Date("1980-01-01T00:00:00Z")
      : date;
  const year = safeDate.getFullYear();
  const dosTime =
    (safeDate.getHours() << 11) |
    (safeDate.getMinutes() << 5) |
    Math.floor(safeDate.getSeconds() / 2);
  const dosDate =
    ((year - 1980) << 9) |
    ((safeDate.getMonth() + 1) << 5) |
    safeDate.getDate();

  return { dosDate, dosTime };
}

function getFilenameParts(filename: string) {
  const extensionIndex = filename.lastIndexOf(".");

  if (extensionIndex <= 0) {
    return { base: filename, extension: "" };
  }

  return {
    base: filename.slice(0, extensionIndex),
    extension: filename.slice(extensionIndex),
  };
}

function getUniqueZipFilename({
  file,
  usedFilenames,
}: {
  file: ApplicationDocumentDownloadFile;
  usedFilenames: Set<string>;
}) {
  const folder = sanitizeDocumentFilename(file.rowLabel || "Documents");
  const sanitizedFilename = sanitizeDocumentFilename(file.safeDisplayFilename);
  const { base, extension } = getFilenameParts(sanitizedFilename);
  let candidate = `${folder}/${sanitizedFilename}`;
  let suffix = 2;

  while (usedFilenames.has(candidate.toLowerCase())) {
    candidate = `${folder}/${base} (${suffix})${extension}`;
    suffix += 1;
  }

  usedFilenames.add(candidate.toLowerCase());
  return candidate;
}

async function readStreamToBuffer(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks);
}

function createStoredZip(entries: ZipEntry[]) {
  const localFileRecords: Buffer[] = [];
  const centralDirectoryRecords: Buffer[] = [];
  let offset = 0;

  entries.forEach((entry) => {
    const filename = Buffer.from(entry.filename, "utf8");
    const crc32 = getCrc32(entry.data);
    const { dosDate, dosTime } = getDosDateTime(entry.date);
    const localHeader = Buffer.alloc(30);
    const centralHeader = Buffer.alloc(46);

    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc32, 14);
    localHeader.writeUInt32LE(entry.data.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(filename.length, 26);
    localHeader.writeUInt16LE(0, 28);

    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc32, 16);
    centralHeader.writeUInt32LE(entry.data.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(filename.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localFileRecords.push(localHeader, filename, entry.data);
    centralDirectoryRecords.push(centralHeader, filename);
    offset += localHeader.length + filename.length + entry.data.length;
  });

  const centralDirectory = Buffer.concat(centralDirectoryRecords);
  const endRecord = Buffer.alloc(22);

  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localFileRecords, centralDirectory, endRecord]);
}

async function ensureVisibleApplication({
  appContext,
  applicationId,
}: {
  appContext: AppContext;
  applicationId: string;
}) {
  return getApplicationForOrganization({
    appContext,
    applicationId,
  });
}

async function getVisibleApplicationDocumentDownloadFiles({
  appContext,
  application,
}: {
  appContext: AppContext;
  application: NonNullable<
    Awaited<ReturnType<typeof getApplicationForOrganization>>
  >;
}) {
  const documentState = await getApplicationDocumentStateWithFiles({
    organizationId: appContext.organization.id,
    applicationId: application.id,
    packetPackage: application.packetSetup?.packetPackage ?? "",
    publicSubmissionSession: application.publicSubmission
      ? {
          id: application.publicSubmission.id,
          organizationId: appContext.organization.id,
          formSnapshot: application.publicSubmission.formSnapshot,
        }
      : null,
  });

  const visibleFileReferences = [
    ...documentState.requestedRows,
    ...documentState.supportingRows,
  ].flatMap((row) =>
    row.files.map((file) => ({
      id: file.id,
      rowLabel: row.label,
      rowSource: row.source,
    })),
  );

  // Archived Additional requests retain authorized evidence access, independently
  // of the active request projection used for merchant visibility and counts.
  const archivedScopeId = application.publicSubmission && !applicationOwnsDocumentRequests(application.draftData)
    ? application.publicSubmission.id : application.id;
  const archivedFiles = await getDb().select({
    id: publicSubmissionDocuments.id,
    rowLabel: documentRequestRows.label,
    rowSource: documentRequestRows.source,
  }).from(publicSubmissionDocuments).innerJoin(documentRequestRows, and(
    eq(documentRequestRows.id, publicSubmissionDocuments.documentRequestRowId),
    eq(documentRequestRows.organizationId, publicSubmissionDocuments.organizationId),
  )).where(and(
    eq(publicSubmissionDocuments.organizationId, appContext.organization.id),
    eq(publicSubmissionDocuments.applicationId, application.id),
    eq(publicSubmissionDocuments.status, "uploaded"), isNull(publicSubmissionDocuments.deletedAt),
    eq(documentRequestRows.scopeType, archivedScopeId === application.id ? "application" : "public_submission_session"),
    eq(documentRequestRows.scopeId, archivedScopeId),
    eq(documentRequestRows.source, "agent_added"), eq(documentRequestRows.status, "removed"),
  ));
  visibleFileReferences.push(...archivedFiles);

  if (visibleFileReferences.length === 0) {
    return [];
  }

  const visibleFileIds = visibleFileReferences.map((file) => file.id);
  const db = getDb();
  const files = await db
    .select({
      id: publicSubmissionDocuments.id,
      safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
      mimeType: publicSubmissionDocuments.mimeType,
      sizeBytes: publicSubmissionDocuments.sizeBytes,
      storageKey: publicSubmissionDocuments.storageKey,
      uploadedAt: publicSubmissionDocuments.uploadedAt,
      rowLabel: documentRequestRows.label,
      rowSource: documentRequestRows.source,
    })
    .from(publicSubmissionDocuments)
    .innerJoin(
      documentRequestRows,
      and(
        eq(publicSubmissionDocuments.documentRequestRowId, documentRequestRows.id),
        eq(publicSubmissionDocuments.organizationId, documentRequestRows.organizationId),
      ),
    )
    .where(
      and(
        eq(publicSubmissionDocuments.organizationId, appContext.organization.id),
        eq(publicSubmissionDocuments.applicationId, application.id),
        inArray(publicSubmissionDocuments.id, visibleFileIds),
        eq(publicSubmissionDocuments.status, "uploaded"),
        isNull(publicSubmissionDocuments.deletedAt),
        or(eq(documentRequestRows.status, "active"), and(
          eq(documentRequestRows.status, "removed"), eq(documentRequestRows.source, "agent_added"),
        )),
      ),
    );

  const filesById = new Map(files.map((file) => [file.id, file]));

  const visibleFiles: ApplicationDocumentDownloadFile[] = [];

  visibleFileReferences.forEach((reference) => {
    const file = filesById.get(reference.id);

    if (!file) {
      return;
    }

    visibleFiles.push({
      ...file,
      rowLabel: reference.rowLabel,
      rowSource: reference.rowSource,
    });
  });

  return visibleFiles;
}

export async function getApplicationDocumentDownloadFiles({
  appContext,
  applicationId,
}: {
  appContext: AppContext;
  applicationId: string;
}) {
  const application = await ensureVisibleApplication({
    appContext,
    applicationId,
  });

  if (!application) {
    return null;
  }

  return getVisibleApplicationDocumentDownloadFiles({
    appContext,
    application,
  });
}

export async function getApplicationDocumentDownloadFile({
  appContext,
  applicationId,
  fileId,
}: {
  appContext: AppContext;
  applicationId: string;
  fileId: string;
}) {
  const application = await ensureVisibleApplication({
    appContext,
    applicationId,
  });

  if (!application) {
    return null;
  }

  const files = await getVisibleApplicationDocumentDownloadFiles({
    appContext,
    application,
  });

  return files.find((file) => file.id === fileId) ?? null;
}

export async function getPrivateDocumentStream(
  file: ApplicationDocumentDownloadFile,
) {
  const blob = await getPrivateDocumentAttachment(file.storageKey);

  if (!blob || blob.statusCode !== 200 || !blob.stream) {
    return null;
  }

  return blob.stream;
}

export async function createApplicationDocumentsZip(
  files: ApplicationDocumentDownloadFile[],
): Promise<ApplicationDocumentsZipResult | null> {
  const usedFilenames = new Set<string>();
  const entries: ZipEntry[] = [];
  const failedFiles: string[] = [];

  for (const file of files) {
    const blob = await getPrivateDocumentAttachment(file.storageKey);

    if (!blob || blob.statusCode !== 200 || !blob.stream) {
      failedFiles.push(file.safeDisplayFilename);
      continue;
    }

    entries.push({
      filename: getUniqueZipFilename({ file, usedFilenames }),
      data: await readStreamToBuffer(blob.stream),
      date: file.uploadedAt instanceof Date ? file.uploadedAt : new Date(file.uploadedAt),
    });
  }

  if (failedFiles.length > 0) {
    return {
      ok: false,
      reason: "missing_blob",
      failedFiles,
      failedFileCount: failedFiles.length,
    };
  }

  return entries.length > 0 ? { ok: true, zip: createStoredZip(entries) } : null;
}
