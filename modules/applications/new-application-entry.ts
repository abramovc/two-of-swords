import { validateFiservPublicField } from "./fiserv-v2-field-validation";

export function applicationEntryQuery(input: { name?: string | string[]; signature?: string | string[] }) {
  return {
    name: typeof input.name === "string" ? input.name.trim().slice(0, 120) : "",
    signature: input.signature === "required",
  };
}

export function validateApplicationEntryName(input: unknown) {
  const value = typeof input === "string" ? input.trim() : "";
  const error = validateFiservPublicField({
    section: "business", fieldName: "legalName", value, contractVersion: 3,
  });
  return { value, error: error ?? (!value ? "Enter the legal business name." : null) };
}

// Retain unfinished attempts from the former one-click entry across rollout.
export const LEGACY_APPLICATION_START_KEY = "application-start:internal:false";

export type ApplicationStartIntent = {
  operationId: string;
  name: string;
  signature: boolean;
  applicationId?: string;
  complete?: boolean;
};

export function applicationStartStorageKey(organizationId: string, userId: string) {
  return `application-entry:v1:${organizationId}:${userId}`;
}

export function readApplicationStartIntent(value: string | null): ApplicationStartIntent | null {
  if (value === null) return null;
  const parsed = JSON.parse(value);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!parsed || typeof parsed.operationId !== "string" || !uuid.test(parsed.operationId) ||
    typeof parsed.name !== "string" || validateApplicationEntryName(parsed.name).error ||
    typeof parsed.signature !== "boolean" ||
    (parsed.applicationId !== undefined && (typeof parsed.applicationId !== "string" || !uuid.test(parsed.applicationId))) ||
    (parsed.complete !== undefined && typeof parsed.complete !== "boolean") ||
    (parsed.complete && !parsed.applicationId)) {
    // An unreadable attempt must never silently become a fresh Start.
    throw new Error("Application creation recovery is unavailable.");
  }
  return parsed as ApplicationStartIntent;
}
