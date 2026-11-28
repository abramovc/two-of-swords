"use client"

import { AlertTriangle, Check, Copy, Info, Loader2, RotateCw, ShieldAlert } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { CopyButton, useCopy } from "./credential-list"
import type { NoticeKind, Secret } from "./presentation"

type Tone = "info" | "warning" | "danger"

function Notice({
  tone,
  title,
  children,
  action,
  live,
}: {
  tone: Tone
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
  live?: "polite" | "assertive"
}) {
  const Icon = tone === "danger" ? ShieldAlert : tone === "warning" ? AlertTriangle : Info
  return (
    <div
      role={live === "assertive" ? "alert" : live ? "status" : undefined}
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start",
        tone === "danger" ? "border-[#B42318]/30" : tone === "warning" ? "border-[#B54708]/30" : "border-primary/25",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon
          className={cn(
            "mt-0.5 size-4 shrink-0",
            tone === "danger" ? "text-[#B42318]" : tone === "warning" ? "text-[#B54708]" : "text-primary",
          )}
          strokeWidth={1.75}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-[13px] font-semibold text-foreground">{title}</p>
          {children && <div className="text-[12px] leading-relaxed text-sidebar-muted">{children}</div>}
        </div>
      </div>
      {action && <div className="flex shrink-0 gap-2 sm:pl-2">{action}</div>}
    </div>
  )
}

const quietButton =
  "h-8 rounded-lg px-3 text-[12px] text-sidebar-foreground hover:bg-sidebar-accent"

export function EnvironmentSummary({
  heading,
  description,
  baseUrl,
}: {
  heading: string
  description: string
  /** Public configured endpoint, independent of credential permissions. */
  baseUrl?: string
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-[14px] font-semibold text-foreground">{heading}</h3>
        <p className="text-[12.5px] leading-relaxed text-sidebar-muted">{description}</p>
      </div>
        <div className="flex flex-col gap-1.5 rounded-xl border border-[#E5EAF0] px-4 py-3">
          <span className="text-[12px] font-medium text-foreground">API base URL</span>
          <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
            {baseUrl ? <>
            <code className="min-w-0 break-all font-mono text-[12px] text-foreground">{baseUrl}</code>
            <CopyButton value={baseUrl} label="Copy API base URL" />
            </> : <span className="sr-only">API base URL is unavailable.</span>}
          </div>
        </div>
    </div>
  )
}

export function AccessNotice({
  approvalRequired,
  hasActiveKeys,
}: {
  approvalRequired: boolean
  hasActiveKeys: boolean
}) {
  if (approvalRequired)
    return (
      <Notice tone="warning" title="Production approval required">
        Each user needs explicit Production approval from a Two of Swords Admin, including Admins. Contact them to
        request it. You can still view key details, check status, and revoke keys.
        {hasActiveKeys && " Keys shown as Active won't authorize Production requests until approval is granted."}
      </Notice>
    )
  return null
}

export function DeniedNotice() {
  return (
    <Notice tone="danger" title="Developer Settings isn't available for your account" live="assertive">
      Credential management is unavailable for your current identity. Contact Two of Swords if your access has changed.
    </Notice>
  )
}

export function ServiceError({ onReload, reloading }: { onReload: () => void; reloading: boolean }) {
  return (
    <Notice
      tone="danger"
      title="Developer Settings is temporarily unavailable"
      live="assertive"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onReload}
          disabled={reloading}
          className="h-8 rounded-lg border-[#E5EAF0] bg-white px-3 text-[12px] text-foreground hover:bg-sidebar-accent"
        >
          {reloading ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RotateCw data-icon="inline-start" />}
          Reload
        </Button>
      }
    >
      We couldn&apos;t load your keys. Reload refreshes only this list. It never repeats a key request.
    </Notice>
  )
}

export function IssuingNotice({ replace, environmentLabel }: { replace: boolean; environmentLabel: string }) {
  return (
    <div role="status" className="flex items-center gap-2.5 rounded-xl border border-primary/25 p-4">
      <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
      <p className="text-[13px] text-foreground">
        {replace ? "Issuing replacement key…" : `Issuing a new ${environmentLabel} key…`}{" "}
        <span className="text-sidebar-muted">Keep this page open.</span>
      </p>
    </div>
  )
}

/** One result notice at a time, mirroring the runtime's single notice slot. */
export function ResultNotice({
  kind,
  checkingUnknown,
  actionsDisabled,
  unknownAttempt,
  onCheckUnknown,
  onDismiss,
  onReload,
  secretShown,
}: {
  kind: NoticeKind | null
  checkingUnknown: boolean
  actionsDisabled: boolean
  unknownAttempt: boolean
  onCheckUnknown: () => void
  onDismiss: () => void
  onReload: () => void
  secretShown: boolean
}) {
  if (!kind) return null
  const dismiss = (
    <Button type="button" variant="ghost" size="sm" onClick={onDismiss} className={quietButton}>
      Dismiss
    </Button>
  )
  switch (kind) {
    case "interrupted":
      return (
        <Notice
          tone="warning"
          title={unknownAttempt ? "We couldn't confirm whether your key was issued" : "We couldn't confirm the request"}
          live="polite"
          action={unknownAttempt ? (
            <Button
              type="button"
              size="sm"
              onClick={onCheckUnknown}
              disabled={actionsDisabled}
              className="h-8 rounded-lg px-3 text-[12px]"
            >
              {checkingUnknown ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RotateCw data-icon="inline-start" />}
              {checkingUnknown ? "Checking…" : "Check status"}
            </Button>
          ) : undefined}
        >
          {unknownAttempt
            ? "The response was interrupted. Check status reconciles the request. If a key was created, Two of Swords revokes it because its secret never reached you. It won't issue another key and can't show a secret."
            : "The response was interrupted. Check status on the affected key to reconcile the request. Don't repeat issuance."}
        </Notice>
      )
    case "delivery-review":
      return (
        <Notice tone="warning" title="Secret delivery wasn't confirmed" live="polite">
          The key was created, but Two of Swords couldn&apos;t confirm you received its secret, so it isn&apos;t shown. Use
          Check status on the key marked Needs review before issuing another.
        </Notice>
      )
    case "review":
      return (
        <Notice tone="warning" title="Still needs review" live="polite" action={dismiss}>
          Two of Swords couldn&apos;t settle this request yet. Try Check status again later. Don&apos;t issue another key for
          the same integration until it&apos;s resolved.
        </Notice>
      )
    case "revoke-review":
      return (
        <Notice tone="warning" title="Revocation wasn't confirmed" live="polite">
          Two of Swords couldn&apos;t confirm the key was revoked. Use Check status on the key marked Needs review. Treat it as
          active until it shows Revoked.
        </Notice>
      )
    case "refresh-failed":
      return (
        <Notice
          tone="warning"
          title="Your key list couldn't be refreshed"
          live="polite"
          action={
            secretShown ? undefined : (
              <Button type="button" variant="ghost" size="sm" onClick={onReload} disabled={actionsDisabled} className={quietButton}>
                <RotateCw data-icon="inline-start" />
                Reload
              </Button>
            )
          }
        >
          {secretShown
            ? "Your new key was issued. Save the secret below first. Reloading after you select Done won't show it again."
            : "The list may be out of date. Reload refreshes only this list."}
        </Notice>
      )
    case "revoked":
      return (
        <Notice tone="info" title="Key revoked" live="polite" action={dismiss}>
          New requests using this key are denied.
        </Notice>
      )
    case "checked":
      return (
        <Notice tone="info" title="Status checked" live="polite" action={dismiss}>
          Your key list is up to date. Secrets can&apos;t be shown again.
        </Notice>
      )
  }
}

export function SecretPanel({
  secret,
  onDone,
  busy,
  copyRef,
}: {
  secret: Secret
  onDone: () => void
  busy: boolean
  copyRef: React.RefObject<HTMLButtonElement | null>
}) {
  const { result, copy } = useCopy()
  return (
    <section data-private="true" aria-labelledby="dev-secret-title" className="flex flex-col gap-3 rounded-xl border-2 border-primary/40 p-4">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#B54708]" strokeWidth={1.75} />
        <div className="flex min-w-0 flex-col gap-1">
          <h4 id="dev-secret-title" className="text-[13px] font-semibold text-foreground">
            Save your new secret now. It won&apos;t be shown again.
          </h4>
          <p className="text-[12px] leading-relaxed text-sidebar-muted">
            After you select Done, switch tabs, or leave this page, the secret is cleared and can&apos;t be recovered.
          </p>
          {secret.name && <p dir="auto" className="text-[12px] font-semibold text-foreground [overflow-wrap:anywhere]">{secret.name}</p>}
          {secret.keyId && <p className="break-all text-[11.5px] leading-relaxed text-sidebar-muted">
            Key ID <code className="font-mono text-foreground">{secret.keyId}</code>
          </p>}
          {secret.predecessorKeyId && (
            <p className="text-[11.5px] leading-relaxed text-sidebar-muted">
              <span className="break-all">
                Replaces <code className="font-mono text-foreground">{secret.predecessorKeyId}</code>.
              </span>{" "}
              The previous key keeps working. Revoke it yourself after your integration uses this key.
            </p>
          )}
        </div>
      </div>

      <code
        aria-label="New secret"
        data-private="true"
        className="ph-no-capture sentry-mask block select-all break-all rounded-lg border border-primary/20 bg-white px-3 py-2 font-mono text-[12px] leading-relaxed text-foreground"
      >
        {secret.value}
      </code>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className={cn("text-[12px]", result === "failed" ? "text-[#B42318]" : "text-primary")}>
          {result === "copied" && "Secret copied to clipboard."}
          {result === "failed" && "Couldn't copy to the clipboard. Select the secret and copy it manually."}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onDone}
            className="h-9 rounded-lg border-[#E5EAF0] bg-white px-3 text-[12.5px] text-foreground hover:bg-sidebar-accent"
          >
            Done
          </Button>
          <Button type="button" ref={copyRef} disabled={busy} onClick={() => copy(secret.value)} className="h-9 rounded-lg px-3 text-[12.5px]">
            {result === "copied" ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            {result === "copied" ? "Copied" : "Copy secret"}
          </Button>
        </div>
      </div>
    </section>
  )
}
