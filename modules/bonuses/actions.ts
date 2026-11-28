"use server";
import { revalidatePath } from "next/cache";
import { getBonusContext } from "./context";
import { withPartnerDb } from "@/modules/partners/database";
import {
  runResidualMutation,
  reconcileResidualMutation,
} from "@/modules/residuals/foundation";
import { validBonusCommand, validBonusEligibilityCommand } from "./contracts";
import { readBonusEditor, readLatestPublishedBonus } from "./queries";

export async function readBonusEditorAction(month: string) {
  const { actor } = await getBonusContext();
  return withPartnerDb((db) => readBonusEditor(db, actor, month));
}
export async function saveBonusAction(input: unknown) {
  if (!validBonusCommand(input))
    return { ok: false, error: "invalid" } as const;
  const { actor } = await getBonusContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(db, actor, input),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/", "page");
  return result;
}
export async function reconcileBonusAction(input: unknown) {
  if (!validBonusCommand(input))
    return { ok: false, error: "invalid" } as const;
  const { actor } = await getBonusContext();
  const result = await withPartnerDb((db) =>
    reconcileResidualMutation(db, actor, input.requestId, input),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/", "page");
  return result;
}
/** Authenticated, self-only entrypoint for 946. No personal Dashboard UI in 944. */
export async function readMyLatestPublishedBonusAction() {
  const { actor } = await getBonusContext();
  return withPartnerDb((db) => readLatestPublishedBonus(db, actor));
}

/** Audited Admin operation only; deliberately has no eligibility-management UI. */
export async function setBonusEligibilityAction(input: unknown) {
  if (!validBonusEligibilityCommand(input)) return { ok: false, error: "invalid" } as const;
  const { actor } = await getBonusContext();
  return withPartnerDb((db) => runResidualMutation(db, actor, input))
    .catch(() => ({ ok: false, error: "unconfirmed" }) as const);
}
export async function reconcileBonusEligibilityAction(input: unknown) {
  if (!validBonusEligibilityCommand(input)) return { ok: false, error: "invalid" } as const;
  const { actor } = await getBonusContext();
  return withPartnerDb((db) => reconcileResidualMutation(db, actor, input.requestId, input))
    .catch(() => ({ ok: false, error: "unconfirmed" }) as const);
}
