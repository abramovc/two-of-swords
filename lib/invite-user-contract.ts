export type InviteUserInput = { name: string; email: string };

// Only coarse product outcomes cross the server boundary. Never provider
// objects, invitation links/tickets, target IDs or raw error messages.
export type InviteUserResult =
  | { status: "success" | "member" | "invited" | "review" }
  | { status: "error"; retryAfterSeconds?: number };

export function parseInviteUserInput(value: unknown): InviteUserInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "name" && key !== "email") ||
      typeof input.name !== "string" || typeof input.email !== "string") return null;
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || name.length > 200 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { name, email };
}
