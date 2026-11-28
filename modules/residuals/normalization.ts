import "server-only";
import { STANDARD_ADAPTER } from "./standard-upload";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  reconcileResidualMutation,
  type ResidualActor,
} from "./foundation";
import { originalBytes, originalPhase, readOriginal } from "./intake-storage";
import {
  normalizeReport,
  ADAPTER_VERSION, EXPLICIT_ADAPTER,
  type NormalizedReport,
} from "./report-adapters";
import { ReportError } from "./report-reader";
import { uuid } from "@/modules/merchants/accounts";
import {
  validMonth,
  type OriginalTarget,
  type FileFormat,
} from "./intake-contracts";
import { calculateDraft } from "./calculation-service";

export async function normalizeOriginal(
  db: Database,
  actor: ResidualActor,
  month: string,
  input: OriginalTarget & { requestId: string },
) {
  if (
    !validMonth(month) ||
    ![input.requestId, input.revisionId, input.sourceId].every(uuid) ||
    !Number.isSafeInteger(input.expectedGeneration) ||
    input.expectedGeneration < 0
  )
    return { ok: false, error: "invalid" } as const;
  try {
    // Reconciliation precedes parsing so a lost response never substitutes newer
    // definitions/generations for the immutable request that actually committed.
    const receipt = await reconcileResidualMutation(db, actor, input.requestId);
    let result: Awaited<ReturnType<typeof runResidualMutation>>;
    if (receipt.ok) {
      const saved = (
        await db.query<{ matches: boolean }>(
          `select operation='normalizeOriginal' and input->>'revisionId'=$4 and input->>'sourceId'=$5 and (input->>'expectedGeneration')::int=$6 and exists(select 1 from residual_revisions r join residual_months m on m.id=r.month_id where r.id::text=$4 and m.reporting_month=$7 and r.organization_id=$1) as matches from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3`,
          [
            actor.organizationId,
            actor.userId,
            input.requestId,
            input.revisionId,
            input.sourceId,
            input.expectedGeneration,
            month,
          ],
        )
      ).rows[0];
      if (!saved?.matches) return { ok: false, error: "conflict" } as const;
      result = receipt;
    } else {
      const source = (
        await db.query<{
          artifact_id: string;
          definition_id: string;
          role: string;
          mapping: { catalogId?: string; adapterVersion?: string };
          normalized: boolean;
        }>(
          `select s.artifact_id,s.definition_id,d.role,d.mapping,exists(select 1 from residual_contributions where source_id=s.id) as normalized from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id join residual_revisions r on r.id=s.revision_id join residual_months m on m.id=r.month_id where s.id=$1 and r.id=$2 and s.organization_id=$3 and m.reporting_month=$4 and s.selected and r.status='draft' and r.generation=$5 and s.disposition<>'excluded' and exists(select 1 from organization_memberships u where u.organization_id=s.organization_id and u.user_id=$6 and u.status='active' and u.role='admin')`,
          [
            input.sourceId,
            input.revisionId,
            actor.organizationId,
            month,
            input.expectedGeneration,
            actor.userId,
          ],
        )
      ).rows[0];
      if (!source?.artifact_id)
        return { ok: false, error: "conflict" } as const;
      const original = await readOriginal(db, actor, source.artifact_id, month);
      if (!original || original.status !== "committed")
        return { ok: false, error: "denied" } as const;
      let report: NormalizedReport | null = null,
        failure: string | null = null;
      if (!source.normalized && source.role === "revenue") {
        const bytes = await originalBytes(original);
        if (!bytes) return { ok: false, error: "unconfirmed" } as const;
        try {
          if (
            source.mapping.adapterVersion &&
            ![ADAPTER_VERSION, STANDARD_ADAPTER, EXPLICIT_ADAPTER].includes(
              source.mapping.adapterVersion,
            )
          )
            throw new ReportError(
              "Unsupported mapping version. Original retained; no revenue added.",
            );
          report = normalizeReport(
            source.mapping.catalogId ?? "",
            original.filename.split(".").pop()!.toLowerCase() as FileFormat,
            bytes,
            month,
          );
        } catch (e) {
          if (!(e instanceof ReportError)) throw e;
          failure = e.message;
        }
      }
      result = await runResidualMutation(db, actor, {
        operation: "normalizeOriginal",
        ...input,
        artifactId: original.id,
        definitionId: source.definition_id,
        checksum: original.checksum,
        report,
        failure,
      });
    }
    if (!result.ok) return result;
    // This is the same 940 preparation/calculator/persistence path used by actions.
    const generation = Number(result.value.generation);
    const calculation = await calculateDraft(db, actor, {
      revisionId: input.revisionId,
      expectedGeneration: generation,
      preparationRequestId: originalPhase(
        input.requestId,
        "normalize:prepare-calculation",
      ),
      requestId: originalPhase(
        input.requestId,
        "normalize:persist-calculation",
      ),
    });
    const value: typeof result.value = {
      ...result.value,
      calculated: calculation.ok,
      calculationError: calculation.ok ? null : calculation.error,
    };
    return { ok: true, value } as const;
  } catch {
    return { ok: false, error: "unconfirmed" } as const;
  }
}
