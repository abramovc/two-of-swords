"use client"

import { Check, FileText, PenLine } from "lucide-react"

import { cn } from "@/lib/utils"

import { usePacketV2Demo } from "./packet-v2-demo-context"
import { AddressField, TextField } from "./packet-v2-fields"
import {
  CHECKLIST_STATUS_LABELS,
  DOC_STATE_LABELS,
  FLOW_DBA,
  FLOW_DOCUMENTS,
  FLOW_PRICING,
  FLOW_SIGN,
  FLOW_TAX_ID,
  type ChecklistStatus,
  type DocState,
  type FormField,
} from "../fixtures/selected-flow"
import {
  getFinalReviewRows,
  type PacketV2ChecklistRow,
} from "../fixtures/demo-completion"

export const STATUS_TONE: Record<ChecklistStatus, string> = {
  complete: "text-teal-700 bg-teal-50 border-teal-200",
  ready: "text-slate-500 bg-slate-50 border-slate-200",
  review: "text-amber-700 bg-amber-50 border-amber-200",
  missing: "text-amber-700 bg-amber-50 border-amber-200",
  manual: "text-amber-800 bg-amber-100/70 border-amber-300",
}

const DOC_TONE: Record<DocState, string> = {
  retrieved: "text-teal-700 bg-teal-50 border-teal-200",
  uploaded: "text-teal-700 bg-teal-50 border-teal-200",
  required: "text-amber-700 bg-amber-50 border-amber-200",
  replace: "text-amber-800 bg-amber-100/70 border-amber-300",
}

export function PacketV2StatusPill({ status }: { status: ChecklistStatus }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
        STATUS_TONE[status],
      )}
    >
      {CHECKLIST_STATUS_LABELS[status]}
    </span>
  )
}

function SoftToggle({
  active,
  children,
  onClick,
}: {
  active: boolean
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
        active
          ? "border-teal-300 bg-teal-50 text-teal-800"
          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800",
      )}
    >
      {active && <Check className="h-3.5 w-3.5" />}
      {children}
    </button>
  )
}

export function PacketV2EditableFieldGrid({
  fields,
  values,
  onChange,
}: {
  fields: FormField[]
  values: Record<string, string>
  onChange: (fieldLabel: string, value: string) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
      {fields.map((field) => {
        const value = values[field.label] ?? field.value
        const full = field.span === "full"
        const isAddress = field.label.toLowerCase().includes("address")

        return (
          <div key={field.label} className={full ? "sm:col-span-2" : ""}>
            {isAddress ? (
              <AddressField
                label={field.label}
                value={value}
                onChange={(nextValue) => onChange(field.label, nextValue)}
                onVerify={(nextValue) => onChange(field.label, nextValue)}
                attempted={field.status === "missing"}
              />
            ) : (
              <TextField
                label={field.label}
                placeholder={field.placeholder}
                value={value}
                onChange={(nextValue) => onChange(field.label, nextValue)}
                attempted={field.status === "missing"}
              />
            )}
            {field.hint && (
              <p className="mt-1 text-[11px] text-slate-400">{field.hint}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function PacketV2DbaField() {
  const demo = usePacketV2Demo()

  if (!demo) {
    return null
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
      <p className="text-[13px] font-medium text-slate-700">{FLOW_DBA.label}</p>
      <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
        {FLOW_DBA.helper}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <SoftToggle
          active={demo.completion.dba.mode === "none"}
          onClick={() => demo.setDba({ mode: "none" })}
        >
          {FLOW_DBA.noneLabel}
        </SoftToggle>
        <SoftToggle
          active={demo.completion.dba.mode === "entered"}
          onClick={() =>
            demo.setDba({
              mode: "entered",
              value:
                demo.completion.dba.mode === "entered"
                  ? demo.completion.dba.value
                  : "",
            })
          }
        >
          {FLOW_DBA.enteredLabel}
        </SoftToggle>
      </div>
      {demo.completion.dba.mode === "entered" && (
        <div className="mt-3">
          <TextField
            label="DBA name"
            placeholder={FLOW_DBA.placeholder}
            value={demo.completion.dba.value}
            onChange={(value) => demo.setDba({ mode: "entered", value })}
          />
        </div>
      )}
    </div>
  )
}

export function PacketV2TaxIdField() {
  const demo = usePacketV2Demo()

  if (!demo) {
    return null
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
      <p className="text-[13px] font-medium text-slate-700">{FLOW_TAX_ID.label}</p>
      <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
        {FLOW_TAX_ID.helper}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <SoftToggle
          active={demo.completion.taxId.type === "ein"}
          onClick={() =>
            demo.setTaxId({ type: "ein", value: demo.completion.taxId.value })
          }
        >
          {FLOW_TAX_ID.einLabel}
        </SoftToggle>
        <SoftToggle
          active={demo.completion.taxId.type === "ssn"}
          onClick={() =>
            demo.setTaxId({ type: "ssn", value: demo.completion.taxId.value })
          }
        >
          {FLOW_TAX_ID.ssnLabel}
        </SoftToggle>
      </div>
      {demo.completion.taxId.type !== "unanswered" && (
        <div className="mt-3">
          <TextField
            label={demo.completion.taxId.type === "ein" ? "EIN" : "SSN"}
            placeholder={
              demo.completion.taxId.type === "ein"
                ? FLOW_TAX_ID.einPlaceholder
                : FLOW_TAX_ID.ssnPlaceholder
            }
            value={demo.completion.taxId.value}
            onChange={(value) =>
              demo.setTaxId({ type: demo.completion.taxId.type, value })
            }
          />
        </div>
      )}
    </div>
  )
}

export function PacketV2DocumentsList({
  columns = false,
}: {
  columns?: boolean
}) {
  const demo = usePacketV2Demo()

  return (
    <div className={cn("space-y-3", columns && "sm:grid sm:grid-cols-2 sm:gap-4 sm:space-y-0")}>
      {FLOW_DOCUMENTS.map((doc) => {
        const state = demo?.completion.documents[doc.id] ?? doc.state
        const done = state === "retrieved" || state === "uploaded"
        const nextState = state === "uploaded" ? "replace" : "uploaded"

        return (
          <div key={doc.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div>
                  <p className="text-[14px] font-medium text-slate-800">{doc.label}</p>
                  <p className="mt-0.5 text-[12px] text-slate-400">{doc.hint}</p>
                </div>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                  DOC_TONE[state],
                )}
              >
                {DOC_STATE_LABELS[state]}
              </span>
            </div>
            {state !== "retrieved" && (
              <button
                type="button"
                onClick={() => demo?.setDocumentState(doc.id, nextState)}
                className={cn(
                  "mt-3 w-full rounded-lg border border-dashed py-2.5 text-[13px] font-medium transition-colors",
                  done
                    ? "border-slate-300 text-slate-500 hover:border-amber-300 hover:text-amber-700"
                    : "border-slate-300 text-slate-600 hover:border-teal-400 hover:text-teal-700",
                )}
              >
                {done
                  ? "Mark needs replacement"
                  : state === "replace"
                    ? "Replace document"
                    : "Upload document"}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function PacketV2AgreementList({ framed = false }: { framed?: boolean }) {
  const demo = usePacketV2Demo()

  const content = (
    <div className="space-y-2.5">
      {FLOW_PRICING.acknowledgements.map((acknowledgement) => {
        const checked = Boolean(demo?.completion.agreements[acknowledgement.id])

        return (
          <button
            key={acknowledgement.id}
            type="button"
            onClick={() => demo?.toggleAgreement(acknowledgement.id)}
            className="flex w-full items-start gap-2.5 text-left"
          >
            <span
              className={cn(
                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                checked
                  ? "border-teal-500 bg-teal-50 text-teal-700"
                  : "border-slate-300 bg-white",
              )}
            >
              {checked && <Check className="h-3 w-3" />}
            </span>
            <span className="text-[13px] leading-relaxed text-slate-600">
              {acknowledgement.label}
            </span>
          </button>
        )
      })}
    </div>
  )

  if (!framed) {
    return content
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5">
      <p className="text-[12px] font-medium text-slate-500">Acknowledgements</p>
      <div className="mt-3">{content}</div>
    </div>
  )
}

export function PacketV2SignatureAdoption() {
  const demo = usePacketV2Demo()
  const signature = demo?.completion.signature
  const typedName = signature?.typedName ?? FLOW_SIGN.signerName
  const adopted = Boolean(signature?.adopted)

  return (
    <>
      <button
        type="button"
        onClick={() => demo?.updateSignature({ consent: !signature?.consent })}
        className="mt-6 flex items-start gap-2.5 text-left"
      >
        <span
          className={cn(
            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
            signature?.consent
              ? "border-teal-500 bg-teal-50 text-teal-700"
              : "border-slate-300 bg-white",
          )}
        >
          {signature?.consent && <Check className="h-3 w-3" />}
        </span>
        <span className="text-[13px] leading-relaxed text-slate-600">
          {FLOW_SIGN.consent}
        </span>
      </button>

      <div className="mt-5">
        <label className="text-[13px] font-medium text-slate-600">Signer name</label>
        <div className="mt-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-[15px] text-slate-800">
          {FLOW_SIGN.signerName}
        </div>
        <p className="mt-1 text-[12px] text-slate-400">{FLOW_SIGN.signerRole}</p>
      </div>

      <div className="mt-5">
        <TextField
          label="Type your full legal name"
          placeholder={FLOW_SIGN.typedPlaceholder}
          value={typedName}
          onChange={(value) => demo?.updateSignature({ typedName: value, adopted: false })}
        />
      </div>

      <div className="mt-5">
        <label className="text-[13px] font-medium text-slate-600">Adopted signature</label>
        <div
          className={cn(
            "mt-1.5 flex items-center justify-between gap-3 rounded-lg border px-4 py-5",
            adopted
              ? "border-teal-200 bg-teal-50/50"
              : "border-slate-200 bg-slate-50/60",
          )}
        >
          <span className="font-[family-name:var(--font-fraunces)] text-[26px] italic text-slate-800">
            {typedName || FLOW_SIGN.adoptedStyle}
          </span>
          <PenLine className="h-4 w-4 text-slate-400" />
        </div>
        <button
          type="button"
          onClick={demo?.adoptSignature}
          className="mt-3 rounded-lg border border-teal-600 px-3 py-2 text-[13px] font-medium text-teal-700 transition-colors hover:bg-teal-50"
        >
          Adopt typed signature
        </button>
        <p className="mt-1.5 text-[12px] text-slate-400">{FLOW_SIGN.note}</p>
      </div>
    </>
  )
}

export function PacketV2FinalReviewRows() {
  const demo = usePacketV2Demo()
  const rows = demo ? getFinalReviewRows(demo.completion) : []

  return (
    <ul className="mt-6 space-y-2.5 sm:mt-8 sm:grid sm:grid-cols-2 sm:gap-2.5 sm:space-y-0">
      {rows.map((row) => {
        const complete = row.status === "complete"

        return (
          <li
            key={row.label}
            className={cn(
              "flex items-start gap-3 rounded-lg border bg-white px-3.5 py-3",
              complete ? "border-slate-200" : "border-amber-200 bg-amber-50/30",
            )}
          >
            {complete ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
            ) : (
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-400" />
            )}
            <span>
              <span className="block text-[14px] text-slate-700">{row.label}</span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                {row.hint}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function countCompleteRows(rows: PacketV2ChecklistRow[]) {
  return rows.filter((row) => row.status === "complete").length
}
