import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, reconcileResidualMutation, type ResidualActor } from "./foundation";
import { validMonth, ORIGINAL_MAX_BYTES, type FileFormat } from "./intake-contracts";
import {
  validReplacementTarget,
  type ReplacementTarget,
} from "./replacement-contracts";
import {
  originalPhase,
  originalHash,
  resendOriginal,
  uploadOriginal,
  readOriginal,
  originalBytes,
} from "./intake-storage";
import { normalizeReport } from "./report-adapters";
import { ReportError } from "./report-reader";
import { calculateDraft } from "./calculation-service";
import { uuid } from "@/modules/merchants/accounts";
const invalid = { ok: false, error: "invalid" } as const;
const unconfirmed = { ok: false, error: "unconfirmed" } as const;
async function allowed(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: ReplacementTarget,
) {
  return (
    (
      await db.query(
        `select 1 from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2 and m.reporting_month=$3 and exists(select 1 from organization_memberships u where u.organization_id=r.organization_id and u.user_id=$4 and u.status='active' and u.role='admin')`,
        [input.revisionId, actor.organizationId, month, actor.userId],
      )
    ).rows.length > 0
  );
}
export async function prepareReplacement(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: ReplacementTarget & { candidateId: string },
) {
  if (
    !validMonth(month) ||
    !validReplacementTarget(input) ||
    !uuid(input.candidateId)
  )
    return invalid;
  try {
    if (!(await allowed(db, actor, month, input)))
      return { ok: false, error: "denied" } as const;
    const candidate = (
      await db.query<{
        artifact_id: string;
        role: string;
        mapping: { catalogId?: string };
      }>(
        `select s.artifact_id,d.role,d.mapping from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id where s.id=$1 and s.revision_id=$2 and s.organization_id=$3 and not s.selected and s.replaces_source_id=$4`,
        [
          input.candidateId,
          input.revisionId,
          actor.organizationId,
          input.sourceId,
        ],
      )
    ).rows[0];
    if (!candidate) return { ok: false, error: "conflict" } as const;
    const artifact = await readOriginal(
      db,
      actor,
      candidate.artifact_id,
      month,
    );
    if (!artifact || artifact.status !== "committed") return unconfirmed;
    let report = null,
      failure = null;
    if (candidate.role === "revenue") {
      const bytes = await originalBytes(artifact);
      if (!bytes) return unconfirmed;
      try {
        report = normalizeReport(
          candidate.mapping.catalogId ?? "",
          artifact.filename.split(".").pop()!.toLowerCase() as FileFormat,
          bytes,
          month,
        );
      } catch (e) {
        if (!(e instanceof ReportError)) throw e;
        failure = e.message;
      }
    }
    const result = await runResidualMutation(db, actor, {
      operation: "prepareReplacement",
      ...input,
      artifactId: artifact.id,
      checksum: artifact.checksum,
      report,
      failure,
    });
    if (!result.ok) return result;
    const { digest: _digest, ...value } = result.value;
    if (value.comparison) {
      const { rows, ...summary } =
        value.comparison as unknown as import("./replacement-contracts").ReplacementComparison;
      value.comparison = {
        ...summary,
        rowCount: rows.reduce(
          (n, r) => n + r.before.length + r.after.length,
          0,
        ),
      };
    }
    void _digest;
    return { ok: true, value } as const;
  } catch {
    return unconfirmed;
  }
}
export async function stageReplacement(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: ReplacementTarget,
  file: { filename: string; bytes: Buffer } | { artifactId: string },
) {
  if (
    !validMonth(month) ||
    !validReplacementTarget(input) ||
    ("artifactId" in file && !uuid(file.artifactId))
  )
    return invalid;
  try {
    if (!(await allowed(db, actor, month, input)))
      return { ok: false, error: "denied" } as const;
    const priorStart = await reconcileResidualMutation(db, actor, originalPhase(input.requestId,"candidate"), {
      operation:"startReplacement",...input,requestId:originalPhase(input.requestId,"candidate"),retainedArtifactId:null,
    });
    if ("bytes" in file && !priorStart.ok) {
      if (!file.bytes.length || file.bytes.length > ORIGINAL_MAX_BYTES ||
        !["csv", "xlsx", "xls"].includes(file.filename.split(".").pop()!.toLowerCase())) return invalid;
      const prior = (await db.query<{id:string}>(
        `select a.id from residual_artifacts a join residual_months m on m.id=a.month_id where a.organization_id=$1 and m.reporting_month=$2 and a.kind='original' and a.status<>'abandoned' and a.checksum=$3`,
        [actor.organizationId,month,originalHash(file.bytes)],
      )).rows[0];
      if (prior) {
        const original = await readOriginal(db,actor,prior.id,month);
        if (!original) return {ok:false,error:"denied"} as const;
        const ownedTarget = original.actor_user_id === actor.userId && original.manifest.revisionId === input.revisionId &&
          (await db.query(`select 1 from residual_revision_sources where id=$1 and revision_id=$2 and organization_id=$3 and replaces_source_id=$4 and not selected`,
            [original.manifest.sourceId,input.revisionId,actor.organizationId,input.sourceId])).rows.length;
        // Recover a lost activation/comparison response using the immutable
        // activation generation, never a newer mutable generation.
        const canResume = ownedTarget && (original.status === "pending" ||
          (await reconcileResidualMutation(db,actor,originalPhase(original.request_id,`commit:${input.expectedGeneration}`))).ok);
        if (canResume) {
          const resumed = await resendOriginal(db,actor,month,original.id,input.expectedGeneration,file.bytes);
          if (!resumed.ok) return resumed;
          return prepareReplacement(db,actor,month,{
            ...input,candidateId:original.manifest.sourceId,expectedGeneration:Number(resumed.value.generation),
            requestId:originalPhase(input.requestId,"resumed-comparison"),
          });
        }
        if (original.status === "committed") {
          const selected = (await db.query(
            `select 1 from residual_revision_sources where id=$1 and revision_id=$2 and organization_id=$3 and selected and artifact_id=$4`,
            [input.sourceId,input.revisionId,actor.organizationId,original.id],
          )).rows.length;
          if (selected) return {ok:true,value:{duplicate:true,artifactId:original.id,filename:original.filename,status:original.status,reason:"This is the current file. Choose a file with changed content."}} as const;
          return stageReplacement(db,actor,month,input,{artifactId:original.id});
        }
        return {ok:true,value:{duplicate:true,artifactId:original.id,filename:original.filename,status:original.status,reason:"This file has a pending upload on another target. Finish or abandon that upload before retrying."}} as const;
      }
    }
    const started = await runResidualMutation(db, actor, {
      operation: "startReplacement",
      ...input,
      requestId: originalPhase(input.requestId, "candidate"),
      retainedArtifactId: "artifactId" in file ? file.artifactId : null,
    });
    if (!started.ok) return started;
    const candidateId = String(started.value.candidateId);
    let generation = Number(started.value.generation);
    if ("bytes" in file) {
      const uploaded = await uploadOriginal(db, actor, month, {
        revisionId: input.revisionId,
        sourceId: candidateId,
        expectedGeneration: generation,
        requestId: originalPhase(input.requestId, "original"),
        ...file,
      });
      if (!uploaded.ok) return uploaded;
      if (uploaded.value.duplicate) return stageReplacement(db,actor,month,{
        ...input, expectedGeneration:generation,
        requestId:originalPhase(input.requestId,"reconcile-duplicate"),
      },file);
      generation = Number(uploaded.value.generation);
    }
    return prepareReplacement(db, actor, month, {
      ...input,
      requestId: originalPhase(input.requestId, `comparison:${generation}`),
      candidateId,
      expectedGeneration: generation,
    });
  } catch {
    return unconfirmed;
  }
}
export async function confirmReplacement(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: ReplacementTarget & { preparationId: string },
) {
  if (
    !validMonth(month) ||
    !validReplacementTarget(input) ||
    !uuid(input.preparationId)
  )
    return invalid;
  try {
    if (!(await allowed(db, actor, month, input)))
      return { ok: false, error: "denied" } as const;
    const selected = await runResidualMutation(db, actor, {
      operation: "confirmReplacement",
      ...input,
    });
    if (!selected.ok) return selected;
    const calculated = await calculateDraft(db, actor, {
      revisionId: input.revisionId,
      expectedGeneration: Number(selected.value.generation),
      preparationRequestId: originalPhase(
        input.requestId,
        "replacement:prepare-calculation",
      ),
      requestId: originalPhase(
        input.requestId,
        "replacement:persist-calculation",
      ),
    });
    return {
      ok: true,
      value: {
        ...selected.value,
        calculated: calculated.ok,
        calculationError: calculated.ok ? null : calculated.error,
      },
    } as const;
  } catch {
    return unconfirmed;
  }
}

export async function replacementDetails(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: ReplacementTarget & { preparationId: string; offset: number },
) {
  if (
    !validMonth(month) ||
    !validReplacementTarget(input) ||
    !uuid(input.preparationId) ||
    !Number.isSafeInteger(input.offset) ||
    input.offset < 0
  )
    return invalid;
  if (!(await allowed(db, actor, month, input)))
    return { ok: false, error: "denied" } as const;
  const receipt = (
    await db.query<{
      comparison: import("./replacement-contracts").ReplacementComparison;
    }>(
      `select result->'comparison' as comparison from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3 and operation='prepareReplacement' and input->>'revisionId'=$4 and input->>'sourceId'=$5`,
      [
        actor.organizationId,
        actor.userId,
        input.preparationId,
        input.revisionId,
        input.sourceId,
      ],
    )
  ).rows[0];
  if (!receipt?.comparison) return { ok: false, error: "denied" } as const;
  const rows = receipt.comparison.rows.flatMap((r) => [
    ...r.before.map((line) => ({
      identity: r.identity,
      state: r.state,
      side: "Current" as const,
      line,
    })),
    ...r.after.map((line) => ({
      identity: r.identity,
      state: r.state,
      side: "Replacement" as const,
      line,
    })),
  ]);
  return {
    ok: true,
    value: {
      rows: rows.slice(input.offset, input.offset + 20),
      total: rows.length,
    },
  } as const;
}
