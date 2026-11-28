import "server-only";

import type { ClerkUserIdentity } from "@/lib/read-only-app-context";

export type InviteProviderUser = ClerkUserIdentity & { banned?: boolean; locked?: boolean };
export type InviteProviderInvitation = { id: string; emailAddress: string; status: string; revoked?: boolean };
export type InviteProviderSnapshot = {
  users: InviteProviderUser[];
  invitations: InviteProviderInvitation[];
};
export type InviteProvider = {
  inspect(email: string): Promise<InviteProviderSnapshot>;
  create(email: string): Promise<InviteProviderInvitation>;
};

const normalize = (email: string) => email.trim().toLowerCase();

// An incomplete/unstable paginated response is never evidence of absence. Keep
// this bounded; unexpectedly large results require operator review, not a scan.
export async function collectInvitePages<T extends { id: string }>(
  read: (offset: number) => Promise<{ data: T[]; totalCount: number }>,
): Promise<T[]> {
  const rows: T[] = [];
  let expected: number | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await read(rows.length);
    if (!Array.isArray(result.data) || !Number.isSafeInteger(result.totalCount) ||
        result.totalCount < 0 || (expected !== undefined && result.totalCount !== expected)) {
      throw new Error("Invitation lookup is incomplete.");
    }
    expected = result.totalCount;
    rows.push(...result.data);
    if (rows.some((row) => !row.id) || new Set(rows.map((row) => row.id)).size !== rows.length ||
        rows.length > expected) throw new Error("Invitation lookup is inconsistent.");
    if (rows.length === expected) return rows;
    if (!result.data.length) break;
  }
  throw new Error("Invitation lookup is incomplete.");
}

async function defaultClient() {
  const { clerkClient } = await import("@clerk/nextjs/server");
  return clerkClient();
}

export function createInviteProvider(getClient = defaultClient): InviteProvider {
  return {
    async inspect(email) {
      const client = await getClient();
      const users = await collectInvitePages((offset) => client.users.getUserList({
        emailAddress: [email], limit: 100, offset,
      }));
      const invitations: InviteProviderInvitation[] = [];
      for (const status of ["pending", "accepted", "revoked", "expired"] as const) {
        const rows = await collectInvitePages((offset) => client.invitations.getInvitationList({
          query: email, status, limit: 100, offset, orderBy: "+created_at",
        }));
        if (rows.some((row) => row.status !== status)) throw new Error("Invitation status changed.");
        invitations.push(...rows.filter((row) => normalize(row.emailAddress) === email));
      }
      if (new Set(invitations.map((row) => row.id)).size !== invitations.length) {
        throw new Error("Invitation status changed.");
      }
      // The user filter is exact, but check every alias rather than trusting a
      // fuzzy hit or the primary email. Unverified existence still blocks create.
      if (users.some((user) => !user.emailAddresses.some((address) => normalize(address.emailAddress) === email))) {
        throw new Error("Invitation identity lookup is inconsistent.");
      }
      return { users, invitations };
    },
    async create(email) {
      const client = await getClient();
      // Native Account Portal acceptance. No caller-provided redirect, metadata,
      // ticket exchange, custom mailer, retry wrapper or post-send receipt.
      return client.invitations.createInvitation({ emailAddress: email, ignoreExisting: false, notify: true });
    },
  };
}
