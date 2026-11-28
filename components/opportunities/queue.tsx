"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Search,
  ChevronRight,
  ChevronDown,
  Plus,
  Sparkles,
  AlertTriangle,
  Check,
  Archive,
  MoreHorizontal,
  X,
} from "lucide-react"
import { OPPORTUNITY_STATUSES, CLOSURE_REASONS, WAITING_CHOICES, WAITING_VALUES, type OpportunityStatus, type ClosureReason, type WaitingOnParty, type OperationalChange, type OperationalResult } from "@/modules/opportunities/operations";
import type { OpportunityQueueRow, OpportunityPerson, QueueResult } from "@/modules/opportunities/queue-view";
import { filterOpportunityQueue, defaultQueueFilters, UNASSIGNED, type FilterKey, type ActiveFilter, type DatePreset, type QuickFilter } from "@/modules/opportunities/queue-filters";
import { ListPageHeader } from "@/components/lists/list-page-header";
import { ListControlRow, ListQuickView, ListDateControl, ListFiltersButton, ListFilterChip } from "@/components/lists/list-controls";
import { ListEditorTrigger } from "@/components/lists/list-editor-trigger";
import { listTableClass, listTableHeadingClass, listTableRowClass } from "@/components/lists/list-presentation";
import styles from "./queue.module.css";
import { QueuePopover as Popover } from "./queue-popover";

// opportunity queue presentation adopts the pinned list through 813 presentation primitives.
// Domain reads, capabilities, revision handling and mutations remain Opportunity-owned.

function cn(...classes: (string | boolean | undefined | null)[]) {
  return classes.filter(Boolean).join(" ")
}

const NEW_OPPORTUNITY_HREF = "/opportunities/new"

type Tone = "neutral" | "blue" | "amber" | "green" | "muted"

const STATUS_TONE: Record<OpportunityStatus, Tone> = {
  New: "neutral",
  Researching: "blue",
  "Follow-up": "amber",
  "Application created": "green",
  Closed: "muted",
}

const WAITING_TONE: Record<WaitingOnParty, { text: string; dot: string }> = {
  "Two of Swords": { text: "text-[#0F766E]", dot: "bg-[#0F766E]" },
  Merchant: { text: "text-[#B45309]", dot: "bg-[#D97706]" },
  Application: { text: "text-[#2563A8]", dot: "bg-[#2563A8]" },
  None: { text: "text-[#7A8696]", dot: "bg-[#B0B9C4]" },
}

const STATUS_TEXT: Record<Tone, string> = {
  neutral: "text-[#2B3A4D]", blue: "text-[#2B3A4D]", amber: "text-[#B45309]",
  green: "text-[#1B7F45]", muted: "text-[#8A97A6]",
};
function StatusPill({ status }: { status: OpportunityStatus }) {
  return <span className={cn("whitespace-nowrap text-[12.5px] font-medium", STATUS_TEXT[STATUS_TONE[status]])}>{status}</span>;
}
function WaitingPill({ waiting }: { waiting: WaitingOnParty }) {
  const tone = WAITING_TONE[waiting];
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px]", tone.text)}><span className={cn("size-1.5 shrink-0 rounded-full", tone.dot)} />{waiting}</span>;
}
function OwnerFace({ person }: { person: OpportunityPerson | null }) {
  return <span className={cn("truncate text-[12.5px]", person ? "text-[#7A8696]" : "text-[#94A3B8]")} title={`Owner · ${person?.name ?? "Unassigned"}`}>{person?.name ?? "Unassigned"}</span>;
}
function AssigneeFace({ person }: { person: OpportunityPerson | null }) {
  return <span className={cn("truncate text-[13px]", person ? "text-[#2B3A4D]" : "text-[#94A3B8]")}>{person?.name ?? "Unassigned"}</span>;
}

function EditorTrigger({ open, cell, ariaLabel, onToggle, children }: {
  open: boolean; cell?: boolean; ariaLabel: string; onToggle: () => void; children: React.ReactNode;
}) {
  return <ListEditorTrigger cell={cell} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}
    onClick={(event) => { event.stopPropagation(); onToggle(); }}
    className="group/edit -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ring-1 ring-transparent transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 aria-expanded:ring-[#0F766E]/40">
    {children}
    {!cell && <ChevronDown className={cn("size-3 shrink-0 text-[#A6B0BC] opacity-0 transition-opacity duration-150 group-hover/edit:text-[#0F766E] group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100", open && "text-[#0F766E] opacity-100")} strokeWidth={2} />}
  </ListEditorTrigger>;
}

function StatusEditor({
  cell,
  revision,
  status,
  closureReason,
  onChange,
}: {
  cell?: boolean
  revision: number
  status: OpportunityStatus
  closureReason?: ClosureReason
  onChange: (s: OpportunityStatus, reason?: ClosureReason) => void
}) {
  // A refreshed row must dismiss a menu opened against older authority.
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const open = openedRevision === revision
  const setOpen = (value: boolean) => setOpenedRevision(value ? revision : null)
  const [pickingReason, setPickingReason] = useState(false)

  function close() {
    setOpen(false)
    setPickingReason(false)
  }

  return (
    <div className={cell ? "relative h-full" : "relative inline-block"} onClick={(e) => e.stopPropagation()}>
      <EditorTrigger
        cell={cell}
        open={open}
        ariaLabel={`Status ${status} — click to change`}
        onToggle={() => { setPickingReason(false); setOpen(!open); }}
      >
        <StatusPill status={status} />
      </EditorTrigger>
      {open && (
        <Popover width={pickingReason ? 210 : 208} onClose={close}>
          {!pickingReason ? (
            OPPORTUNITY_STATUSES.filter((s) => s !== "Application created").map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  if (s === "Closed") {
                    setPickingReason(true)
                    return
                  }
                  onChange(s)
                  close()
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F5FAF9]"
              >
                <StatusPill status={s} />
                {status === s ? (
                  <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />
                ) : s === "Closed" ? (
                  <ChevronRight className="size-3.5 shrink-0 text-[#A6B0BC]" strokeWidth={1.8} />
                ) : null}
              </button>
            ))
          ) : (
            <>
              <div className="flex items-center gap-1.5 border-b border-[#EEF2F6] px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-[#94A3B8]">
                <button type="button" onClick={() => setPickingReason(false)} className="hover:text-[#0F766E]">
                  Status
                </button>
                <ChevronRight className="size-3" strokeWidth={1.8} />
                <span className="text-[#536170]">Why closed?</span>
              </div>
              {CLOSURE_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => {
                    onChange("Closed", reason)
                    close()
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F5FAF9]"
                >
                  <span className="truncate">{reason}</span>
                  {closureReason === reason && <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />}
                </button>
              ))}
            </>
          )}
        </Popover>
      )}
    </div>
  )
}

function WaitingEditor({
  cell,
  revision,
  waiting,
  onChange,
}: {
  cell?: boolean
  revision: number
  waiting: WaitingOnParty
  onChange: (c: WaitingOnParty) => void
}) {
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const open = openedRevision === revision
  const setOpen = (value: boolean) => setOpenedRevision(value ? revision : null)
  return (
    <div className={cell ? "relative h-full" : "relative inline-block"} onClick={(e) => e.stopPropagation()}>
      <EditorTrigger
        cell={cell}
        open={open}
        ariaLabel={`Waiting on ${waiting} — click to change`}
        onToggle={() => setOpen(!open)}
      >
        <WaitingPill waiting={waiting} />
      </EditorTrigger>
      {open && (
        <Popover width={176} onClose={() => setOpen(false)}>
          {WAITING_CHOICES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                onChange(c)
                setOpen(false)
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F5FAF9]"
            >
              <WaitingPill waiting={c} />
              {waiting === c && <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />}
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}

function PeopleEditor({
  cell,
  revision,
  person,
  role,
  allowUnassigned,
  people,
  onChange,
}: {
  cell?: boolean
  revision: number
  person: OpportunityPerson | null
  role: "owner" | "assignee"
  allowUnassigned: boolean
  people: OpportunityPerson[]
  onChange: (p: OpportunityPerson | null) => void
}) {
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const open = openedRevision === revision
  const setOpen = (value: boolean) => setOpenedRevision(value ? revision : null)
  const face = role === "owner" ? <OwnerFace person={person} /> : <AssigneeFace person={person} />
  const label = role === "owner" ? "Owner" : "Assignee"
  const options: (OpportunityPerson | null)[] = allowUnassigned ? [...people, null] : people
  return (
    <div className={cell ? "relative h-full" : "relative inline-block"} onClick={(e) => e.stopPropagation()}>
      <EditorTrigger
        cell={cell}
        open={open}
        ariaLabel={person ? `${label} ${person.name} — click to change` : `${label} unassigned — click to assign`}
        onToggle={() => setOpen(!open)}
      >
        {face}
      </EditorTrigger>
      {open && (
        <Popover width={210} onClose={() => setOpen(false)}>
          {options.map((p) => (
            <button
              key={p?.id ?? "unassigned"}
              type="button"
              onClick={() => {
                onChange(p)
                setOpen(false)
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F5FAF9]"
            >
              <span className={cn("truncate", !p && "pr-0.5 italic text-[#94A3B8]")}>{p?.name ?? "Unassigned"}</span>
              {(person?.id ?? null) === (p?.id ?? null) && (
                <Check className="size-3.5 shrink-0 text-[#0F766E]" strokeWidth={2.2} />
              )}
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}

const LENSES: { id: QuickFilter; label: string }[] = [
  { id: "mine", label: "Assigned to me" },
  { id: "follow-up", label: "Follow-up" },
  { id: "waiting-payline", label: "Waiting on Two of Swords" },
  { id: "waiting-merchant", label: "Waiting on Merchant" },
];
const FILTER_LABEL: Record<FilterKey, string> = { status: "Status", waitingOn: "Waiting on", owner: "Owner", assignee: "Assignee", archived: "Archived" };
const DIMENSIONS: FilterKey[] = ["status", "waitingOn", "owner", "assignee", "archived"];

function NewOpportunityButton({ full }: { full?: boolean }) {
  return (
    <Link
      href={NEW_OPPORTUNITY_HREF}
      className={cn(
        "inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.25)] transition-colors hover:bg-[#0B5E59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        full && "w-full",
      )}
    >
      <Plus className="size-4" strokeWidth={2.4} />
      New opportunity
    </Link>
  )
}

function locationText(r: OpportunityQueueRow): string {
  if (r.city && r.state) return `${r.city}, ${r.state}`
  if (r.state) return r.state
  if (r.city) return r.city
  return "Location unavailable"
}

function IdentityCell({ r, size = "table" }: { r: OpportunityQueueRow; size?: "table" | "card" }) {
  const muted = r.status === "Closed"
  const loc = locationText(r)
  const reason = r.status === "Closed" ? r.closureReason : undefined
  const secondary = reason ? `${loc} · ${reason}` : loc
  return (
    <div className="min-w-0 max-w-[320px]">
      <Link
        href={`/opportunities/${r.id}`}
        title={r.displayName}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "block w-fit max-w-full truncate rounded font-semibold tracking-[-0.01em] underline-offset-2 hover:text-[#0B5E59] hover:underline group-hover/row:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          size === "card" ? "text-[14px]" : "text-[13px]",
          muted ? "text-[#5C6675]" : "text-[#172033]",
        )}
      >
        {r.displayName}
      </Link>
      <p className="truncate text-[11.5px] text-[#94A3B8]" title={secondary}>{secondary}</p>
    </div>
  )
}

function RowActions({ revision, onArchive }: { revision: number; onArchive: () => void }) {
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const open = openedRevision === revision
  const setOpen = (value: boolean) => setOpenedRevision(value ? revision : null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpenedRevision(null); ref.current?.querySelector("button")?.focus(); }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);


  return (
    <div className="relative inline-block" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(!open)
        }}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "inline-flex size-7 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#EEF2F6] hover:text-[#536170] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          open && "bg-[#EEF2F6] text-[#536170]",
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && (
        <Popover width={224} onClose={() => setOpen(false)}>
        <div role="menu" className="p-1.5">
          <button
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation()
              ref.current?.querySelector("button")?.focus();
              setOpen(false)
              onArchive()
            }}
            className="group/item flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium tracking-[-0.005em] text-[#B42318] transition-colors hover:bg-[#FDECEC]"
          >
            <Archive
              className="size-4 shrink-0 text-[#B42318]"
              strokeWidth={1.9}
            />
            Archive opportunity
          </button>
        </div>
        </Popover>
      )}
    </div>
  )
}

function ArchiveOpportunityModal({
  open,
  opportunity,
  onConfirm,
  onClose,
}: {
  open: boolean
  opportunity: OpportunityQueueRow | null
  onConfirm: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onClose);
  dismiss.current = onClose;
  useEffect(() => {
    if (!open) return
    const trigger = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); dismiss.current(); }
      if (e.key === "Tab") {
        const buttons = [...(dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }
    document.addEventListener("keydown", onKey)
    return () => { document.removeEventListener("keydown", onKey); if (trigger?.isConnected) trigger.focus({ preventScroll: true }); }
  }, [open])

  if (!open || !opportunity) return null

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-opp-title"
    >
      <div className="absolute inset-0 bg-[#0B1220]/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
      <div
        className="relative z-[61] w-full max-w-[420px] overflow-hidden rounded-t-[16px] border border-[#E8EDF2] bg-white shadow-[0_24px_64px_-16px_rgba(16,24,40,0.4)] sm:rounded-[16px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FFF3E9]">
            <Archive className="size-4.5 text-[#B45309]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="archive-opp-title" className="text-[16px] font-semibold tracking-[-0.01em] text-[#172033]">
              Archive this opportunity?
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#536170]">
              <span className="font-medium text-[#3B4A5C]">{opportunity.displayName}</span> will be removed from the
              default active queue but preserved — you can find it again through{" "}
              <span className="font-medium text-[#3B4A5C]">Filters → Archived</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[#94A3B8] transition-colors hover:bg-[#F5F7FA] hover:text-[#536170]"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#F1F4F7] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center rounded-[8px] border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#536170] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#B45309] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#92400E]"
          >
            <Archive className="size-3.5" strokeWidth={2.2} />
            Archive opportunity
          </button>
        </div>
      </div>
    </div>
  )
}

type RowHandlers = {
  people: OpportunityPerson[]
  onStatus: (id: string, s: OpportunityStatus, reason?: ClosureReason) => void
  onWaiting: (id: string, c: WaitingOnParty) => void
  onOwner: (id: string, p: OpportunityPerson | null) => void
  onAssignee: (id: string, p: OpportunityPerson | null) => void
  onRequestArchive: (r: OpportunityQueueRow) => void
}

function OpportunityTableRow({ r, h }: { r: OpportunityQueueRow; h: RowHandlers }) {
  const router = useRouter()
  return (
    <tr
      data-opportunity-row={r.id}
      onClick={() => router.push(`/opportunities/${r.id}`)}
      className={listTableRowClass}
    >
      <td className="px-4 py-3 align-middle">
        <IdentityCell r={r} />
      </td>
      <td data-edit-cell={r.capabilities.status || undefined} className={r.capabilities.status ? "h-px p-0 align-middle" : "px-3 py-3 align-middle"}>
        {r.capabilities.status ? <StatusEditor cell revision={r.revision} status={r.status} closureReason={r.closureReason} onChange={(s, reason) => h.onStatus(r.id, s, reason)} /> : <StatusPill status={r.status} />}
      </td>
      <td data-edit-cell={r.capabilities.waiting || undefined} className={r.capabilities.waiting ? "h-px p-0 align-middle" : "px-3 py-3 align-middle"}>
        {r.capabilities.waiting ? <WaitingEditor cell revision={r.revision} waiting={r.waitingOn} onChange={(c) => h.onWaiting(r.id, c)} /> : <WaitingPill waiting={r.waitingOn} />}
      </td>
      <td data-edit-cell={r.capabilities.assign || undefined} className={r.capabilities.assign ? "h-px p-0 align-middle" : "px-3 py-3 align-middle"}>
        {r.capabilities.assign ? <PeopleEditor cell revision={r.revision} person={r.assignee} role="assignee" allowUnassigned people={h.people} onChange={(p) => h.onAssignee(r.id, p)} /> : <AssigneeFace person={r.assignee} />}
      </td>
      <td data-edit-cell={r.capabilities.assign || undefined} className={r.capabilities.assign ? "h-px p-0 align-middle" : "px-3 py-3 align-middle"}>
        {r.capabilities.assign ? <PeopleEditor cell revision={r.revision} person={r.owner} role="owner" allowUnassigned people={h.people} onChange={(p) => h.onOwner(r.id, p)} /> : <OwnerFace person={r.owner} />}
      </td>
      <td className="px-3 py-3 align-middle">
        <span className="whitespace-nowrap text-[12px] text-[#7A8696]">{r.lastActivity}</span>
      </td>
      <td className="px-4 py-3 text-right align-middle">
        <div className="flex justify-end">
          {r.capabilities.archive && !r.archived ? <RowActions revision={r.revision} onArchive={() => h.onRequestArchive(r)} /> : null}
        </div>
      </td>
    </tr>
  )
}

function OpportunityCard({ r, h }: { r: OpportunityQueueRow; h: RowHandlers }) {
  const router = useRouter()
  return (
    <div
      role="link"
      data-opportunity-row={r.id}
      tabIndex={0}
      onClick={() => router.push(`/opportunities/${r.id}`)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") router.push(`/opportunities/${r.id}`)
      }}
      className="group/row block cursor-pointer rounded-[12px] border border-[#E5EAF0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-[#C5CCD6]"
    >
      <div className="flex items-start justify-between gap-3">
        <IdentityCell r={r} size="card" />
        {r.capabilities.status ? <StatusEditor revision={r.revision} status={r.status} closureReason={r.closureReason} onChange={(s, reason) => h.onStatus(r.id, s, reason)} /> : <StatusPill status={r.status} />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#A6B0BC]">Waiting</span>
          {r.capabilities.waiting ? <WaitingEditor revision={r.revision} waiting={r.waitingOn} onChange={(c) => h.onWaiting(r.id, c)} /> : <WaitingPill waiting={r.waitingOn} />}
        </div>
        {r.capabilities.assign ? <PeopleEditor revision={r.revision} person={r.assignee} role="assignee" allowUnassigned people={h.people} onChange={(p) => h.onAssignee(r.id, p)} /> : <AssigneeFace person={r.assignee} />}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#F1F4F7] pt-2.5">
        {r.capabilities.assign ? <PeopleEditor revision={r.revision} person={r.owner} role="owner" allowUnassigned people={h.people} onChange={(p) => h.onOwner(r.id, p)} /> : <OwnerFace person={r.owner} />}
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-[11.5px] text-[#7A8696]">{r.lastActivity}</span>
          {r.capabilities.archive && !r.archived ? <RowActions revision={r.revision} onArchive={() => h.onRequestArchive(r)} /> : null}
        </div>
      </div>
    </div>
  )
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-[12px] border border-[#E5EAF0] bg-white px-6 py-14 text-center"
    >
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#FBEDE9]">
        <AlertTriangle className="size-5 text-[#B4472E]" strokeWidth={1.8} />
      </span>
      <p className="text-[13px] font-semibold text-[#172033]">We couldn&apos;t load your opportunities</p>
      <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-[#7A8696]">
        Something went wrong on our end. Your opportunities are safe — this is only the list.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex items-center justify-center rounded-[8px] border border-[#D7DEE7] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:border-[#0F766E]"
      >
        Try again
      </button>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#D7DEE7] bg-white px-6 py-16 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#EAF6F4]">
        <Sparkles className="size-6 text-[#0F766E]" strokeWidth={1.7} />
      </span>
      <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#172033]">
        No opportunities yet
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#7A8696]">
        Start an opportunity by entering a business name, or continue without one.
      </p>
      <div className="mt-5">
        <NewOpportunityButton />
      </div>
    </div>
  )
}

function NoResults({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#E5EAF0] bg-white px-6 py-14 text-center">
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
        <Search className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
      </span>
      <p className="text-[13px] font-semibold text-[#172033]">No opportunities match these filters</p>
      <p className="mt-1 text-[12px] text-[#7A8696]">Try removing a filter to widen your results.</p>
      <button type="button" onClick={onClear} className="mt-4 text-[12.5px] font-medium text-[#0F766E] hover:text-[#0B5E59]">
        Clear filters
      </button>
    </div>
  )
}

export function OpportunityQueue({ initial, readAction, changeAction }: {
  initial: QueueResult;
  readAction: () => Promise<QueueResult>;
  changeAction: (id: string, input: unknown) => Promise<OperationalResult>;
}) {
  const [result, setResult] = useState(initial);
  const readSequence = useRef(0);
  const [busy, setBusy] = useState(false);
  const queue = useRef<HTMLFieldSetElement>(null);
  const [focusReturn, setFocusReturn] = useState<{ trigger: HTMLButtonElement | null; rowIndex: number } | null>(null);
  useEffect(() => {
    if (busy || !focusReturn) return;
    // Restore only after the refreshed DOM and enabled controls have committed.
    const remaining = [...(queue.current?.querySelectorAll<HTMLElement>('[data-opportunity-row]') ?? [])].filter((element) => element.getClientRects().length > 0);
    // The same position is the next row after removal, or the previous row
    // when the last one disappeared. Empty results return to queue controls.
    const neighbor = remaining[Math.max(0, Math.min(focusReturn.rowIndex, remaining.length - 1))]?.querySelector<HTMLAnchorElement>('a');
    const fallback = neighbor ?? queue.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? queue.current?.querySelector<HTMLAnchorElement>(`a[href="${NEW_OPPORTUNITY_HREF}"]`);
    (focusReturn.trigger?.isConnected ? focusReturn.trigger : fallback)?.focus({ preventScroll: true });
    setFocusReturn(null);
  }, [busy, focusReturn]);
  const [failure, setFailure] = useState<string | null>(null);
  const pending = useRef(false);
  const [lensId, setLensId] = useState<QuickFilter | null>(null);
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [datePreset, setDatePreset] = useState<DatePreset>("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<OpportunityQueueRow | null>(null);
  const reload = useCallback(async () => {
    const sequence = ++readSequence.current;
    // Keep the current result mounted until this read settles (the related implementation).
    try { const next = await readAction(); if (readSequence.current === sequence) setResult(next); }
    catch { if (readSequence.current === sequence) setResult({ ok: false }); }
  }, [readAction]);
  // Entry, back-navigation and tab return re-read current relationships/data;
  // no polling and no cross-user cache. Preserve filter state during refresh.
  useEffect(() => {
    let away = true;
    const leave = () => { away = true; };
    const enter = () => {
      if (document.visibilityState === "visible" && away && !pending.current) { away = false; void reload(); }
    };
    const visibility = () => document.visibilityState === "hidden" ? leave() : enter();
    window.addEventListener("blur", leave); window.addEventListener("focus", enter);
    window.addEventListener("pagehide", leave); window.addEventListener("pageshow", enter);
    document.addEventListener("visibilitychange", visibility);
    enter();
    return () => {
      window.removeEventListener("blur", leave); window.removeEventListener("focus", enter);
      window.removeEventListener("pagehide", leave); window.removeEventListener("pageshow", enter);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [reload]);
  const data = result.ok ? result.data : null;
  const rows = data?.rows ?? [];
  const today = data?.today ?? "";
  const phase = result.ok ? "ready" : "error";
  const isEmptyBook = rows.length === 0;
  const filtered = filterOpportunityQueue(rows, { lensId, filters, datePreset, customFrom, customTo }, data?.currentUserId ?? "", today);
  const options = useMemo(() => {
    const people = new Map<string, OpportunityPerson>();
    if (result.ok) {
      for (const person of result.data.people) people.set(person.id, person);
      for (const row of result.data.rows) for (const person of [row.owner, row.assignee]) if (person) people.set(person.id, person);
    }
    const persons = [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((person) => ({ value: person.id, label: person.name }));
    persons.push({ value: UNASSIGNED, label: "Unassigned" });
    return { status: OPPORTUNITY_STATUSES.map((value) => ({ value, label: value })), waitingOn: WAITING_VALUES.map((value) => ({ value, label: value })), owner: persons, assignee: persons, archived: [{ value: "Archived", label: "Archived" }] };
  }, [result]);
  async function change(id: string, change: OperationalChange, expectedRevision?: number) {
    const row = rows.find((row) => row.id === id);
    if (pending.current) return;
    if (!row) { setFailure("This Opportunity is unavailable. Reload the queue."); setArchiveTarget(null); return; }
    const trigger = queue.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]') ?? null;
    const visibleRows = [...(queue.current?.querySelectorAll<HTMLElement>('[data-opportunity-row]') ?? [])].filter((element) => element.getClientRects().length > 0);
    const rowIndex = visibleRows.findIndex((element) => element.dataset.opportunityRow === id);
    pending.current = true; setBusy(true); setFailure(null);
    try {
      const saved = await changeAction(id, { expectedRevision: expectedRevision ?? row.revision, change });
      if (!saved.ok) setFailure(saved.message);
      await reload();
    } catch { setFailure("Couldn’t confirm the change. Reload the queue to check its current state."); }
    finally {
      pending.current = false; setBusy(false); setArchiveTarget(null);
      setFocusReturn({ trigger, rowIndex });
    }
  }
  const handlers: RowHandlers = {
    people: data?.people ?? [],
    onStatus: (id, status, reason) => { if (status !== "Application created") void change(id, { kind: "status", status, reason }); },
    onWaiting: (id, waiting) => { if (waiting !== "Application") void change(id, { kind: "waiting", waiting }); },
    onOwner: (id, person) => void change(id, { kind: "owner", userId: person?.id ?? null }),
    onAssignee: (id, person) => void change(id, { kind: "assignee", userId: person?.id ?? null }),
    onRequestArchive: setArchiveTarget
  };

  const repeatsLens = (lens: QuickFilter | null, key: FilterKey, value: string) =>
    (lens === "follow-up" && key === "status" && value === "Follow-up") ||
    (lens === "mine" && key === "assignee" && value === data?.currentUserId) ||
    (lens === "waiting-payline" && key === "waitingOn" && value === "Two of Swords") ||
    (lens === "waiting-merchant" && key === "waitingOn" && value === "Merchant");
  const selectLens = (next: QuickFilter | null) => {
    setLensId(next);
    setFilters((cur) => cur.filter((filter) => !repeatsLens(next, filter.key, filter.value)));
  };
  const dimensions = DIMENSIONS.map((key) => ({ key, label: FILTER_LABEL[key], options: options[key] }));
  const menuDimensions = dimensions.map((dimension) => ({ ...dimension,
    options: dimension.options.filter((option) => !repeatsLens(lensId, dimension.key, option.value)),
  }));
  // Chip editing uses the same options as Filters, so neither can recreate a
  // redundant quick-view predicate. Archived is already the complete chip label.
  const chipDimensions = menuDimensions.map((dimension) => dimension.key === "archived"
    ? { ...dimension, label: "" }
    : dimension);
  const focusFilters = () => requestAnimationFrame(() => queue.current?.querySelector<HTMLButtonElement>('button[aria-label^="Filters"]')?.focus());
  const removeFilter = (i: number) => setFilters((cur) => cur.filter((_, idx) => idx !== i))
  const clearAll = () => {
    setLensId(null)
    setFilters([])
    setDatePreset(defaultQueueFilters.datePreset)
    setCustomFrom("")
    setCustomTo("")
    focusFilters();
  }

  return (
    <fieldset ref={queue} disabled={busy} className={`${styles.queue} flex min-h-full min-w-0 flex-col border-0 bg-white p-0`}>
      <ListPageHeader title="Opportunities" helper="Find, enrich, and qualify prospective merchants before creating an application."
        total={phase === "ready" && !isEmptyBook ? rows.length : undefined} visible={filtered.length} action={<NewOpportunityButton />} />

      {failure ? <div role="alert" className="px-5 py-3 text-[13px] text-[#B4472E]">{failure} <button type="button" className="underline" onClick={() => void reload()}>Reload queue</button></div> : null}
      <p role="status" className="sr-only">{busy ? "Saving change…" : ""}</p>

      {phase === "error" ? (
        <div className="min-w-0 flex-1 bg-white px-4 py-4 sm:px-5">
          <ErrorState onRetry={() => void reload()} />
        </div>
      ) : isEmptyBook ? (
        <div className="min-w-0 flex-1 bg-white px-4 py-4 sm:px-5">
          <EmptyState />
        </div>
      ) : (
        <>
          <ListControlRow
            quickViews={<><ListQuickView active={lensId === null} onSelect={() => selectLens(null)}>All</ListQuickView>
              {LENSES.map((lens) => <ListQuickView key={lens.id} active={lensId === lens.id} onSelect={() => selectLens(lens.id)}>{lens.label}</ListQuickView>)}</>}
            controls={<>
              <ListDateControl today={today} value={{ preset: datePreset, from: customFrom, to: customTo }}
                onChange={({ preset, from, to }) => { setDatePreset(preset); setCustomFrom(from); setCustomTo(to); }} />
              <ListFiltersButton dimensions={menuDimensions} active={filters} onToggle={(filter) => {
                if (filter.value === null) return;
                const next: ActiveFilter = { key: filter.key, value: filter.value };
                setFilters((cur) => cur.some((f) => f.key === next.key && f.value === next.value)
                  ? cur.filter((f) => !(f.key === next.key && f.value === next.value)) : [...cur, next]);
              }} />
            </>}
            chips={filters.length > 0 ? <>
              {filters.map((filter, index) => <ListFilterChip key={`${filter.key}-${filter.value}-${index}`} filter={filter}
                dimension={chipDimensions.find((dimension) => dimension.key === filter.key)!}
                onChange={(value) => { if (value !== null) setFilters((cur) => cur.some((f, i) => i !== index && f.key === filter.key && f.value === value)
                  ? cur.filter((_, i) => i !== index) : cur.map((f, i) => i === index ? { ...f, value } : f)); }}
                onRemove={() => removeFilter(index)} />)}
              <button type="button" onClick={() => { setFilters([]); focusFilters(); }} className="ml-1 text-[12px] font-medium text-[#7A8696] underline-offset-2 hover:text-[#0F766E] hover:underline">Clear all</button>
            </> : undefined}
          />

          <div className="min-w-0 flex-1 bg-white">
            {filtered.length === 0 ? (
              <div className="px-4 py-4 sm:px-5"><NoResults onClear={clearAll} /></div>
            ) : (
              <>
                <div className={`${styles.table} bg-white`}>
                  <table className={`${listTableClass} min-w-[860px]`}>
                    <thead>
                      <tr className={`whitespace-nowrap bg-white ${listTableHeadingClass}`}>
                        <th className="px-4 py-3 font-medium">Opportunity</th>
                        <th className="px-3 py-3 font-medium">Status</th>
                        <th className="px-3 py-3 font-medium">Waiting on</th>
                        <th className="px-3 py-3 font-medium">Assignee</th>
                        <th className="px-3 py-3 font-medium">Owner</th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">Last activity</th>
                        <th className="px-4 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((r) => (
                        <OpportunityTableRow key={r.id} r={r} h={handlers} />
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className={`${styles.cards} space-y-3 px-4 py-4 sm:px-5`}>
                  {filtered.map((r) => (
                    <OpportunityCard key={r.id} r={r} h={handlers} />
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      <ArchiveOpportunityModal
        open={archiveTarget !== null}
        opportunity={archiveTarget}
        onConfirm={() => {
          if (archiveTarget) void change(archiveTarget.id, { kind: "archive" }, archiveTarget.revision)
        }}
        onClose={() => setArchiveTarget(null)}
      />
    </fieldset>
  )
}
