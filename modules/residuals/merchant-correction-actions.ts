"use server";
import { revalidatePath } from "next/cache";
import { withPartnerDb } from "@/modules/partners/database";
import { getApprovalContext } from "./approval-context";
import { validMerchantCorrection } from "./merchant-correction-contracts";
import { runResidualMutation } from "./foundation";

export async function stageMerchantCorrectionAction(input: unknown) {
  if (!validMerchantCorrection(input))
    return { ok: false, error: "invalid" } as const;
  const context = await getApprovalContext();
  if (!context) return { ok: false, error: "denied" } as const;
  const result = await withPartnerDb((db) =>
    runResidualMutation(db, context.actor, input),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/merchants", "layout");
  revalidatePath("/residuals", "layout");
  return result;
}
