"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import { archiveOnlineFormForContext } from "./form-archive";

export async function archiveOnlineForm(id: string): Promise<{ error: string | null }> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    return { error: "Online Form is unavailable." };
  try {
    const result = await archiveOnlineFormForContext(await getCurrentAppContext(), id);
    if ("error" in result) return { error: result.error ?? "Online Form is unavailable." };
    revalidatePath("/online-forms");
    revalidatePath(`/online-forms/${id}`);
    if (result.slug) revalidatePath(`/forms/${result.slug}`);
    return { error: null };
  } catch {
    // A lost response is ambiguous. Retrying the idempotent writer is safe.
    return { error: "Archive could not be confirmed. Please try again." };
  }
}
