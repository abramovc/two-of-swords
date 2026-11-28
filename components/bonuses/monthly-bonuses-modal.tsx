"use client"

import { useEffect, useId, useRef, useState, useCallback, type RefObject } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogBody,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  dialogInputClass,
  dialogLabelClass,
  dialogPrimaryClass,
} from "@/components/residuals/pinned/dialog"
import { AppSelect } from "@/components/partners/pinned/app-select"
import { useRouter } from "next/navigation"
import { bonusMonths, formatBonusMonth as formatMonth, formatBonusCents as formatCents, parseBonusCents as parseCents, bonusInput, validBonusCommand, type BonusCommand, type BonusEditor, type BonusUser } from "@/modules/bonuses/contracts"
import { readBonusEditorAction, saveBonusAction, reconcileBonusAction } from "@/modules/bonuses/actions"

const formatPublishedAt = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export function MonthlyBonusesModal({ recoveryScope, onClose, returnFocusRef }: { recoveryScope: string; onClose?: () => void; returnFocusRef?: RefObject<HTMLButtonElement | null> }) {
  const router = useRouter()
  const [month, setMonth] = useState("")
  const [data, setData] = useState<BonusEditor | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<BonusCommand | null>(null)
  const [message, setMessage] = useState("")
  const [readError, setReadError] = useState("")
  const [ready, setReady] = useState(false)
  const serial = useRef(0)
  const inFlight = useRef(false)
  const key = `monthly-bonus-pending:${recoveryScope}`
  const months = bonusMonths()
  if (month && !months.includes(month)) months.push(month)
  const reload = useCallback(async (selected: string) => {
    const ticket = ++serial.current
    setReadError("")
    setData(null)
    try {
      const result = await readBonusEditorAction(selected)
      if (ticket !== serial.current) return
      if (result.ok) setData(result.value)
      else setReadError(result.error === "denied" ? "Monthly bonuses is available to authorized Admins." : "Bonuses could not be loaded. Try again.")
    } catch { if (ticket === serial.current) setReadError("Bonuses could not be loaded. Try again.") }
  }, [])
  useEffect(() => {
    let selected = bonusMonths()[0]
    try {
      const stored = sessionStorage.getItem(key)
      if (stored) {
        const command: unknown = JSON.parse(stored)
        if (!validBonusCommand(command)) throw new Error("Invalid pending request")
        setPending(command); selected = command.month
        setMessage("A previous save needs confirmation. Check its result before making another change.")
      }
      setReady(true)
    } catch { setMessage("The pending save could not be recovered. Reload this page before publishing.") }
    setMonth(selected)
    void reload(selected)
    // Invalidate outstanding reads when the authenticated scope changes/unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { serial.current++ }
  }, [key, reload])

  const publish = async (command: BonusCommand, recovering = false) => {
    if (inFlight.current || !ready || (pending && !recovering)) return
    // Persist BEFORE dispatch so refresh/close/lost responses cannot create a new request.
    try { sessionStorage.setItem(key, JSON.stringify(command)) }
    catch { setMessage("This browser could not retain the save request. Nothing was submitted. Enable session storage and try again."); return }
    inFlight.current = true; setBusy(true); setPending(command); setMessage("")
    try {
      let result = recovering ? await reconcileBonusAction(command) : await saveBonusAction(command)
      if (recovering && !result.ok && result.error === "unconfirmed") {
        // Reconciliation attempted first. The SAME command is safe even if the
        // original transaction is still running: foundation request lock/receipt wins.
        result = await saveBonusAction(command)
      }
      if (result.ok || result.error !== "unconfirmed") {
        sessionStorage.removeItem(key); setPending(null)
        setEditing(null)
        setMessage(result.ok ? "" : result.error === "conflict"
          ? "This bonus changed. Review the current amount and history before publishing a correction."
          : result.error === "denied" ? "You no longer have permission to publish this bonus."
          : "The bonus could not be saved. Review the amount and month.")
        await reload(command.month)
      } else setMessage("The save is not confirmed. Check the result before making another change.")
    } catch { setMessage("The save is not confirmed. Check the result before making another change.") }
    finally { inFlight.current = false; setBusy(false) }
  }
  const locked = busy || pending !== null || !ready
  const close = () => { if (!locked) { if (onClose) onClose(); else router.push("/") } }
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent onCloseAutoFocus={returnFocusRef ? (event) => { event.preventDefault(); returnFocusRef.current?.focus() } : undefined} size="form" closeClassName={locked ? "pointer-events-none opacity-50" : undefined}
        onInteractOutside={(e) => { if (locked) e.preventDefault() }}
        onEscapeKeyDown={(e) => {
          if (locked || editing) { e.preventDefault(); if (!locked) setEditing(null) }
        }}>
        <DialogHeader>
          <DialogTitle>Monthly bonuses</DialogTitle>
          <DialogDescription>Saving publishes the bonus to that person&apos;s Dashboard right away.</DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-4">
          <div className="flex items-center justify-between gap-3">
            <span className={dialogLabelClass}>Bonus month</span>
            <AppSelect aria-label="Bonus month" value={month} disabled={locked}
              onValueChange={(value) => { setMonth(value); setEditing(null); setMessage(""); void reload(value) }}
              options={months.map(m => ({ value: m, label: formatMonth(m) }))}
              className={cn(dialogInputClass, "w-auto min-w-[180px]")} />
          </div>
          {message && <p role="status" className="text-[12px] leading-relaxed text-[#B42318]">{message}</p>}
          {pending && <button type="button" disabled={busy} onClick={() => void publish(pending, true)} className={dialogPrimaryClass}>{busy ? "Checking…" : "Check save result"}</button>}
          {readError ? <div role="alert" className="text-[13px] text-[#66727F]">{readError} <button type="button" className="text-primary underline" onClick={() => void reload(month)}>Reload</button></div>
            : !data ? <p role="status" className="text-[13px] text-[#66727F]">Loading bonuses…</p>
            : data.users.length === 0 ? <p className="text-[13px] text-[#66727F]">No eligible recipients or existing bonuses for this month.</p>
            : <ul className="flex flex-col rounded-xl border border-[#E5EAF0]">
              {data.users.map((employee, i) => <EmployeeRow key={`${month}:${employee.id}`} employee={employee} month={month} first={i === 0}
                editing={editing === employee.id} locked={locked} onEdit={() => setEditing(employee.id)} onDone={() => setEditing(null)}
                onPublish={(cents) => void publish({ operation: "saveBonus", requestId: crypto.randomUUID(), userId: employee.id, month, expectedRevision: employee.revisions[0]?.revision ?? 0, cents })} />)}
            </ul>}
        </DialogBody>
        <DialogFooter><button type="button" onClick={close} disabled={locked} className={dialogPrimaryClass}>Done</button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EmployeeRow({
  employee,
  month,
  first,
  editing,
  onEdit,
  onDone,
  onPublish,
  locked,
}: {
  employee: BonusUser
  month: string
  first: boolean
  editing: boolean
  onEdit: () => void
  onDone: () => void
  onPublish: (cents: string) => void
  locked: boolean
}) {
  const revisions = employee.revisions
  const latest = revisions[0]
  const [value, setValue] = useState("")
  const [showHistory, setShowHistory] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const errorId = useId()

  useEffect(() => {
    if (!editing) return
    setValue(latest ? bonusInput(latest.cents) : "")
    const t = setTimeout(() => inputRef.current?.select(), 30)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  useEffect(() => setShowHistory(false), [month])

  const cents = parseCents(value)
  const invalid = value.trim() !== "" && cents === null
  const unchanged = latest !== undefined && cents === latest.cents
  const canSave = !locked && cents !== null && !unchanged

  const save = () => {
    if (!canSave) return
    onPublish(cents)
  }

  return (
    <li className={cn("flex flex-col px-4 py-3.5", !first && "border-t border-[#E5EAF0]")}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">{employee.name}</p>
          <p className="mt-0.5 break-words text-[12px] leading-relaxed text-sidebar-muted">{employee.email}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-sidebar-muted">
            {latest ? `Published · ${latest.actor} · ${formatPublishedAt(latest.publishedAt)}` : "Not entered"}
          </p>
        </div>
        {!editing && (
          <button
            onClick={onEdit}
            disabled={locked}
            className="inline-flex h-[32px] shrink-0 items-center gap-2 rounded-md px-2.5 text-[13.5px] font-medium tabular-nums text-foreground transition-colors duration-75 hover:bg-sidebar-accent hover:text-primary"
            aria-label={`${latest ? "Edit" : "Enter"} ${formatMonth(month)} bonus for ${employee.name}`}
          >
            {latest ? formatCents(latest.cents) : <span className="text-primary">Enter</span>}
          </button>
        )}
      </div>

      {editing && (
        <div className="mt-3 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-sidebar-muted">$</span>
              <input
                ref={inputRef}
                inputMode="decimal"
                disabled={locked}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault()
                    save()
                  }
                }}
                aria-label={`${formatMonth(month)} bonus for ${employee.name}`}
                aria-invalid={invalid}
                aria-describedby={invalid ? errorId : undefined}
                placeholder="0.00"
                className={cn(dialogInputClass, "pl-6 tabular-nums")}
              />
            </div>
            <DialogCancel disabled={locked} onClick={onDone} className="px-3">
              Cancel
            </DialogCancel>
            <button type="button" onClick={save} disabled={!canSave} className={cn(dialogPrimaryClass, "px-4")}>
              {latest ? "Publish correction" : "Publish"}
            </button>
          </div>
          {invalid && (
            <span id={errorId} className="text-[12px] text-[#B42318]">
              Enter an amount in dollars and cents, like 1,250.00.
            </span>
          )}
        </div>
      )}

      {revisions.length > 1 && (
        <div className="mt-2">
          <button
            onClick={() => setShowHistory((s) => !s)}
            aria-expanded={showHistory}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-primary underline-offset-2 hover:underline"
          >
            {showHistory ? "Hide history" : `History · ${revisions.length} revisions`}
            <ChevronDown className={cn("size-3.5 transition-transform", showHistory && "rotate-180")} strokeWidth={2} aria-hidden />
          </button>
          {showHistory && (
            <ol className="mt-2 flex flex-col gap-1">
              {revisions.map((r, i) => (
                <li key={r.id} className="flex items-baseline justify-between gap-3 text-[12px] leading-relaxed">
                  <span className="text-sidebar-muted">
                    {r.actor} · {formatPublishedAt(r.publishedAt)}
                  </span>
                  <span className={cn("tabular-nums", i === 0 ? "font-medium text-foreground" : "text-sidebar-muted line-through")}>
                    {formatCents(r.cents)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  )
}
