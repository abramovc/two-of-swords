"use server";

import { auth, currentUser } from "@clerk/nextjs/server";
import { InviteAuthorizationError, inviteUserForIdentity } from "@/lib/invite-user";
import type { InviteUserResult } from "@/lib/invite-user-contract";
import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { permitsInternalIdentity } from "@/modules/partner-access/internal-boundary";

export async function inviteUser(input: unknown): Promise<InviteUserResult> {
  // Server Actions enforce same-origin POST; never accept an actor/org/role
  // supplied by the browser and never activate an invited caller here.
  const session = await auth();
  if (isSandboxWorkspace() || !session.userId || !await permitsInternalIdentity(session.userId, session.orgId)) {
    throw new InviteAuthorizationError();
  }
  const identity = await currentUser();
  if (!identity || identity.id !== session.userId) throw new InviteAuthorizationError();
  return inviteUserForIdentity(identity, input);
}
