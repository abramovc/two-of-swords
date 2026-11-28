"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { MentionInput, MentionText } from "./mention-input";
import { getNoteContextAction } from "@/modules/notes/actions";
import type { NoteMention, NoteRecord, Mentionable } from "@/modules/notes/mentions";
import { Inter } from "next/font/google";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Building2,
  ChevronDown,
  FolderOpen,
  Plus,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { recordSerif, recordSectionHeading } from "./record-presentation";
import styles from "./record-activity.module.css";

export type RecordActivityItem = {
  id: string;
  kind: "event" | "note";
  text: string;
  mentions?: NoteMention[];
  who: string;
  when: string;
  origin?: "Opportunity" | "Application";
  href?: string;
  sourceLink?: { href: string; label: string };
};

// 848 integration boundary: callers own view transitions and all draft/save state.
// This presentation never invents save identities, merges refreshes or persists drafts.
export type ActivityViewState = {
  expanded: boolean;
  composing: boolean;
  notesOpen: boolean;
};
export type NoteComposerProps = {
  body: string;
  mentions?: NoteMention[];
  people?: Mentionable[];
  onChange: (body: string, mentions?: NoteMention[]) => void;
  onSave: () => void;
  onCancel?: () => void;
  pending: boolean;
  readOnly?: boolean;
  saveDisabled?: boolean;
  cancelDisabled?: boolean;
  saveLabel?: string;
  feedback?: ReactNode;
  autoFocus?: boolean;
};
const activityFont = Inter({ subsets: ["latin"], display: "swap" });
const focusRing =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const quietAction = cn(
  "group inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#0B5E58]",
  focusRing,
);
const quietIcon = "size-3.5 shrink-0";

export function NoteComposer({
  body,
  mentions,
  people,
  onChange,
  onSave,
  onCancel,
  pending,
  readOnly,
  saveDisabled,
  cancelDisabled,
  saveLabel,
  feedback,
  autoFocus = true,
}: NoteComposerProps) {
  return (
    <div>
      <MentionInput body={body} mentions={mentions} people={people} onChange={onChange}
        readOnly={pending || readOnly} autoFocus={autoFocus}
        onSave={() => { if (body.trim() && !pending && !saveDisabled) onSave(); }}
        onCancel={onCancel ? () => { if (!pending && !cancelDisabled) onCancel(); } : undefined} />
      {feedback}
      <div className="mt-3 flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={pending || cancelDisabled}
            className="inline-flex h-9 items-center rounded-md px-4 text-[13px] font-medium text-[#7A8696] transition-colors hover:bg-[#0F766E]/[0.06] hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-40"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={!body.trim() || pending || saveDisabled}
          className="inline-flex h-9 items-center rounded-md bg-[#0F766E] px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#0B5E59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none"
        >
          {pending ? "Saving…" : (saveLabel ?? "Save note")}
        </button>
      </div>
      {pending && (
        <p role="status" className="sr-only">
          Saving note
        </p>
      )}
    </div>
  );
}

function NoteByline({
  who,
  when,
  origin,
  sourceLink,
}: Pick<RecordActivityItem, "who" | "when" | "origin" | "sourceLink">) {
  const Icon =
    origin === "Opportunity"
      ? Building2
      : origin === "Application"
        ? FolderOpen
        : null;
  const stamp = when
    .replace(/\s[A-Z]{2,5}$/, "")
    .replace(new RegExp(`, ${new Date().getFullYear()},`), ",");
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-[#66727F]">
      <span>{`${who} · ${stamp}`}</span>
      {Icon && origin && (
        <span className="inline-flex items-center gap-1 text-[#2F6F68]">
          <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
          {`From ${origin.toLowerCase()}`}
        </span>
      )}
      {sourceLink && (
        <Link
          href={sourceLink.href}
          className={cn("text-[#0F766E] hover:underline", focusRing)}
        >
          {sourceLink.label}
        </Link>
      )}
    </span>
  );
}

function NotesSheet({
  open,
  onClose,
  notes,
  composer,
  notice,
  target,
  targetUnavailable,
  accessState,
}: {
  accessState: "pending" | "unavailable" | "ready";
  target?: string;
  targetUnavailable?: boolean;
  open: boolean;
  onClose: () => void;
  notes: RecordActivityItem[];
  composer?: NoteComposerProps;
  notice?: ReactNode;
}) {
  const [highlightId, setHighlightId] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const title = useId();
  const description = useId();
  useEffect(() => {
    if (!open) return;
    const sheet = dialog.current!;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overflow = document.documentElement.style.overflow;
    sheet.showModal();
    // Keep focus within the modal without opening the phone keyboard.
    sheet.focus();
    document.documentElement.style.overflow = "hidden";
    return () => {
      sheet.close();
      document.documentElement.style.overflow = overflow;
      if (previous?.isConnected && previous !== document.body) previous.focus();
      else
        sheet
          .closest("section")
          ?.querySelector<HTMLButtonElement>("h2 button")
          ?.focus();
    };
  }, [open]);
  useEffect(() => {
    if (!open || !thread.current || accessState !== "ready") return;
    if (targetUnavailable) {
      thread.current.scrollTop = 0;
      return;
    }
    if (target) {
      const element = Array.from(thread.current.querySelectorAll<HTMLElement>("[data-note-id]")).find(el => el.dataset.noteId === target);
      const reveal = window.setTimeout(() => {
        element?.scrollIntoView({ block: "center" });
        setHighlightId(element ? target : undefined);
      }, 60);
      const timer = window.setTimeout(() => setHighlightId(undefined), 2600);
      return () => { window.clearTimeout(reveal); window.clearTimeout(timer); };
    }
    thread.current.scrollTop = thread.current.scrollHeight;
  }, [open, notes.length, target, targetUnavailable, accessState]);
  useEffect(() => {
    // A clicked Save button becomes disabled during the existing async action.
    // Keep focus in the sheet if the browser blurs that control to the body.
    if (
      open &&
      dialog.current &&
      !dialog.current.contains(document.activeElement)
    )
      dialog.current.focus();
  }, [open, composer?.pending]);
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-labelledby={title}
      aria-describedby={description}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "button:not([disabled]), a[href], textarea:not([disabled])",
          ),
        );
        const first = controls[0],
          last = controls[controls.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === event.currentTarget)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === event.currentTarget)
        ) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            onClose();
        }
      }}
      className={cn(
        styles.sheet,
        "flex-col gap-0 border-l border-[#E3E8EE] bg-white p-0 text-[#172033] shadow-lg outline-none",
      )}
    >
      <div className="flex shrink-0 flex-row items-start justify-between gap-4 border-b border-[#EEF2F6] px-6 pb-5 pt-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h2
            id={title}
            style={recordSerif}
            className="text-[26px] font-normal leading-tight tracking-[-0.01em] text-[#172033]"
          >
            Notes
          </h2>
          <p
            id={description}
            role="status"
            className="text-[13px] text-[#66727F]"
          >{accessState === "pending"
            ? "Loading notes…"
            : accessState === "unavailable"
              ? "Notes unavailable"
              : `${notes.length} ${notes.length === 1 ? "note" : "notes"}`}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={cn(
            "-mr-2 -mt-1 inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-[#66727F] transition-colors hover:bg-[#F0F7F6] hover:text-[#0F766E]",
            focusRing,
          )}
        >
          <X className="size-5" aria-hidden />
          <span className="sr-only">Close notes</span>
        </button>
      </div>
      <div
        ref={thread}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5"
      >
        {(targetUnavailable || accessState === "unavailable") && <div role="status" className="mb-5 flex flex-col gap-0.5 border-l-2 border-[#C9D1DB] pl-3">
          <p className="text-[14px] font-medium text-[#172033]">{targetUnavailable ? "This note is no longer available" : "Notes are no longer available"}</p>
          <p className="text-pretty text-[13px] leading-relaxed text-[#66727F]">It may have been removed, or you may no longer have access to it.</p>
        </div>}
        {notice && (
          <div className="mb-4 text-[12px] text-[#7A8696]">{notice}</div>
        )}
        {accessState === "ready" && (notes.length === 0 ? (!targetUnavailable && (
          <p className="mt-auto text-pretty text-[14px] leading-relaxed text-[#66727F]">
            {composer
              ? "No notes yet. Add the first one below."
              : "No internal notes yet."}
          </p>
        )) : (
          <ol className="mt-auto flex flex-col divide-y divide-[#EEF2F6]">
            {[...notes].reverse().map((note) => (
              <li
                key={note.id} data-note-id={note.id}
                className="py-5 first:pt-0 last:pb-0"
              >
                <div className={cn("flex flex-col gap-1.5 rounded-sm transition-[background-color,box-shadow] duration-700", highlightId === note.id && "bg-[#F0F7F6] shadow-[0_0_0_8px_#F0F7F6]")}>
                <p className="whitespace-pre-wrap text-pretty text-[15px] leading-relaxed text-[#172033] [overflow-wrap:anywhere]">
                  <MentionText body={note.text} mentions={note.mentions} />
                </p>
                <NoteByline {...note} />
                </div>
              </li>
            ))}
          </ol>
        ))}
      </div>
      {composer && (
        <div className="shrink-0 border-t border-[#EEF2F6] px-6 pb-6 pt-4">
          <NoteComposer {...composer} onCancel={undefined} autoFocus={false} />
        </div>
      )}
    </dialog>
  );
}

export function RecordActivity({
  record,
  items,
  notes = items.filter((item) => item.kind === "note"),
  view,
  onViewChange,
  composer,
  notice,
  variant = "combined",
}: {
  variant?: "combined" | "notes" | "feed";
  record?: NoteRecord;
  items: RecordActivityItem[];
  /** Full authorized newest-first notes; never infer a count from a limited event projection. */
  notes?: RecordActivityItem[];
  view: ActivityViewState;
  onViewChange: (view: ActivityViewState) => void;
  composer?: NoteComposerProps;
  notice?: ReactNode;
}) {
  const router = useRouter();
  const targetId = useSearchParams().get("note") ?? undefined;
  const [context, setContext] = useState<{ people: Mentionable[]; noteIds: string[] } | null>();
  const [targetOpen, setTargetOpen] = useState<string>();
  const recordKind = record?.kind, recordId = record?.id;
  useEffect(() => {
    if (!recordKind || !recordId) return;
    let active = true;
    setContext(undefined);
    getNoteContextAction({ kind: recordKind, id: recordId }).then(result => { if (active) setContext(result); }).catch(() => { if (active) setContext(null); });
    return () => { active = false; };
  }, [recordKind, recordId, view.notesOpen, view.composing, targetId, notes.length]);
  useEffect(() => { setTargetOpen(targetId); }, [targetId, recordId]);
  const open = view.notesOpen || !!targetOpen;
  // Fresh server authorization fences cached read/write receipts before revealing
  // an exact target. Missing/revoked targets never supply identity or excerpts.
  const visibleNotes = record ? notes.filter(n => context?.noteIds.includes(n.id)) : notes;
  const connectedComposer = composer ? { ...composer, people: record ? context?.people : composer.people,
    readOnly: composer.readOnly || (record ? !context : false),
    saveDisabled: composer.saveDisabled || (record ? !context : false) } : undefined;
  const feed = variant === "feed";
  const rows = variant === "notes" ? notes : items;
  const panelId = useId();
  const headingId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const wasComposing = useRef(view.composing);
  useEffect(() => {
    if (wasComposing.current && !view.composing && !view.notesOpen)
      addButton.current?.focus();
    wasComposing.current = view.composing;
  }, [view.composing, view.notesOpen]);
  return (
    <section aria-labelledby={headingId} className={cn(activityFont.className, "flex flex-col gap-4 py-8")}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={headingId}>
            {feed ? <span className={recordSectionHeading}>Activity</span> : <button
              type="button"
              aria-expanded={view.expanded}
              aria-controls={panelId}
              onClick={() =>
                onViewChange({ ...view, expanded: !view.expanded })
              }
              className={cn(
                "group -mx-1 inline-flex items-center gap-1.5 rounded px-1",
                recordSectionHeading,
                focusRing,
              )}
            >
              {variant === "notes" ? "Notes" : "Activity"}
              <ChevronDown
                className={cn(
                  "size-4 text-[#8A95A3] transition-transform group-hover:text-[#36424F]",
                  view.expanded && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>}
          </h2>
          <p className="text-[13px] text-[#66727F]">{`${rows.length} ${variant === "notes" ? rows.length === 1 ? "note" : "notes" : rows.length === 1 ? "entry" : "entries"}`}</p>
        </div>
        <div className={cn("-mt-1 flex flex-wrap items-center gap-x-4 gap-y-1", feed && "hidden")}>
          {composer && !view.composing && (
            <button
              ref={addButton}
              type="button"
              onClick={() =>
                onViewChange({ ...view, composing: true, expanded: true })
              }
              className={quietAction}
            >
              <Plus className={quietIcon} strokeWidth={1.75} aria-hidden />
              Add note
            </button>
          )}
          {notes.length > 0 && (
            <button
              type="button"
              onClick={() => onViewChange({ ...view, notesOpen: true })}
              aria-haspopup="dialog"
              className={quietAction}
            >
              {`View all notes (${notes.length})`}
              <ArrowRight
                className={cn(
                  quietIcon,
                  "transition-transform group-hover:translate-x-0.5",
                )}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>
          )}
        </div>
      </div>
      <NotesSheet
        accessState={!record ? "ready" : context === undefined ? "pending" : context === null ? "unavailable" : "ready"}
        open={open}
        onClose={() => {
          setTargetOpen(undefined);
          onViewChange({ ...view, notesOpen: false });
          const url = new URL(window.location.href);
          if (url.searchParams.has("note")) {
            url.searchParams.delete("note");
            router.replace(url.pathname + url.search + url.hash, { scroll: false });
          }
        }}
        notes={visibleNotes}
        target={targetOpen && (!record || context?.noteIds.includes(targetOpen)) ? targetOpen : undefined}
        targetUnavailable={!!record && !!targetOpen && context !== undefined && !context?.noteIds.includes(targetOpen)}
        composer={connectedComposer}
        notice={notice}
      />
      {!feed && view.composing && !open && connectedComposer && (
        <div className="pb-6">
          <NoteComposer {...connectedComposer} />
        </div>
      )}
      <div id={panelId} hidden={!feed && !view.expanded}>
        {notice && <p className="mb-4 text-[12px] text-[#7A8696]">{notice}</p>}
        {rows.length === 0 && variant !== "combined" && <p className="text-[14px] text-[#66727F]">{feed ? "No activity yet." : "No notes yet."}</p>}
        <ol className="flex flex-col gap-5">
          {rows.filter(item => item.kind !== "note" || !record || context?.noteIds.includes(item.id)).map((item) => (
            <li key={item.id} className="flex flex-col gap-0.5">
              {variant !== "notes" && <span className="text-[15px] text-[#172033]">
                {item.kind === "note" ? (
                  "Note added"
                ) : item.href ? (
                  <Link
                    href={item.href}
                    className={cn("hover:underline", focusRing)}
                  >
                    {item.text}
                  </Link>
                ) : (
                  item.text
                )}
              </span>}
              <NoteByline {...item} />
              {item.kind === "note" && (
                <p className={cn("max-w-[62ch] whitespace-pre-wrap text-pretty border-l-2 border-[#E3E8EE] pl-3 text-[15px] leading-relaxed text-[#36424F] [overflow-wrap:anywhere]", variant === "notes" ? "mt-1.5" : "mt-2")}>
                  <MentionText body={item.text} mentions={item.mentions} />
                </p>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
