"use server";

import { revalidatePath } from "next/cache";

import { getDb } from "@/db/client";
import { getCurrentAppContext } from "@/lib/app-context";
import {
  normalizeApplicationOperationalDetails,
  type ApplicationOperationalDetailsInput
} from "@/modules/applications/operational-details";
import { writeApplicationOperationalDetails } from "@/modules/applications/operational-details-write";

export async function saveApplicationOperationalDetailsAction({
  applicationId,
  input
}: {
  applicationId: string;
  input: ApplicationOperationalDetailsInput;
}) {
  const validation = normalizeApplicationOperationalDetails(input);

  if (!validation.ok) {
    return {
      ok: false as const,
      error: "validation" as const,
      fieldErrors: validation.fieldErrors
    };
  }

  const appContext = await getCurrentAppContext();
  const result = await writeApplicationOperationalDetails(getDb(), {
    actor: {
      organizationId: appContext.organization.id,
      userId: appContext.user.id
    },
    applicationId,
    details: validation.details
  });

  if (!result.ok) {
    return result;
  }

  if (result.changed) {
    revalidatePath("/applications");
    revalidatePath(`/applications/${applicationId}`);
    revalidatePath("/dashboard/applications");
    revalidatePath(`/dashboard/applications/${applicationId}`);
  }

  return {
    ...result,
    details: validation.details
  };
}
