"use server";
import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import {
  prepareMerchantUpload,
  finishMerchantUpload,
  cancelMerchantUpload,
} from "./documents";
import type {
  MerchantUploadRequest,
  MerchantUploadResult,
} from "./document-view";
async function actor() {
  const context = await getCurrentAppContext();
  return { organizationId: context.organization.id, userId: context.user.id };
}
function refresh(merchantId: string, result: MerchantUploadResult) {
  if (result.state === "saved") {
    // A refresh failure cannot invalidate a committed file receipt.
    try {
      for (const path of ["/merchants", "/dashboard/merchants"]) {
        revalidatePath(path);
        revalidatePath(`${path}/${merchantId}`);
      }
    } catch {
      /* Next request reloads durable state. */
    }
  }
  return result;
}
export async function prepareMerchantUploadAction(
  merchantId: string,
  input: MerchantUploadRequest,
) {
  return refresh(
    merchantId,
    await prepareMerchantUpload(await actor(), merchantId, input),
  );
}
export async function finishMerchantUploadAction(
  merchantId: string,
  attemptId: string,
) {
  return refresh(
    merchantId,
    await finishMerchantUpload(await actor(), merchantId, attemptId),
  );
}
export async function cancelMerchantUploadAction(
  merchantId: string,
  input: MerchantUploadRequest,
) {
  return refresh(
    merchantId,
    await cancelMerchantUpload(await actor(), merchantId, input),
  );
}
