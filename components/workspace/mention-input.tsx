"use client";
import { useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { selectMention, type NoteMention, type Mentionable } from "@/modules/notes/mentions";

/** Pinned v0 composer/picker presentation; explicit ranges replace demo name matching. */
export function MentionInput({ body, mentions = [], people, onChange, readOnly, autoFocus, onSave, onCancel }: {
  body: string; mentions?: NoteMention[]; people?: Mentionable[];
  onChange: (body: string, mentions?: NoteMention[]) => void;
  readOnly?: boolean; autoFocus?: boolean; onSave: () => void; onCancel?: () => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const q = query?.toLowerCase() ?? "";
  const matches = query === null || !people || readOnly ? [] : people.filter(p => p.name.toLowerCase().split(/\s+/).some(n => n.startsWith(q)) || p.name.toLowerCase().startsWith(q) || p.email.toLowerCase().startsWith(q)).slice(0, 6);
  const showEmpty = query !== null && !readOnly && matches.length === 0 && !!people && !query.includes(" ") && query.length <= 12;
  const pickerOpen = matches.length > 0 || showEmpty;
  function track(value: string, caret: number) {
    const m = value.slice(0, caret).match(/(?:^|\s)@([^@\n\r]*)$/u);
    setQuery(m ? m[1] : null); setActive(0);
  }
  function pick(person: Mentionable) {
    const el = ref.current;
    const caret = el?.selectionStart ?? body.length;
    if (readOnly) return;
    const selected = selectMention(body, caret, person, mentions);
    if (!selected) return;
    onChange(selected.body, selected.mentions);
    setQuery(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(selected.caret, selected.caret); });
  }
  return <div className="relative">
    {pickerOpen && <div className="absolute bottom-full left-0 z-10 mb-1.5 w-64 max-w-full overflow-hidden rounded-lg border border-[#E3E8EE] bg-white py-1 shadow-[0_8px_24px_rgba(23,32,51,0.10)]">
      <p className="px-3 pb-1 pt-1.5 text-[11.5px] font-medium text-[#8A95A3]">People with access</p>
      {matches.length ? <ul id={listId} role="listbox" aria-label="Mention a teammate">
        {matches.map((person, i) => <li key={person.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}
          onMouseDown={e => { e.preventDefault(); pick(person); }} onMouseEnter={() => setActive(i)}
          className={cn("flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13.5px] text-[#172033]", i === active && "bg-[#F0F7F6] text-[#0F766E]")}>
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[#E3E8EE] text-[10.5px] font-semibold text-[#536170]">{person.name.split(/\s+/).map(n => n[0]).join("").slice(0, 2)}</span>
          <span className="min-w-0 break-words">{person.name}{people?.some(p => p.id !== person.id && p.name === person.name) && <span className="block text-[11px] text-[#66727F]">{person.email}</span>}</span>
        </li>)}
      </ul> : <p className="px-3 pb-2 text-pretty text-[13px] leading-relaxed text-[#66727F]">{`No one with access matches “${query}”.`}</p>}
    </div>}
    <textarea ref={ref} autoFocus={autoFocus} aria-label="Note" aria-autocomplete={people ? "list" : undefined}
      aria-controls={matches.length ? listId : undefined} aria-activedescendant={matches.length ? `${listId}-${Math.min(active, matches.length - 1)}` : undefined}
      value={body} onChange={e => { onChange(e.target.value); track(e.target.value, e.target.selectionStart); }}
      onClick={e => track(body, e.currentTarget.selectionStart)} onBlur={() => setQuery(null)} readOnly={readOnly} maxLength={2000} rows={3}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (matches.length) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setActive(a => (a + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length); return; }
          if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); pick(matches[Math.min(active, matches.length - 1)]); return; }
        }
        if (e.key === "Escape" && pickerOpen) { e.preventDefault(); e.stopPropagation(); setQuery(null); return; }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(); }
        if (e.key === "Escape" && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
      }} placeholder={people ? "Add an internal note for your team — type @ to mention" : "Add an internal note for your team…"}
      className="w-full resize-none rounded-[8px] border border-[#E5EAF0] px-3 py-2 text-[12.5px] leading-relaxed text-[#3B4A5C] placeholder:text-[#AEB8C4] focus:border-[#0F766E] focus:outline-none focus:ring-1 focus:ring-[#0F766E]" />
  </div>;
}

export function MentionText({ body, mentions = [] }: { body: string; mentions?: NoteMention[] }) {
  let start = 0;
  const parts = mentions.flatMap((mention, i) => {
    const before = body.slice(start, mention.start);
    start = mention.end;
    return [before, <span key={i} className="font-medium text-[#0F766E]">{body.slice(mention.start, mention.end)}</span>];
  });
  return <>{parts}{body.slice(start)}</>;
}
