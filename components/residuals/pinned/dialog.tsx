'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { XIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[#0B1F1E]/60 backdrop-blur-[2px]',
        className,
      )}
      {...props}
    />
  )
}

/* Size is chosen by purpose, never per file:
   confirm   — a yes/no decision with a short summary (Archive, Approve, warnings)
   form      — change a few fields and save (Correct, Edit terms, Invite, Start month, Bonuses)
   workspace — a small hub with its own navigation (Account settings)
   The header icon tile is reserved for warning and destructive tones. */
const DIALOG_SIZES = {
  confirm: 'sm:max-w-[480px]',
  form: 'sm:max-w-[560px]',
  workspace: 'sm:max-w-[680px]',
} as const

export type DialogSize = keyof typeof DIALOG_SIZES

/* One vertical rhythm: 32 at the outer edge, 24 between header, body and footer. */
export const dialogSurfaceClass =
  'rounded-2xl border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(23,32,51,0.06),0_24px_64px_rgba(23,32,51,0.24)]'
export const dialogOverlayClass = 'bg-[#0B1F1E]/60 backdrop-blur-[2px]'
export const dialogHeaderClass = 'flex items-start gap-4 px-8 pt-8 pb-6'
export const dialogIconTileClass =
  'flex size-10 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent text-primary [&_svg]:size-5'
/* Only the title row clears the close button; the description runs full width. */
export const dialogTitleClass =
  'pr-10 font-serif text-[24px] font-medium leading-tight tracking-[-0.01em] text-[#172033] text-balance'
export const dialogDescriptionClass = 'text-[14px] leading-relaxed text-[#66727F] text-pretty'
export const dialogBodyClass = 'flex flex-col gap-5 border-t border-[#E5EAF0] px-8 py-6'
export const dialogFooterClass =
  'flex flex-col-reverse gap-2 border-t border-[#E5EAF0] px-8 py-6 sm:flex-row sm:items-center sm:justify-end sm:gap-3'
export const dialogSecondaryClass =
  'inline-flex h-10 items-center justify-center gap-2 rounded-[8px] border border-[#C9D1DB] bg-white px-5 text-[14px] font-medium text-[#172033] transition-colors hover:border-[#0F766E] hover:text-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
export const dialogCancelClass =
  'inline-flex h-10 items-center justify-center rounded-[8px] px-4 text-[14px] font-medium text-[#66727F] transition-colors hover:text-[#172033] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
export const dialogPrimaryClass =
  'inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[#0F766E] px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#0B5E59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
export const dialogWarningClass =
  'inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[#B45309] px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
export const dialogInputClass =
  'h-10 w-full rounded-[8px] border border-[#C9D1DB] bg-white px-3 text-[14px] text-[#172033] placeholder:text-[#9AA6B4] focus-visible:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-[#B42318] aria-[invalid=true]:focus-visible:ring-[#B42318]/20'
export const dialogLabelClass = 'text-[13px] font-medium text-[#172033]'
export const dialogHintClass = 'text-[12px] leading-relaxed text-[#66727F]'
export const dialogErrorClass = 'text-[12px] leading-relaxed text-[#B42318]'
export const dialogCloseClass =
  "absolute top-6 right-6 flex size-8 items-center justify-center rounded-md text-[#66727F] transition-colors hover:bg-sidebar-accent hover:text-primary focus:ring-2 focus:ring-primary/40 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

function DialogContent({
  className,
  children,
  showCloseButton = true,
  overlayClassName,
  closeClassName,
  size = 'form',
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  overlayClassName?: string
  closeClassName?: string
  size?: DialogSize
}) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 flex w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] max-h-[calc(100dvh-2rem)] flex-col overflow-y-auto p-0 duration-200',
          dialogSurfaceClass,
          DIALOG_SIZES[size],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className={cn(dialogCloseClass, closeClassName)}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({
  className,
  icon,
  tone = 'default',
  children,
  ...props
}: React.ComponentProps<'div'> & { icon?: React.ReactNode; tone?: 'default' | 'warning' }) {
  return (
    <div data-slot="dialog-header" className={cn(dialogHeaderClass, className)} {...props}>
      {icon && (
        <span
          className={cn(dialogIconTileClass, tone === 'warning' && 'bg-[#FFF3E9] text-[#B45309]')}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-left">{children}</div>
    </div>
  )
}

function DialogBody({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-body" className={cn(dialogBodyClass, className)} {...props} />
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="dialog-footer" className={cn(dialogFooterClass, className)} {...props} />
}

function DialogCancel({ className, type = 'button', ...props }: React.ComponentProps<'button'>) {
  return <button type={type} className={cn(dialogCancelClass, className)} {...props} />
}

/* Single-line choice between two or three short options. Use stacked radios
   instead when an option needs a description. */
function DialogSegmented<T extends string>({
  legend,
  name,
  value,
  onChange,
  options,
  disabled,
}: {
  legend: string
  name: string
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  disabled?: boolean
}) {
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className={cn(dialogLabelClass, 'mb-1.5')}>{legend}</legend>
      <div
        className="grid h-10 gap-1 rounded-[8px] border border-[#C9D1DB] p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((o) => {
          const checked = value === o.value
          return (
            <label
              key={o.value}
              className={cn(
                'flex min-w-0 cursor-pointer items-center justify-center rounded-[6px] px-2 text-[13px] font-medium transition-colors duration-75 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/30',
                checked ? 'bg-sidebar-accent text-primary' : 'text-[#536170] hover:text-[#172033]',
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              <span className="truncate">{o.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(dialogTitleClass, className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(dialogDescriptionClass, className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogCancel,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogSegmented,
  DialogTitle,
  DialogTrigger,
}
