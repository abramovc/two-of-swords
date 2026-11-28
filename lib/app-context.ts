import "server-only";

import { auth, currentUser } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { activateAppContextForClerkUser } from "@/lib/first-login";

import { permitsInternalIdentity } from "@/modules/partner-access/internal-boundary";

import { isSandboxWorkspace } from "@/lib/sandbox-workspace";

const ACCESS_PENDING_PATH = "/access-pending";

export type CurrentAppContext = {
  kind?: "internal";
  user: {
    id: string;
    email: string;
    name: string | null;
    clerkAccountCreatedAt?: string;
  };
  organization: {
    id: string;
    name: string;
  };
  membership: {
    id: string;
    role: "admin" | "standard";
    status: "active";
    canRevealSensitiveData?: boolean;
  };
};

export async function getCurrentAppContext(): Promise<CurrentAppContext> {
  if (isSandboxWorkspace()) redirect("/partner-access");
  const session = await auth();
  if (!session.userId || !await permitsInternalIdentity(session.userId, session.orgId)) redirect(ACCESS_PENDING_PATH);
  const clerkUser = await currentUser();

  if (!clerkUser || clerkUser.id !== session.userId) {
    throw new Error("Authenticated Clerk user is required.");
  }

  const appContext = await activateAppContextForClerkUser(clerkUser);
  if (!appContext) redirect(ACCESS_PENDING_PATH);

  const currentAppContext: CurrentAppContext = {
    kind: "internal",
    user: {
      id: appContext.userId,
      email: appContext.userEmail,
      name: appContext.userName,
      clerkAccountCreatedAt: new Date(clerkUser.createdAt).toISOString()
    },
    organization: {
      id: appContext.organizationId,
      name: appContext.organizationName
    },
    membership: {
      id: appContext.membershipId,
      role: appContext.membershipRole,
      canRevealSensitiveData: appContext.membershipCanRevealSensitiveData,
      status: appContext.membershipStatus
    }
  };

  Sentry.setUser({
    id: currentAppContext.user.id,
    email: currentAppContext.user.email,
  });

  return currentAppContext;
}
