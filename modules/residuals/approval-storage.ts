import "server-only";
import { get, put, del } from "@vercel/blob";
import { createHash } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  reconcileResidualMutation,
  type ResidualActor,
  type PackageManifest,
} from "./foundation";
import { approvalIdentity } from "./approval-identity";
import {
  validApproval,
  type ApprovalCommand,
  type ApprovalPreparation,
} from "./approval-contracts";
import {
  buildResidualPackage,
  packageFileProofs,
  type PackageFileRole,
} from "./draft-package";
import { originalPhase } from "./intake-storage";

const uncertain = { ok: false, error: "unconfirmed" } as const;
const denied = { ok: false, error: "denied" } as const;
const conflict = { ok: false, error: "conflict" } as const;
const token = () => process.env.BLOB_READ_WRITE_TOKEN;
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const roles: PackageFileRole[] = [
  "summary",
  "accountRevenue",
  "recipientEarnings",
  "unresolvedExcluded",
];
type Artifact = {
  id: string;
  status: string;
  storage_key: string;
  checksum: string;
  size_bytes: string;
  filename: string;
  manifest: PackageManifest | null;
};
async function attempt(db: Database, actor: ResidualActor, request: string) {
  return (
    await db.query<Artifact>(
      `select id,status,storage_key,checksum,size_bytes::text,filename,manifest from residual_artifacts where organization_id=$1 and actor_user_id=$2 and request_id=$3 and kind='package'`,
      [actor.organizationId, actor.userId, originalPhase(request, "package")],
    )
  ).rows[0];
}
export async function verifiedPackageBytes(
  key: string,
  checksum: string,
  size: string,
) {
  const object = await get(key, {
    access: "private",
    useCache: false,
    token: token(),
  });
  if (!object || object.statusCode !== 200) return null;
  const bytes = new Uint8Array(await new Response(object.stream).arrayBuffer());
  return String(bytes.length) === size && hash(bytes) === checksum
    ? bytes
    : null;
}
/** Every key is deterministic and no-overwrite. Uncertain PUT is reconciled by
 * reading exact bytes; SQL uncertainty is reconciled by the same request receipt. */
export async function approveResidual(
  db: Database,
  actor: ResidualActor,
  input: ApprovalCommand,
) {
  if (!validApproval(input)) return { ok: false, error: "invalid" } as const;
  try {
    if (!(await approvalIdentity(db, actor))) return denied;
    const prepared = await runResidualMutation(db, actor, {
      ...input,
      operation: "prepareApproval",
    });
    if (!prepared.ok) return prepared;
    const p = prepared.value as unknown as ApprovalPreparation;
    const pack = buildResidualPackage(p.review);
    const artifactRequest = originalPhase(input.requestId, "package");
    const prefix = `residuals/${actor.organizationId}/${artifactRequest}/`;
    const keys = Object.fromEntries(
      roles.map((r) => [r, prefix + r]),
    ) as Record<PackageFileRole, string>;
    const manifest: PackageManifest = {
      ...packageFileProofs(pack.files, keys),
      inputDigest: p.inputDigest,
      supersessions: p.supersessions,
      supersededUserIds: p.supersededUserIds,
      approval: p.review.approval,
    };
    const created = await runResidualMutation(db, actor, {
      operation: "prepareArtifact",
      requestId: artifactRequest,
      kind: "package",
      monthId: (
        await db.query<{ month_id: string }>(
          "select month_id from residual_revisions where id=$1 and organization_id=$2",
          [input.revisionId, actor.organizationId],
        )
      ).rows[0]?.month_id,
      revisionId: input.revisionId,
      inputGeneration: input.expectedGeneration,
      storageKey: prefix + "package.zip",
      checksum: pack.checksum,
      filename: pack.filename,
      mimeType: "application/zip",
      sizeBytes: pack.sizeBytes,
    });
    if (!created.ok) return created;
    const artifactId = String(created.value.artifactId);
    const publish = {
      operation: "publish" as const,
      requestId: originalPhase(input.requestId, "publish"),
      revisionId: input.revisionId,
      expectedGeneration: input.expectedGeneration,
      packageArtifactId: artifactId,
      supersededUserIds: p.supersededUserIds,
      approvalRequestId: input.requestId,
    };
    const receipt = await reconcileResidualMutation(
      db,
      actor,
      publish.requestId,
      publish,
    );
    if (receipt.ok || receipt.error === "denied") return receipt;
    let row = await attempt(db, actor, input.requestId);
    if (!row || row.status === "abandoned") return conflict;
    const files = [
      ...pack.files.map((f) => ({
        key: keys[f.role],
        bytes: f.bytes,
        checksum: f.checksum,
        size: f.sizeBytes,
        type: f.role === "summary" ? "text/plain" : "text/csv",
      })),
      {
        key: row.storage_key,
        bytes: pack.bytes,
        checksum: pack.checksum,
        size: pack.sizeBytes,
        type: "application/zip",
      },
    ];
    for (const file of files) {
      if (!(await approvalIdentity(db, actor))) return denied;
      row = await attempt(db, actor, input.requestId);
      if (!row || row.status === "abandoned") return conflict;
      if (!(await verifiedPackageBytes(file.key, file.checksum, file.size))) {
        if (row.status === "committed") return uncertain;
        try {
          await put(file.key, Buffer.from(file.bytes), {
            access: "private",
            addRandomSuffix: false,
            allowOverwrite: false,
            contentType: file.type,
            token: token(),
          });
        } catch {
          /* A lost acknowledgement can hide a successful write. */
        }
        if (!(await verifiedPackageBytes(file.key, file.checksum, file.size)))
          return uncertain;
      }
      row = await attempt(db, actor, input.requestId);
      if (row?.status === "abandoned") {
        await cleanupApprovalAttempt(db, actor, input.requestId);
        return conflict;
      }
    }
    if (!(await approvalIdentity(db, actor))) return denied;
    const finished = await runResidualMutation(db, actor, {
      operation: "finishArtifact",
      requestId: originalPhase(input.requestId, "package-commit"),
      artifactId,
      outcome: "committed",
      manifest,
    });
    if (!finished.ok) return finished;
    // Finalizer independently locks identity, capability, generation and every
    // dependency, and compares the manifest to the persisted review before writes.
    return runResidualMutation(db, actor, publish);
  } catch {
    return uncertain;
  }
}

/** Only pending/abandoned attempts can be cleaned. Committed artifacts remain
 * immutable even when another approval won. Late writers re-enter this cleanup. */
export async function cleanupApprovalAttempt(
  db: Database,
  actor: ResidualActor,
  requestId: string,
) {
  try {
    if (!(await approvalIdentity(db, actor))) return denied;
    const publication = await reconcileResidualMutation(
      db,
      actor,
      originalPhase(requestId, "publish"),
    );
    if (publication.ok) return conflict;
    if (publication.error === "denied") return denied;
    let row = await attempt(db, actor, requestId);
    if (!row) return denied;
    if (row.status === "committed") return conflict;
    if (row.status === "pending") {
      const stopped = await runResidualMutation(db, actor, {
        operation: "finishArtifact",
        requestId: originalPhase(requestId, "package-abandon"),
        artifactId: row.id,
        outcome: "abandoned",
      });
      if (!stopped.ok) return stopped;
    }
    row = await attempt(db, actor, requestId);
    if (!row || row.status !== "abandoned") return uncertain;
    if (
      (
        await db.query(
          "select 1 from residual_revisions where package_artifact_id=$1",
          [row.id],
        )
      ).rows.length
    )
      return conflict;
    const prefix = `residuals/${actor.organizationId}/${originalPhase(requestId, "package")}/`;
    const keys = [...roles.map((r) => prefix + r), prefix + "package.zip"];
    if (!(await approvalIdentity(db, actor))) return denied;
    await del(keys, { token: token() });
    for (const key of keys)
      if (
        await get(key, { access: "private", useCache: false, token: token() })
      )
        return uncertain;
    return runResidualMutation(db, actor, {
      operation: "confirmArtifactCleanup",
      requestId: originalPhase(requestId, "package-cleanup"),
      artifactId: row.id,
    });
  } catch {
    return uncertain;
  }
}

export async function approvedDownload(
  db: Database,
  actor: ResidualActor,
  revisionId: string,
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const authorized = async () =>
    !!(
      await db.query(
        `select 1 from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and u.id=$2 and u.clerk_user_id=$3 and m.status='active' and m.role='admin'`,
        [actor.organizationId, actor.userId, actor.clerkUserId ?? null],
      )
    ).rows.length;
  if (!(await authorized()))
    return new Response(null, { status: 404, headers });
  const row = (
    await db.query<Artifact>(
      `select a.* from residual_revisions r join residual_artifacts a on a.id=r.package_artifact_id and a.organization_id=r.organization_id where r.id=$1 and r.organization_id=$2 and r.status='approved' and a.status='committed' and a.kind='package'`,
      [revisionId, actor.organizationId],
    )
  ).rows[0];
  if (!row?.manifest) return new Response(null, { status: 404, headers });
  const bytes = await verifiedPackageBytes(
    row.storage_key,
    row.checksum,
    row.size_bytes,
  );
  if (!bytes || !(await authorized()))
    return new Response(null, { status: 404, headers });
  return new Response(bytes, {
    headers: {
      ...headers,
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${row.filename}"`,
      "X-Package-SHA256": row.checksum,
    },
  });
}
