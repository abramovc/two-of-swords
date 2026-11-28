"use client"

import { useState } from "react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { AddressField, TextField } from "./packet-v2-fields"
import { usePacketV2Demo } from "./packet-v2-demo-context"
import type { DirectionalRelationship } from "../fixtures/selected-flow"
import type { RelationshipDecision } from "../fixtures/demo-completion"

/* Soft, compact choice control — light teal tint when selected, no heavy pill. */
function SoftChoice({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: boolean }[]
  value: boolean | null
  onChange: (v: boolean) => void
}) {
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = value === opt.value
        return (
          <button
            key={opt.label}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "border-teal-300 bg-teal-50 text-teal-800"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800",
            )}
          >
            {active && <Check className="h-3.5 w-3.5" />}
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function RevealInput({
  kind,
  label,
  placeholder,
  attempted,
  value,
  onChange,
}: {
  kind: DirectionalRelationship["kind"]
  label: string
  placeholder?: string
  attempted?: boolean
  value?: string
  onChange?: (value: string) => void
}) {
  if (kind === "address") {
    return (
      <AddressField
        label={label}
        attempted={attempted}
        value={value}
        onChange={onChange}
        onVerify={onChange}
      />
    )
  }
  return (
    <TextField
      label={label}
      placeholder={placeholder}
      attempted={attempted}
      value={value}
      onChange={onChange}
    />
  )
}

function decisionSame(decision: RelationshipDecision | undefined, hasSource: boolean) {
  if (!decision || decision.mode === "unanswered") {
    return hasSource ? true : null
  }

  if (hasSource) {
    return decision.mode === "reuse"
  }

  return decision.mode === "shared"
}

/* ---------- Directional relationship block ----------
   The source value is NOT always the business value:
   - source "business"     → lead with business value, reuse for the other side
   - source "ownerSigner"  → lead with owner/signer value, reuse for business
   - source "none"         → ask same/separate, reveal one or two inputs
   Directionality lives entirely in the copy passed via the data model. */
export function DirectionalBlock({
  item,
  attempted = false,
}: {
  item: DirectionalRelationship
  attempted?: boolean
}) {
  const hasSource = item.source !== "none"
  const demo = usePacketV2Demo()
  const decision = demo?.completion.relationships[item.id]
  const [localSame, setLocalSame] = useState<boolean | null>(hasSource ? true : null)
  const same = demo ? decisionSame(decision, hasSource) : localSame

  function updateSame(nextSame: boolean) {
    if (!demo) {
      setLocalSame(nextSame)
      return
    }

    if (hasSource) {
      demo.setRelationshipDecision(
        item.id,
        nextSame
          ? { mode: "reuse", value: item.sourceValue ?? "" }
          : { mode: "separate", value: "" },
      )
      return
    }

    demo.setRelationshipDecision(
      item.id,
      nextSame
        ? { mode: "shared", value: "" }
        : { mode: "separate-pair", firstValue: "", secondValue: "" },
    )
  }

  function updateSeparateValue(value: string) {
    demo?.setRelationshipDecision(item.id, { mode: "separate", value })
  }

  function updateSharedValue(value: string) {
    demo?.setRelationshipDecision(item.id, { mode: "shared", value })
  }

  function updatePairValue(key: "firstValue" | "secondValue", value: string) {
    const current =
      decision?.mode === "separate-pair"
        ? decision
        : { mode: "separate-pair" as const, firstValue: "", secondValue: "" }

    demo?.setRelationshipDecision(item.id, { ...current, [key]: value })
  }

  if (hasSource) {
    return (
      <div className="py-4">
        <p className="text-[12px] font-medium text-slate-500">{item.sourceLabel}</p>
        <p className="mt-0.5 text-[15px] text-slate-800">{item.sourceValue}</p>
        <p className="mt-2 text-[14px] text-slate-500">{item.reuseQuestion}</p>
        <SoftChoice
          value={same}
          onChange={updateSame}
          options={[
            { label: item.yesLabel ?? "Yes, use this", value: true },
            { label: item.noLabel ?? "No, enter another", value: false },
          ]}
        />
        {same === false && (
          <div className="mt-3">
            <RevealInput
              kind={item.kind}
              label={item.revealLabel ?? "Enter a value"}
              placeholder={item.revealPlaceholder}
              attempted={attempted}
              value={decision?.mode === "separate" ? decision.value : ""}
              onChange={updateSeparateValue}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="py-4">
      <p className="text-[13px] font-semibold text-slate-700">{item.combinedLabel}</p>
      <p className="mt-1 text-[14px] text-slate-500">{item.sameQuestion}</p>
      <SoftChoice
        value={same}
        onChange={updateSame}
        options={[
          { label: item.noneYesLabel ?? "Yes, the same", value: true },
          { label: item.noneNoLabel ?? "No, separate", value: false },
        ]}
      />
      {same === true && (
        <div className="mt-3">
          <RevealInput
            kind={item.kind}
          label={item.combinedLabel ?? "Value"}
          placeholder={item.placeholder}
          attempted={attempted}
          value={decision?.mode === "shared" ? decision.value : ""}
          onChange={updateSharedValue}
        />
      </div>
      )}
      {same === false && (
        <div className="mt-3 space-y-3">
          <RevealInput
            kind={item.kind}
            label={item.firstLabel ?? "First value"}
            placeholder={item.placeholder}
            attempted={attempted}
            value={decision?.mode === "separate-pair" ? decision.firstValue : ""}
            onChange={(value) => updatePairValue("firstValue", value)}
          />
          <RevealInput
            kind={item.kind}
            label={item.secondLabel ?? "Second value"}
            placeholder={item.placeholder}
            attempted={attempted}
            value={decision?.mode === "separate-pair" ? decision.secondValue : ""}
            onChange={(value) => updatePairValue("secondValue", value)}
          />
        </div>
      )}
    </div>
  )
}
