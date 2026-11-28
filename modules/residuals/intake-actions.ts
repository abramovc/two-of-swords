"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { runResidualMutation, reconcileResidualMutation } from "./foundation";
import { validIntake, type IntakeMutation } from "./intake-contracts";
import { uuid } from "@/modules/merchants/accounts";
import { revalidatePath } from "next/cache";
export async function saveIntakeAction(input: IntakeMutation) {
  if (
    !validIntake(input) ||
    !["startIntake", "addIntakeScope", "setSourceDisposition"].includes(
      input.operation,
    )
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      input,
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  return result;
}
export async function reconcileIntakeAction(requestId: string) {
  if (!uuid(requestId)) return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  return withPartnerDb((db) =>
    reconcileResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      requestId,
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
}
