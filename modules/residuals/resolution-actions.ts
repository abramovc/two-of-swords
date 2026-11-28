"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { revalidatePath } from "next/cache";
import { runResidualMutation } from "./foundation";
import {
  validResolution,
  type ResolutionCommand,
} from "./resolution-contracts";
import { readDraftEconomics } from "./economics-queries";
import { validMonth } from "./intake-contracts";
import { uuid } from "@/modules/merchants/accounts";
export async function resolveResidualAction(input: ResolutionCommand) {
  if (!validResolution(input)) return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      input,
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  revalidatePath("/merchants", "layout");
  return result;
}
export async function readDraftEditorAction(month: string, merchantId: string) {
  if (!validMonth(month) || !uuid(merchantId)) return null;
  const ctx = await getCurrentAppContext();
  return withPartnerDb((db) =>
    readDraftEconomics(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      month,
      merchantId,
    ),
  );
}
