import "server-only";
import { auth } from "@clerk/nextjs/server";
import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
export async function getApprovalContext() {
  const { userId: clerkUserId } = await auth();
  const ctx = await getReadOnlyCurrentAppContext();
  if (!clerkUserId || !ctx || ctx.membership.status !== "active") return null;
  return {
    ctx,
    actor: {
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
      clerkUserId,
    },
  };
}
