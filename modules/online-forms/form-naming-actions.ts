"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import {
  readCanonicalFormNaming,
  writeCanonicalFormNaming,
} from "./canonical-form-naming";
import type { FormNamingInput, FormNamingResult } from "./form-naming";

export async function reconcileCanonicalFormNaming(
  input: FormNamingInput,
): Promise<FormNamingResult> {
  try {
    const state = await readCanonicalFormNaming(
      await getCurrentAppContext(),
      input.id,
    );
    if (!state) return { error: "Online form is unavailable." };
    if (
      (input.intent === "first_publish" && state.slug) ||
      (input.intent === "edit" &&
        state.revision !== input.expectedRevision &&
        state.internalName === input.internalName.trim() &&
        state.publicTitle === input.publicTitle.trim())
    )
      return { state, reconciled: true };
    if (input.intent === "edit" && state.revision !== input.expectedRevision)
      return {
        error:
          "This form changed. Reload its current details before saving again.",
      };
    return {
      error:
        input.intent === "first_publish"
          ? "We couldn't publish this form."
          : "We couldn't save these changes.",
    };
  } catch {
    return {
      error:
        "We couldn't confirm whether your changes were saved. Reload this form to check its current state before trying again.",
    };
  }
}

export async function saveCanonicalFormNaming(
  input: FormNamingInput,
): Promise<FormNamingResult> {
  let result: FormNamingResult;
  try {
    result = await writeCanonicalFormNaming(
      await getCurrentAppContext(),
      input,
    );
  } catch {
    return reconcileCanonicalFormNaming(input);
  }
  if (result.state) {
    // Cache invalidation is outside the transaction, never evidence of rollback.
    try {
      revalidatePath("/online-forms");
      revalidatePath(`/online-forms/${input.id}`);
      if (result.state.slug) revalidatePath(`/forms/${result.state.slug}`);
    } catch {
      /* Return the known committed state; the client also refreshes. */
    }
  }
  return result;
}
