"use server";
import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import { writeMerchantOperation } from "./operations-write";
import {
  validMerchantOperation,
  type MerchantOperationInput,
} from "./operations";

// Includes the Admin-only Owner backend operation. No Owner UI is exposed.
export async function updateMerchantOperationAction(
  input: MerchantOperationInput,
) {
  if (!validMerchantOperation(input))
    return { ok: false, error: "invalid" } as const;
  const context = await getCurrentAppContext();
  const result = await writeMerchantOperation(
    { organizationId: context.organization.id, userId: context.user.id },
    input,
  );
  for (const route of ["/merchants", "/dashboard/merchants"]) {
    revalidatePath(route);
    revalidatePath(`${route}/${input.merchantId}`);
  }
  return result;
}
