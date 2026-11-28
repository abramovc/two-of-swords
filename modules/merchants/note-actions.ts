"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import type { OpportunityNoteRequest } from "@/modules/opportunities/note-view";
import { writeMerchantNote } from "./notes";

export async function createMerchantNoteAction(merchantId: string, input: OpportunityNoteRequest) {
  const context = await getCurrentAppContext();
  const result = await writeMerchantNote({
    actor: { organizationId: context.organization.id, userId: context.user.id },
    merchantId,
    input,
  });
  if (result.ok) {
    for (const route of ["/merchants", "/dashboard/merchants"]) {
      revalidatePath(route);
      revalidatePath(`${route}/${merchantId}`);
    }
  }
  return result;
}
