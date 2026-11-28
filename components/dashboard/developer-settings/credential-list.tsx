"use client"

import { useState } from "react"
import { Check, ChevronLeft, ChevronRight, Copy, KeyRound, Loader2, Pencil } from "lucide-react"
import { InlineNameEditor } from "./key-name"
import type { Rename } from "./use-credential-names"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./empty"
import type { CredentialMetadata as Credential } from "@/modules/partner-access/credential-contract"
import type { Confirmation, Operation } from "./presentation"
import { formatCreated } from "./presentation"

export type CopyResult = "idle" | "copied" | "failed"

export function useCopy() {
  const [result, setResult] = useState<CopyResult>("idle")
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setResult("copied")
    } catch {
      setResult("failed")
    }
  }
  return { result, copy, reset: () => setResult("idle") }
}

export function CopyButton({
  value,
  label,
  describedBy,
}: {
  value: string
  label: string
  describedBy?: string
}) {
  const { result, copy } = useCopy()
  const Icon = result === "copied" ? Check : Copy
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => copy(value)}
        aria-label={label}
        title={label}
        aria-describedby={describedBy}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <Icon className="size-3.5" aria-hidden />
      </button>
      <span aria-live="polite" className={cn("text-[11.5px]", result === "failed" ? "text-[#B42318]" : "text-primary")}>
        {result === "copied" ? "Copied" : result === "failed" ? "Copy failed. Select the text instead." : ""}
      </span>
    </span>
  )
}

type BadgeTone = "active" | "warning" | "danger" | "muted"

function StatusBadge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[11px] font-medium",
        tone === "active" && "border-primary/25 bg-sidebar-accent text-primary",
        tone === "warning" && "border-[#B54708]/30 bg-white text-[#B54708]",
        tone === "danger" && "border-[#B42318]/30 bg-white text-[#B42318]",
        tone === "muted" && "border-dashed border-[#C9D1DB] bg-white text-sidebar-muted",
      )}
    >
      {children}
    </span>
  )
}

/** Label is the DTO status verbatim. Detail is derived only from DTO state and the overview's approvalRequired flag. */
function describeStatus(credential: Credential, approvalRequired: boolean): { tone: BadgeTone; detail?: string } {
  switch (credential.status) {
    case "Revoked":
      return { tone: "danger" }
    case "Expired":
      return { tone: "muted" }
    case "Not issued":
      return { tone: "muted", detail: "No key was issued." }
    case "Needs review":
      if (credential.state === "revoking") return { tone: "warning", detail: "Revocation pending." }
      if (credential.state === "issued") return { tone: "warning", detail: "Secret delivery wasn't confirmed." }
      return { tone: "warning", detail: "Issuance pending." }
    case "Active":
      return approvalRequired
        ? { tone: "active", detail: "Won't authorize requests until Production approval is granted." }
        : { tone: "active" }
  }
}

/** Runtime rule: Check status unless the DTO state is settled. */
const canCheck = (c: Credential) => !["delivered", "revoked", "abandoned"].includes(c.state)
/** Runtime rule: Revoke whenever a key ID exists and it isn't already revoked (includes Expired and Needs review). */
const canRevoke = (c: Credential) => c.keyId !== null && c.status !== "Revoked"

export function CredentialSkeleton() {
  return (
    <div role="status" aria-label="Loading API keys" className="flex flex-col overflow-hidden rounded-xl border border-[#E5EAF0]">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2 border-b border-[#E5EAF0] px-4 py-4 last:border-b-0">
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-sidebar-accent" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-sidebar-accent" />
        </div>
      ))}
      <span className="sr-only">Loading API keys…</span>
    </div>
  )
}

export function CredentialEmpty({ environmentLabel }: { environmentLabel: string }) {
  return (
    <Empty className="gap-4 rounded-xl border border-dashed border-[#E5EAF0] px-6 py-8 md:p-8">
      <EmptyHeader>
        <EmptyMedia variant="default" className="mb-0 flex size-10 items-center justify-center rounded-xl bg-sidebar-accent text-primary">
          <KeyRound className="size-[18px]" />
        </EmptyMedia>
        <EmptyTitle className="text-[14px] font-semibold text-foreground">No {environmentLabel} keys yet</EmptyTitle>
        <EmptyDescription className="text-[12.5px] text-sidebar-muted">
          Keys you create appear here. Each secret is shown once, when it&apos;s issued.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

const linkClass =
  "rounded-sm text-[12px] font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:text-sidebar-muted disabled:no-underline"

export function CredentialList({
  credentials, approvalRequired, operation, page, hasMore, onPageChange,
  confirmation, onRequestConfirm, onCancelConfirm, onRevoke, onReplace, onCheck,
  replaceDisabledReason, label, disabled, pagingDisabled, unknownAttempt,
  rename, onStartRename, onRenameDraftChange, onSaveRename, onCancelRename, onCheckRename,
}: {
  rename: Rename | null; onStartRename: (id: string) => void; onRenameDraftChange: (draft: string) => void;
  onSaveRename: () => void; onCancelRename: () => void; onCheckRename: (discard: boolean) => void;
  credentials: Credential[]; approvalRequired: boolean; operation: Operation;
  page: number; hasMore: boolean; onPageChange: (page: number) => void;
  confirmation: Confirmation; onRequestConfirm: (confirmation: NonNullable<Confirmation>) => void;
  onCancelConfirm: () => void; onRevoke: (attemptId: string) => void;
  onReplace: (attemptId: string) => void; onCheck: (attemptId: string) => void;
  replaceDisabledReason: string | null; label: string; disabled: boolean;
  pagingDisabled: boolean; unknownAttempt: string | null;
}) {
  const busy = disabled
  const pageItems = credentials
  const hasPrevious = page > 0
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={label} className="overflow-hidden rounded-xl border border-[#E5EAF0]">
        {pageItems.map((credential) => {
          const editing = rename?.attemptId === credential.attemptId ? rename : null
          const status = describeStatus(credential, approvalRequired)
          const pending = confirmation?.attemptId === credential.attemptId ? confirmation : null
          const rowOp =
            (operation?.kind === "revoke" || operation?.kind === "check") && operation.attemptId === credential.attemptId
              ? operation.kind
              : null
          const showCheck = canCheck(credential) || unknownAttempt === credential.attemptId
          const showReplace = credential.status === "Active"
          const showRevoke = canRevoke(credential)
          const idCodeId = `key-id-${credential.attemptId}`
          const keyRef = credential.keyId ?? "pending request"
          return (
            <li key={credential.attemptId} className="flex flex-col gap-3 border-b border-[#E5EAF0] px-4 py-4 last:border-b-0">
              <div className="flex items-start gap-3 sm:gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
                    {editing ? <InlineNameEditor key={credential.attemptId} credential={credential} rename={editing}
                      onDraftChange={onRenameDraftChange} onSave={onSaveRename} onCancel={onCancelRename} onCheck={onCheckRename} /> :
                      <span className="flex min-w-0 items-center gap-1">
                        <p id={`key-label-${credential.attemptId}`} dir="auto" className={cn("min-w-0 text-[13.5px] leading-snug [overflow-wrap:anywhere]",
                          credential.name ? "font-semibold text-foreground" : credential.keyId ? "font-mono text-[12.5px] font-medium text-foreground" : "font-medium text-sidebar-muted")}>
                          {credential.name ?? credential.keyId ?? "Pending request"}
                        </p>
                        {credential.keyId && <button type="button" disabled={busy} data-edit-name-for={credential.attemptId}
                          onClick={() => onStartRename(credential.attemptId)} aria-label={credential.name ? "Rename key" : "Name key"}
                          aria-describedby={`key-label-${credential.attemptId}`} title={credential.name ? "Rename key" : "Name key"}
                          className="flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-50">
                          <Pencil className="size-3.5" aria-hidden />
                        </button>}
                      </span>}
                    <StatusBadge tone={status.tone}>{credential.status}</StatusBadge>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-sidebar-muted">
                    Created <time dateTime={credential.createdAt}>{formatCreated(credential.createdAt)}</time>
                    {status.detail && (
                      <>
                        {" "}
                        <span aria-hidden>·</span> {status.detail}
                      </>
                    )}
                  </p>
                </div>

                {!pending && (showCheck || showReplace || showRevoke) && (
                  <div className="flex min-h-8 shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-1">
                    {rowOp && (
                      <span role="status" className="flex items-center gap-1.5 text-[12px] text-sidebar-muted">
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                        {rowOp === "revoke" ? "Revoking…" : "Checking…"}
                      </span>
                    )}
                    {!rowOp && showCheck && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCheck(credential.attemptId)}
                        aria-label={`Check status of ${keyRef}`}
                        className={cn(linkClass, "text-primary focus-visible:ring-primary/40")}
                      >
                        Check status
                      </button>
                    )}
                    {!rowOp && showReplace && (
                      <button
                        type="button"
                        disabled={replaceDisabledReason !== null}
                        title={replaceDisabledReason ?? undefined}
                        onClick={() => onRequestConfirm({ kind: "replace", attemptId: credential.attemptId })}
                        aria-label={`Replace key ${keyRef}`}
                        className={cn(linkClass, "text-primary focus-visible:ring-primary/40")}
                      >
                        Replace
                      </button>
                    )}
                    {!rowOp && showRevoke && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRequestConfirm({ kind: "revoke", attemptId: credential.attemptId })}
                        aria-label={`Revoke key ${keyRef}`}
                        className={cn(linkClass, "text-[#B42318] focus-visible:ring-[#B42318]/30")}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex min-h-9 items-center gap-3 rounded-lg border border-[#E5EAF0] py-1 pl-3 pr-1">
                <span className="shrink-0 text-[11.5px] text-sidebar-muted">Key ID</span>
                {credential.keyId ? (
                  <>
                    <code id={idCodeId} className="min-w-0 flex-1 break-all font-mono text-[12px] text-foreground">
                      {credential.keyId}
                    </code>
                    <CopyButton
                      value={credential.keyId}
                      label="Copy key ID"
                      describedBy={idCodeId}
                    />
                  </>
                ) : (
                  <span className="min-w-0 flex-1 text-[12px] italic text-sidebar-muted">Not assigned</span>
                )}
              </div>

              {credential.predecessorKeyId && (
                <p className="break-all text-[11.5px] leading-relaxed text-sidebar-muted">
                  Replaces <code className="font-mono text-foreground">{credential.predecessorKeyId}</code>
                </p>
              )}

              {pending && (
                <ConfirmPanel
                  disabled={busy || (pending.kind === "replace" && replaceDisabledReason !== null)}
                  inheritedName={credential.name ?? null}
                  kind={pending.kind}
                  onCancel={onCancelConfirm}
                  onConfirm={() =>
                    pending.kind === "revoke" ? onRevoke(credential.attemptId) : onReplace(credential.attemptId)
                  }
                />
              )}
            </li>
          )
        })}
      </ul>

      {(hasPrevious || hasMore) && (
        <nav aria-label={`${label} pages`} className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-sidebar-muted" aria-live="polite">
            Page {page + 1}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!hasPrevious || pagingDisabled}
              onClick={() => onPageChange(page - 1)}
              className="h-8 rounded-lg px-2.5 text-[12px] text-sidebar-foreground hover:bg-sidebar-accent"
            >
              <ChevronLeft data-icon="inline-start" />
              Previous
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!hasMore || pagingDisabled}
              onClick={() => onPageChange(page + 1)}
              className="h-8 rounded-lg px-2.5 text-[12px] text-sidebar-foreground hover:bg-sidebar-accent"
            >
              Next
              <ChevronRight data-icon="inline-end" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}

function ConfirmPanel({
  inheritedName,
  disabled,
  kind,
  onCancel,
  onConfirm,
}: {
  inheritedName: string | null
  disabled: boolean
  kind: "revoke" | "replace"
  onCancel: () => void
  onConfirm: () => void
}) {
  const isRevoke = kind === "revoke"
  return (
    <div
      role="group"
      aria-label={isRevoke ? "Confirm revocation" : "Confirm replacement"}
      className={cn("flex flex-col gap-3 rounded-lg border p-3", isRevoke ? "border-[#B42318]/30" : "border-primary/25")}
    >
      <div className="flex flex-col gap-1">
        <p className={cn("text-[12.5px] font-semibold", isRevoke ? "text-[#B42318]" : "text-foreground")}>
          {isRevoke ? "Revoke this key permanently?" : "Create a replacement key?"}
        </p>
        <p className="text-[12px] leading-relaxed text-sidebar-muted">
          {isRevoke
            ? "Two of Swords will deny every new request that uses this key. This can't be undone. Requests already authorized before revocation may still finish. The key stays in your history as Revoked."
            : "A new key and secret are issued. This key is not revoked automatically. It keeps working until you revoke it, so switch your integration to the new key first."}
        </p>
      </div>
      {!isRevoke && <p className="text-[12px] leading-relaxed text-sidebar-muted">
        {inheritedName ? <>The new key keeps this key&apos;s name, <span dir="auto" className="font-medium text-foreground [overflow-wrap:anywhere]">{inheritedName}</span>. You can rename either key afterward.</> : "The new key will be unnamed, like this one. You can name it afterward."}
      </p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          autoFocus
          disabled={disabled}
          onClick={onCancel}
          className="h-8 rounded-lg px-3 text-[12px] text-sidebar-foreground hover:bg-sidebar-accent"
        >
          Cancel
        </Button>
        {isRevoke ? (
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={onConfirm}
            className="h-8 rounded-lg bg-[#B42318] px-3 text-[12px] text-white hover:bg-[#9A1D14]"
          >
            Revoke key
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={disabled} onClick={onConfirm} className="h-8 rounded-lg px-3 text-[12px]">
            Create replacement
          </Button>
        )}
      </div>
    </div>
  )
}
