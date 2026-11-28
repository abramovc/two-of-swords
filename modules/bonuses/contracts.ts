import { uuid } from "@/modules/merchants/accounts";

/** Internal actor, constructed only from the authenticated server request. */
export type BonusActor = { organizationId: string; userId: string; clerkUserId: string };

export type BonusCommand = {
  operation: "saveBonus";
  requestId: string;
  userId: string;
  month: string;
  expectedRevision: number;
  cents: string;
};
export type BonusRevision = {
  id: string; revision: number; cents: string; beforeCents: string | null;
  actor: string; createdAt: string; publishedAt: string;
};
export type BonusUser = { id: string; name: string; email: string; revisions: BonusRevision[] };
export type BonusEditor = { month: string; users: BonusUser[] };
export type BonusRead = { ok: true; value: BonusEditor } | { ok: false; error: "denied" | "invalid" | "unavailable" };
export const validBonusMonth = (value: unknown): value is string => typeof value === "string" && /^(?!0000)\d{4}-(0[1-9]|1[0-2])-01$/.test(value);
export function validBonusCommand(value: unknown): value is BonusCommand {
  if (!value || typeof value !== "object") return false;
  const v = value as BonusCommand;
  return v.operation === "saveBonus" && uuid(v.requestId) && uuid(v.userId) && validBonusMonth(v.month)
    && Number.isInteger(v.expectedRevision) && v.expectedRevision >= 0 && v.expectedRevision < 2147483647
    && typeof v.cents === "string" && /^(0|[1-9]\d{0,17})$/.test(v.cents);
}
// Exact integer arithmetic; blank/cleared input never becomes zero.
export function parseBonusCents(input: string): string | null {
  const clean = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(clean) || clean.length > 30) return null;
  const [whole, fraction = ""] = clean.split(".");
  const result = (BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"))).toString();
  return result.length <= 18 ? result : null;
}
export function bonusInput(cents: string) {
  const n = BigInt(cents), absolute = n < 0 ? -n : n;
  return `${n < 0 ? "-" : ""}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`;
}
export function formatBonusCents(cents: string) {
  const n = BigInt(cents), absolute = n < 0 ? -n : n;
  const [whole, fraction] = bonusInput(absolute.toString()).split(".");
  return `${n < 0 ? "-" : ""}$${BigInt(whole).toLocaleString("en-US")}.${fraction}`;
}
export function formatBonusMonth(month: string) {
  return new Date(`${month}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
export function bonusMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
    return d.toISOString().slice(0, 10);
  });
}

/** Explicit Admin operation; eligibility is independent of identity and role. */
export type BonusEligibilityCommand = {
  operation: "setBonusEligibility"; requestId: string; userId: string;
  expectedEligible: boolean; eligible: boolean; reason: string;
  expectedClerkUserId: string;
};
export function validBonusEligibilityCommand(value: unknown): value is BonusEligibilityCommand {
  if (!value || typeof value !== "object") return false;
  const v = value as BonusEligibilityCommand;
  return v.operation === "setBonusEligibility" && uuid(v.requestId) && uuid(v.userId)
    && typeof v.expectedClerkUserId === "string" && v.expectedClerkUserId.length > 0 && v.expectedClerkUserId.length <= 255
    && typeof v.expectedEligible === "boolean" && typeof v.eligible === "boolean"
    && typeof v.reason === "string" && v.reason.trim().length > 0 && v.reason.length <= 1000;
}
