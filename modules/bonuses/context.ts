import "server-only";
import { auth } from "@clerk/nextjs/server";
import { getCurrentAppContext } from "@/lib/app-context";
import type { BonusActor } from "./contracts";

export async function getBonusContext() {
  const { userId: clerkUserId } = await auth();
  const ctx = await getCurrentAppContext();
  if (!clerkUserId) throw new Error("Authenticated Clerk user is required.");
  // Keep the request identity through the SQL boundary. A local UUID alone can
  // outlive an administrative Clerk rebind between context lookup and the lock.
  const actor: BonusActor = { organizationId: ctx.organization.id, userId: ctx.user.id, clerkUserId };
  return { ctx, actor };
}
