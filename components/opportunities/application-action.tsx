"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Loader2, RefreshCw } from "lucide-react";
import type { LinkedOpportunityApplication, MaterializationResult } from "@/modules/opportunities/materialization-result";

/** 761-owned SettledActions states from the pinned design. No readiness gate. */
export function useOpportunityApplicationAction({ initialApplication, create, check, onLinked, onOpen, blocked = false, navigationBlocked = false }: {
  initialApplication: LinkedOpportunityApplication | null;
  create: () => Promise<MaterializationResult>;
  check: () => Promise<MaterializationResult>;
  onLinked: () => void;
  onOpen: (href: string) => void;
  blocked?: boolean;
  navigationBlocked?: boolean;
}) {
  const [createdApplication, setApplication] = useState(initialApplication);
  const application = initialApplication ?? createdApplication;
  const [operationPhase, setPhase] = useState<"ready" | "creating" | "checking" | "failed" | "indeterminate" | "exists" | "changed" | "denied">("ready");
  const inFlight = operationPhase === "creating" || operationPhase === "checking";
  // A background refresh can discover the link before the request returns.
  // The active operation owns presentation until destination takeover.
  const phase = inFlight ? operationPhase : application ? "exists" : operationPhase;
  const pending = useRef(false);
  const [navigationIssue, setNavigationIssue] = useState(false);
  const currentBlocked = useRef(navigationBlocked);
  currentBlocked.current = navigationBlocked;
  const cta = "inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors hover:text-[#115E59] hover:underline hover:underline-offset-4 focus-visible:outline-[#0F766E] disabled:opacity-40";
  async function activate(reconcile: boolean) {
    if (pending.current || application || blocked) return;
    pending.current = true;
    setPhase(reconcile ? "checking" : "creating");
    let result: MaterializationResult;
    try { result = await (reconcile ? check() : create()); } catch { result = { kind: "indeterminate" }; }
    if (result.kind === "linked") {
      setApplication(result.application);
      const canOpen = result.application.accessible && !currentBlocked.current;
      onLinked();
      if (canOpen) {
        try {
          onOpen(`/applications/${result.application.id}`);
          return; // Keep the same busy button until document/route takeover.
        } catch { /* Retain the authorized link if navigation could not start. */ }
      }
      setNavigationIssue(result.application.accessible);
      setPhase("exists");
    } else setPhase(result.kind === "absent" ? "failed" : result.kind);
    pending.current = false;
  }
  const label = inFlight ? phase === "checking" ? "Checking…" : "Creating application…"
    : phase === "failed" ? "Try again" : phase === "indeterminate" ? "Check for it"
    : phase === "changed" || phase === "denied" ? "Reload Opportunity" : "Create application";
  const actionBlocked = blocked && phase !== "changed" && phase !== "denied";
  const action = phase === "exists" && application ? <span className="inline-flex flex-wrap items-center gap-3">
    <span className="hidden text-[12px] text-[#8994A1] sm:inline"><span className="font-mono">{application.reference}</span>{application.status ? " · " + application.status : ""}</span>
    {application.accessible ? <Link href={"/applications/" + application.id} className={cta}>Open application<ArrowRight className="size-3.5" strokeWidth={2.2} aria-hidden="true" /></Link> : <span className="text-[13px] text-[#7A8696]">Application linked · Access unavailable</span>}
  </span> : <button type="button" disabled={!inFlight && actionBlocked} aria-busy={inFlight || undefined} aria-disabled={inFlight || actionBlocked || undefined}
    onClick={() => { if (pending.current) return; if (phase === "changed" || phase === "denied") window.location.reload(); else void activate(phase === "indeterminate"); }} className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#0F766E] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 aria-busy:cursor-default">
    <span className="grid"><span aria-hidden="true" className="invisible col-start-1 row-start-1">Creating application…</span><span className="col-start-1 row-start-1">{label}</span></span>
    {inFlight ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={2.2} aria-hidden="true" />
      : phase === "failed" || phase === "indeterminate" ? <RefreshCw className="size-4" aria-hidden="true" /> : <ArrowRight className="size-4" strokeWidth={2.2} aria-hidden="true" />}
  </button>;
  const message = navigationIssue ? "The Application is linked. Open it when you are ready to leave this page." : phase === "failed" ? "We couldn't create the application. Nothing you entered was lost."
    : phase === "indeterminate" ? "We lost contact before this finished, so we can't tell whether the application was created. Check before creating another one."
    : phase === "changed" || phase === "denied" ? "This Opportunity or your access changed. Reload before continuing." : null;
  const notice = message ? <div className="mt-3 flex justify-end"><p aria-live="polite" className="flex max-w-[420px] items-start gap-1.5 text-left text-[13px] leading-relaxed text-[#172033]"><AlertTriangle className="mt-[2px] size-3.5 shrink-0 text-[#B42318]" aria-hidden="true" /><span>{message}</span></p></div> : null;
  const status = inFlight ? <span className="sr-only" role="status">{phase === "creating" ? "Creating application" : "Checking whether the application was created"}</span> : null;
  return { action, notice: <>{status}{notice}</>, pending: inFlight };
}

/** Retained native standalone surface; detail owns the progressive placement. */
export function OpportunityApplicationAction(props: Parameters<typeof useOpportunityApplicationAction>[0]) {
  const { action, notice } = useOpportunityApplicationAction(props);
  return <div>{action}{notice ? <div className="mt-2">{notice}</div> : null}</div>;
}
