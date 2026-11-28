/** Only ordinary, optional intake values; no whole-Application draft parser. */
export const opportunityIntakeFields = {
  business_legal_name: "Business name",
  business_website: "Website",
  business_email: "Business email",
  business_phone: "Business phone"
} as const;

export type OpportunityIntake = Partial<Record<keyof typeof opportunityIntakeFields, string>>;

export function parseOpportunityIntake(value: unknown): OpportunityIntake | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result: OpportunityIntake = {};
  for (const [key, item] of Object.entries(value)) {
    if (!Object.hasOwn(opportunityIntakeFields, key) || typeof item !== "string" || item.length > 2000) {
      return null;
    }
    // Missing and blank are unresolved, not invented answers. No field is required.
    if (item.trim()) result[key as keyof OpportunityIntake] = item.trim();
  }
  return result;
}

export function isOpportunityUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
