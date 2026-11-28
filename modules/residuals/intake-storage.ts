import "server-only";
import { createHash } from "node:crypto";
import { get, put, del } from "@vercel/blob";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, type ResidualActor } from "./foundation";
import {
  ORIGINAL_MAX_BYTES,
  type OriginalTarget,
  type FileFormat,
} from "./intake-contracts";
import { uuid } from "@/modules/merchants/accounts";
import { sanitizeDocumentFilename } from "@/modules/online-forms/document-storage";
export const originalHash = (body: Buffer | string) =>
  createHash("sha256").update(body).digest("hex");
export function originalPhase(request: string, phase: string) {
  const h = originalHash(`${request}:${phase}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const uncertain = { ok: false, error: "unconfirmed" } as const;
const denied = { ok: false, error: "denied" } as const;
const conflict = { ok: false, error: "conflict" } as const;
export type Original = {
  id: string;
  month_id: string;
  status: string;
  storage_key: string;
  checksum: string;
  size_bytes: string;
  filename: string;
  mime_type: string;
  request_id: string;
  actor_user_id: string;
  manifest: OriginalTarget;
};
export async function readOriginal(
  db: Database,
  actor: ResidualActor,
  id: string,
  month: string,
) {
  if (!uuid(id)) return null;
  return (
    (
      await db.query<Original>(
        `select a.* from residual_artifacts a join residual_months m on m.id=a.month_id and m.organization_id=a.organization_id where a.id=$1 and a.organization_id=$2 and a.kind='original' and m.reporting_month=$4 and exists(select 1 from organization_memberships u where u.organization_id=a.organization_id and u.user_id=$3 and u.role='admin' and u.status='active')`,
        [id, actor.organizationId, actor.userId, month],
      )
    ).rows[0] ?? null
  );
}
export async function originalBytes(row: Original): Promise<Buffer | null> {
  const object = await get(row.storage_key, {
    access: "private",
    useCache: false,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
  if (!object || object.statusCode !== 200 || !object.stream) return null;
  const reader = object.stream.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > ORIGINAL_MAX_BYTES || size > Number(row.size_bytes)) {
        await reader.cancel();
        throw Error("Original size mismatch");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  if (
    String(bytes.length) !== String(row.size_bytes) ||
    originalHash(bytes) !== row.checksum
  )
    throw Error("Original checksum mismatch");
  return bytes;
}
export async function uploadOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: OriginalTarget & {
    requestId: string;
    filename: string;
    bytes: Buffer;
  },
) {
  const format = input.filename.split(".").pop()?.toLowerCase() as FileFormat;
  if (
    !["csv", "xlsx", "xls"].includes(format) ||
    input.bytes.length === 0 ||
    input.bytes.length > ORIGINAL_MAX_BYTES
  )
    return { ok: false, error: "invalid" } as const;
  // Only a bounded transport envelope is checked here.953 owns workbook/header parsing.
  const prepared = await runResidualMutation(db, actor, {
    operation: "prepareOriginal",
    requestId: input.requestId,
    revisionId: input.revisionId,
    expectedGeneration: input.expectedGeneration,
    sourceId: input.sourceId,
    filename: sanitizeDocumentFilename(input.filename).slice(0, 200),
    checksum: originalHash(input.bytes),
    sizeBytes: String(input.bytes.length),
    format,
  });
  if (!prepared.ok || prepared.value.duplicate) return prepared;
  const id = String(prepared.value.artifactId);
  const row = await readOriginal(db, actor, id, month);
  if (!row || row.actor_user_id !== actor.userId) return denied;
  return storeOriginal(
    db,
    actor,
    month,
    row,
    {
      revisionId: input.revisionId,
      sourceId: input.sourceId,
      expectedGeneration: input.expectedGeneration,
    },
    input.bytes,
  );
}

// Re-selecting a pending file resends only the exact originally prepared bytes.
// The persisted artifact owns its filename, key, scope and request identity.
export async function resendOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  id: string,
  expectedGeneration: number,
  bytes: Buffer,
) {
  const row = await readOriginal(db, actor, id, month);
  if (!row || row.actor_user_id !== actor.userId) return denied;
  if (
    !Number.isSafeInteger(expectedGeneration) ||
    expectedGeneration < 0 ||
    bytes.length === 0 ||
    bytes.length > ORIGINAL_MAX_BYTES ||
    String(bytes.length) !== String(row.size_bytes) ||
    originalHash(bytes) !== row.checksum
  )
    return { ok: false, error: "invalid" } as const;
  return storeOriginal(
    db,
    actor,
    month,
    row,
    {
      revisionId: row.manifest.revisionId,
      sourceId: row.manifest.sourceId,
      expectedGeneration,
    },
    bytes,
  );
}

async function committedOriginal(
  db: Database,
  actor: ResidualActor,
  id: string,
) {
  // Replay the immutable commit result, including its generation. Adopting the
  // current mutable generation would silently accept unrelated concurrent edits.
  const receipt = (
    await db.query<{ result: Record<string, unknown> }>(
      `select result from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and operation='commitOriginal' and input->>'artifactId'=$3`,
      [actor.organizationId, actor.userId, id],
    )
  ).rows[0];
  return receipt ? ({ ok: true, value: receipt.result } as const) : uncertain;
}

async function storeOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  row: Original,
  target: OriginalTarget,
  bytes: Buffer,
) {
  const id = row.id;
  if (row.status === "committed") return committedOriginal(db, actor, id);
  if (row.status !== "pending") return conflict;
  try {
    // Refuse a stale/closed/occupied target before starting an external write;
    // commitOriginal checks it again after the write and uncached readback.
    if (
      !(
        await db.query(
          `select 1 from residual_revision_sources s join residual_revisions r on r.id=s.revision_id where s.id=$1 and r.id=$2 and r.organization_id=$3 and r.status='draft' and r.generation=$4 and (s.selected or (not s.selected and s.replaces_source_id is not null and exists(select 1 from residual_revision_sources prior where prior.id=s.replaces_source_id and prior.revision_id=s.revision_id and prior.selected))) and s.artifact_id is null and s.disposition<>'excluded'`,
          [
            target.sourceId,
            target.revisionId,
            actor.organizationId,
            target.expectedGeneration,
          ],
        )
      ).rows.length
    )
      return conflict;
    if (!(await originalBytes(row))) {
      try {
        await put(row.storage_key, bytes, {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: row.mime_type,
          token: process.env.BLOB_READ_WRITE_TOKEN,
        });
      } catch {
        /* The write may have succeeded. Read the exact key. */
      }
      if (!(await originalBytes(row))) return uncertain;
    }
    const current = await readOriginal(db, actor, id, month);
    if (!current) return denied;
    if (current.status === "abandoned") {
      await cleanupOriginal(db, actor, month, id);
      return conflict;
    }
    return finalizeOriginal(db, actor, month, id, target);
  } catch {
    return uncertain;
  }
}
export async function finalizeOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  id: string,
  target: OriginalTarget,
) {
  try {
    const row = await readOriginal(db, actor, id, month);
    if (!row || row.actor_user_id !== actor.userId) return denied;
    if (
      row.manifest.revisionId !== target.revisionId ||
      row.manifest.sourceId !== target.sourceId
    )
      return conflict;
    if (row.status === "committed") return committedOriginal(db, actor, id);
    if (row.status !== "pending") return conflict;
    if (!(await originalBytes(row))) return uncertain;
    return runResidualMutation(db, actor, {
      operation: "commitOriginal",
      requestId: originalPhase(
        row.request_id,
        `commit:${target.expectedGeneration}`,
      ),
      artifactId: id,
      ...target,
    });
  } catch {
    return uncertain;
  }
}
export async function cleanupOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  id: string,
) {
  let row = await readOriginal(db, actor, id, month);
  if (!row) return denied;
  if (row.status === "committed") return conflict;
  if (row.status === "pending") {
    const abandoned = await runResidualMutation(db, actor, {
      operation: "abandonOriginal",
      requestId: originalPhase(row.request_id, `abandon:${actor.userId}`),
      artifactId: id,
    });
    if (!abandoned.ok) return abandoned;
  }
  row = await readOriginal(db, actor, id, month);
  if (!row || row.status !== "abandoned") return uncertain;
  try {
    await del(row.storage_key, { token: process.env.BLOB_READ_WRITE_TOKEN });
    if (
      await get(row.storage_key, {
        access: "private",
        useCache: false,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      })
    )
      return uncertain;
    return runResidualMutation(db, actor, {
      operation: "confirmOriginalCleanup",
      requestId: originalPhase(row.request_id, `cleanup:${actor.userId}`),
      artifactId: id,
    });
  } catch {
    return uncertain;
  }
}
