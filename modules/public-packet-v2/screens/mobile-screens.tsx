"use client"

import {
  Lock,
  ArrowRight,
  Check,
  Loader2,
  Building2,
  ShieldCheck,
  FileText,
  Download,
  AlertCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { PacketV2MobilePhone } from "../components/packet-v2-mobile-phone"
import {
  MobileHeader,
  MobileEyebrow,
  MobileHeading,
  MobileFieldList,
  MobileActionBar,
  MobileSecureFooter,
} from "../components/packet-v2-mobile-primitives"
import { PacketV2AccountSelection } from "../components/packet-v2-account-selection"
import { usePacketV2Demo } from "../components/packet-v2-demo-context"
import {
  PacketV2AgreementList,
  PacketV2DbaField,
  PacketV2DocumentsList,
  PacketV2EditableFieldGrid,
  PacketV2FinalReviewRows,
  PacketV2SignatureAdoption,
  PacketV2StatusPill,
  PacketV2TaxIdField,
} from "../components/packet-v2-demo-completion-controls"
import { SectionBreak, SalesMethodEditor } from "../components/packet-v2-sales-method-editor"
import { DirectionalBlock } from "../components/packet-v2-directional-block"
import {
  CONNECTION_OUTCOME_COPY,
  FLOW_BANK_SUMMARY,
  FLOW_CONNECT,
  FLOW_DIRECTIONAL,
  FLOW_FOUND_FIELDS,
  getFlowFoundFields,
  FLOW_MANUAL_REVIEW,
  FLOW_PRICING,
  FLOW_SUBMITTED,
  PACKET_V2_FAKE_ACCOUNTS,
  PLAID_WRAPPER_STATES,
  V2_BUSINESS_FIELDS,
  V2_OWNER_SECTIONS,
  V2_PROCESSING_DETAILS,
  V2_PROCESSING_FIELDS,
} from "../fixtures/selected-flow"
import { getChecklistRows } from "../fixtures/demo-completion"

const BODY = "px-5 pt-5"

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-4 text-[15px] leading-relaxed text-slate-500 text-pretty">
      {children}
    </p>
  )
}

/* Single full-width primary action, anchored to the device bottom. */
function PrimaryBar({ label }: { label: string }) {
  const demo = usePacketV2Demo()

  return (
    <div className="absolute inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)]">
        <button
          type="button"
          onClick={demo?.goNextStep}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
        >
          {label}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

/* ---------- 1 · Start / connect bank ---------- */
export function StartScreen() {
  const demo = usePacketV2Demo()

  if (
    demo?.connectionState === "opening" ||
    demo?.connectionState === "returning" ||
    demo?.connectionState === "setup"
  ) {
    return <PlaidWrapperScreen />
  }

  if (
    demo?.connectionState === "failed" ||
    demo?.connectionState === "cancelled" ||
    demo?.connectionState === "unsupported"
  ) {
    return <ManualReviewScreen />
  }

  return (
    <PacketV2MobilePhone>
      <div className="flex h-full flex-col">
        <MobileHeader current="connect" />
        <div className={cn(BODY, "flex flex-1 flex-col")}>
          <MobileEyebrow>{FLOW_CONNECT.eyebrow}</MobileEyebrow>
          <MobileHeading>{FLOW_CONNECT.heading}</MobileHeading>
          <Intro>{FLOW_CONNECT.body}</Intro>

          <div className="mt-auto pb-6">
            <button
              type="button"
              onClick={demo?.startFakeConnection}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
            >
              <Lock className="h-4 w-4" />
              {FLOW_CONNECT.primary}
            </button>
            <div className="mt-4">
              <MobileSecureFooter />
            </div>
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 2 · Plaid connection placeholder (wrapper states only) ---------- */
export function PlaidWrapperScreen() {
  const demo = usePacketV2Demo()
  const activeState = demo?.connectionState ?? "returning"
  const activeIndex = PLAID_WRAPPER_STATES.findIndex((state) => state.id === activeState)
  return (
    <PacketV2MobilePhone>
      <div className="flex h-full flex-col">
        <MobileHeader current="connect" />
        <div className={cn(BODY, "flex flex-1 flex-col")}>
          <MobileEyebrow>Connect</MobileEyebrow>
          <MobileHeading>Connecting securely</MobileHeading>
          <Intro>
            You&apos;re being handed off to your bank. This is a placeholder for the
            secure Plaid connection — no institution search or credentials here.
          </Intro>

          <div className="mt-8 space-y-3">
            {PLAID_WRAPPER_STATES.map((s, i) => {
              const done = i < activeIndex
              const active = i === activeIndex
              return (
                <div
                  key={s.id}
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
                      {s.label}
                    </p>
                    <p className="mt-0.5 text-[12px] text-slate-400">{s.detail}</p>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mt-auto pb-6">
            <MobileSecureFooter />
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 3 · Bank connected summary ---------- */
export function BankSummaryScreen() {
  return (
    <PacketV2MobilePhone footer={<PrimaryBar label="Continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="connect" />
        <div className={BODY}>
          <MobileEyebrow>Connect</MobileEyebrow>
          <MobileHeading>Bank connected</MobileHeading>
          <Intro>Here&apos;s what we retrieved. You&apos;ll confirm the details next.</Intro>

          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <Building2 className="h-4.5 w-4.5 text-slate-500" />
              </span>
              <div>
                <p className="text-[15px] font-medium text-slate-800">
                  {FLOW_BANK_SUMMARY.bankName}
                </p>
                <p className="text-[12px] text-slate-500">{FLOW_BANK_SUMMARY.account}</p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
              {FLOW_BANK_SUMMARY.facts.map((f) => (
                <div key={f.label} className="flex items-center gap-2.5">
                  <Check className="h-4 w-4 shrink-0 text-teal-600" />
                  <span className="text-[14px] text-slate-600">{f.label}</span>
                </div>
              ))}
            </div>
          </div>

          <PacketV2AccountSelection />
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 4 · Unable to connect / manual review exception ---------- */
export function ManualReviewScreen() {
  const demo = usePacketV2Demo()
  const outcome =
    demo?.connectionState === "failed" ||
    demo?.connectionState === "cancelled" ||
    demo?.connectionState === "unsupported"
      ? CONNECTION_OUTCOME_COPY[demo.connectionState]
      : null

  return (
    <PacketV2MobilePhone>
      <div className="flex h-full flex-col">
        <MobileHeader current="connect" />
        <div className={cn(BODY, "flex flex-1 flex-col")}>
          <MobileEyebrow>{FLOW_MANUAL_REVIEW.eyebrow}</MobileEyebrow>
          <MobileHeading>{outcome?.heading ?? FLOW_MANUAL_REVIEW.heading}</MobileHeading>
          <Intro>{outcome?.body ?? FLOW_MANUAL_REVIEW.body}</Intro>

          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-[13px] leading-relaxed text-amber-800">
              {FLOW_MANUAL_REVIEW.note}
            </p>
          </div>

          <div className="mt-auto space-y-2.5 pb-6">
            <button
              type="button"
              onClick={demo?.retryFakeConnection}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800"
            >
              {FLOW_MANUAL_REVIEW.primary}
            </button>
            <button
              type="button"
              onClick={demo?.continueManualReview}
              className="w-full rounded-lg border border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              {FLOW_MANUAL_REVIEW.secondary}
            </button>
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 5 · Confirm what Plaid found — CONFIRM · 1 OF 2 ---------- */
export function ConfirmFoundScreen() {
  const demo = usePacketV2Demo()
  const selectedAccount = PACKET_V2_FAKE_ACCOUNTS.find(
    (account) => account.id === demo?.depositAccountId,
  )
  const fields = demo ? getFlowFoundFields(selectedAccount) : FLOW_FOUND_FIELDS

  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Confirm and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="confirm" />
        <div className={BODY}>
          <MobileEyebrow>Confirm · 1 of 2</MobileEyebrow>
          <MobileHeading>Confirm what we found</MobileHeading>
          <Intro>
            We pulled these from your bank. Check that everything looks right
            before you continue.
          </Intro>
          <div className="mt-6">
            <MobileFieldList fields={fields} />
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 6 · Confirm shared/separate values — CONFIRM · 2 OF 2 ---------- */
export function ConfirmSharedScreen() {
  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Save and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="confirm" />
        <div className={BODY}>
          <MobileEyebrow>Confirm · 2 of 2</MobileEyebrow>
          <MobileHeading>Confirm a few details</MobileHeading>
          <Intro>Tell us which details can be reused and which need a separate value.</Intro>
          <div className="mt-4 divide-y divide-slate-100">
            {FLOW_DIRECTIONAL.map((item) => (
              <DirectionalBlock key={item.id} item={item} />
            ))}
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 7 · Application overview checklist (hub) ---------- */
export function ChecklistScreen() {
  const demo = usePacketV2Demo()
  const rows = demo ? getChecklistRows(demo.completion) : []

  return (
    <PacketV2MobilePhone footer={<PrimaryBar label="Continue where you left off" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="complete" />
        <div className={BODY}>
          <MobileEyebrow>Complete</MobileEyebrow>
          <MobileHeading>Your application</MobileHeading>
          <Intro>Finish each section below. You can jump in and out — progress is tracked locally for this demo.</Intro>

          <ul className="mt-6 divide-y divide-slate-100">
            {rows.map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-slate-800">{row.label}</p>
                  <p className="mt-0.5 text-[12px] text-slate-400">{row.hint}</p>
                </div>
                <PacketV2StatusPill status={row.status} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 8 · Business information — COMPLETE · 1 OF 3 ---------- */
export function BusinessScreen() {
  const demo = usePacketV2Demo()

  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Save and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="complete" />
        <div className={BODY}>
          <MobileEyebrow>Complete · 1 of 3</MobileEyebrow>
          <MobileHeading>Business information</MobileHeading>
          <Intro>A few details about your business. This helps us set up your account correctly.</Intro>
          <div className="mt-6 space-y-4">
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
                <PacketV2DbaField />
                <PacketV2TaxIdField />
              </>
            ) : (
              <MobileFieldList fields={V2_BUSINESS_FIELDS} />
            )}
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 9 · Owner information — COMPLETE · 2 OF 3 ---------- */
export function OwnerScreen() {
  const demo = usePacketV2Demo()

  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Save and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="complete" />
        <div className={BODY}>
          <MobileEyebrow>Complete · 2 of 3</MobileEyebrow>
          <MobileHeading>Owner information</MobileHeading>
          <Intro>Tell us about the primary owner or authorized signer.</Intro>
          <div className="mt-6 space-y-6">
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
                  <MobileFieldList fields={section.fields} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 10 · Processing information — COMPLETE · 3 OF 3 ---------- */
export function ProcessingScreen() {
  const demo = usePacketV2Demo()

  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Save and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="complete" />
        <div className={BODY}>
          <MobileEyebrow>Complete · 3 of 3</MobileEyebrow>
          <MobileHeading>Processing information</MobileHeading>
          <Intro>This helps us understand how your business accepts payments.</Intro>

          <div className="mt-6">
            {demo ? (
              <PacketV2EditableFieldGrid
                fields={V2_PROCESSING_FIELDS}
                values={demo.completion.processingFields}
                onChange={demo.updateProcessingField}
              />
            ) : (
              <MobileFieldList fields={V2_PROCESSING_FIELDS} />
            )}
          </div>

          <div className="mt-6">
            <SalesMethodEditor
              values={demo?.completion.salesMethods}
              onChange={demo?.updateSalesMethod}
            />
          </div>

          <div className="mt-6 space-y-4">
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
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 11 · Supporting documents ---------- */
export function DocumentsScreen() {
  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Save and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="complete" />
        <div className={BODY}>
          <MobileEyebrow>Complete · documents</MobileEyebrow>
          <MobileHeading>Supporting documents</MobileHeading>
          <Intro>We retrieved what we could from your bank. Add the remaining items below.</Intro>

          <div className="mt-6">
            <PacketV2DocumentsList />
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 12 · Review pricing and agreements ---------- */
export function PricingScreen() {
  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Agree and continue" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="submit" />
        <div className={BODY}>
          <MobileEyebrow>Submit</MobileEyebrow>
          <MobileHeading>Review pricing and agreements</MobileHeading>
          <Intro>Here&apos;s your plan and the agreements that apply. Review each before signing.</Intro>

          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              {FLOW_PRICING.plan}
            </p>
            <dl className="mt-3 space-y-2.5">
              {FLOW_PRICING.rows.map((r) => (
                <div key={r.label} className="flex items-center justify-between gap-3">
                  <dt className="text-[13px] text-slate-500">{r.label}</dt>
                  <dd className="text-[13px] font-medium text-slate-800 tabular-nums">{r.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-4 space-y-2">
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

          <div className="mt-5 space-y-2.5">
            <PacketV2AgreementList />
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 13 · Adopt and sign (placeholder ceremony) ---------- */
export function SignScreen() {
  return (
    <PacketV2MobilePhone footer={<MobileActionBar primaryLabel="Apply signature" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="submit" />
        <div className={BODY}>
          <MobileEyebrow>Submit</MobileEyebrow>
          <MobileHeading>Adopt and sign</MobileHeading>
          <Intro>Review, adopt your signature, and apply it to your application.</Intro>

          <PacketV2SignatureAdoption />
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 14 · Final submit review ---------- */
export function FinalReviewScreen() {
  return (
    <PacketV2MobilePhone footer={<PrimaryBar label="Submit application" />}>
      <div className="flex h-full flex-col">
        <MobileHeader current="submit" />
        <div className={BODY}>
          <MobileEyebrow>Submit</MobileEyebrow>
          <MobileHeading>You&apos;re ready to submit</MobileHeading>
          <Intro>
            Review the local demo statuses below. You can submit the prototype even
            if some items still need review.
          </Intro>

          <PacketV2FinalReviewRows />
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}

/* ---------- 15 · Submitted confirmation / PDF artifacts ---------- */
export function SubmittedScreen() {
  return (
    <PacketV2MobilePhone>
      <div className="flex h-full flex-col">
        <MobileHeader current="submit" />
        <div className={BODY}>
          <div className="mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-teal-50">
            <ShieldCheck className="h-6 w-6 text-teal-600" />
          </div>
          <MobileHeading>{FLOW_SUBMITTED.heading}</MobileHeading>
          <Intro>{FLOW_SUBMITTED.body}</Intro>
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

          <div className="mt-6">
            <SectionBreak>Included in your packet</SectionBreak>
            <ul className="mt-4 space-y-2.5">
              {FLOW_SUBMITTED.artifacts.map((a) => (
                <li key={a} className="flex items-center gap-2.5">
                  <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="text-[13px] text-slate-600">{a}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </PacketV2MobilePhone>
  )
}
