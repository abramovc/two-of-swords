"use server";
import { revalidatePath } from "next/cache";
import { withPartnerDb } from "@/modules/partners/database";
import { getApprovalContext } from "./approval-context";
import { runResidualMutation } from "./foundation";
import { uuid } from "@/modules/merchants/accounts";
import { approveResidual } from "./approval-storage";
import { validApproval } from "./approval-contracts";
export async function approveResidualAction(input: unknown) {
  if (!validApproval(input)) return { ok: false, error: "invalid" } as const;
  const context = await getApprovalContext();
  if (!context) return { ok: false, error: "denied" } as const;
  const result = await withPartnerDb((db) =>
    approveResidual(db, context.actor, input),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  revalidatePath("/merchants", "layout");
  revalidatePath("/partners", "layout");
  revalidatePath("/", "page");
  return result;
}

export async function reviewCalculationAction(input: unknown) {
  if (
    !validApproval(input) ||
    !("merchantId" in input) ||
    !uuid(input.merchantId)
  )
    return { ok: false, error: "invalid" } as const;
  const context = await getApprovalContext();
  if (!context) return { ok: false, error: "denied" } as const;
  const result = await withPartnerDb((db) =>
    runResidualMutation(db, context.actor, {
      ...input,
      operation: "reviewCalculation",
      merchantId: String(input.merchantId),
    }),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  return result;
}
