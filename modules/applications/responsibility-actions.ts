"use server";

import { revalidatePath } from "next/cache";

import { getDb } from "@/db/client";
import { getCurrentAppContext } from "@/lib/app-context";
import {
  reassignApplicationAssignee,
  updateApplicationWaitingOn
} from "@/modules/applications/responsibility";

export async function reassignApplicationAssigneeAction({
  applicationId,
  assigneeUserId
}: {
  applicationId: string;
  assigneeUserId: string;
}) {
  const appContext = await getCurrentAppContext();
  const result = await reassignApplicationAssignee(getDb(), {
    actor: {
      organizationId: appContext.organization.id,
      userId: appContext.user.id
    },
    applicationId,
    assigneeUserId
  });

  if (result.ok && result.changed) {
    revalidateApplicationResponsibilityPaths(applicationId);
  }

  return result;
}

export async function updateApplicationWaitingOnAction({
  applicationId,
  waitingOn
}: {
  applicationId: string;
  waitingOn: "payline" | "merchant" | null;
}) {
  const appContext = await getCurrentAppContext();
  const result = await updateApplicationWaitingOn(getDb(), {
    actor: {
      organizationId: appContext.organization.id,
      userId: appContext.user.id
    },
    applicationId,
    waitingOn
  });

  if (result.ok && result.changed) {
    revalidateApplicationResponsibilityPaths(applicationId);
  }

  return result;
}

function revalidateApplicationResponsibilityPaths(applicationId: string) {
  revalidatePath("/applications");
  revalidatePath(`/applications/${applicationId}`);
  revalidatePath("/documents");
  revalidatePath(`/documents/${applicationId}`);
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);
  revalidatePath("/dashboard/documents");
  revalidatePath(`/dashboard/documents/${applicationId}`);
}
