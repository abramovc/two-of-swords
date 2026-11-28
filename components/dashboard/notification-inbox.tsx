"use client";
import { useUser } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { Inter } from "next/font/google";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Archive, ArchiveRestore, Bell } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MentionText } from "@/components/workspace/mention-input";
import { archiveNotificationsAction, listNotificationsAction, unreadNotificationAction } from "@/modules/notifications/actions";
import { notificationTime, type NoteNotification } from "@/modules/notifications/view";
import { cn } from "@/lib/utils";
const font = Inter({ subsets: ["latin"], display: "swap" });
type Inbox = { rows: NoteNotification[] | null; unread: boolean; error: string | null; busy: boolean;
  show: (open: boolean) => void; refresh: () => void; archive: (id: string | null, archived: boolean) => Promise<void> };
const Context = createContext<Inbox | null>(null);

/** Request-scoped data only. Focus/open/mutations refresh; no polling, storage
 * cache, client identity or optimistic success. Late responses are discarded. */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useUser(); const pathname = usePathname();
  const [rows, setRows] = useState<NoteNotification[] | null>(null);
  const [unread, setUnread] = useState(false); const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0), showing = useRef(false), saving = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++sequence.current; setRows(null); setUnread(false); setError(null);
    try {
      if (showing.current) {
        const result = await listNotificationsAction();
        if (request !== sequence.current) return;
        setRows(result); setUnread(result.some(n => n.available && !n.read && !n.archived));
      } else {
        const result = await unreadNotificationAction();
        if (request === sequence.current) setUnread(result);
      }
    } catch { if (request === sequence.current) setError('Could not load notifications. Try again.'); }
  }, []);
  useEffect(() => {
    void refresh();
    const clear = () => { sequence.current++; setRows(null); setUnread(false); };
    const focus = () => { if (document.visibilityState === 'visible') void refresh(); else clear(); };
    window.addEventListener('focus', focus); window.addEventListener('blur', clear);
    window.addEventListener('pageshow', focus); document.addEventListener('visibilitychange', focus);
    return () => { clear(); window.removeEventListener('focus', focus); window.removeEventListener('blur', clear);
      window.removeEventListener('pageshow', focus); document.removeEventListener('visibilitychange', focus); };
  }, [refresh, pathname, user?.id]);
  function show(open: boolean) { showing.current = open; void refresh(); }
  async function archive(id: string | null, archived: boolean) {
    if (saving.current) return;
    saving.current = true; setBusy(true); ++sequence.current; setRows(null); setUnread(false); setError(null);
    let failed = false;
    try { if (!await archiveNotificationsAction(id, archived)) failed = true; } catch { failed = true; }
    await refresh();
    if (failed) setError('Could not confirm this change. Refresh to check its saved state before trying again.');
    saving.current = false; setBusy(false);
  }
  return <Context.Provider value={{ rows, unread, error, busy, show, refresh: () => { void refresh(); }, archive }}>{children}</Context.Provider>;
}

function NotificationPanel() {
  const inbox = useContext(Context)!; const [tab, setTab] = useState<'inbox' | 'archive'>('inbox');
  const list = inbox.rows?.filter(n => n.archived === (tab === 'archive'));
  return <div className="flex h-[min(560px,80vh)] max-h-[var(--radix-popover-content-available-height)] flex-col">
    <div role="tablist" aria-label="Notifications" className="flex gap-4 border-b border-[#EEF2F6] px-4 pt-3">
      {(['inbox', 'archive'] as const).map(t => <button key={t} role="tab" type="button" aria-selected={tab === t}
        onClick={() => { setTab(t); inbox.refresh(); }}
        onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const next = t === 'inbox' ? 'archive' : 'inbox'; setTab(next); (e.currentTarget.parentElement?.querySelector(`[data-tab="${next}"]`) as HTMLElement)?.focus(); inbox.refresh(); } }}
        data-tab={t} className={cn('-mb-px border-b-2 pb-2.5 text-[13px] font-medium transition-colors',tab === t ? 'border-primary text-[#172033]' : 'border-transparent text-[#66727F] hover:text-[#172033]')}>{t === 'inbox' ? 'Inbox' : 'Archive'}</button>)}
    </div>
    {inbox.error && <div role="alert" className="px-4 py-3 text-[13px] text-[#66727F]">{inbox.error} <button onClick={inbox.refresh} className="underline">Refresh</button></div>}
    <div role="tabpanel" aria-label={tab === 'inbox' ? 'Inbox' : 'Archive'} aria-busy={!list} className="min-h-0 flex-1 overflow-y-auto p-1.5">
      {!list ? <span className="sr-only">Loading notifications</span> : list.length === 0 ? <div className="flex flex-col items-center gap-1 px-6 py-10 text-center">
        <p className="text-[13.5px] font-medium text-[#172033]">{tab === 'inbox' ? "You're all caught up" : 'Nothing archived'}</p>
        <p className="text-pretty text-[13px] leading-relaxed text-[#66727F]">{tab === 'inbox' ? 'Notes that mention you show up here.' : 'Archived notifications stay here until you move them back to Inbox.'}</p>
      </div> : <ul className="flex flex-col">{list.map(n => <li key={n.noteId} className="group relative">
        <a href={`/notifications/${n.noteId}`} target="_blank" rel="noopener noreferrer"
          className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-75 hover:bg-sidebar-accent/70 focus-visible:bg-sidebar-accent/70 focus-visible:outline-none">
          <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-[#D5DDE6] text-[10.5px] font-semibold text-[#2B3A4D]">{n.available ? (n.author ?? '').split(/\s+/).map(p => p[0]).slice(0,2).join('') : '—'}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-6 [@media(hover:none)]:pr-12">
            {n.available ? <><span className="text-[13px] leading-snug text-[#4A5868]"><span className="font-medium text-[#172033]">{n.author}</span> mentioned you on <span className="font-medium text-[#172033]">{n.recordName}</span></span>
              <span className="line-clamp-2 text-[13px] leading-relaxed text-[#4A5868]"><MentionText body={n.excerpt ?? ''} mentions={n.mentions} /></span>
              <span className="text-[11.5px] text-[#7A8696]">{n.at && notificationTime(n.at)}</span></> : <span className="text-[13px] text-[#66727F]">This note is no longer available</span>}
          </span>
          {!n.read && n.available && <span className="absolute right-3 top-3.5 size-2 rounded-full bg-primary group-hover:opacity-0 [@media(hover:none)]:right-10 [@media(hover:none)]:opacity-100"><span className="sr-only">Unread</span></span>}
        </a>
        <Tooltip><TooltipTrigger asChild><button type="button" disabled={inbox.busy} onClick={() => { void inbox.archive(n.noteId,tab === 'inbox'); }} aria-label={tab === 'inbox' ? 'Archive' : 'Move to Inbox'}
          className="absolute right-1.5 top-2 flex size-7 items-center justify-center rounded-md text-[#66727F] opacity-0 transition-opacity hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          {tab === 'inbox' ? <Archive className="size-[15px]" strokeWidth={1.75} /> : <ArchiveRestore className="size-[15px]" strokeWidth={1.75} />}
        </button></TooltipTrigger><TooltipContent side="left">{tab === 'inbox' ? 'Archive' : 'Move to Inbox'}</TooltipContent></Tooltip>
      </li>)}</ul>}
    </div>
    {tab === 'inbox' && !!list?.length && <div className="border-t border-[#EEF2F6] px-2 py-1.5"><button type="button" disabled={inbox.busy} onClick={() => { void inbox.archive(null,true); }} className="flex h-8 w-full items-center justify-center gap-2 rounded-md text-[13px] font-medium text-[#4A5868] transition-colors hover:bg-sidebar-accent/70 hover:text-primary"><Archive className="size-[14px]" strokeWidth={1.75} aria-hidden />Archive all</button></div>}
  </div>;
}

export function NotificationBell({ side = 'top', leading, anchorClassName }: { side?: 'top' | 'right' | 'bottom'; leading?: ReactNode; anchorClassName?: string }) {
  const inbox = useContext(Context)!; const [open, setOpen] = useState(false); const pathname = usePathname();
  useEffect(() => { setOpen(false); }, [pathname]);
  const trigger = <Tooltip><TooltipTrigger asChild><Popover.Trigger asChild><button type="button" aria-label={inbox.unread ? 'Notifications, unread' : 'Notifications'}
    className="relative flex size-[32px] shrink-0 items-center justify-center rounded-lg text-sidebar-muted transition-colors duration-75 hover:bg-sidebar-accent hover:text-primary data-[state=open]:bg-sidebar-accent data-[state=open]:text-primary"><Bell className="size-[17px]" strokeWidth={1.75} />
    {inbox.unread && <span aria-hidden className="absolute right-[7px] top-[7px] size-[7px] rounded-full bg-primary ring-2 ring-sidebar-bg" />}
  </button></Popover.Trigger></TooltipTrigger><TooltipContent side={side === 'bottom' ? 'bottom' : 'right'} sideOffset={8}>Notifications</TooltipContent></Tooltip>;
  return <Popover.Root open={open} onOpenChange={next => { setOpen(next); inbox.show(next); }}>
    {leading ? <Popover.Anchor asChild><div className={anchorClassName}>{leading}{trigger}</div></Popover.Anchor> : trigger}
    <Popover.Portal><Popover.Content aria-label="Notifications" side={side} align={side === 'top' ? 'start' : 'end'} alignOffset={leading ? 12 : 0} sideOffset={10} collisionPadding={12}
      onEscapeKeyDown={event => event.stopPropagation()}
      className={cn(font.className,'z-[75] w-[min(420px,calc(100vw-24px),var(--radix-popover-content-available-width))] overflow-hidden rounded-xl border border-[#E5EAF0] bg-white p-0 shadow-[0_8px_32px_rgba(23,32,51,0.12),0_2px_8px_rgba(23,32,51,0.06)]')}><NotificationPanel /></Popover.Content></Popover.Portal>
  </Popover.Root>;
}
