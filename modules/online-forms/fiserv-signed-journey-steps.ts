export const FISERV_SIGNED_JOURNEY_STEPS = [
  { id: "business", label: "Business details" },
  { id: "owners", label: "Owner information" },
  { id: "processing", label: "Processing information" },
  { id: "bank", label: "Bank account" },
  { id: "documents", label: "Documents" },
  { id: "review", label: "Review application" },
  { id: "pricing", label: "Pricing and terms" },
  { id: "signing", label: "Adopt and sign" },
] as const;

export type FiservSignedJourneyStepId =
  (typeof FISERV_SIGNED_JOURNEY_STEPS)[number]["id"];
