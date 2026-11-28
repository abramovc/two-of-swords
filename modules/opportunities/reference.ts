import { evidenceLabel } from "./evidence-label";
import { FISERV_US_STATE_OPTIONS, getFiservV3FieldDefinition, getFiservFieldOptionLabel } from "@/modules/applications/fiserv-v2-field-contract";
import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import { parseOpportunityIntake } from "./intake";
import { OPPORTUNITY_INTAKE_LABEL, OPPORTUNITY_INTAKE_SOURCE } from "./api-intake";
import type { Opportunity } from "./queries";
import { inheritedAddressPairs } from "./address-relationship";
import { businessQualifications, businessSourceLabels, type BusinessSupport } from "./business-source";

// Canonical identity with pinned Level 2 copy/order, not a second field catalog.
export const opportunityReferenceFields = {
  Business: [
    ["business_legal_name", "Legal Business Name"], ["business_dba", "DBA name"],
    ["business_tax_id", "Tax ID"], ["business_start_date", "Date business started"],
    ["business_industry", "Industry / MCC"], ["business_email", "Business email"],
    ["business_phone", "Business phone"], ["business_website", "Website"],
    ["company_structure", "Company structure"], ["state_filed", "State filed"],
    ["products_services_sold", "Products / services sold"],
    ["has_additional_owners_25_pct", "Additional owners with 25%+ ownership?"],
    ["legal_address", "Legal address — Street"], ["legal_city", "Legal address — City"],
    ["legal_state", "Legal address — State"], ["legal_zip", "Legal address — ZIP"],
    ["legal_address_same_as_business", "Business address is the same as legal address"],
    ["business_address", "Business address — Street"], ["business_city", "Business address — City"],
    ["business_state", "Business address — State"], ["business_zip", "Business address — ZIP"],
    ["billing_address_source", "Billing address source"]
  ],
  Owners: [
    ["owner_first_name", "First name"], ["owner_last_name", "Last name"],
    ["owner_email", "Email"], ["owner_phone", "Phone number"],
    ["owner_home_address", "Home address — Street"], ["owner_home_city", "Home address — City"],
    ["owner_home_state", "Home address — State"], ["owner_home_zip", "Home address — ZIP"],
    ["owner_title", "Title"], ["owner_ownership_pct", "Ownership %"]
  ],
  Processing: [
    ["currently_processing_credit_cards", "Currently processes credit cards?"],
    ["current_processor", "Current processor"], ["card_acceptance_method", "Card acceptance method"],
    ["gross_monthly_sales_volume", "Gross monthly sales volume"],
    ["processing_average_ticket", "Average ticket amount"], ["highest_ticket_amount", "Highest ticket amount"],
    ["transaction_to_delivery_timeframe", "Transaction-to-delivery timeframe"], ["refund_policy_type", "Refund policy type"]
  ]
} as const;

export type OpportunitySubject = keyof typeof opportunityReferenceFields;
export type OpportunityFieldId = (typeof opportunityReferenceFields)[OpportunitySubject][number][0];
export type OpportunityOrigin =
  | { class: "intake"; source: typeof OPPORTUNITY_INTAKE_SOURCE }
  | { class: "provider"; source: string }
  | { class: "internal"; actorName: string; actorUserId?: string }
  | { class: "merchant" | "unresolved" };
export type OpportunityEvidence =
  | "Middesk Business Enrichment" | "Middesk Autocomplete"
  | "Intake form" | "Application answer"
  | "Application confirmation" | "Internal note" | `${string} registry`;
export type OpportunityField = {
  value: string | boolean | number | null;
  origin: OpportunityOrigin;
  evidence?: readonly OpportunityEvidence[];
  businessSupport?: BusinessSupport;
  addressSource?: "legal";
};
export type OpportunityFields = Partial<Record<OpportunityFieldId, OpportunityField>>;
export type OpportunityPerson = { id: string; fields: OpportunityFields };
export type OpportunityReferenceRow = {
  id: OpportunityFieldId;
  label: string;
  value: string;
  provenance: { class: OpportunityOrigin["class"]; label: string };
  evidence: string[];
  relationship?: string;
};
export type OpportunityOwnerReference = {
  // The primary slot exists without a person. Its key is never a person ID.
  key: string;
  personId: string | null;
  name: string;
  rows: OpportunityReferenceRow[];
};
export type OpportunityReference = {
  Business: OpportunityReferenceRow[];
  Owners: OpportunityOwnerReference[];
  Processing: OpportunityReferenceRow[];
};

const registryLabels = FISERV_US_STATE_OPTIONS.map((state) => `${state.label} registry`);
export const opportunityEvidenceLabels = new Set<string>([
  "Middesk Business Enrichment", "Middesk Autocomplete",
  "Intake form", "Application answer",
  "Application confirmation", "Internal note", ...registryLabels
]);
export const opportunityProviderLabels = new Set(["Middesk", ...registryLabels]);

function formatValue(id: OpportunityFieldId, value: NonNullable<OpportunityField["value"]>, addressSource?: "legal") {
  const text = String(value).trim();
  const definition = getFiservV3FieldDefinition(id);
  if (definition.storageBoundary !== "normal_packet_data") throw new Error("Excluded Opportunity field");
  if (definition.valueType === "boolean") {
    if (value !== true && value !== false && text !== "true" && text !== "false") return "";
    const yes = value === true || text === "true";
    return id === "legal_address_same_as_business"
      ? `${yes ? "Same as" : "Different from"} ${addressSource === "legal" ? "legal" : "business"} address`
      : yes ? "Yes" : "No";
  }
  if (id === "business_industry") return formatFiservMccDisplay(text);
  if (definition.valueType === "state") return text;
  if (definition.valueType === "currency" && text && Number.isFinite(Number(text))) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(text));
  }
  if (definition.valueType === "percent" && text) return `${text}%`;
  return getFiservFieldOptionLabel(id, text, 3);
}

export function projectOpportunityRow(id: OpportunityFieldId, label: string, field?: OpportunityField): OpportunityReferenceRow {
  // Construct a safe DTO explicitly: no source objects, provider payloads or unknown keys.
  const evidence = [...new Set(field?.evidence?.filter((item) => opportunityEvidenceLabels.has(item)) ?? [])];
  const origin = field?.origin;
  let attribution = "";
  if (origin?.class === "provider" && opportunityProviderLabels.has(origin.source)) attribution = evidenceLabel(origin.source);
  if (origin?.class === "internal") attribution = "Human established";
  if (origin?.class === "intake" && origin.source === OPPORTUNITY_INTAKE_SOURCE) attribution = OPPORTUNITY_INTAKE_LABEL;
  if (origin?.class === "merchant") attribution = "Merchant confirmed";
  const businessSources = field?.businessSupport?.sources.filter(s => businessSourceLabels.has(s));
  if (origin?.class === "provider" && businessSources?.length) attribution = businessSources.join(" · ");
  const qualifications = field?.businessSupport?.qualifications?.filter(q => businessQualifications.has(q)) ?? [];
  if (origin?.class === "provider" && qualifications.length) attribution += ` · ${qualifications.join(" · ")}`;
  const value = attribution && field?.value != null ? formatValue(id, field.value, field.addressSource) : "";
  return {
    id, label, value,
    provenance: value && origin ? { class: origin.class, label: attribution } : { class: "unresolved", label: "Awaiting confirmation" },
    evidence: [...new Set([...(businessSources?.length ? businessSources : evidence.map(evidenceLabel)), ...qualifications, ...(origin?.class === "internal" ? [origin.actorName.trim()] : [])])]
  };
}

/** A finite display projection. It neither establishes answers nor writes them. */
export function buildOpportunityReference(input: {
  business?: OpportunityFields;
  primaryOwner?: OpportunityPerson;
  primaryOwnerFields?: OpportunityFields;
  additionalOwners?: readonly OpportunityPerson[];
  processing?: OpportunityFields;
} = {}): OpportunityReference {
  const rows = (subject: OpportunitySubject, fields: OpportunityFields = {}) =>
    opportunityReferenceFields[subject].map(([id, label]) => projectOpportunityRow(id, label, fields[id]));
  const business = rows("Business", input.business);
  const sameAddress = input.business?.legal_address_same_as_business;
  const equality = business.find(row => row.id === "legal_address_same_as_business")!;
  if (sameAddress?.addressSource !== "legal" && sameAddress?.value != null) equality.label = "Legal address same as business (existing choice)";
  for (const [targetId, sourceId] of inheritedAddressPairs(input.business ?? {})) {
    const row = business.find(candidate => candidate.id === targetId)!;
    const source = business.find((candidate) => candidate.id === sourceId)!;
    const decision = business.find((candidate) => candidate.id === "legal_address_same_as_business")!;
    row.value = source.value;
    row.provenance = source.value ? { ...decision.provenance } : { class: "unresolved", label: "Awaiting confirmation" };
    row.evidence = [...new Set([...source.evidence, ...decision.evidence])];
    row.relationship = `Mirrors the ${sameAddress?.addressSource === "legal" ? "legal" : "business"} address · Address source: ${source.provenance.label}`;
  }
  const owner = (person: OpportunityPerson | undefined, primary: boolean): OpportunityOwnerReference => {
    const fields = rows("Owners", person?.fields ?? (primary ? input.primaryOwnerFields : undefined));
    const name = fields.filter((row) => row.id === "owner_first_name" || row.id === "owner_last_name").map((row) => row.value).filter(Boolean).join(" ");
    return { key: primary ? "primary" : `person:${person!.id}`, personId: person?.id ?? null, name: name || (primary ? "Primary Owner" : "Owner"), rows: fields };
  };
  const people = [input.primaryOwner, ...(input.additionalOwners ?? [])].filter((person): person is OpportunityPerson => !!person);
  if (people.some((person) => !person.id.trim()) || new Set(people.map((person) => person.id)).size !== people.length) {
    throw new Error("Opportunity owner identity must be stable and unique");
  }
  return { Business: business, Owners: [owner(input.primaryOwner, true), ...(input.additionalOwners ?? []).map((person) => owner(person, false))], Processing: rows("Processing", input.processing) };
}

/** Intake attribution never invents a human or implies merchant confirmation. */
export function opportunityIntakeOrigin(context: { source?: string; creatorName: string | null; creatorEmail: string | null }): OpportunityOrigin {
  if (context.source === OPPORTUNITY_INTAKE_SOURCE) return { class: "intake", source: OPPORTUNITY_INTAKE_SOURCE };
  const name = context.creatorName || context.creatorEmail;
  if ((context.source === undefined || context.source === "internal_manual") && name) return { class: "internal", actorName: name };
  throw new Error("Invalid Opportunity intake attribution");
}

export function referenceFromOpportunity(opportunity: Pick<Opportunity, "intake" | "creatorName" | "creatorEmail"> & { source?: string }) {
  const intake = parseOpportunityIntake(opportunity.intake);
  if (!intake) throw new Error("Invalid Opportunity intake");
  const business: OpportunityFields = {};
  for (const id of ["business_legal_name", "business_website", "business_email", "business_phone"] as const) {
    const value = intake[id];
    if (value) business[id] = { value, origin: opportunityIntakeOrigin(opportunity), evidence: ["Intake form"] };
  }
  return buildOpportunityReference({ business });
}
