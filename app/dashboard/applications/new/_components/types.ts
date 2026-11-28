/* ──────────────────────────────────────────────────────────────────────
 * Shared types + labels for the New Application launcher.
 *
 * REFERENCE ONLY: these unions describe the *visual* states of the polished
 * layout. When porting into the real app, map them onto the existing domain
 * model — do not treat them as the source of truth.
 * ──────────────────────────────────────────────────────────────────────── */

export type Pkg = "standard" | "fiserv"
export type Mode = "individual" | "reusable"
export type Pricing = "ic_plus" | "surcharge" | "flat_rate"
export type ChoiceKind = "standard" | "fiserv" | "reusable" | "individual"

export type Status = { label: string; tone: "done" | "needed" }

export const FULL_STANDARD_APPLICATION_LABEL = "Full Standard Application"
export const FULL_STANDARD_APPLICATION_HELPER = "Required to submit an application."

/* Exact recap title for what the user is creating. */
export function recapTitle(pkg: Pkg, mode: Mode) {
  if (pkg === "fiserv" && mode === "individual") return "Full Standard Application individual packet"
  if (pkg === "fiserv" && mode === "reusable") return "Full Standard Application reusable online form"
  if (pkg === "standard" && mode === "individual") return "Standard PreApplication packet"
  return "Standard PreApplication reusable online form"
}

export function primaryActionLabel(_pkg: Pkg, mode: Mode) {
  return mode === "reusable" ? "Create online form" : "Create packet"
}

/* ──────────────────────────────────────────────────────────────────────
 * PLACEHOLDER PRICING FIELDS — VISUAL REFERENCE ONLY.
 *
 * These lists exist purely to render a realistic-looking pricing grid in the
 * concept. They are NOT the Fiserv v2 pricing contract / schema. The real
 * implementation must use the app's existing pricing structure and ignore
 * these arrays.
 * ──────────────────────────────────────────────────────────────────────── */
export const BASE_PRICING_FIELDS = [
  "Qualified rate (%)",
  "Mid-qualified rate (%)",
  "Non-qualified rate (%)",
  "Per-transaction fee ($)",
  "Monthly fee ($)",
  "Statement fee ($)",
  "PCI fee ($)",
  "Batch fee ($)",
  "Gateway fee ($)",
]

export const ADVANCED_PRICING_FIELDS = [
  "AVS fee ($)",
  "Chargeback fee ($)",
  "Retrieval fee ($)",
  "Annual fee ($)",
  "Monthly minimum ($)",
  "Debit transaction fee ($)",
  "AMEX rate (%)",
  "AMEX per-transaction fee ($)",
  "Voice authorization fee ($)",
  "Setup fee ($)",
  "Early termination fee ($)",
  "Wireless fee ($)",
  "IRS reporting fee ($)",
  "NSF fee ($)",
  "Address verification fee ($)",
]
