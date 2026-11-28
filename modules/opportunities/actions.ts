"use server";

import { scheduleBusinessEnrichment } from "./enrichment-schedule";
import { checkBusinessEnrichment, readBusinessEnrichment } from "./enrichment";
import { revalidatePath } from "next/cache";
import { readOpportunityQueue } from "./queue-query";
import { writeOpportunityOperation } from "./operational-write";
import { getCurrentAppContext } from "@/lib/app-context";
import { createOrRecoverOpportunity } from "./create";
import { writeOpportunityField } from "./working-write";
import { materializeOpportunity, checkOpportunityApplication } from "./materialization";
import type { MaterializationResult } from "./materialization-result";
import { ensureFullStandardCompletionLinkActionCore } from "@/modules/applications/full-standard-completion-link-action-core";
import { writeOpportunityNote } from "./notes";
import type { OpportunityNoteRequest } from "./note-view";
import { AutocompletePausedError, autocompleteBusinesses, autocompleteQuery } from "./autocomplete";
import { annotateCorrelations, getOpportunityForActor } from "./queries";
import { parseOpportunityWorkingState } from "./working-state";
import type { CorrelationSearch } from "./correlation";

export async function searchOpportunityBusinessesAction(input: unknown): Promise<CorrelationSearch> {
  const query = autocompleteQuery(input);
  if (!query) return { ok: false };
  try {
    const context = await getCurrentAppContext();
    const candidates = await autocompleteBusinesses(query, fetch, { organizationId: context.organization.id, userId: context.user.id });
    return { ok: true, matches: await annotateCorrelations({ organizationId: context.organization.id, userId: context.user.id }, candidates) };
  } catch (error) { return error instanceof AutocompletePausedError ? { ok: false, reason: "paused" } : { ok: false }; }
}

export async function createOpportunityNoteAction(opportunityId: string, input: OpportunityNoteRequest) {
  const context = await getCurrentAppContext();
  const result = await writeOpportunityNote({ actor: { organizationId: context.organization.id, userId: context.user.id }, opportunityId, input });
  if (result.ok) {
    revalidatePath("/opportunities");
    revalidatePath(`/opportunities/${opportunityId}`);
    revalidatePath(`/opportunities/${opportunityId}/details`);
    revalidatePath(`/opportunities/${opportunityId}/notes`);
  }
  return result;
}

/** Explicit handoff only: creation has already committed or been reconciled.
 * Issuance keeps its own guarded transaction; a failure must not erase the
 * linked Application. Overview reads durable link state and offers safe recovery.
 */
async function prepareOpportunityApplicationHandoff(result: MaterializationResult) {
  if (result.kind !== "linked" || !result.application.accessible) return result;
  try {
    await ensureFullStandardCompletionLinkActionCore(
      { applicationId: result.application.id },
      { getCurrentAppContext },
    );
  } catch { /* Keep the Application even when issuance cannot be confirmed. */ }
  // Also invalidate after an ambiguous result: issuance may have committed.
  revalidatePath(`/applications/${result.application.id}`);
  return result;
}

export async function materializeOpportunityAction(opportunityId: string, expectedWorkingRevision: number) {
  const context = await getCurrentAppContext();
  const result = await materializeOpportunity({ actor: { organizationId: context.organization.id, userId: context.user.id }, opportunityId, expectedWorkingRevision });
  await prepareOpportunityApplicationHandoff(result);
  revalidatePath("/opportunities");
  revalidatePath(`/opportunities/${opportunityId}`);
  revalidatePath(`/opportunities/${opportunityId}/details`);
  revalidatePath(`/opportunities/${opportunityId}/notes`);
  revalidatePath("/applications");
  return result;
}

export async function checkOpportunityApplicationAction(opportunityId: string) {
  const context = await getCurrentAppContext();
  // The explicit recovery control completes the handoff too. Shared/passive
  // callers of checkOpportunityApplication remain read-only.
  const result = await checkOpportunityApplication({ organizationId: context.organization.id, userId: context.user.id }, opportunityId);
  return prepareOpportunityApplicationHandoff(result);
}

export async function startOpportunityAction(input: { operationId: string; intake: unknown; correlation?: unknown }) {
  const context = await getCurrentAppContext();
  const result = await createOrRecoverOpportunity({
    actor: { organizationId: context.organization.id, userId: context.user.id },
    operationId: input?.operationId,
    correlation: input?.correlation,
    intake: input?.intake
  });
  if (result.opportunityId) scheduleBusinessEnrichment({
    authority: { actor: { organizationId: context.organization.id, userId: context.user.id } }, opportunityId: result.opportunityId
  });
  return result;
}

/** Checking a lost Start response must not replay creation or schedule a provider. */
export async function checkOpportunityStartAction(input: { operationId: string; intake: unknown; correlation?: unknown }): Promise<import("./start-recovery").OpportunityStartRecovery> {
  const { getReadOnlyCurrentAppContext } = await import("@/lib/read-only-app-context");
  const { checkOpportunityStart } = await import("./start-recovery");
  const context = await getReadOnlyCurrentAppContext();
  if (!context || context.membership.status !== "active") return { kind: "unconfirmed" };
  return checkOpportunityStart({ ...input, actor: { organizationId: context.organization.id, userId: context.user.id } });
}

export async function checkOpportunityEnrichmentAction(opportunityId: string) {
  const context = await getCurrentAppContext();
  const actor = { organizationId: context.organization.id, userId: context.user.id };
  await checkBusinessEnrichment({ authority: { actor }, opportunityId });
  return readBusinessEnrichment(actor, opportunityId);
}

export async function changeOpportunityFieldAction(opportunityId: string, input: unknown) {
  const context = await getCurrentAppContext();
  const result = await writeOpportunityField({
    opportunityId, input,
    actor: { organizationId: context.organization.id, userId: context.user.id, name: context.user.name || context.user.email }
  });
  if (result.ok) {
    // Includes reconciled saves: a successful receipt must invalidate the
    // pre-save route payload even when this request did not perform the write.
    revalidatePath("/opportunities");
    revalidatePath(`/opportunities/${opportunityId}`);
    revalidatePath(`/opportunities/${opportunityId}/details`);
  }
  return result;
}

/** Reference return reads current durable presentation without starting,
 * checking, recovering or rescheduling Business work. */
export async function readOpportunityPresentationAction(opportunityId: string): Promise<import("./working-view").OpportunityPresentation | null> {
  const context = await getCurrentAppContext();
  const actor = { organizationId: context.organization.id, userId: context.user.id };
  const before = await getOpportunityForActor(actor, opportunityId);
  if (!before) return null;
  const enrichment = await readBusinessEnrichment(actor, opportunityId);
  const record = await getOpportunityForActor(actor, opportunityId);
  if (!record) return null;
  // Fence the multi-reader payload against producer publications and field writes.
  // A changed snapshot is retried by the observer; never label stale data ready.
  if (before.workingRevision !== record.workingRevision ||
      JSON.stringify(before.research) !== JSON.stringify(record.research)) return null;
  const linked = record.linkedApplicationId ? await checkOpportunityApplication(actor, opportunityId) : null;
  if (linked && linked.kind !== "linked") return null;
  return { research: record.research, state: parseOpportunityWorkingState(record.workingState), revision: record.workingRevision,
    enrichment, application: linked?.kind === "linked" ? linked.application : null };
}

export async function readOpportunityQueueAction(): Promise<import("./queue-view").QueueResult> {
  const context = await getCurrentAppContext();
  try {
    return { ok: true, data: await readOpportunityQueue({ organizationId: context.organization.id, userId: context.user.id }) };
  } catch {
    return { ok: false };
  }
}

export async function changeOpportunityOperationAction(opportunityId: string, input: unknown) {
  const context = await getCurrentAppContext();
  const result = await writeOpportunityOperation({ actor: { organizationId: context.organization.id, userId: context.user.id }, opportunityId, input });
  // Refresh detail server props too; field authority/revision itself is untouched.
  revalidatePath("/opportunities");
  revalidatePath(`/opportunities/${opportunityId}`);
  revalidatePath(`/opportunities/${opportunityId}/details`);
  return result;
}

/** Passive Overview/Level 2 refresh, including operational and Notes metadata. */
export async function readOpportunityWorkspaceAction(opportunityId: string) {
  const context = await getCurrentAppContext();
  const { readOpportunityWorkspace } = await import("./workspace-data");
  return readOpportunityWorkspace({ organizationId: context.organization.id, userId: context.user.id }, opportunityId);
}

/** Each evidence page rechecks current visibility and the immutable publication. */
export async function readOpportunityEvidenceAction(opportunityId: string, input: unknown) {
  const context = await getCurrentAppContext();
  const { validEvidenceRequest } = await import("./reported-evidence");
  if (!validEvidenceRequest(input)) return null;
  const { readReportedEvidence } = await import("./reported-evidence-read");
  try {
    const result = await readReportedEvidence({ organizationId: context.organization.id, userId: context.user.id }, opportunityId, undefined, input);
    return result?.groups[input.group] ?? null;
  } catch { return null; }
}
