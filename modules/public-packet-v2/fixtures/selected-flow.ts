// Demo-only Packet v2 selected-flow fixtures adapted from v0.
// No production integrations, persistence, Plaid, Google, storage, PDF, or e-sign.

export type PhaseKey = "connect" | "confirm" | "complete" | "submit"

export const PHASES: { key: PhaseKey; label: string }[] = [
  { key: "connect", label: "Connect" },
  { key: "confirm", label: "Confirm" },
  { key: "complete", label: "Complete" },
  { key: "submit", label: "Submit" },
]

export type EditorialStatus = "retrieved" | "review" | "confirmed" | "missing"

export type FormField = {
  label: string
  value: string
  placeholder?: string
  status?: EditorialStatus
  hint?: string
  span?: "full" | "half"
}

export type PacketV2FakeAccount = {
  id: string
  bankName: string
  label: string
  ending: string
  description: string
}

// Placeholder data for the Editorial full-flow-map exploration only.
// No real integration — Plaid Link is a modal placeholder moment, e-sign is a
// placeholder ceremony, and every value below is fictional sample content.
// This file drives the end-to-end IA/pacing review across all 15 screens.

/* ---------- 1 · Start / connect bank ---------- */
export const FLOW_CONNECT = {
  eyebrow: "Connect",
  heading: "Connect your bank account",
  body:
    "Connect the account where you want deposits sent. We'll use it to verify your account, retrieve required statements, and help complete your application faster.",
  primary: "Connect bank account",
}

/* ---------- 2 · Plaid connection placeholder (our wrapper states only) ---------- */
export const PLAID_WRAPPER_STATES = [
  {
    id: "opening",
    label: "Opening secure connection",
    detail: "Handing off to your bank to sign in securely.",
  },
  {
    id: "returning",
    label: "Returning from bank",
    detail: "Bringing your verified account details back.",
  },
  {
    id: "setup",
    label: "Setting up your application",
    detail: "Retrieving statements and prefilling what we can.",
  },
] as const

export const CONNECTION_OUTCOME_COPY = {
  failed: {
    heading: "We couldn't connect your bank",
    body:
      "The secure connection did not complete. This can happen when a bank times out or returns an error.",
  },
  cancelled: {
    heading: "Bank connection cancelled",
    body:
      "The secure connection was cancelled before we could verify the account and retrieve statements.",
  },
  unsupported: {
    heading: "This bank is not supported yet",
    body:
      "This institution is not supported for instant verification yet. You can retry or continue with manual review.",
  },
} as const

export const PACKET_V2_FAKE_ACCOUNTS: PacketV2FakeAccount[] = [
  {
    id: "business-checking-4302",
    bankName: "Chase",
    label: "Business Checking",
    ending: "4302",
    description: "Primary operating account",
  },
  {
    id: "business-savings-1189",
    bankName: "Chase",
    label: "Business Savings",
    ending: "1189",
    description: "Reserve account",
  },
  {
    id: "operating-checking-7741",
    bankName: "Chase",
    label: "Operating Checking",
    ending: "7741",
    description: "Secondary operating account",
  },
]

export const ACCOUNT_SELECTION_COPY = {
  depositQuestion: "Which account should receive deposits?",
  sameQuestion: "Use this same account for fees and withdrawals?",
  feesQuestion: "Which account should be used for fees and withdrawals?",
  sameSummary: "Deposits and fees/withdrawals will use the same account.",
  separateSummary: "Deposits and fees/withdrawals will use separate accounts.",
}

/* ---------- 3 · Bank connected summary ---------- */
export const FLOW_BANK_SUMMARY = {
  bankName: "Chase",
  account: "Business Checking ending in 4302",
  facts: [
    { label: "3 bank statements retrieved", ok: true },
    { label: "Balance checked", ok: true },
    { label: "Account verified", ok: true },
    { label: "Candidate info found", ok: true },
  ],
}

/* ---------- 4 · Unable to connect / manual review exception ---------- */
export const FLOW_MANUAL_REVIEW = {
  eyebrow: "Connect",
  heading: "We couldn't connect your bank",
  body:
    "This can happen if the connection was cancelled or your bank isn't supported yet. Connecting is the fastest path and saves you manual entry.",
  primary: "Try connecting again",
  secondary: "Continue with manual review",
  note:
    "Manual review may require recent bank statements and a voided check or bank letter to verify your account. It's reviewed by our team and can take longer.",
}

/* ---------- 5 · Confirm what Plaid found — CONFIRM · 1 OF 2 ---------- */
export const FLOW_FOUND_FIELDS: FormField[] = [
  { label: "Bank connected", value: "Chase" },
  { label: "Account verified", value: "Business Checking ending 4302" },
  { label: "Statements retrieved", value: "3 monthly statements" },
  { label: "Balance checked", value: "Checked during connection" },
  { label: "Candidate business name", value: "Bayside Coffee Co." },
  { label: "Candidate owner/signer name", value: "Marcus Chen" },
  { label: "Candidate phone", value: "(415) 555-0142" },
  { label: "Candidate address", value: "1200 Harbor Blvd, San Francisco, CA 94103" },
  { label: "Deposit account", value: "Chase · Business Checking ending 4302" },
  { label: "Business email", value: "", placeholder: "Not found — you'll add this next", status: "missing" },
]

export function formatPacketV2Account(account: PacketV2FakeAccount) {
  return `${account.bankName} · ${account.label} ending ${account.ending}`
}

export function getFlowFoundFields(depositAccount?: PacketV2FakeAccount): FormField[] {
  if (!depositAccount) {
    return FLOW_FOUND_FIELDS
  }

  return FLOW_FOUND_FIELDS.map((field) =>
    field.label === "Deposit account" || field.label === "Account verified"
      ? { ...field, value: formatPacketV2Account(depositAccount) }
      : field,
  )
}

/* ---------- 6 · Confirm shared/separate values — CONFIRM · 2 OF 2 ----------
   Directional model: the SOURCE value is not always the business value. */
export type DirectionalSource = "business" | "ownerSigner" | "none"
export type DirectionalKind = "address" | "email" | "phone"

export interface DirectionalRelationship {
  id: string
  kind: DirectionalKind
  source: DirectionalSource
  // Source exists (business OR ownerSigner): lead with the value, ask to reuse.
  sourceLabel?: string
  sourceValue?: string
  reuseQuestion?: string
  yesLabel?: string
  noLabel?: string
  revealLabel?: string
  revealPlaceholder?: string
  // No source yet: ask same/separate, then reveal one or two inputs.
  combinedLabel?: string
  sameQuestion?: string
  noneYesLabel?: string
  noneNoLabel?: string
  firstLabel?: string
  secondLabel?: string
  placeholder?: string
}

// Current Bayside demo state: one row per relationship pair. When a known
// source value exists, do not also render the no-source same/separate version.
export const FLOW_DIRECTIONAL: DirectionalRelationship[] = [
  {
    id: "legal-address",
    kind: "address",
    source: "business",
    sourceLabel: "Business address",
    sourceValue: "1200 Harbor Blvd, San Francisco, CA 94103",
    reuseQuestion: "Use this as the legal address too?",
    yesLabel: "Yes, use this",
    noLabel: "No, enter legal address",
    revealLabel: "Legal address",
  },
  {
    id: "owner-residential-address",
    kind: "address",
    source: "business",
    sourceLabel: "Business address",
    sourceValue: "1200 Harbor Blvd, San Francisco, CA 94103",
    reuseQuestion: "Use the business address for the owner's residential address?",
    yesLabel: "Yes, use business address",
    noLabel: "No, enter residential address",
    revealLabel: "Owner residential address",
  },
  {
    id: "business-phone",
    kind: "phone",
    source: "ownerSigner",
    sourceLabel: "Owner/signer phone",
    sourceValue: "(415) 555-0142",
    reuseQuestion: "Use this as the business phone too?",
    yesLabel: "Yes, use this",
    noLabel: "No, enter business phone",
    revealLabel: "Business phone",
    revealPlaceholder: "(555) 555-0100",
  },
  {
    id: "owner-signer-email",
    kind: "email",
    source: "business",
    sourceLabel: "Business email",
    sourceValue: "marcus@baysidecoffee.example",
    reuseQuestion: "Use this for the owner/signer too?",
    yesLabel: "Yes, use this",
    noLabel: "No, enter owner/signer email",
    revealLabel: "Owner/signer email",
    revealPlaceholder: "owner@example.com",
  },
]

/* ---------- 7 · Application overview checklist (hub) ---------- */
export type ChecklistStatus =
  | "complete"
  | "review"
  | "missing"
  | "manual"
  | "ready"

export const CHECKLIST_STATUS_LABELS: Record<ChecklistStatus, string> = {
  complete: "Complete",
  review: "Needs review",
  missing: "Required",
  manual: "Manual review required",
  ready: "Ready",
}

export const FLOW_CHECKLIST: { label: string; hint: string; status: ChecklistStatus }[] = [
  { label: "Bank account", hint: "Chase · ending 4302, verified", status: "complete" },
  { label: "Bank statements", hint: "3 retrieved via bank connection", status: "complete" },
  { label: "Business information", hint: "EIN required", status: "review" },
  { label: "Owner information", hint: "Date of birth and SSN required", status: "missing" },
  { label: "Processing information", hint: "Ready to complete", status: "ready" },
  { label: "Supporting documents", hint: "2 documents required", status: "missing" },
  { label: "Pricing and agreements", hint: "Ready to review", status: "ready" },
  { label: "Signature", hint: "Available after review", status: "ready" },
  { label: "Submit", hint: "Unlocks when sections are complete", status: "ready" },
]

/* ---------- 11 · Supporting documents ---------- */
export type DocState = "required" | "uploaded" | "retrieved" | "replace"

export const DOC_STATE_LABELS: Record<DocState, string> = {
  required: "Required",
  uploaded: "Uploaded",
  retrieved: "Retrieved from bank",
  replace: "Needs replacement",
}

export const FLOW_DOCUMENTS: { id: string; label: string; hint: string; state: DocState }[] = [
  { id: "bank-statements", label: "Last 3 bank statements", hint: "Chase · via bank connection", state: "retrieved" },
  { id: "processing-statements", label: "Processing statements", hint: "Last 3 months, if you process today", state: "required" },
  { id: "drivers-license", label: "Driver's license", hint: "Owner · demo upload", state: "uploaded" },
  { id: "business-license", label: "Additional requested document", hint: "Business license — image was unclear", state: "replace" },
]

/* ---------- 12 · Review pricing and agreements ---------- */
export const FLOW_PRICING = {
  plan: "Standard Retail",
  rows: [
    { label: "Pricing type", value: "Interchange-plus" },
    { label: "Discount rate", value: "0.30% + $0.10" },
    { label: "Monthly fee", value: "$9.95" },
    { label: "Processor", value: "Fiserv" },
  ],
  documents: [
    { label: "Merchant Processing Agreement", meta: "PDF · 14 pages" },
    { label: "Pricing Schedule", meta: "PDF · 2 pages" },
    { label: "Personal Guaranty", meta: "PDF · 3 pages" },
  ],
  acknowledgements: [
    { id: "pricing-schedule", label: "I have reviewed the pricing schedule." },
    { id: "merchant-processing-agreement", label: "I agree to the Merchant Processing Agreement." },
    { id: "personal-guaranty", label: "I agree to the Personal Guaranty." },
  ],
}

/* ---------- 13 · Adopt and sign (placeholder ceremony) ---------- */
export const FLOW_SIGN = {
  consent:
    "I agree to use electronic records and signatures for this application.",
  signerName: "Marcus Chen",
  signerRole: "Owner · Authorized signer",
  adoptedStyle: "Marcus Chen",
  typedPlaceholder: "Type your full legal name",
  note:
    "Typed signature adoption. No e-sign provider is connected — your application packet PDF is generated only after you submit.",
}

export const FLOW_DBA = {
  label: "DBA / trade name",
  helper:
    "A DBA or trade name is the name customers see if it differs from the legal business name.",
  noneLabel: "No, same as legal name",
  enteredLabel: "Yes, enter DBA",
  placeholder: "Bayside Coffee",
}

export const FLOW_TAX_ID = {
  label: "Business Tax ID",
  helper:
    "Choose EIN when the business has one. SSN is shown here only as local demo input for sole-proprietor cases.",
  einLabel: "EIN",
  ssnLabel: "SSN",
  einPlaceholder: "12-3456789",
  ssnPlaceholder: "XXX-XX-XXXX",
}

/* ---------- 14 · Final submit review ---------- */
export const FLOW_FINAL_REVIEW: { label: string; state: "done" | "pending" }[] = [
  { label: "Bank verified", state: "done" },
  { label: "Statements and documents complete", state: "done" },
  { label: "Business information complete", state: "done" },
  { label: "Owner information complete", state: "done" },
  { label: "Processing information complete", state: "done" },
  { label: "Pricing and agreement reviewed", state: "done" },
  { label: "Signature complete", state: "done" },
]

/* ---------- 15 · Submitted confirmation / artifacts ---------- */
export const FLOW_SUBMITTED = {
  heading: "Application submitted",
  body:
    "We've received your application and will follow up by email. You can download your copies below.",
  applicationId: "APP-4821",
  downloads: [
    "Download submitted application packet",
    "Download merchant copy",
  ],
  artifacts: [
    "Submitted application packet",
    "Merchant copy",
    "Bank statements retrieved via bank connection",
    "Uploaded supporting documents",
    "Signature certificate / audit trail",
  ],
}

// Selected business, owner, and processing fixtures used by the imported screens.

/* ---------- Business info ---------- */
export const V2_BUSINESS_FIELDS: FormField[] = [
  { label: "Legal business name", value: "Bayside Coffee Co.", status: "retrieved", span: "half" },
  { label: "DBA / trade name", value: "Bayside Coffee", span: "half" },
  { label: "Business structure", value: "LLC", span: "half" },
  { label: "Business tax ID (EIN)", value: "", placeholder: "12-3456789", status: "missing", span: "half" },
  { label: "Industry / MCC", value: "Coffee shop · 5812", span: "half" },
  { label: "Date established", value: "March 2019", span: "half" },
  {
    label: "Business address",
    value: "1200 Harbor Blvd, San Francisco, CA 94103",
    status: "review",
    span: "full",
  },
  { label: "Business email", value: "marcus@baysidecoffee.example", status: "confirmed", span: "half" },
  { label: "Business phone", value: "(415) 555-0142", status: "review", span: "half" },
  { label: "Website", value: "baysidecoffee.example", span: "full" },
]

/* ---------- Owner info, grouped into calm sections ---------- */
export type OwnerSection = {
  id: string
  heading: string
  fields: FormField[]
}

export const V2_OWNER_SECTIONS: OwnerSection[] = [
  {
    id: "details",
    heading: "Owner details",
    fields: [
      { label: "Legal first name", value: "Marcus", status: "retrieved", span: "half" },
      { label: "Legal last name", value: "Chen", status: "retrieved", span: "half" },
      { label: "Title", value: "Owner", span: "half" },
      { label: "Ownership percentage", value: "100%", span: "half" },
    ],
  },
  {
    id: "residential",
    heading: "Residential address",
    fields: [
      {
        label: "Residential address",
        value: "48 Marina Green Dr, San Francisco, CA 94123",
        span: "full",
      },
    ],
  },
  {
    id: "identity",
    heading: "Identity verification",
    fields: [
      { label: "Date of birth", value: "", placeholder: "MM / DD / YYYY", span: "half" },
      {
        label: "Social Security number",
        value: "",
        placeholder: "XXX-XX-XXXX",
        hint: "Encrypted and used only to verify your identity.",
        span: "half",
      },
    ],
  },
  {
    id: "contact",
    heading: "Contact",
    fields: [
      { label: "Email", value: "marcus@baysidecoffee.example", status: "confirmed", span: "half" },
      { label: "Phone", value: "(415) 555-0187", status: "review", span: "half" },
    ],
  },
]

/* ---------- Processing info ---------- */
export const V2_PROCESSING_FIELDS: FormField[] = [
  { label: "Estimated monthly volume", value: "$42,000", span: "half" },
  { label: "Average ticket", value: "$18", span: "half" },
  { label: "Highest ticket", value: "$250", span: "half" },
  { label: "Estimated annual volume", value: "$504,000", span: "half" },
]

export type SalesMethodV2 = { id: string; label: string; value: number }

export const V2_SALES_METHODS: SalesMethodV2[] = [
  { id: "card-present", label: "Card present / in person", value: 80 },
  { id: "online", label: "Online / e-commerce", value: 15 },
  { id: "moto", label: "Phone / mail order", value: 5 },
]

export const V2_PROCESSING_DETAILS: {
  label: string
  value: string
  minHeight?: string
}[] = [
  { label: "Delivery timing", value: "Same day — goods delivered at point of sale" },
  {
    label: "Refund policy",
    value: "Refunds within 14 days with receipt. Store credit after 14 days.",
    minHeight: "min-h-[76px]",
  },
  {
    label: "Products and services description",
    value:
      "Specialty coffee, espresso drinks, and fresh pastries sold in-store and for local pickup. Retail bags of roasted beans and branded merchandise.",
    minHeight: "min-h-[112px]",
  },
]

/* Neutral autocomplete copy (no Google / USPS branding) */
export const AUTOCOMPLETE = {
  placeholder: "Start typing an address…",
  suggestedLabel: "Suggested address",
  verifiedLabel: "Verified address",
  useLabel: "Use this address",
  suggestion: "1200 Harbor Blvd, San Francisco, CA 94103",
}
