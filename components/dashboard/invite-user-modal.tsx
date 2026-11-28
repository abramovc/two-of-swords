"use client"

import { useEffect, useId, useRef, useState, type RefObject } from "react"
import { createPortal } from "react-dom"
import { Inter } from "next/font/google"
import { UserPlus, X, MailCheck, Loader2, AlertCircle, UserCheck, Clock } from "lucide-react"
import { cn } from "@/lib/utils"
import { inviteUser } from "@/app/(workspace)/invite-user/actions"
import type { InviteUserResult } from "@/lib/invite-user-contract"

// Presentation port: payline-v0-design-workspace fc552d2, with approved
// authorization, conflict, Needs review and modal accessibility adaptations.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const inviteFont = Inter({ subsets: ["latin"], display: "swap" })
type Status = "idle" | "submitting" | InviteUserResult["status"]
const normalizeEmail = (value: string) => value.trim().toLowerCase()

export function InviteUserModal({ open, onClose, returnFocusRef }: {
  open: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const [mounted, setMounted] = useState(false)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [touched, setTouched] = useState(false)
  const [status, setStatus] = useState<Status>("idle")
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const blockedEmails = useRef(new Map<string, Status>())
  const [retryAt, setRetryAt] = useState(0)
  const [coolingDown, setCoolingDown] = useState(false)

  useEffect(() => setMounted(true), [])

  const submitting = status === "submitting"

  // The portal is the only interactive body subtree while open. Preserve
  // previous inertness and restore it before returning to the account trigger.
  useEffect(() => {
    if (!open || !mounted) return
    const root = dialogRef.current
    if (!root) return
    const previous = new Map<HTMLElement, boolean>()
    const makeBackgroundInert = () => {
      for (const child of Array.from(document.body.children)) {
        if (child instanceof HTMLElement && child !== root && !previous.has(child)) {
          previous.set(child, child.inert)
          child.inert = true
        }
      }
    }
    makeBackgroundInert()
    const observer = new MutationObserver(makeBackgroundInert)
    observer.observe(document.body, { childList: true })
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const trigger = returnFocusRef.current
    return () => {
      observer.disconnect()
      previous.forEach((inert, element) => { element.inert = inert })
      document.body.style.overflow = overflow
      trigger?.focus()
    }
  }, [open, mounted, returnFocusRef])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        if (!inFlight.current) onClose()
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        e.stopPropagation()
      } else if (e.key === "Tab") {
        const root = dialogRef.current
        const controls = Array.from(root?.querySelectorAll<HTMLElement>(
          'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)',
        ) ?? [])
        const first = controls[0]
        const last = controls[controls.length - 1]
        if (!first || !last) {
          e.preventDefault()
          root?.focus()
        } else if (!root?.contains(document.activeElement) || document.activeElement === root) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [open, onClose])

  useEffect(() => {
    const remaining = retryAt - Date.now()
    if (remaining <= 0) { setCoolingDown(false); return }
    setCoolingDown(true)
    const timer = setTimeout(() => setCoolingDown(false), remaining)
    return () => clearTimeout(timer)
  }, [retryAt])

  /* Reset to a clean default each time the dialog opens, so reopening after a
     success, failure, or conflict never shows the previous attempt. */
  useEffect(() => {
    if (open) {
      setName("")
      setEmail("")
      setTouched(false)
      setStatus("idle")
      blockedEmails.current.clear()
      setRetryAt(0)
      const t = setTimeout(() => nameRef.current?.focus(), 60)
      return () => clearTimeout(t)
    }
  }, [open])

  /* Move focus to the most useful control as the state changes. */
  useEffect(() => {
    if (!open) return
    if (status === "success") doneRef.current?.focus()
    else if (status === "error") {
      if (coolingDown || Date.now() < retryAt) dialogRef.current?.focus()
      else submitRef.current?.focus()
    }
    else if (status === "member" || status === "invited" || status === "review") emailRef.current?.focus()
    else if (status === "submitting") dialogRef.current?.focus()
  }, [status, open, coolingDown, retryAt])

  if (!open || !mounted) return null

  const nameValid = name.trim().length > 0
  const emailValid = EMAIL_RE.test(email.trim())
  const valid = nameValid && emailValid

  const canSubmit = !submitting && !coolingDown && Date.now() >= retryAt && valid &&
    !blockedEmails.current.has(normalizeEmail(email))

  const editName = (value: string) => {
    setName(value)
    if (status === "error") setStatus("idle")
  }
  const editEmail = (value: string) => {
    setEmail(value)
    if (normalizeEmail(value) !== normalizeEmail(email)) {
      setStatus(blockedEmails.current.get(normalizeEmail(value)) ?? "idle")
    } else if (status === "error") setStatus("idle")
  }

  const submit = async () => {
    setTouched(true)
    if (!canSubmit || inFlight.current) return
    inFlight.current = true
    setStatus("submitting")
    let result: InviteUserResult
    try {
      result = await inviteUser({ name: name.trim(), email: normalizeEmail(email) })
    } catch {
      // A lost Server Action response may follow a real send. Never offer an
      // unchecked retry or mislabel this as a definite pre-send failure.
      result = { status: "review" }
    }
    if (["member", "invited", "review"].includes(result.status)) {
      blockedEmails.current.set(normalizeEmail(email), result.status)
    }
    setRetryAt(result.status === "error" ? Date.now() + (result.retryAfterSeconds ?? 0) * 1000 : 0)
    inFlight.current = false
    setStatus(result.status)
  }

  const requestClose = () => {
    if (!inFlight.current) onClose()
  }

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className={cn(inviteFont.className, "outline-none fixed inset-0 z-[80] flex items-center justify-center p-4")}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      {/* Scrim — click-to-close is suppressed while submitting. */}
      <button
        tabIndex={-1}
        aria-label="Close invite user"
        onClick={requestClose}
        disabled={submitting}
        className={cn(
          "absolute inset-0 bg-[#0B1220]/40 backdrop-blur-[1px]",
          submitting && "cursor-default",
        )}
      />

      {/* Dialog */}
      <div className="relative w-full max-w-[440px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-[#E5EAF0] bg-white shadow-[0_24px_64px_rgba(23,32,51,0.24)]">
        <button
          onClick={requestClose}
          disabled={submitting}
          aria-label="Close"
          className={cn(
            "absolute right-4 top-4 flex size-[30px] items-center justify-center rounded-md text-sidebar-muted transition-colors duration-75 hover:bg-[#F3F5F8] hover:text-sidebar-foreground",
            submitting && "pointer-events-none opacity-40",
          )}
        >
          <X className="size-[17px]" strokeWidth={1.75} />
        </button>

        {status === "success" ? (
          <div className="flex flex-col items-center px-6 py-10 text-center" role="status" aria-live="polite">
            <span className="flex size-[46px] items-center justify-center rounded-full bg-sidebar-accent text-[#0F766E]">
              <MailCheck className="size-[22px]" strokeWidth={1.75} />
            </span>
            <h2 id={titleId} className="mt-4 text-[16px] font-semibold text-[#172033]">Invitation sent</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-sidebar-muted">
              {"We emailed an invite to "}
              <span className="font-medium text-[#172033]">{email.trim()}</span>.
            </p>
            <button
              ref={doneRef}
              onClick={onClose}
              className="mt-6 inline-flex h-[38px] items-center justify-center rounded-lg bg-[#0F766E] px-5 text-[13.5px] font-medium text-white transition-opacity duration-75 hover:opacity-90"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="p-6">
            <div className="flex items-start gap-3">
              <span className="flex size-[38px] shrink-0 items-center justify-center rounded-lg bg-sidebar-accent text-[#0F766E]">
                <UserPlus className="size-[19px]" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 id={titleId} className="text-[16px] font-semibold text-[#172033]">
                  Invite user
                </h2>
                <p className="mt-0.5 text-[13px] leading-relaxed text-sidebar-muted">
                  {"They'll receive an email to join your Two of Swords workspace."}
                </p>
              </div>
            </div>

            {/* Conflict notice — the address is valid but already known. Neutral,
                informational styling (distinct from the red retry error), with no
                resend or management affordance; managing invites lives in Clerk. */}
            {(status === "member" || status === "invited" || status === "review") && (
              <div
                role="status"
                aria-live="polite"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#E5EAF0] bg-[#F6F8FA] px-3.5 py-3"
              >
                <span className="mt-px flex size-[20px] shrink-0 items-center justify-center rounded-full bg-white text-[#0F766E] shadow-[0_0_0_1px_rgba(15,118,110,0.15)]">
                  {status === "member" ? (
                    <UserCheck className="size-[13px]" strokeWidth={1.9} />
                  ) : (
                    <Clock className="size-[13px]" strokeWidth={1.9} />
                  )}
                </span>
                <div className="min-w-0 text-[12.5px] leading-relaxed">
                  <span className="font-medium text-[#172033]">
                    {status === "member" ? "Already has access" : status === "review" ? "Needs review" : "Invitation pending"}
                  </span>
                  <p className="mt-0.5 text-sidebar-muted">
                    {status === "member" ? (
                      "This person already has access to Two of Swords."
                    ) : status === "review" ? (
                      "We couldn't complete this invitation automatically. Please review this user in Clerk before trying again."
                    ) : (
                      "An invitation is already pending for this email. Pending invitations can be managed in Clerk."
                    )}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-4">
              <Field label="Full name" error={touched && !nameValid ? "Enter a full name." : undefined}>
                <input
                  ref={nameRef}
                  type="text"
                  maxLength={200}
                  value={name}
                  onChange={(e) => editName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                      e.preventDefault()
                      submit()
                    }
                  }}
                  disabled={submitting}
                  aria-label="Full name"
                  placeholder="Jordan Rivera"
                  className={inputCls(touched && !nameValid)}
                />
              </Field>

              <Field label="Email address" error={touched && !emailValid ? "Enter a valid email address." : undefined}>
                <input
                  ref={emailRef}
                  type="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => editEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                      e.preventDefault()
                      submit()
                    }
                  }}
                  disabled={submitting}
                  aria-label="Email address"
                  placeholder="jordan@company.com"
                  className={inputCls(touched && !emailValid)}
                />
              </Field>
            </div>

            {/* Retryable failure — quiet inline error above the actions; the typed
                name and email are preserved so a retry costs nothing. */}
            {status === "error" && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#F3C9C4] bg-[#FDECEC] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#B42318]"
              >
                <AlertCircle className="mt-px size-[15px] shrink-0" strokeWidth={1.9} />
                <span>{"We couldn't send the invite just now. Please try again."}</span>
              </div>
            )}

            <div className="mt-7 flex items-center justify-end gap-2.5">
              {status === "review" ? (
                <button onClick={requestClose} className="inline-flex h-[38px] items-center justify-center rounded-lg bg-[#0F766E] px-5 text-[13.5px] font-medium text-white transition-opacity duration-75 hover:opacity-90">
                  Done
                </button>
              ) : (
                <>
                  <button
                    onClick={requestClose}
                    disabled={submitting}
                    className={cn(
                      "inline-flex h-[38px] items-center justify-center rounded-lg px-4 text-[13.5px] font-medium text-sidebar-foreground transition-colors duration-75 hover:bg-[#F3F5F8]",
                      submitting && "pointer-events-none opacity-40",
                    )}
                  >
                    Cancel
                  </button>
                  <button
                    ref={submitRef}
                    onClick={submit}
                    disabled={!canSubmit}
                    aria-live="polite"
                    className={cn(
                      "inline-flex h-[38px] min-w-[116px] items-center justify-center gap-2 rounded-lg px-5 text-[13.5px] font-medium transition-opacity duration-75",
                      canSubmit || submitting
                        ? "bg-[#0F766E] text-white hover:opacity-90"
                        : "cursor-not-allowed bg-[#E7EBF0] text-[#9AA6B4]",
                    )}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="size-[15px] animate-spin" strokeWidth={2} />
                        Sending…
                      </>
                    ) : status === "error" ? (
                      "Try again"
                    ) : (
                      "Send invite"
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Field({
  label,
  error,
  children,
}: {
  label: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-sidebar-foreground">{label}</span>
      {children}
      {error && <span className="text-[12px] text-[#B42318]">{error}</span>}
    </label>
  )
}

function inputCls(invalid?: boolean) {
  return cn(
    "h-[40px] w-full rounded-lg border bg-white px-3 text-[13.5px] text-[#172033] outline-none transition-colors duration-75 placeholder:text-[#AAB4C0] focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60",
    invalid ? "border-[#E7A9A2] focus:ring-[#F2C4BE]" : "border-[#E1E6EC] focus:border-[#0F766E] focus:ring-sidebar-accent",
  )
}
