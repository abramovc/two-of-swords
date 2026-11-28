"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OpportunityReference, OpportunityReferenceRow, OpportunitySubject } from "@/modules/opportunities/reference";
import { opportunitySerif } from "./canvas";
import Link from "next/link";
import { OpportunityNotesLink } from "./notes-link";
import styles from "./reference.module.css";

const meanings = { intake: "Supplied through external intake form", provider: "Resolved by Two of Swords from supporting evidence", internal: "Established by a Two of Swords user", merchant: "Merchant confirmed", unresolved: "Not yet established" };
const dots = { intake: "bg-[#98A2AE]", provider: "bg-[#2F6FEB]", internal: "bg-[#7A5BD0]", merchant: "bg-[#0F9E86]", unresolved: "border border-[#C4CDD6] bg-transparent" };

export function OpportunityValueRow({ row, editor, controls, history, evidence }: { row: OpportunityReferenceRow; editor?: ReactNode; controls?: ReactNode; history?: ReactNode; evidence?: ReactNode }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const meaning = meanings[row.provenance.class];
  return <div data-field-id={row.id} className={cn(styles.row, editor && styles.editing, "border-b border-[#F1F5F8]")}>
    <p className="text-[12.5px] text-[#6B7684]">{row.label}</p>
    <div className="min-w-0">
      {editor ?? <div className="flex items-baseline gap-3"><p className={cn("break-words text-[13.5px] [overflow-wrap:anywhere]", row.value ? "text-[#25313E]" : "text-[#9AA5B1]")}>{row.value || "—"}</p>{controls}</div>}
      {history}
      {row.relationship ? <p className="mt-1 text-[12px] leading-snug text-[#98A2AE]">{row.relationship}</p> : null}
    </div>
    <details ref={disclosure} className={cn(styles.provenance, "min-w-0 text-[12px] text-[#98A2AE]")} onKeyDown={(event) => {
      if (event.key === "Escape" && disclosure.current?.open) {
        disclosure.current.open = false;
        disclosure.current.querySelector("summary")?.focus();
        event.stopPropagation();
      }
    }}>
      <summary title={[meaning, ...row.evidence].join(" · ")} aria-label={`${row.label}: ${row.provenance.label}. Inspect provenance and evidence`} className="flex cursor-pointer list-none items-center gap-2 rounded-sm leading-none outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dots[row.provenance.class])} />
        <span className="min-w-0 break-words">{row.provenance.label}</span>
      </summary>
      <div className="mt-2 space-y-1 border-l border-[#E4EAF0] pl-3 text-[#6B7684]">
        <p>{meaning}</p>
        <p className="text-[11px]">Supporting evidence</p>
        {row.evidence.length ? <ul className="space-y-1">{row.evidence.map((evidence) => <li key={evidence}>{evidence}</li>)}</ul> : <p>No supporting evidence.</p>}
        {evidence}
      </div>
    </details>
  </div>;
}

// Pinned InspectState geometry; editing/history are deliberately owned by 763.
export function OpportunityReferenceView({ reference, name, onBack, initialSubject = "Business", focusOwnerId, renderRow, notice, embedded = false, notes }: {
  embedded?: boolean;
  notes?: { href: string; count: number };
  reference: OpportunityReference;
  name: string;
  onBack: () => void;
  initialSubject?: OpportunitySubject;
  focusOwnerId?: string;
  notice?: ReactNode;
  renderRow?: (row: OpportunityReferenceRow, ownerKey?: string) => ReactNode;
}) {
  const [subject, setSubject] = useState<OpportunitySubject>(initialSubject);
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (subject === "Owners" && focusOwnerId) focus.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [subject, focusOwnerId]);
  return <div className={embedded ? undefined : styles.container}>
    <div className={embedded ? undefined : styles.content}>
      <div className="max-w-[860px]">
        {!embedded ? <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 rounded-sm text-[13px] text-[#8994A1] transition-colors hover:text-[#0F766E] focus-visible:outline-[#0F766E]">
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />{name}
        </button> : null}
        {notice}
        <div aria-label="Reference subjects" className="mt-5 flex flex-wrap items-baseline gap-x-6 gap-y-3 border-b border-[#E4EAF0] pb-2.5">
          {(["Business", "Owners", "Processing"] as const).map((item) => <button key={item} type="button" onClick={() => setSubject(item)} aria-current={subject === item ? "page" : undefined} className={cn("rounded-sm text-[15px] transition-colors focus-visible:outline-[#0F766E]", subject === item ? "font-medium text-[#25313E]" : "text-[#98A2AE] hover:text-[#0F766E]")}>{item}</button>)}
          {notes ? <div className="ml-auto"><OpportunityNotesLink {...notes} /></div> : null}
        </div>
        {subject === "Owners" ? reference.Owners.map((owner) => <div key={owner.key} data-owner-key={owner.key} ref={owner.personId && owner.personId === focusOwnerId ? focus : undefined} className={cn("-mx-3 rounded-[3px] px-3", owner.personId && owner.personId === focusOwnerId && "bg-[#F6F9FB]")}>
          <div className={cn(styles.owner, "border-b border-[#E9EFF4]")}>
            <p className={cn("text-[13.5px] font-medium", owner.personId ? "text-[#25313E]" : "text-[#7C8794]")}>{owner.name}</p>
          </div>
          {owner.rows.map((row) => <div key={row.id}>{renderRow ? renderRow(row, owner.key) : <OpportunityValueRow row={row} />}</div>)}
        </div>) : reference[subject].map((row) => <div key={row.id}>{renderRow ? renderRow(row) : <OpportunityValueRow row={row} />}</div>)}
      </div>
    </div>
  </div>;
}

export const forwardLinkClass = "inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#115E59] hover:underline hover:underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 focus-visible:ring-offset-2";

export function OpportunityDetails({ children, reference, name, renderRow, notice, notes, resolved = true, onReturn, locality = "", action, actionNotice, historical = false, reviewed, onReview }: {
  children: ReactNode; reference: OpportunityReference; name: string; notice?: ReactNode;
  notes?: { href: string; count: number }; resolved?: boolean; onReturn?: () => void;
  locality?: string; action?: ReactNode; actionNotice?: ReactNode; historical?: boolean;
  reviewed: boolean; onReview: () => void;
  renderRow?: (row: OpportunityReferenceRow, ownerKey?: string) => ReactNode;
}) {
  const [inspecting, setInspecting] = useState(false);
  const entry = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const wasReady = useRef(resolved);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (resolved && !wasReady.current) setArrived(true);
    wasReady.current = resolved;
  }, [resolved]);
  function inspect() { if (resolved) { setInspecting(true); onReview(); } }
  function back() { setInspecting(false); onReturn?.(); requestAnimationFrame(() => entry.current?.focus()); }
  useEffect(() => { if (inspecting) backButton.current?.focus(); }, [inspecting]);
  const showDetails = inspecting && resolved;
  return <div className={cn(styles.container, styles.overview)}>
    <div className={styles.content}>
      <div className={showDetails ? "w-full min-w-0 max-w-[860px]" : "w-full min-w-0 max-w-[532px]"}>
        {!showDetails ? <Link href="/opportunities" className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-[#5B6472] hover:text-[#0F766E]"><ArrowLeft className="size-3.5" aria-hidden="true" />Opportunities</Link> : null}
        <div className={showDetails ? styles.detailHeader : styles.masthead}>
          {showDetails ? <button ref={backButton} type="button" onClick={back} className="group inline-flex min-w-0 items-center gap-1.5 text-left text-[13px] font-medium text-[#16212E] transition-colors hover:text-[#0F766E]"><ArrowLeft className="size-3.5 shrink-0 text-[#8994A1] transition-colors group-hover:text-[#0F766E]" aria-hidden="true" />{name}</button>
            : <h1 style={opportunitySerif} className="min-w-0 text-pretty text-[30px] font-normal leading-[1.14] tracking-[-0.02em] text-[#16212E]">{name}</h1>}
          <div className={styles.forward}>
            {/* One persistent native operation across both levels. */}
            <div hidden={!resolved || !(reviewed || historical)}>{action}</div>
            {resolved && !reviewed && !historical ? <button ref={entry} type="button" onClick={inspect} className={cn(forwardLinkClass, arrived && styles.reviewArrive)}>Review details<ArrowRight className="size-3.5" aria-hidden="true" /></button> : null}
          </div>
          {resolved && (reviewed || historical) && actionNotice ? <div className={styles.actionNotice}>{actionNotice}</div> : null}
          {!showDetails ? <div className={styles.metadata}><p className="min-w-0 break-words text-[13px] text-[#7A8794]">{locality}</p>{notes ? <OpportunityNotesLink {...notes} /> : null}</div> : null}
        </div>
        {arrived ? <span role="status" className="sr-only">Your business overview is ready. Review details is available.</span> : null}
        {showDetails ? <OpportunityReferenceView embedded reference={reference} name={name} onBack={back} renderRow={renderRow} notice={notice} notes={notes} /> : <>
          {resolved && (reviewed || historical) ? <p className="mt-7 text-[13px] leading-relaxed"><button ref={entry} onClick={inspect} className="group inline-flex items-center gap-1 text-[#5B6472] transition-colors hover:text-[#0F766E] focus-visible:text-[#0F766E]"><span className="underline-offset-4 group-hover:underline group-focus-visible:underline">View details</span><span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none">→</span></button></p> : null}
          <div className={reviewed || historical ? styles.reviewed : undefined}>{children}</div>
        </>}
      </div>
    </div>
  </div>;
}
