import {
  CHECKLIST_STATUS_LABELS,
  FLOW_DOCUMENTS,
  FLOW_PRICING,
  type ChecklistStatus,
  type DocState,
  V2_BUSINESS_FIELDS,
  V2_OWNER_SECTIONS,
  V2_PROCESSING_DETAILS,
  V2_PROCESSING_FIELDS,
  V2_SALES_METHODS,
} from "./selected-flow"

export type RelationshipDecision =
  | { mode: "unanswered" }
  | { mode: "reuse"; value: string }
  | { mode: "separate"; value: string }
  | { mode: "shared"; value: string }
  | { mode: "separate-pair"; firstValue: string; secondValue: string }

export type DbaState =
  | { mode: "unanswered" }
  | { mode: "none" }
  | { mode: "entered"; value: string }

export type TaxIdState = {
  type: "unanswered" | "ein" | "ssn"
  value: string
}

export type PacketV2CompletionState = {
  relationships: Record<string, RelationshipDecision>
  businessFields: Record<string, string>
  ownerFields: Record<string, string>
  processingFields: Record<string, string>
  salesMethods: Record<string, number>
  dba: DbaState
  taxId: TaxIdState
  documents: Record<string, DocState>
  agreements: Record<string, boolean>
  signature: {
    consent: boolean
    typedName: string
    adopted: boolean
  }
  submitted: boolean
}

export type PacketV2ChecklistRow = {
  label: string
  hint: string
  status: ChecklistStatus
}

export type PacketV2FinalReviewRow = {
  label: string
  hint: string
  status: ChecklistStatus
}

export const PACKET_V2_DOCUMENT_IDS = FLOW_DOCUMENTS.map((doc) => doc.id)
export const PACKET_V2_AGREEMENT_IDS = FLOW_PRICING.acknowledgements.map(
  (acknowledgement) => acknowledgement.id,
)

function keyedFieldValues(fields: { label: string; value: string }[]) {
  return Object.fromEntries(fields.map((field) => [field.label, field.value]))
}

function flattenOwnerFields() {
  return Object.fromEntries(
    V2_OWNER_SECTIONS.flatMap((section) =>
      section.fields.map((field) => [`${section.id}:${field.label}`, field.value]),
    ),
  )
}

function keyedProcessingValues() {
  return {
    ...keyedFieldValues(V2_PROCESSING_FIELDS),
    ...keyedFieldValues(V2_PROCESSING_DETAILS),
  }
}

export function createInitialCompletionState(): PacketV2CompletionState {
  return {
    relationships: {},
    businessFields: keyedFieldValues(V2_BUSINESS_FIELDS),
    ownerFields: flattenOwnerFields(),
    processingFields: keyedProcessingValues(),
    salesMethods: Object.fromEntries(
      V2_SALES_METHODS.map((method) => [method.id, method.value]),
    ),
    dba: { mode: "unanswered" },
    taxId: { type: "unanswered", value: "" },
    documents: Object.fromEntries(FLOW_DOCUMENTS.map((doc) => [doc.id, doc.state])),
    agreements: Object.fromEntries(
      FLOW_PRICING.acknowledgements.map((acknowledgement) => [
        acknowledgement.id,
        false,
      ]),
    ),
    signature: {
      consent: false,
      typedName: "",
      adopted: false,
    },
    submitted: false,
  }
}

function hasValue(value: string | undefined) {
  return Boolean(value?.trim())
}

function countCompleteDocuments(state: PacketV2CompletionState) {
  return Object.values(state.documents).filter(
    (docState) => docState === "uploaded" || docState === "retrieved",
  ).length
}

function countAcknowledgedAgreements(state: PacketV2CompletionState) {
  return Object.values(state.agreements).filter(Boolean).length
}

function allRelationshipsAnswered(state: PacketV2CompletionState) {
  return Object.values(state.relationships).some(
    (decision) => decision.mode !== "unanswered",
  )
}

export function getBusinessStatus(state: PacketV2CompletionState): ChecklistStatus {
  const hasDbaChoice = state.dba.mode !== "unanswered"
  const hasTaxChoice = state.taxId.type !== "unanswered" && hasValue(state.taxId.value)
  const hasLegalName = hasValue(state.businessFields["Legal business name"])

  if (hasDbaChoice && hasTaxChoice && hasLegalName) {
    return "complete"
  }

  return hasDbaChoice || hasTaxChoice ? "review" : "missing"
}

export function getOwnerStatus(state: PacketV2CompletionState): ChecklistStatus {
  const hasDob = hasValue(state.ownerFields["identity:Date of birth"])
  const hasOwnerSsn = hasValue(state.ownerFields["identity:Social Security number"])

  if (hasDob && hasOwnerSsn) {
    return "complete"
  }

  return hasDob || hasOwnerSsn ? "review" : "missing"
}

export function getProcessingStatus(
  state: PacketV2CompletionState,
): ChecklistStatus {
  const total = Object.values(state.salesMethods).reduce((sum, value) => sum + value, 0)
  const hasVolume = hasValue(state.processingFields["Estimated monthly volume"])

  if (total === 100 && hasVolume) {
    return "complete"
  }

  return "review"
}

export function getRelationshipsStatus(
  state: PacketV2CompletionState,
): ChecklistStatus {
  return allRelationshipsAnswered(state) ? "review" : "missing"
}

export function getDocumentsStatus(state: PacketV2CompletionState): ChecklistStatus {
  const complete = countCompleteDocuments(state)
  const total = Object.keys(state.documents).length

  if (complete === total) {
    return "complete"
  }

  return complete > 0 ? "review" : "missing"
}

export function getAgreementsStatus(state: PacketV2CompletionState): ChecklistStatus {
  const acknowledged = countAcknowledgedAgreements(state)
  const total = Object.keys(state.agreements).length

  if (acknowledged === total) {
    return "complete"
  }

  return acknowledged > 0 ? "review" : "ready"
}

export function getSignatureStatus(state: PacketV2CompletionState): ChecklistStatus {
  if (state.signature.consent && state.signature.adopted && hasValue(state.signature.typedName)) {
    return "complete"
  }

  return state.signature.consent || hasValue(state.signature.typedName)
    ? "review"
    : "ready"
}

export function getChecklistRows(
  state: PacketV2CompletionState,
): PacketV2ChecklistRow[] {
  const documentStatus = getDocumentsStatus(state)
  const agreementStatus = getAgreementsStatus(state)
  const signatureStatus = getSignatureStatus(state)
  const completeDocs = countCompleteDocuments(state)
  const acknowledged = countAcknowledgedAgreements(state)

  return [
    { label: "Bank account", hint: "Chase · ending 4302, verified", status: "complete" },
    { label: "Bank statements", hint: "3 retrieved via bank connection", status: "complete" },
    {
      label: "Shared details",
      hint:
        getRelationshipsStatus(state) === "missing"
          ? "Required to continue"
          : "Reuse choices saved locally",
      status: getRelationshipsStatus(state),
    },
    {
      label: "Business information",
      hint:
        getBusinessStatus(state) === "complete"
          ? "Business details ready"
          : "DBA and Tax ID choice needed",
      status: getBusinessStatus(state),
    },
    {
      label: "Owner information",
      hint:
        getOwnerStatus(state) === "complete"
          ? "Owner details ready"
          : "Date of birth and SSN required",
      status: getOwnerStatus(state),
    },
    {
      label: "Processing information",
      hint: "Local processing profile can be adjusted",
      status: getProcessingStatus(state),
    },
    {
      label: "Supporting documents",
      hint: `${completeDocs} of ${Object.keys(state.documents).length} demo items ready`,
      status: documentStatus,
    },
    {
      label: "Pricing and agreements",
      hint: `${acknowledged} of ${Object.keys(state.agreements).length} acknowledged`,
      status: agreementStatus,
    },
    {
      label: "Signature",
      hint:
        signatureStatus === "complete"
          ? "Typed signature adopted"
          : "Ready for typed signature",
      status: signatureStatus,
    },
    { label: "Submit", hint: "Demo submit remains available", status: "ready" },
  ]
}

export function getFinalReviewRows(
  state: PacketV2CompletionState,
): PacketV2FinalReviewRow[] {
  return getChecklistRows(state)
    .filter((row) => row.label !== "Submit")
    .map((row) => ({
      label: row.label,
      hint:
        row.status === "complete"
          ? CHECKLIST_STATUS_LABELS.complete
          : row.status === "ready"
            ? "Ready"
            : row.status === "review"
              ? "Needs review"
              : "Required to continue",
      status: row.status,
    }))
}
