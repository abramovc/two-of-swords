"use client";

import { useEffect, useRef } from "react";
import { normalizeWebsite } from "@/modules/opportunities/website-state";

export function WebsiteEditor({ current, value, onChange, onSave, onCancel, onNone, busy, error, locked = false, allowClear = false, presentation = "ticket" }: {
  current: string; value: string; onChange: (v: string) => void; onSave: () => void; onCancel: () => void; onNone: () => void;
  busy: boolean; error?: string; locked?: boolean; allowClear?: boolean; presentation?: "row" | "ticket";
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const normalized = normalizeWebsite(value)?.value;
  const changed = (allowClear && !value.trim() && !!current) || (!!value.trim() && (normalized ?? value.trim()) !== current);
  return <div className={presentation === "row" ? "max-w-[380px]" : undefined}>
    <input ref={input} type="text" value={value} disabled={busy || locked} onChange={(e) => onChange(e.target.value)} aria-label="Their website"
      onKeyDown={(e) => { if (busy || locked || e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === "Escape") { e.preventDefault(); onCancel(); } else if (e.key === "Enter") { e.preventDefault(); if (changed) onSave(); } }}
      className={`w-full border-0 border-b border-[#0F766E] bg-transparent ${presentation === "row" ? "pb-1 text-[13.5px]" : "max-w-[320px] pb-1.5 text-[15px]"} leading-snug text-[#1A2430] outline-none focus:ring-0`} />
    {normalized && normalized !== value.trim() ? <p className="mt-1.5 text-[12px] text-[#9AA5B1]">Two of Swords will use {normalized}</p> : null}
    {error ? <p role="alert" className="mt-2 text-[13px] text-[#B4472E]">{error}</p> : null}
    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
      <button type="button" disabled={busy || (!locked && !changed)} onClick={onSave} className="font-medium text-[#0F766E] hover:text-[#0B5E59] disabled:cursor-not-allowed disabled:text-[#B6C0CA]">{busy ? "Saving…" : locked ? "Check save" : "Save"}</button>
      <button type="button" disabled={busy || locked} onClick={onCancel} className="text-[#8994A1] hover:text-[#4A5763]">Cancel</button>
      <button type="button" disabled={busy || locked} onClick={onNone} className="text-[#8994A1] hover:text-[#4A5763]">They don&apos;t have a website</button>
    </div>
  </div>;
}
