"use client"

import { useRef, useState, type FocusEvent, type KeyboardEvent } from "react"
import { Loader2, RotateCw } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { NAME_MAX_CODE_POINTS, nameError, nameLength, normalizeName } from "@/modules/partner-access/credential-name"
import type { CredentialMetadata as Credential } from "@/modules/partner-access/credential-contract"
import type { Rename } from "./use-credential-names"

/* credential naming only. Approved naming rules live in credential-name.ts; the
   server applies the same rules and is authoritative. */

const isComposing = (event: KeyboardEvent<HTMLInputElement>) => event.nativeEvent.isComposing || event.keyCode === 229
const errorText = "text-[11.5px] leading-relaxed text-[#B42318] [overflow-wrap:anywhere]"
const helpText = "text-[11.5px] leading-relaxed text-sidebar-muted"
const COUNT_FROM = NAME_MAX_CODE_POINTS - 20

function LengthCount({ value }: { value: string }) {
  const length = nameLength(value)
  if (length < COUNT_FROM) return null
  return (
    <span className={cn("shrink-0 tabular-nums", length > NAME_MAX_CODE_POINTS ? "text-[#B42318]" : "text-sidebar-muted")}>
      {length}/{NAME_MAX_CODE_POINTS}
    </span>
  )
}

export function CreateKeyPanel({
  environmentLabel,
  name,
  submitted,
  onNameChange,
  onSubmit,
  onInvalidSubmit,
  onCancel,
}: {
  environmentLabel: string
  name: string
  submitted: boolean
  onNameChange: (value: string) => void
  /** Called only with a valid (possibly blank) name. */
  onSubmit: () => void
  onInvalidSubmit: () => void
  onCancel: () => void
}) {
  const env = environmentLabel.toLowerCase()
  const titleId = `create-key-title-${env}`
  const fieldId = `create-key-name-${env}`
  const inputRef = useRef<HTMLInputElement>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const error = pasteError ?? nameError(name)
  const showError = error !== null && (!!pasteError || submitted || nameLength(name) > NAME_MAX_CODE_POINTS)

  return (
    <form
      aria-labelledby={titleId}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (error) {
          onInvalidSubmit()
          inputRef.current?.focus()
          return
        }
        onSubmit()
      }}
      className="flex flex-col gap-3 rounded-xl border border-primary/25 p-4"
    >
      <p id={titleId} className="text-[13px] font-semibold text-foreground">
        Create a {environmentLabel} key
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="text-[12px] font-medium text-foreground">
          Key name (optional)
        </label>
        <input
          ref={inputRef}
          id={fieldId}
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={name}
          placeholder="Local development"
          onChange={(event) => { setPasteError(null); onNameChange(event.target.value) }}
          onPaste={(event) => { const error = nameError(event.clipboardData.getData("text")); if (error) { event.preventDefault(); setPasteError(error) } }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && isComposing(event)) event.preventDefault()
            if (event.key === "Escape") {
              event.preventDefault()
              onCancel()
            }
          }}
          aria-describedby={cn(`${fieldId}-help`, showError && `${fieldId}-error`)}
          aria-invalid={showError || undefined}
          className={cn(
            "h-9 w-full min-w-0 rounded-lg border bg-white px-3 text-[13px] text-foreground placeholder:text-sidebar-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
            showError ? "border-[#B42318]/50" : "border-[#E1E6EC]",
          )}
        />
        <div className="flex items-start justify-between gap-3 text-[11.5px]">
          <p id={`${fieldId}-help`} className={helpText}>
            Up to {NAME_MAX_CODE_POINTS} characters. Without a name, the key is listed by its Key ID.
          </p>
          <LengthCount value={name} />
        </div>
        <p id={`${fieldId}-error`} aria-live="polite" className={errorText}>
          {showError ? error : ""}
        </p>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="h-8 rounded-lg px-3 text-[12px] text-sidebar-foreground hover:bg-sidebar-accent"
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" className="h-8 rounded-lg px-3 text-[12px]">
          Create {environmentLabel} key
        </Button>
      </div>
    </form>
  )
}

/**
 * Inline rename. Enter or blur saves a changed, valid draft; Escape cancels;
 * an unchanged draft just closes. A blank draft clears the name.
 * The parent owns duplicate-submission and late-result guards.
 */
export function InlineNameEditor({
  credential,
  rename,
  onDraftChange,
  onSave,
  onCancel,
  onCheck,
}: {
  credential: Credential
  rename: NonNullable<Rename>
  onDraftChange: (value: string) => void
  onSave: () => void
  onCancel: () => void
  /** Reload metadata to learn the saved value. `discard` closes the editor afterwards. */
  onCheck: (discard: boolean) => void
}) {
  const { status, draft } = rename
  const busy = status === "saving" || status === "checking"
  const fieldId = `rename-${credential.attemptId}`
  const messageId = `${fieldId}-message`
  const [pasteError, setPasteError] = useState<string | null>(null)
  const validation = pasteError ?? nameError(draft)
  const unchanged = normalizeName(draft) === (credential.name ?? null)
  const clearing = draft.trim() === "" && !!credential.name

  const commit = (via: "enter" | "blur") => {
    if (busy || validation) return
    if (status === "unconfirmed") {
      if (via === "enter") onSave()
      return
    }
    if (unchanged) return onCancel()
    onSave()
  }

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (event.currentTarget.closest("[data-rename-editor]")?.contains(event.relatedTarget as Node | null)) return
    commit("blur")
  }

  const invalid = validation !== null || status === "rejected"
  let message: React.ReactNode
  if (status === "saving") message = <span className={helpText}>Saving…</span>
  else if (status === "checking") message = <span className={helpText}>Checking the saved name…</span>
  else if (status === "unconfirmed")
    message = (
      <span className={errorText}>
        {validation && <>{validation} </>}{rename.message ?? "We couldn’t confirm whether the name was saved. Your change is kept here. Check the saved name, or press Enter to try again."}
      </span>
    )
  else if (validation) message = <span className={errorText}>{validation}</span>
  else if (status === "rejected")
    message = (
      <span className={errorText}>
        {rename.message ?? "Two of Swords couldn't accept this name."} Nothing was changed. Edit the name and press Enter,
        or press Esc to cancel.
      </span>
    )
  else if (rename.message)
    message = (
      <span className={helpText}>{rename.message}</span>
    )
  else
    message = (
      <span className={helpText}>
        {clearing
          ? "Press Enter to remove the name. The key will be listed by its Key ID."
          : "Enter saves, Esc cancels. Leave it blank to remove the name."}
      </span>
    )

  return (
    <div data-rename-editor className="flex min-w-0 flex-1 basis-full flex-col gap-1 sm:basis-auto">
      <div className="flex items-center gap-2">
        <input
          id={fieldId}
          type="text"
          data-inline-rename
          autoComplete="off"
          spellCheck={false}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          value={draft}
          readOnly={busy}
          placeholder="Name this key"
          aria-label={`Key name for ${credential.keyId}`}
          aria-busy={busy || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={messageId}
          onChange={(event) => { setPasteError(null); onDraftChange(event.target.value) }}
          onPaste={(event) => { const error = nameError(event.clipboardData.getData("text")); if (error) { event.preventDefault(); setPasteError(error) } }}
          onBlur={handleBlur}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              if (busy) return
              if (status === "unconfirmed") onCheck(true)
              else onCancel()
              return
            }
            if (event.key !== "Enter") return
            event.preventDefault()
            if (isComposing(event)) return
            commit("enter")
          }}
          className={cn(
            "h-8 w-full min-w-0 max-w-md rounded-md border bg-white px-2 text-[13.5px] font-semibold text-foreground placeholder:font-medium placeholder:text-sidebar-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 read-only:text-sidebar-muted",
            invalid || status === "unconfirmed" ? "border-[#B42318]/50" : "border-primary/40",
          )}
        />
        {busy && <Loader2 className="size-3.5 shrink-0 animate-spin text-sidebar-muted" aria-hidden />}
      </div>
      <div className="flex items-start justify-between gap-3 text-[11.5px]">
        <p id={messageId} aria-live="polite" className="min-w-0">
          {message}
        </p>
        <LengthCount value={draft} />
      </div>
      {status === "unconfirmed" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <button
            type="button"
            onClick={() => onCheck(false)}
            className="inline-flex items-center gap-1 rounded-sm text-[12px] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <RotateCw className="size-3" aria-hidden />
            Check saved name
          </button>
          <button
            type="button"
            disabled={!!validation}
            onClick={onSave}
            className="rounded-sm text-[12px] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  )
}
