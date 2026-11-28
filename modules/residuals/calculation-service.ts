import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  reconcileResidualMutation,
  type ResidualActor,
} from "./foundation";
import { calculateResiduals, type CalculationInput } from "./calculator";
export async function calculateDraft(
  db: Database,
  actor: ResidualActor,
  input: {
    requestId: string;
    preparationRequestId: string;
    revisionId: string;
    expectedGeneration: number;
  },
) {
  const receipt = await reconcileResidualMutation(db, actor, input.requestId);
  if (receipt.ok) {
    const saved = (
      await db.query<{
        operation: string;
        revision: string;
        preparation: string;
      }>(
        `select operation,input->>'revisionId' as revision,input->>'preparationId' as preparation from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3`,
        [actor.organizationId, actor.userId, input.requestId],
      )
    ).rows[0];
    return saved?.operation === "persistCalculation" &&
      saved.revision === input.revisionId &&
      saved.preparation === input.preparationRequestId
      ? receipt
      : ({ ok: false, error: "conflict" } as const);
  }
  const prepared = await runResidualMutation(db, actor, {
    operation: "prepareCalculation",
    requestId: input.preparationRequestId,
    revisionId: input.revisionId,
    expectedGeneration: input.expectedGeneration,
  });
  if (!prepared.ok) return prepared;
  let calculation: ReturnType<typeof calculateResiduals>;
  try {
    calculation = calculateResiduals(
      prepared.value.calculationInputs as unknown as CalculationInput,
    );
  } catch {
    return { ok: false, error: "invalid" } as const;
  }
  return runResidualMutation(db, actor, {
    operation: "persistCalculation",
    requestId: input.requestId,
    preparationId: input.preparationRequestId,
    revisionId: input.revisionId,
    expectedGeneration: input.expectedGeneration,
    calculationVersion: "residual-955-v1",
    ...calculation,
  });
}
