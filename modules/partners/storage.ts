import "server-only";
import { createHash } from "node:crypto";
import { get, put, del } from "@vercel/blob";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualActor,
} from "@/modules/residuals/foundation";
import { validEvidence, type AgreementEvidence } from "./contracts";
import { partnerAccessSql } from "./queries";
import { uuid } from "@/modules/merchants/accounts";
import { sanitizeDocumentFilename } from "@/modules/online-forms/document-storage";
// Fits Vercel's request-body limit including multipart overhead. No provider configuration change.
export const AGREEMENT_MAX_BYTES = 4_000_000;
const sha = (body: Buffer | string) =>
  createHash("sha256").update(body).digest("hex");
const phase = (request: string, name: string) => {
  const h = sha(`${request}:${name}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
type Artifact = {
  id: string;
  payee_id: string;
  status: string;
  storage_key: string;
  checksum: string;
  size_bytes: string;
  filename: string;
  request_id: string;
  manifest: AgreementEvidence;
};
const uncertain = { ok: false, error: "unconfirmed" } as const;
const invalid = { ok: false, error: "invalid" } as const;
async function owned(
  db: Database,
  actor: ResidualActor,
  id: string,
  recovery = false,
) {
  return (
    await db.query<Artifact>(
      `select a.* from residual_artifacts a where a.organization_id=$1 and ($4::boolean or a.actor_user_id=$2) and a.id=$3 and a.kind='agreement' and exists(select 1 from organization_memberships m where m.organization_id=a.organization_id and m.user_id=$2 and m.status='active' and m.role='admin')`,
      [actor.organizationId, actor.userId, id, recovery],
    )
  ).rows[0];
}
export async function agreementBytes(row: Artifact): Promise<Buffer | null> {
  const object = await get(row.storage_key, {
    access: "private",
    useCache: false,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
  if (!object || object.statusCode !== 200 || !object.stream) return null;
  const reader = object.stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > AGREEMENT_MAX_BYTES || size > Number(row.size_bytes)) {
        await reader.cancel();
        throw new Error("Agreement size mismatch");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = Buffer.concat(chunks);
  if (
    String(body.length) !== String(row.size_bytes) ||
    sha(body) !== row.checksum
  )
    throw new Error("Agreement checksum mismatch");
  return body;
}
export async function uploadAgreement(
  db: Database,
  actor: ResidualActor,
  input: {
    requestId: string;
    payeeId: string;
    evidence: AgreementEvidence;
    filename: string;
    bytes: Buffer;
  },
) {
  if (
    !uuid(input.requestId) ||
    !uuid(input.payeeId) ||
    !validEvidence(input.evidence) ||
    input.bytes.length > AGREEMENT_MAX_BYTES ||
    input.bytes.length < 5 ||
    input.bytes.subarray(0, 5).toString() !== "%PDF-" ||
    !input.filename.toLowerCase().endsWith(".pdf")
  )
    return invalid;
  const prepared = await runResidualMutation(db, actor, {
    operation: "prepareAgreement",
    requestId: input.requestId,
    payeeId: input.payeeId,
    evidence: input.evidence,
    checksum: sha(input.bytes),
    sizeBytes: String(input.bytes.length),
    filename: sanitizeDocumentFilename(input.filename).slice(0, 120),
  });
  if (!prepared.ok) return prepared;
  const id = String(prepared.value.artifactId);
  const row = await owned(db, actor, id);
  if (!row) return { ok: false, error: "denied" } as const;
  if (row.status === "committed")
    return { ok: true, value: { artifactId: id } } as const;
  if (row.status !== "pending")
    return { ok: false, error: "conflict" } as const;
  try {
    if (!(await agreementBytes(row))) {
      try {
        await put(row.storage_key, input.bytes, {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: "application/pdf",
          token: process.env.BLOB_READ_WRITE_TOKEN,
        });
      } catch {
        /* Read back after lost acknowledgement or duplicate PUT; never infer failure. */
      }
      if (!(await agreementBytes(row))) return uncertain;
    }
    const current = await owned(db, actor, id);
    if (!current) return { ok: false, error: "denied" } as const;
    if (current.status === "abandoned") {
      const cleanup = await cleanupAgreement(db, actor, id);
      return cleanup.ok ? ({ ok: false, error: "conflict" } as const) : cleanup;
    }
    if (current.status === "committed")
      return { ok: true, value: { artifactId: id } } as const;
    return await runResidualMutation(db, actor, {
      operation: "commitAgreement",
      requestId: phase(input.requestId, "commit"),
      artifactId: id,
    });
  } catch {
    return uncertain;
  }
}
export async function cleanupAgreement(
  db: Database,
  actor: ResidualActor,
  id: string,
) {
  if (!uuid(id)) return invalid;
  let row = await owned(db, actor, id, true);
  if (!row) return { ok: false, error: "denied" } as const;
  if (row.status === "committed")
    return { ok: false, error: "conflict" } as const;
  if (row.status === "pending") {
    const abandoned = await runResidualMutation(db, actor, {
      operation: "abandonAgreement",
      requestId: phase(row.request_id, `abandon:${actor.userId}`),
      artifactId: id,
    });
    if (!abandoned.ok) return abandoned; // In particular no deletion after uncertain COMMIT.
  }
  row = await owned(db, actor, id, true);
  if (!row || row.status !== "abandoned") return uncertain;
  try {
    await del(row.storage_key, { token: process.env.BLOB_READ_WRITE_TOKEN });
    // A late PUT can still arrive. Abandonment is terminal; another cleanup is safe.
    if (
      await get(row.storage_key, {
        access: "private",
        useCache: false,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      })
    )
      return uncertain;
    return runResidualMutation(db, actor, {
      operation: "confirmAgreementCleanup",
      requestId: phase(row.request_id, `cleanup:${actor.userId}`),
      artifactId: id,
    });
  } catch {
    return uncertain;
  }
}
export async function readableAgreement(
  db: Database,
  actor: ResidualActor,
  payee: string,
  id: string,
) {
  if (!uuid(payee) || !uuid(id)) return null;
  return (
    (
      await db.query<Artifact>(
        `select a.* from residual_artifacts a join earnings_payees p on p.id=a.payee_id and p.organization_id=a.organization_id where p.organization_id=$1 and ${partnerAccessSql} and p.id=$3 and a.id=$4 and a.kind='agreement' and a.status='committed'`,
        [actor.organizationId, actor.userId, payee, id],
      )
    ).rows[0] ?? null
  );
}
