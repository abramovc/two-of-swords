import assert from "node:assert/strict";
import { executeInviteUser, InviteAuthorizationError, type InviteDatabase } from "@/lib/invite-user";
import { resolveFirstLoginAppContext } from "@/lib/first-login";
import type { AppContextLookup, ClerkUserIdentity } from "@/lib/read-only-app-context";
import { listUserMilestoneActivity } from "@/modules/activity/read-model";

// Focused author contract proof. SQL, concurrency and real providers belong to
// the retained Development integration suites; these doubles do not prove them.
const identity: ClerkUserIdentity = { id: "clerk-actor", fullName: "Admin", emailAddresses: [
  { emailAddress: "admin@example.test", verification: { status: "verified" } },
] };
const actor: AppContextLookup = { userId: "actor", userEmail: "admin@example.test", userName: "Admin",
  userClerkUserId: identity.id, organizationId: "org", organizationName: "QA", membershipId: "actor-membership",
  membershipRole: "admin", membershipStatus: "active", membershipCanRevealSensitiveData: false };
const recipient = { id: "recipient", name: "Recipient", email: "recipient@example.test", clerk_user_id: null };
const membership = { id: "recipient-membership", user_id: recipient.id, organization_id: actor.organizationId,
  role: "standard", status: "invited", can_reveal_sensitive_data: false };

async function invitation(mode: "success" | "receipt-fails" | "receipt-response-lost" | "provider-response-lost" | "pending" | "rejected" | "unresolved") {
  let receipt: unknown[] | undefined, captures = 0, sends = 0, closed = false, pending = mode === "pending";
  const providerReceipt = { id: "provider-receipt", emailAddress: recipient.email, status: "pending" };
  const database: InviteDatabase = { async query<Row extends Record<string, unknown>>(text: string, values?: unknown[]) {
    let rows: unknown[] = [];
    if (text.includes('as "membershipRole"')) rows = [actor];
    else if (text.startsWith("select id, email, name")) rows = [recipient];
    else if (text.includes("from organization_memberships where user_id")) rows = [membership];
    else if (text.includes("set invitation_confirmed_at")) {
      captures++;
      if (mode !== "receipt-fails") receipt = values;
      if (mode === "receipt-fails" || mode === "receipt-response-lost") throw new Error("Receipt response unavailable");
    }
    return { rows: rows as Row[], rowCount: rows.length };
  } };
  const result = await executeInviteUser(identity, { name: recipient.name, email: recipient.email }, {
    database, connect: async () => ({ ...database, release() {} }),
    connectDispatch: async () => ({ ...database, async close() { closed = true; } }),
    provider: {
      async inspect() {
        if (mode === "unresolved" && sends) throw new Error("Provider lookup unavailable");
        return { users: [], invitations: pending ? [providerReceipt] : [] };
      },
      async create() {
        sends++;
        if (mode === "rejected" || mode === "unresolved") throw new Error("Provider result unavailable");
        pending = true;
        if (mode === "provider-response-lost") throw new Error("Create response lost");
        return providerReceipt;
      },
    },
  });
  return { result, receipt, captures, sends, closed };
}

async function main() {
  for (const mode of ["success", "receipt-fails", "receipt-response-lost"] as const) {
    const actual = await invitation(mode);
    assert.equal(actual.result.status, "success"); assert.equal(actual.sends, 1);
    assert.equal(actual.captures, 1); assert.equal(actual.closed, true);
    if (mode !== "receipt-fails") assert.deepEqual(actual.receipt, [membership.id, recipient.id, actor.organizationId,
      actor.userId, "provider-receipt", recipient.email, actor.membershipId]);
  }
  for (const [mode, status, sends] of [["pending", "invited", 0], ["provider-response-lost", "invited", 1],
    ["rejected", "error", 1], ["unresolved", "review", 1]] as const) {
    const actual = await invitation(mode);
    assert.equal(actual.result.status, status); assert.equal(actual.sends, sends); assert.equal(actual.captures, 0);
  }
  await assert.rejects(() => executeInviteUser(null, {}, {} as never), InviteAuthorizationError);
  const standard = { user: { id: recipient.id, email: recipient.email, name: recipient.name },
    organization: { id: actor.organizationId, name: "QA" }, membership: { id: membership.id, role: "standard" as const, status: "active" as const } };
  assert.deepEqual(await listUserMilestoneActivity(standard, "user_invited"), []);
  assert.deepEqual(await listUserMilestoneActivity(standard, "user_joined"), []);

  for (const status of ["invited", "active"] as const) {
    const candidate = { ...actor, membershipStatus: status };
    const statements: string[] = [];
    const resolved = await resolveFirstLoginAppContext({ clerkUser: identity, expectedContext: candidate,
      database: { async query<Row extends Record<string, unknown>>(text: string) {
        statements.push(text);
        if (text.includes('as "membershipRole"')) return { rows: [candidate] as unknown as Row[], rowCount: 1 };
        return { rows: [] as Row[], rowCount: 1 };
      } }, readCommitted: async () => ({ ...candidate, membershipStatus: "active" }),
    });
    assert.equal(resolved?.membershipStatus, "active");
    assert.equal(statements.filter(text => text.includes("first_joined_at = coalesce(first_joined_at, now())")).length, status === "invited" ? 1 : 0);
  }
  console.log("PASS author contracts: acknowledged create/capture failure, lost provider response, pending/rejected/unresolved omission, Standard denial, activation-only capture. SQL and independent-session proof not claimed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
