"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import type { OpportunityFieldId } from "@/modules/opportunities/reference";
import { cn } from "@/lib/utils";

export function OpportunityFieldEditor({ id, label, value, busy, locked, error, onSave, onCancel, onDraftChange, presentation = "row" }: {
  presentation?: "row" | "ticket";
  id: OpportunityFieldId; label: string; value: string; busy: boolean; locked: boolean; error?: string;
  onSave: (value: string) => void; onCancel: () => void; onDraftChange: (value: string) => void;
}) {
  const ticket = presentation === "ticket";
  const draft = value;
  const setDraft = onDraftChange;
  const [query, setQuery] = useState("");
  const definition = getFiservV3FieldDefinition(id);
  const options = definition.valueType === "boolean"
    ? [{ value: "true", label: id === "legal_address_same_as_business" ? "Same as legal address" : "Yes" }, { value: "false", label: id === "legal_address_same_as_business" ? "Different from legal address" : "No" }]
    : definition.options;
  const searchable = !!options && (options.length > 10 || id === "business_industry");
  const matches = options?.filter((option) => `${option.value} ${option.label}`.toLowerCase().includes(query.trim().toLowerCase()));
  const unlisted = draft !== "" && options && !options.some((option) => option.value === draft);
  return <div className={ticket ? "flex flex-wrap items-center gap-2" : "max-w-[380px]"} onKeyDown={(event) => {
    if (event.key === "Escape" && !busy && !locked) { event.preventDefault(); onCancel(); }
  }}>
    {options ? <>
      {searchable ? <input type="text" value={query} autoFocus disabled={busy || locked} onChange={(event) => setQuery(event.target.value)} aria-label={`Search ${label} options`} placeholder={id === "business_industry" ? "Search by code or description…" : "Filter…"} className="mb-1.5 w-full border-0 border-b border-[#0F766E] bg-transparent pb-1 text-[13px] outline-none placeholder:text-[#B6C0CA]" /> : null}
      <ul role="listbox" aria-label={label} className="max-h-[220px] overflow-auto rounded-[4px] border border-[#E4EAF0] py-1" onKeyDown={(event) => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
        event.preventDefault(); buttons[next]?.focus();
      }}>
        <li role="option" aria-selected={draft === ""}>
          <button type="button" disabled={busy || locked} onClick={() => setDraft("")} className={cn("flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-[#F6F9FB] focus-visible:outline-[#0F766E]", draft === "" ? "text-[#0F766E]" : "text-[#8994A1]")}>
            <span aria-hidden="true" className={cn("size-1 shrink-0 rounded-full", draft === "" ? "bg-[#0F766E]" : "bg-transparent")} />No value
          </button>
        </li>
        {unlisted ? <li role="option" aria-selected className="flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-[#0F766E]">
          <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-[#0F766E]" />{draft}
          <span className="text-[11px] text-[#98A2AE]">· current, not a standard option</span>
        </li> : null}
        {(matches ?? []).map((option) => <li key={option.value} role="option" aria-selected={draft === option.value}>
          <button type="button" disabled={busy || locked} onClick={() => setDraft(option.value)} className={cn("flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-[#F6F9FB] focus-visible:outline-[#0F766E]", draft === option.value ? "text-[#0F766E]" : "text-[#8994A1]")}>
            <span aria-hidden="true" className={cn("size-1 shrink-0 rounded-full", draft === option.value ? "bg-[#0F766E]" : "bg-transparent")} />{id === "business_industry" && option.value ? formatFiservMccDisplay(option.value) : option.label}
          </button>
        </li>)}
        {matches?.length === 0 ? <li role="presentation" className="px-2.5 py-2 text-[12px] text-[#98A2AE]">No options match.</li> : null}
      </ul>
    </> : <div className={ticket ? "flex w-fit items-center gap-1 rounded-md border border-[#C9D3DC] bg-white px-2 py-1 focus-within:border-[#0F766E]" : undefined}>{ticket ? <span className="text-[14px] text-[#8994A1]">$</span> : null}<input type="text" value={draft} autoFocus disabled={busy || locked} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
      if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229 && !busy && !locked) { event.preventDefault(); onSave(draft); }
    }} inputMode={definition.valueType === "currency" || definition.valueType === "percent" ? "decimal" : definition.valueType === "phone" ? "tel" : definition.valueType === "email" ? "email" : "text"} aria-label={`${label} value`} aria-invalid={!!error} className={ticket ? "w-[92px] bg-transparent text-[14px] text-[#16212E] outline-none disabled:opacity-60" : "w-full border-0 border-b border-[#0F766E] bg-transparent pb-1 text-[13.5px] leading-snug text-[#1A2430] outline-none disabled:opacity-60"} /></div>}
    {error ? <p role="alert" className="mt-1.5 text-[12px] text-[#B4472E]">{error}</p> : null}
    <div className={ticket ? "flex items-center gap-4" : "mt-2 flex items-center gap-4"}>
      <button type="button" onClick={() => onSave(draft)} disabled={busy || (locked && !error)} className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium disabled:opacity-40", ticket ? "rounded-md bg-[#0F766E] px-3 py-1.5 text-white hover:bg-[#0B5E59]" : "text-[#0F766E] hover:text-[#0B5E59]")}>{busy ? <><Loader2 className="size-3.5 animate-spin" />Saving…</> : error ? "Try again" : "Save"}</button>
      <button type="button" onClick={onCancel} disabled={busy || locked} className="text-[13px] text-[#8994A1] hover:text-[#4A5763] disabled:opacity-50">Cancel</button>
    </div>
  </div>;
}
