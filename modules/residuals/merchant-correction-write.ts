import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import type { MerchantCorrection } from "./merchant-correction-contracts";
import { readMonthResults } from "./results-queries";
import { mutateIntake } from "./intake-write";
import { earningsFor } from "./results-presentation";
import { add, decimal, decimalText, fromCents } from "./decimal";

/** Runs inside the foundation actor/request/dependency transaction. Draft creation
 * and the signed adjustment share one receipt and commit; GET never starts it. */
export async function stageMerchantCorrection(
  db: Database,
  actor: ResidualActor,
  input: MerchantCorrection,
  reject: (code: "denied" | "conflict" | "invalid") => never,
) {
  await db.query("select residual_lock_month($1,$2::date)", [
    actor.organizationId,
    input.month,
  ]);
  const result = await readMonthResults(db, actor, input.month, true);
  const basis = result?.draft ?? result?.published;
  if (
    !basis ||
    basis.revisionId !== input.revisionId ||
    basis.generation !== input.expectedGeneration ||
    basis.dependencyDigest !== input.dependencyDigest ||
    basis.calculationRequestId !== input.calculationRequestId
  )
    return reject("conflict");
  const allowed =
    basis.inputs.scopes.some(
      (s) => s.merchant_id === input.merchantId && s.payee_id === input.payeeId,
    ) ||
    basis.recipients.some(
      (p) =>
        p.payeeId === input.payeeId &&
        p.detail.lines.some((l) => l.merchantId === input.merchantId),
    );
  if (
    !allowed ||
    !(
      await db.query(
        "select 1 from merchants where id=$1 and organization_id=$2",
        [input.merchantId, actor.organizationId],
      )
    ).rows.length
  )
    return reject("denied");
  const before = earningsFor(
    basis,
    basis.evidence.filter((l) => l.merchantId === input.merchantId),
    input.merchantId,
    input.payeeId,
  );
  const draft = await mutateIntake(
    db,
    actor,
    {
      operation: "startIntake",
      requestId: input.requestId,
      month: input.month,
      change: true,
    },
    reject,
  );
  if (!("revisionId" in draft)) return reject("conflict");
  const adjustment = (
    await db.query<{ id: string }>(
      `insert into residual_adjustments(organization_id,revision_id,payee_id,merchant_id,cents,reason,actor_user_id)
    values($1,$2,$3,$4,$5,$6,$7) returning id`,
      [
        actor.organizationId,
        draft.revisionId,
        input.payeeId,
        input.merchantId,
        input.cents,
        input.reason,
        actor.userId,
      ],
    )
  ).rows[0];
  const revision = (
    await db.query<{ generation: number; revision: number }>(
      "select generation,revision from residual_revisions where id=$1",
      [draft.revisionId],
    )
  ).rows[0];
  return {
    revisionId: draft.revisionId,
    ...revision,
    adjustmentId: adjustment.id,
    merchantId: input.merchantId,
    payeeId: input.payeeId,
    before: before.value,
    after:
      before.value === null
        ? null
        : decimalText(add(decimal(before.value), fromCents(input.cents))),
    cents: input.cents,
    origin: "merchant",
  };
}
