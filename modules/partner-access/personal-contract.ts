import type { PartnerEnvironment } from "./runtime";
export type ProductionPrincipal = { issuer: string; userId: string; clerkUserId: string };
export type PersonalCommand = {
  action: "overview" | "issue" | "acknowledge" | "check" | "revoke" | "rename";
  name?: string | null;
  page?: number; attemptId?: string; predecessorKeyId?: string | null;
};
export type PersonalRequest = {
  actor: ProductionPrincipal; owner: ProductionPrincipal; cleanup: boolean; command: PersonalCommand;
};
export const personalAction = (value: unknown): value is PersonalCommand["action"] =>
  typeof value === "string" && ["overview", "issue", "acknowledge", "check", "revoke", "rename"].includes(value);
export const personalEnvironment = (value: unknown): value is PartnerEnvironment => value === "sandbox" || value === "production";
