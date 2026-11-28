"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { checkOpportunityStartAction, searchOpportunityBusinessesAction, startOpportunityAction } from "@/modules/opportunities/actions";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowRight, Loader2, RefreshCw, Search } from "lucide-react";
import { correlationAddress, type BusinessCorrelation, type CorrelationMatch } from "@/modules/opportunities/correlation";
import { opportunitySerif } from "./canvas";
import { opportunityStartStorageKey, readOpportunityStartIntent, type OpportunityStartIntent } from "./start-intent";

const quietLink = "block rounded-sm text-left text-[13px] leading-relaxed text-[#6B7686] transition-colors hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:cursor-wait";

export function OpportunityEntry({ organizationId, userId }: { organizationId: string; userId: string }) {
  const router = useRouter();
  const inputId = useId();
  const listId = useId();
  const [active, setActive] = useState(0);
  const storageKey = opportunityStartStorageKey(organizationId, userId);
  const [query, setQuery] = useState("");
  const [ready, setReady] = useState(false);
  const [requestPending, setRequestPending] = useState(false);
  const [requestPhase, setRequestPhase] = useState<"starting" | "checking">("starting");
  const [navigating, startNavigation] = useTransition();
  const pending = requestPending || navigating;
  const [recovery, setRecovery] = useState<"uncertain" | "retry" | "invalid">("uncertain");
  const [origin, setOrigin] = useState<{ matches: CorrelationMatch[]; selected: string | null; manual: "manual" | "missing" | null } | null>(null);
  const [error, setError] = useState(false);
  const [intent, setIntent] = useState<OpportunityStartIntent | null>(null);
  const busy = useRef(false);
  const searchField = useRef<HTMLInputElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState<{ query: string; status: "searching" | "results" | "failed" | "paused"; matches: CorrelationMatch[] }>({ query: "", status: "results", matches: [] });
  const [retry, setRetry] = useState(0);
  const searching = useRef(false);
  const currentQuery = useRef(query);
  currentQuery.current = query;

  useEffect(() => {
    try {
      const saved = readOpportunityStartIntent(sessionStorage.getItem(storageKey));
      setIntent(saved);
      if (saved) {
        setOrigin(saved.correlation ? { matches: [{ selection: saved.correlation }], selected: saved.correlation.candidateReference, manual: null } : { matches: [], selected: null, manual: "manual" });
        setQuery(saved.correlation?.selectedCandidate.name ?? saved.intake.business_legal_name ?? "");
      }
      setReady(true);
    } catch {
      setError(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!ready || pending) return;
    if (intent) resumeButton.current?.focus();
    else searchField.current?.focus();
  }, [ready, intent, pending]);

  useEffect(() => {
    if (!ready || intent || query.trim().length < 3) return;
    let cancelled = false;
    // Debounce, one in-flight lookup and a bounded provider timeout. A changed
    // query never displays or selects results from an earlier request.
    const timer = setTimeout(async () => {
      if (searching.current) return;
      searching.current = true;
      setSearch({ query, status: "searching", matches: [] });
      try {
        const result = await searchOpportunityBusinessesAction(query);
        if (!cancelled && currentQuery.current === query) setSearch({ query, status: result.ok ? "results" : result.reason === "paused" ? "paused" : "failed", matches: result.ok ? result.matches : [] });
      } catch {
        if (!cancelled && currentQuery.current === query) setSearch({ query, status: "failed", matches: [] });
      } finally {
        searching.current = false;
        if (cancelled && currentQuery.current.trim().length >= 3) setRetry((value) => value + 1);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, ready, intent, retry]);

  async function start(selection?: BusinessCorrelation, reconcile = false) {
    if (busy.current || pending || !ready) return;
    busy.current = true;
    setRequestPending(true);
    setRequestPhase(reconcile ? "checking" : "starting");
    setError(false);
    try {
      const attempt = intent ?? {
        operationId: crypto.randomUUID(),
        intake: !selection && query.trim() ? { business_legal_name: query.trim() } : {},
        ...(selection ? { correlation: selection } : {})
      };
      // Persist before dispatch. Never replace the operation or its original input.
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
      if (!intent) setOrigin({ matches: search.matches, selected: selection?.candidateReference ?? null, manual: selection ? null : search.matches.length ? "missing" : "manual" });
      setIntent(attempt);
      let opportunityId: string;
      if (reconcile) {
        const result = await checkOpportunityStartAction(attempt);
        if (result.kind !== "found") {
          setRecovery(result.kind === "absent" ? "retry" : result.kind === "invalid" ? "invalid" : "uncertain");
          setError(true);
          return;
        }
        opportunityId = result.opportunityId;
      } else {
        const result = await startOpportunityAction(attempt);
        if (!result.opportunityId) {
          setRecovery(result.error === "invalid" ? "invalid" : "uncertain");
          setError(true);
          return;
        }
        opportunityId = result.opportunityId;
      }
      const confirmed = { ...attempt, opportunityId };
      sessionStorage.setItem(storageKey, JSON.stringify(confirmed));
      setIntent(confirmed);
      startNavigation(() => router.push(`/opportunities/${opportunityId}`));
      // Only the successfully rendered authorized detail acknowledges the receipt.
    } catch {
      setRecovery("uncertain");
      setError(true);
    } finally {
      busy.current = false;
      setRequestPending(false); // Navigation now owns pending, as in 830.
    }
  }

  const trimmed = query.trim();
  const status = search.query !== query ? "searching" : search.status;
  const matches = intent && origin ? origin.matches : ready && !intent && trimmed.length >= 3 && status === "results" ? search.matches : [];
  const selectedIndex = origin?.selected ? matches.findIndex(match => match.selection.candidateReference === origin.selected) : -1;
  const activeIndex = selectedIndex >= 0 ? selectedIndex : Math.min(active, Math.max(matches.length - 1, 0));
  const noMatch = trimmed.length >= 3 && status === "results" && matches.length === 0;
  const showManual = intent ? origin?.manual === "manual" : trimmed.length >= 3 && (noMatch || status === "failed" || status === "paused");
  const showMissingMatch = matches.length > 0;
  const busyLabel = requestPhase === "checking" ? "Checking…" : "Starting opportunity…";
  const spinner = <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />;

  function select(match: CorrelationMatch | undefined) {
    if (!match || busy.current || !ready || intent || search.query !== currentQuery.current) return;
    if (match.existing) router.push(`/opportunities/${match.existing.id}`);
    else void start(match.selection);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (intent || pending) { if (event.key !== "Tab") event.preventDefault(); return; }
    if (!matches.length || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setQuery("");
      setActive(0);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeIndex + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(matches[activeIndex]);
    }
  }

  return <section className="flex min-h-full w-full flex-col bg-white">
    <nav aria-label="Breadcrumb" className="px-4 pt-6 sm:px-8">
      <div className="mx-auto max-w-[1120px]">
        <Link href="/opportunities" className="-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[13px] text-[#6B7686] transition-colors hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40">
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />Opportunities
        </Link>
      </div>
    </nav>
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-10 px-5 pb-24 pt-14 sm:px-0 sm:pt-24">
      <header className="flex flex-col gap-3">
        <h1 style={opportunitySerif} className="text-balance text-[36px] font-normal leading-[1.1] tracking-[-0.02em] text-[#172033]">New opportunity</h1>
        <div className="flex flex-col gap-2 text-[14px] leading-relaxed">
          <p className="text-pretty font-medium text-[#172033]">Search for the business by legal name and select the match.</p>
          <p className="text-pretty text-[#3D4A5C]">Two of Swords checks official business records and brings in key details so you can review and update them before creating the application.</p>
        </div>
      </header>
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-[14px] font-medium text-[#172033]">Legal Business Name</label>
        <div className="group relative">
          <Search aria-hidden className="pointer-events-none absolute left-0 top-1/2 size-5 -translate-y-1/2 text-[#8994A1] transition-colors group-focus-within:text-[#0F766E]" />
          <input id={inputId} type="text" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }}
            onKeyDown={onKeyDown} ref={searchField} disabled={!ready} readOnly={pending || intent !== null} maxLength={2000}
            autoComplete="off" role="combobox" aria-expanded={matches.length > 0} aria-controls={matches.length ? listId : undefined}
            aria-autocomplete="list" aria-activedescendant={matches.length ? `${listId}-${activeIndex}` : undefined}
            className="h-12 w-full rounded-none border-0 border-b border-[#C5CED8] bg-transparent pl-8 pr-0 text-[20px] text-[#172033] caret-[#0F766E] outline-none transition-colors focus:border-b-[#0F766E] focus:shadow-[0_1px_0_0_#0F766E]" />
        </div>
        {matches.length > 0 ? <ul id={listId} role="listbox" aria-label="Registered businesses" aria-busy={pending || undefined} className="mt-1 flex flex-col overflow-hidden rounded-xl border border-[#E3E8EE] bg-white py-1">
          {matches.map((match, index) => <li key={`${match.selection.candidateReference}:${match.existing?.id ?? "new"}`}
            id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex} aria-disabled={intent !== null || undefined}
            onMouseEnter={() => { if (!intent && !pending) setActive(index); }} onMouseDown={(event) => event.preventDefault()} onClick={() => select(match)}
            className={`flex cursor-pointer items-baseline gap-4 px-4 py-3.5 transition-[background-color,opacity] ${index === activeIndex ? "bg-[#0F766E]/[0.09]" : ""} ${intent ? "cursor-default" : ""} ${intent && index !== selectedIndex ? "opacity-40" : ""}`}>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate text-[15px] font-medium leading-snug text-[#172033]">{match.selection.selectedCandidate.name}</span>
              <span className="truncate text-[13px] leading-snug text-[#6B7686]">{correlationAddress(match.selection)}</span>
              {match.existing ? <span className="text-pretty text-[13px] leading-snug text-[#0F766E]">Already in Two of Swords · {match.existing.owner}, {match.existing.opened}</span> : null}
            </span>
            {pending && index === selectedIndex ? <span className="inline-flex self-start shrink-0 items-center gap-1.5 text-[13px] font-medium text-[#0F766E]">{spinner}{busyLabel}</span> : match.existing ? <span className={`inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#0F766E] transition-opacity ${index === activeIndex ? "opacity-100" : "opacity-0"}`}>
              Open opportunity<ArrowRight className="size-3.5" strokeWidth={2} aria-hidden />
            </span> : null}
          </li>)}
        </ul> : null}
        {(!intent || (origin?.manual === "manual" && search.query === query)) && trimmed.length >= 3 ? <>
          {status === "searching" ? <p role="status" className="mt-5 text-[13px] leading-relaxed text-[#6B7686]">Checking the business registry…</p>
            : status === "failed" || status === "paused" ? <div className="mt-5 flex flex-col gap-4">
              <p role="status" className="text-[15px] leading-relaxed text-[#3D4A5C]">{status === "paused" ? "Business registry search is temporarily paused. You can start an opportunity manually." : "Two of Swords couldn't reach the business registry just now."}</p>
              <button type="button" disabled={!!intent || pending} className={`${quietLink} text-[#0F766E]`} onClick={() => setRetry((value) => value + 1)}>Try the search again</button>
            </div>
            : matches.length === 0 ? <div role="status" className="mt-5 flex flex-col gap-2 text-[15px] leading-relaxed">
              <p className="font-medium text-[#172033]">No registered business found.</p>
              <p className="text-pretty text-[#3D4A5C]">Check the spelling or try the full legal name, including LLC or Inc.</p>
            </div> : null}
        </> : null}
        {showManual || showMissingMatch ? <div className="mt-5 space-y-2.5">
          {showManual ? <button type="button" disabled={!ready} aria-disabled={!!intent || pending} aria-busy={pending || undefined} onClick={() => { if (!intent) void start(); }} className={`${quietLink} text-[#0F766E]`}>
            <span className="inline-grid align-top"><span aria-hidden className="invisible col-start-1 row-start-1">Start an opportunity for &ldquo;{trimmed}&rdquo; anyway</span><span className="col-start-1 row-start-1">{pending ? <span className="flex items-center gap-1.5">{spinner}{busyLabel}</span> : <>Start an opportunity for &ldquo;{trimmed}&rdquo; anyway</>}</span></span>
          </button> : null}
          {showMissingMatch ? <button type="button" disabled={!ready} aria-disabled={!!intent || pending} aria-busy={(pending && origin?.manual === "missing") || undefined} className={`${quietLink} ${intent && !origin?.manual ? "opacity-40" : ""}`} onClick={() => { if (!intent) void start(); }}>
            <span className="inline-grid align-top"><span aria-hidden className="invisible col-start-1 row-start-1">I can&apos;t find the registered business</span><span className="col-start-1 row-start-1">{pending && origin?.manual === "missing" ? <span className="flex items-center gap-1.5">{spinner}{busyLabel}</span> : <>I can&apos;t find the registered business</>}</span></span>
          </button> : null}
        </div> : null}
        <span className="sr-only" role="status">{pending ? busyLabel : ""}</span>
        {intent && !pending ? <div className="mt-3 flex flex-col items-start gap-2">
          <p role="status" className="flex items-start gap-1.5 text-[13px] leading-relaxed text-[#172033]">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[#B42318]" aria-hidden />
            {recovery === "invalid" ? "This saved start could not be accepted. Reload to recover your original request."
              : recovery === "retry" ? "No opportunity could be found for this start. Try again using the same request."
              : "We couldn't confirm whether the opportunity was started. Check before starting another one."}
          </p>
          <button ref={resumeButton} type="button" disabled={!ready} onClick={() => recovery === "invalid" ? location.reload() : void start(undefined, recovery !== "retry")} className={`${quietLink} text-[#0F766E]`}>
            <span className="inline-flex items-center gap-1.5"><RefreshCw className="size-3.5" aria-hidden />{recovery === "invalid" ? "Reload" : recovery === "retry" ? "Try again" : "Check for it"}</span>
          </button>
        </div> : null}
        {error && !intent ? <p role="alert" className="mt-3 text-[13px] leading-relaxed text-[#3D4A5C]">We couldn&apos;t save or read your start. Restore browser storage access or reload before continuing.</p> : null}
      </div>
    </div>
  </section>;
}
