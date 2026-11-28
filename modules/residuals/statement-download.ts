import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { BonusActor } from "@/modules/bonuses/contracts";
import { verifiedBonusUserSql } from "@/modules/bonuses/identity";
import { readFrozenPublishedRevision } from "./published-authority";
import { originalBytes, type Original } from "./intake-storage";
import { validMonth, type FileFormat } from "./intake-contracts";
import {
  buildStatement,
  statementEvidence,
  type StatementOriginal,
} from "./statement-package";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
export const statementDenied = () =>
  new Response(null, { status: 404, headers });
/** Caller owns a fresh transaction. Locks cover identity, role, link and pointer. */
async function scope(
  db: Database,
  actor: BonusActor,
  month: string,
  revision: number,
) {
  const member = (
    await db.query(
      `select m.user_id from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and m.user_id=$2 and u.clerk_user_id=$3 and m.role='standard' and ${verifiedBonusUserSql} for share of m,u`,
      [actor.organizationId, actor.userId, actor.clerkUserId],
    )
  ).rows[0];
  if (!member) throw Error("Denied");
  const payees = (
    await db.query<{ id: string }>(
      `select id from earnings_payees where organization_id=$1 and user_id=$2 and user_link_evidence is not null for share`,
      [actor.organizationId, actor.userId],
    )
  ).rows;
  if (payees.length !== 1) throw Error("Denied");
  const pointer = (
    await db.query<{ id: string }>(
      `select r.id from residual_months m join residual_revisions r on r.id=m.published_revision_id and r.organization_id=m.organization_id and r.month_id=m.id where m.organization_id=$1 and m.reporting_month=$2::date and r.revision=$3 and r.status='approved' for share of m,r`,
      [actor.organizationId, month, revision],
    )
  ).rows[0];
  if (!pointer) throw Error("Denied");
  return { payeeId: payees[0].id, revisionId: pointer.id };
}
/** No recipient argument or persisted export. Private transport never grants access. */
export async function statementDownload(
  db: Database,
  actor: BonusActor,
  month: string,
  revision: number,
) {
  if (!validMonth(month) || !Number.isSafeInteger(revision) || revision < 1)
    return statementDenied();
  try {
    await db.query("begin isolation level repeatable read");
    const initial = await scope(db, actor, month, revision);
    const r = await readFrozenPublishedRevision(
      db,
      actor.organizationId,
      initial.revisionId,
    );
    if (!r || r.month !== month || r.revision !== revision)
      throw Error("Denied");
    const evidence = statementEvidence(r, initial.payeeId),
      artifacts: Original[] = [];
    for (const sourceId of new Set(evidence.map((e) => e.sourceId))) {
      const source = r.sources.find((s) => s.id === sourceId);
      if (!source?.artifactId || !source.checksum) throw Error("Denied");
      const original = (
        await db.query<Original>(
          `select a.* from residual_artifacts a join residual_months m on m.id=a.month_id and m.organization_id=a.organization_id where a.organization_id=$1 and a.id=$2 and a.kind='original' and a.status='committed' and a.checksum=$3 and m.reporting_month=$4::date`,
          [actor.organizationId, source.artifactId, source.checksum, month],
        )
      ).rows[0];
      if (!original) throw Error("Denied");
      if (!artifacts.some((a) => a.id === original.id))
        artifacts.push(original);
    }
    if (
      artifacts.length > 100 ||
      artifacts.reduce((n, a) => n + Number(a.size_bytes), 0) > 40_000_000
    )
      throw Error("Denied");
    await db.query("commit");
    const originals: StatementOriginal[] = [];
    for (const a of artifacts) {
      const bytes = await originalBytes(a),
        format = a.filename.split(".").pop()?.toLowerCase() as FileFormat;
      if (!bytes || !["csv", "xlsx", "xls"].includes(format))
        throw Error("Denied");
      originals.push({
        id: a.id,
        checksum: a.checksum,
        filename: a.filename,
        bytes,
        format,
      });
    }
    const bytes = buildStatement(r, initial.payeeId, originals);
    // A fresh snapshot is essential: revocation can commit while Blob is read.
    await db.query("begin isolation level repeatable read");
    const current = await scope(db, actor, month, revision);
    if (
      current.payeeId !== initial.payeeId ||
      current.revisionId !== initial.revisionId
    )
      throw Error("Denied");
    const response = new Response(Buffer.from(bytes), {
      headers: {
        ...headers,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="payline-earnings-${month.slice(0, 7)}-r${revision}.zip"`,
      },
    });
    await db.query("commit");
    return response;
  } catch {
    await db.query("rollback").catch(() => undefined);
    return statementDenied();
  }
}
