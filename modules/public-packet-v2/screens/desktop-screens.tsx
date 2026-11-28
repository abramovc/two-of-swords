"use client"

import {
  Lock,
  ArrowRight,
  Check,
  Loader2,
  Building2,
  AlertCircle,
  ShieldCheck,
  FileText,
  Download,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { PacketV2AccountSelection } from "../components/packet-v2-account-selection"
import { usePacketV2Demo } from "../components/packet-v2-demo-context"
import {
  countCompleteRows,
  PacketV2AgreementList,
  PacketV2DbaField,
  PacketV2DocumentsList,
  PacketV2EditableFieldGrid,
  PacketV2FinalReviewRows,
  PacketV2SignatureAdoption,
  PacketV2StatusPill,
  PacketV2TaxIdField,
} from "../components/packet-v2-demo-completion-controls"
import { PacketV2Wordmark } from "../components/packet-v2-wordmark"
import { PHASES, type PhaseKey, type FormField } from "../fixtures/selected-flow"
import { DirectionalBlock } from "../components/packet-v2-directional-block"
import { SectionBreak, SalesMethodEditor } from "../components/packet-v2-sales-method-editor"
import {
  CONNECTION_OUTCOME_COPY,
  FLOW_BANK_SUMMARY,
  FLOW_CONNECT,
  FLOW_DIRECTIONAL,
  FLOW_FOUND_FIELDS,
  getFlowFoundFields,
  FLOW_PRICING,
  FLOW_MANUAL_REVIEW,
  FLOW_SUBMITTED,
  PACKET_V2_FAKE_ACCOUNTS,
  PLAID_WRAPPER_STATES,
  V2_BUSINESS_FIELDS,
  V2_OWNER_SECTIONS,
  V2_PROCESSING_DETAILS,
  V2_PROCESSING_FIELDS,
} from "../fixtures/selected-flow"
import { getChecklistRows } from "../fixtures/demo-completion"

/* ============================================================
   Desktop frame — merchant-facing, controlled content width.
   No internal sidebar; a slim top header carries the wordmark
   and the same Connect · Confirm · Complete · Submit progress.
   ============================================================ */

function PhaseProgress({ current }: { current: PhaseKey }) {
  const currentIndex = PHASES.findIndex((p) => p.key === current)
  return (
    <ol className="flex items-center gap-1.5 text-[11px]">
      {PHASES.map((phase, index) => {
        const isActive = index === currentIndex
        const isDone = index < currentIndex
        return (
          <li key={phase.key} className="flex items-center gap-1.5">
            <span
              className={cn(
                "tracking-wide transition-colors",
                isActive
                  ? "font-semibold text-teal-700"
                  : isDone
                    ? "text-slate-500"
                    : "text-slate-300",
              )}
            >
              {phase.label}
            </span>
            {index < PHASES.length - 1 && (
              <span className="text-slate-300" aria-hidden>
                ·
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

const WIDTH = {
  form: "max-w-xl",
  wide: "max-w-3xl",
} as const

function DesktopFrame({
  current,
  width = "form",
  children,
  primaryLabel,
  secondaryLabel,
  showBack = true,
}: {
  current: PhaseKey
  width?: keyof typeof WIDTH
  children: React.ReactNode
  primaryLabel?: string
  secondaryLabel?: string
  showBack?: boolean
}) {
  const demo = usePacketV2Demo()

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* browser chrome */}
      <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
        <div className="ml-3 flex-1 rounded-md border border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-400">
          secure.example.invalid/apply
        </div>
      </div>

      {/* app header */}
      <header className="flex items-center justify-between border-b border-slate-200/70 px-8 py-4">
        <PacketV2Wordmark />
        <PhaseProgress current={current} />
      </header>

      {/* content */}
      <div className="px-8 py-10">
        <div className={cn("mx-auto", WIDTH[width])}>{children}</div>
      </div>

      {/* footer actions */}
      {primaryLabel && (
        <div className="border-t border-slate-200 bg-slate-50/40 px-8 py-4">
          <div className={cn("mx-auto flex items-center justify-between gap-3", WIDTH[width])}>
            {showBack ? (
              <button
                type="button"
                onClick={demo?.goPreviousStep}
                disabled={demo?.currentStep === 0}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Back
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2.5">
              {secondaryLabel && (
                <button
                  type="button"
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
                >
                  {secondaryLabel}
                </button>
              )}
              <button
                type="button"
                onClick={demo?.goNextStep}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
              >
                {primaryLabel}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function DHeader({
  eyebrow,
  heading,
  intro,
}: {
  eyebrow: string
  heading: string
  intro?: string
}) {
  return (
    <div className="max-w-lg">
      <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-teal-700">
        {eyebrow}
      </p>
      <h2 className="mt-2.5 text-balance font-[family-name:var(--font-fraunces)] text-[30px] font-light leading-[1.1] tracking-tight text-slate-900">
        {heading}
      </h2>
      {intro && (
        <p className="mt-3 text-pretty text-[15px] leading-relaxed text-slate-500">
          {intro}
        </p>
      )}
    </div>
  )
}

/* Desktop field — respects half/full span so fields are never stretched
   edge to edge. Metadata is slightly more visible than mobile but restrained. */
function DesktopField({ field }: { field: FormField }) {
  const needsAttention = field.status === "missing"
  const isEmpty = !field.value
  const isSensitive =
    field.label === "Social Security number" || field.label === "Date of birth"

  return (
    <div className={field.span === "full" ? "sm:col-span-2" : ""}>
      <label className="text-[12px] font-medium text-slate-500">{field.label}</label>
      <div
        className={cn(
          "mt-1.5 rounded-lg border bg-white px-3.5 py-2.5 text-[14px]",
          isEmpty ? "text-slate-400" : "text-slate-800",
          needsAttention ? "border-amber-300 bg-amber-50/40" : "border-slate-200",
        )}
      >
        {field.value || field.placeholder}
      </div>
      {needsAttention ? (
        <p className="mt-1 text-[11px] text-amber-600">Required to continue</p>
      ) : (
        isSensitive &&
        field.hint && <p className="mt-1 text-[11px] text-slate-400">{field.hint}</p>
      )}
    </div>
  )
}

function DesktopFieldGrid({ fields }: { fields: FormField[] }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
      {fields.map((field) => (
        <DesktopField key={field.label} field={field} />
      ))}
    </div>
  )
}

/* ---------- 1 · Start / connect bank ---------- */
export function DesktopStart() {
  const demo = usePacketV2Demo()

  if (
    demo?.connectionState === "opening" ||
    demo?.connectionState === "returning" ||
    demo?.connectionState === "setup"
  ) {
    return <DesktopPlaidWrapper />
  }

  if (
    demo?.connectionState === "failed" ||
    demo?.connectionState === "cancelled" ||
    demo?.connectionState === "unsupported"
  ) {
    return <DesktopManualReview />
  }

  return (
    <DesktopFrame current="connect">
      <div className="mx-auto max-w-md text-center">
        <DHeaderCentered
          eyebrow={FLOW_CONNECT.eyebrow}
          heading={FLOW_CONNECT.heading}
          intro={FLOW_CONNECT.body}
        />
        <button
          type="button"
          onClick={demo?.startFakeConnection}
          className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
        >
          <Lock className="h-4 w-4" />
          {FLOW_CONNECT.primary}
        </button>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <Lock className="h-3 w-3" />
          Secure connection powered by Plaid.
        </p>
      </div>
    </DesktopFrame>
  )
}

function DesktopPlaidWrapper() {
  const demo = usePacketV2Demo()
  const activeState = demo?.connectionState ?? "returning"
  const activeIndex = PLAID_WRAPPER_STATES.findIndex((state) => state.id === activeState)

  return (
    <DesktopFrame current="connect">
      <DHeaderCentered
        eyebrow="Connect"
        heading="Connecting securely"
        intro="You're being handed off to your bank. This is a placeholder for the secure connection — no institution search or credentials here."
      />
      <div className="mt-8 space-y-3">
        {PLAID_WRAPPER_STATES.map((state, index) => {
          const done = index < activeIndex
          const active = index === activeIndex

          return (
            <div
              key={state.id}
              className={cn(
                "flex items-start gap-3 rounded-xl border px-4 py-3.5",
                active ? "border-teal-200 bg-teal-50/50" : "border-slate-200 bg-white",
              )}
            >
              <span className="mt-0.5">
                {done ? (
                  <Check className="h-4 w-4 text-teal-600" />
                ) : active ? (
                  <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                ) : (
                  <span className="block h-4 w-4 rounded-full border border-slate-300" />
                )}
              </span>
              <div>
                <p
                  className={cn(
                    "text-[14px] font-medium",
                    active ? "text-teal-800" : done ? "text-slate-600" : "text-slate-400",
                  )}
                >
                  {state.label}
                </p>
                <p className="mt-0.5 text-[12px] text-slate-400">{state.detail}</p>
              </div>
            </div>
          )
        })}
      </div>
    </DesktopFrame>
  )
}

function DesktopManualReview() {
  const demo = usePacketV2Demo()
  const outcome =
    demo?.connectionState === "failed" ||
    demo?.connectionState === "cancelled" ||
    demo?.connectionState === "unsupported"
      ? CONNECTION_OUTCOME_COPY[demo.connectionState]
      : null

  return (
    <DesktopFrame current="connect">
      <DHeader
        eyebrow={FLOW_MANUAL_REVIEW.eyebrow}
        heading={outcome?.heading ?? FLOW_MANUAL_REVIEW.heading}
        intro={outcome?.body ?? FLOW_MANUAL_REVIEW.body}
      />
      <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <p className="text-[13px] leading-relaxed text-amber-800">
          {FLOW_MANUAL_REVIEW.note}
        </p>
      </div>
      <div className="mt-8 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={demo?.retryFakeConnection}
          className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
        >
          {FLOW_MANUAL_REVIEW.primary}
        </button>
        <button
          type="button"
          onClick={demo?.continueManualReview}
          className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
        >
          {FLOW_MANUAL_REVIEW.secondary}
        </button>
      </div>
    </DesktopFrame>
  )
}

function DHeaderCentered({
  eyebrow,
  heading,
  intro,
}: {
  eyebrow: string
  heading: string
  intro?: string
}) {
  return (
    <div>
      <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-teal-700">
        {eyebrow}
      </p>
      <h2 className="mt-2.5 text-balance font-[family-name:var(--font-fraunces)] text-[30px] font-light leading-[1.1] tracking-tight text-slate-900">
        {heading}
      </h2>
      {intro && (
        <p className="mt-3 text-pretty text-[15px] leading-relaxed text-slate-500">
          {intro}
        </p>
      )}
    </div>
  )
}

/* ---------- 2 · Bank connected summary (two-column: identity + facts) ---------- */
export function DesktopBankSummary() {
  return (
    <DesktopFrame current="connect" width="wide" primaryLabel="Continue">
      <DHeader
        eyebrow="Connect"
        heading="Bank connected"
        intro="Here's what we retrieved from your bank. You'll confirm the details next."
      />
      <div className="mt-8 grid gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100">
              <Building2 className="h-5 w-5 text-slate-500" />
            </span>
            <div>
              <p className="text-[15px] font-medium text-slate-800">
                {FLOW_BANK_SUMMARY.bankName}
              </p>
              <p className="text-[12px] text-slate-500">{FLOW_BANK_SUMMARY.account}</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="space-y-2.5">
            {FLOW_BANK_SUMMARY.facts.map((f) => (
              <div key={f.label} className="flex items-center gap-2.5">
                <Check className="h-4 w-4 shrink-0 text-teal-600" />
                <span className="text-[14px] text-slate-600">{f.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <PacketV2AccountSelection />
    </DesktopFrame>
  )
}

/* ---------- 3 · Confirm what Plaid found ---------- */
export function DesktopConfirmFound() {
  const demo = usePacketV2Demo()
  const selectedAccount = PACKET_V2_FAKE_ACCOUNTS.find(
    (account) => account.id === demo?.depositAccountId,
  )
  const fields = demo ? getFlowFoundFields(selectedAccount) : FLOW_FOUND_FIELDS

  return (
    <DesktopFrame current="confirm" primaryLabel="Confirm and continue">
      <DHeader
        eyebrow="Confirm · 1 of 2"
        heading="Confirm what we found"
        intro="We pulled these from your bank. Check that everything looks right before you continue."
      />
      <div className="mt-8">
        <DesktopFieldGrid fields={fields} />
      </div>
    </DesktopFrame>
  )
}

/* ---------- 4 · Confirm shared / separate values ---------- */
export function DesktopConfirmShared() {
  return (
    <DesktopFrame current="confirm" primaryLabel="Save and continue">
      <DHeader
        eyebrow="Confirm · 2 of 2"
        heading="Confirm a few details"
        intro="Tell us which details can be reused and which need a separate value."
      />
      <div className="mt-6 divide-y divide-slate-100">
        {FLOW_DIRECTIONAL.map((item) => (
          <DirectionalBlock key={item.id} item={item} />
        ))}
      </div>
    </DesktopFrame>
  )
}

/* ---------- 5 · Your application overview checklist (two-column) ---------- */
export function DesktopOverview() {
  const demo = usePacketV2Demo()
  const rows = demo ? getChecklistRows(demo.completion) : []
  const done = countCompleteRows(rows)
  return (
    <DesktopFrame current="complete" width="wide" primaryLabel="Continue where you left off">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        {/* Left: status context — the genuine two-column case */}
        <div>
          <DHeader eyebrow="Complete" heading="Your application" />
          <p className="mt-3 text-[15px] leading-relaxed text-slate-500">
            Finish each section below. You can jump in and out — progress is tracked locally for this demo.
          </p>
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <p className="text-[12px] font-medium text-slate-500">Progress</p>
            <p className="mt-1 text-[24px] font-light tabular-nums text-slate-900">
              {done}
              <span className="text-[15px] text-slate-400"> of {rows.length} complete</span>
            </p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-teal-600"
                style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }}
              />
            </div>
          </div>
        </div>

        {/* Right: the checklist */}
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-slate-800">{row.label}</p>
                <p className="mt-0.5 text-[12px] text-slate-400">{row.hint}</p>
              </div>
              <PacketV2StatusPill status={row.status} />
            </li>
          ))}
        </ul>
      </div>
    </DesktopFrame>
  )
}

/* ---------- 6 · Business information ---------- */
export function DesktopBusiness() {
  const demo = usePacketV2Demo()

  return (
    <DesktopFrame current="complete" primaryLabel="Save and continue">
      <DHeader
        eyebrow="Complete · 1 of 3"
        heading="Business information"
        intro="A few details about your business. This helps us set up your account correctly."
      />
      <div className="mt-8 space-y-5">
        {demo ? (
          <>
            <PacketV2EditableFieldGrid
              fields={V2_BUSINESS_FIELDS.filter(
                (field) =>
                  field.label !== "DBA / trade name" &&
                  !field.label.includes("tax ID"),
              )}
              values={demo.completion.businessFields}
              onChange={demo.updateBusinessField}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <PacketV2DbaField />
              <PacketV2TaxIdField />
            </div>
          </>
        ) : (
          <DesktopFieldGrid fields={V2_BUSINESS_FIELDS} />
        )}
      </div>
    </DesktopFrame>
  )
}

/* ---------- 7 · Owner information ---------- */
export function DesktopOwner() {
  const demo = usePacketV2Demo()

  return (
    <DesktopFrame current="complete" primaryLabel="Save and continue">
      <DHeader
        eyebrow="Complete · 2 of 3"
        heading="Owner information"
        intro="Tell us about the primary owner or authorized signer."
      />
      <div className="mt-8 space-y-8">
        {V2_OWNER_SECTIONS.map((section) => (
          <div key={section.id} className="space-y-4">
            <SectionBreak>{section.heading}</SectionBreak>
            {demo ? (
              <PacketV2EditableFieldGrid
                fields={section.fields}
                values={Object.fromEntries(
                  section.fields.map((field) => [
                    field.label,
                    demo.completion.ownerFields[`${section.id}:${field.label}`] ??
                      field.value,
                  ]),
                )}
                onChange={(fieldLabel, value) =>
                  demo.updateOwnerField(`${section.id}:${fieldLabel}`, value)
                }
              />
            ) : (
              <DesktopFieldGrid fields={section.fields} />
            )}
          </div>
        ))}
      </div>
    </DesktopFrame>
  )
}

/* ---------- 8 · Processing information ---------- */
export function DesktopProcessing() {
  const demo = usePacketV2Demo()

  return (
    <DesktopFrame current="complete" primaryLabel="Save and continue">
      <DHeader
        eyebrow="Complete · 3 of 3"
        heading="Processing information"
        intro="This helps us understand how your business accepts payments."
      />
      <div className="mt-8">
        {demo ? (
          <PacketV2EditableFieldGrid
            fields={V2_PROCESSING_FIELDS}
            values={demo.completion.processingFields}
            onChange={demo.updateProcessingField}
          />
        ) : (
          <DesktopFieldGrid fields={V2_PROCESSING_FIELDS} />
        )}
      </div>
      <div className="mt-8">
        <SalesMethodEditor
          values={demo?.completion.salesMethods}
          onChange={demo?.updateSalesMethod}
        />
      </div>
      <div className="mt-8 space-y-5">
        {V2_PROCESSING_DETAILS.map((d) => (
          <div key={d.label}>
            <label className="text-[13px] font-medium text-slate-600">{d.label}</label>
            <div
              className={cn(
                "mt-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-[14px] leading-relaxed text-slate-700",
                d.minHeight,
              )}
            >
              {demo ? (
                <textarea
                  value={demo.completion.processingFields[d.label] ?? d.value}
                  onChange={(event) =>
                    demo.updateProcessingField(d.label, event.target.value)
                  }
                  className="min-h-[inherit] w-full resize-none bg-transparent outline-none"
                />
              ) : (
                d.value
              )}
            </div>
          </div>
        ))}
      </div>
    </DesktopFrame>
  )
}

/* ---------- 9 · Supporting documents ---------- */
export function DesktopDocuments() {
  return (
    <DesktopFrame current="complete" width="wide" primaryLabel="Save and continue">
      <DHeader
        eyebrow="Complete · documents"
        heading="Supporting documents"
        intro="We retrieved what we could from your bank. Add the remaining items below."
      />
      <div className="mt-8">
        <PacketV2DocumentsList columns />
      </div>
    </DesktopFrame>
  )
}

/* ---------- 10 · Review pricing and agreements (two-column) ---------- */
export function DesktopPricing() {
  return (
    <DesktopFrame current="submit" width="wide" primaryLabel="Agree and continue">
      <DHeader
        eyebrow="Submit"
        heading="Review pricing and agreements"
        intro="Here's your plan and the agreements that apply. Review each before signing."
      />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              {FLOW_PRICING.plan}
            </p>
            <dl className="mt-3 space-y-2.5">
              {FLOW_PRICING.rows.map((r) => (
                <div key={r.label} className="flex items-center justify-between gap-3">
                  <dt className="text-[13px] text-slate-500">{r.label}</dt>
                  <dd className="text-[13px] font-medium tabular-nums text-slate-800">{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="space-y-2">
            {FLOW_PRICING.documents.map((d) => (
              <button
                key={d.label}
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-left transition-colors hover:border-slate-300"
              >
                <span className="flex items-center gap-2.5">
                  <FileText className="h-4 w-4 text-slate-400" />
                  <span className="text-[14px] text-slate-700">{d.label}</span>
                </span>
                <span className="text-[11px] text-slate-400">{d.meta}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5">
          <p className="text-[12px] font-medium text-slate-500">Acknowledgements</p>
          <div className="mt-3 space-y-3">
            <PacketV2AgreementList />
          </div>
        </div>
      </div>
    </DesktopFrame>
  )
}

/* ---------- 11 · Adopt and sign (typed adoption only) ---------- */
export function DesktopSign() {
  return (
    <DesktopFrame current="submit" primaryLabel="Apply signature">
      <DHeader
        eyebrow="Submit"
        heading="Adopt and sign"
        intro="Review, type your name to adopt a signature, and apply it to your application."
      />

      <PacketV2SignatureAdoption />
    </DesktopFrame>
  )
}

/* ---------- 12 · Final submit review ---------- */
export function DesktopFinalReview() {
  return (
    <DesktopFrame current="submit" width="wide" primaryLabel="Submit application">
      <DHeader
        eyebrow="Submit"
        heading="You're ready to submit"
        intro="Review the local demo statuses below. You can submit the prototype even if some items still need review."
      />
      <PacketV2FinalReviewRows />
    </DesktopFrame>
  )
}

/* ---------- 13 · Application submitted (artifacts) ---------- */
export function DesktopSubmitted() {
  return (
    <DesktopFrame current="submit" width="wide">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50">
            <ShieldCheck className="h-6 w-6 text-teal-600" />
          </div>
          <h2 className="mt-4 text-balance font-[family-name:var(--font-fraunces)] text-[30px] font-light leading-[1.1] tracking-tight text-slate-900">
            {FLOW_SUBMITTED.heading}
          </h2>
          <p className="mt-3 text-pretty text-[15px] leading-relaxed text-slate-500">
            {FLOW_SUBMITTED.body}
          </p>
          <p className="mt-2 text-[12px] text-slate-400">
            Reference {FLOW_SUBMITTED.applicationId}
          </p>
          <div className="mt-6 space-y-2.5">
            {FLOW_SUBMITTED.downloads.map((label, i) => (
              <button
                key={label}
                type="button"
                className={cn(
                  "flex w-full items-center justify-center gap-2 rounded-lg py-3 text-sm font-medium transition-colors",
                  i === 0
                    ? "bg-teal-700 text-white hover:bg-teal-800"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                <Download className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-5">
          <SectionBreak>Included in your packet</SectionBreak>
          <ul className="mt-4 space-y-3">
            {FLOW_SUBMITTED.artifacts.map((a) => (
              <li key={a} className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="text-[13px] text-slate-600">{a}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
            Your application packet PDF is generated after submission — this is the
            only point a document is produced.
          </p>
        </div>
      </div>
    </DesktopFrame>
  )
}
