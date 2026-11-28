"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { createApplicationEntryAction, getApplicationEntryRecoveryAction } from "@/modules/applications/new-application-entry-action";
import {
  applicationStartStorageKey, readApplicationStartIntent, validateApplicationEntryName, LEGACY_APPLICATION_START_KEY,
  type ApplicationStartIntent,
} from "@/modules/applications/new-application-entry";

const focusRing = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const actionButton = "inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-[14px] font-medium transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 disabled:shadow-none";

export function ApplicationEntry({ organizationId, userId, initialName = "", initialSignature = false }: {
  organizationId: string; userId: string; initialName?: string; initialSignature?: boolean;
}) {
  const router = useRouter();
  const storageKey = applicationStartStorageKey(organizationId, userId);
  const [legalName, setLegalName] = useState(initialName);
  const [signatureAdded, setSignatureAdded] = useState(initialSignature);
  const [intent, setIntent] = useState<ApplicationStartIntent | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [creating, setCreating] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const pending = creating || navigating;
  const [error, setError] = useState<string | null>(null);
  const [needsCheck, setNeedsCheck] = useState(false);
  const busy = useRef(false);
  const inputId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const ready = !validateApplicationEntryName(legalName).error;

  useEffect(() => {
    let cancelled = false;
    async function recover() {
      let saved: ApplicationStartIntent | null;
      let raw: string | null;
      try {
        raw = sessionStorage.getItem(storageKey);
        saved = readApplicationStartIntent(raw);
      } catch {
        setError("The saved creation attempt could not be read. Restore browser storage access or contact support before starting another Application.");
        return;
      }
      if (saved) {
        try {
          const receipt = await getApplicationEntryRecoveryAction(saved);
          if (cancelled || sessionStorage.getItem(storageKey) !== raw) return;
          // Browser completion flags never establish that the request committed.
          saved = { ...saved, complete: false, ...receipt };
          sessionStorage.setItem(storageKey, JSON.stringify(saved));
        } catch {
          if (cancelled) return;
          saved = { ...saved, complete: false };
          setNeedsCheck(true);
          setError("Creation status could not be checked. Check before retrying the same Application.");
        }
        setLegalName(saved.name);
        setSignatureAdded(saved.signature);
      }
      if (!cancelled) {
        setIntent(saved);
        setHydrated(true);
      }
    }
    void recover();
    return () => { cancelled = true; };
  }, [storageKey]);

  useEffect(() => {
    if (hydrated && !intent) nameInput.current?.focus();
  }, [hydrated, intent]);

  async function createApplication(event: FormEvent) {
    event.preventDefault();
    if (busy.current || pending || !hydrated || !ready) return;
    busy.current = true;
    setCreating(true);
    setError(null);
    try {
      const attempt = intent ?? { operationId: sessionStorage.getItem(LEGACY_APPLICATION_START_KEY) || crypto.randomUUID(), name: legalName.trim(), signature: signatureAdded };
      // Persist BEFORE any request. Never rotate this identity on a timeout,
      // partial success, reload, changed query, or failed navigation.
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
      setIntent(attempt);
      if (needsCheck) {
        const receipt = await getApplicationEntryRecoveryAction(attempt);
        const recovered = { ...attempt, complete: false, ...receipt };
        sessionStorage.setItem(storageKey, JSON.stringify(recovered));
        setIntent(recovered);
        if (receipt?.complete) {
          startNavigation(() => router.push(`/applications/${receipt.applicationId}`));
          return;
        }
        setNeedsCheck(false);
        setError(receipt?.applicationId
          ? "Your Application is saved. Retry to finish its requested signature and merchant link."
          : "No completed creation could be confirmed. Retry using the same request.");
        return;
      }
      if (attempt.complete && attempt.applicationId) {
        startNavigation(() => router.push(`/applications/${attempt.applicationId}`));
        return;
      }
      const result = await createApplicationEntryAction(attempt);
      const recovered = { ...attempt, ...(result.applicationId ? { applicationId: result.applicationId } : {}), complete: !!result.applicationId && !result.error };
      sessionStorage.setItem(storageKey, JSON.stringify(recovered));
      setIntent(recovered);
      if (result.error || !result.applicationId) {
        setNeedsCheck(!result.applicationId);
        setError(result.error ?? "Creation could not be confirmed. Retry to recover the same Application.");
        return;
      }
      startNavigation(() => router.push(`/applications/${result.applicationId}`));
      // Only the successfully rendered, authorized detail acknowledges Start.
    } catch {
      setNeedsCheck(true);
      setError("We couldn't confirm whether the Application was created. Check before creating another one.");
    } finally {
      busy.current = false;
      // The request is finished; navigation owns pending until it settles.
      // An interrupted transition can therefore expose the retained recovery.
      setCreating(false);
    }
  }

  return (
    <div className="flex w-full flex-col">
      <nav aria-label="Breadcrumb" className="px-4 pt-6 sm:px-8">
        <div className="mx-auto max-w-[1120px]">
          <Link
            href="/applications"
            className={cn(
              "-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[13px] text-[#6B7686] transition-colors hover:text-[#0F766E]",
              focusRing,
            )}
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
            Applications
          </Link>
        </div>
      </nav>

    <section aria-label="New application" className="mx-auto flex w-full max-w-[480px] flex-col gap-10 px-5 pb-24 pt-14 sm:px-0 sm:pt-24">
      <header className="flex flex-col gap-3">
        <h1 style={{ fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif" }} className="text-balance text-[36px] leading-[1.1] tracking-[-0.02em] text-[#172033]">
          New application
        </h1>
        <div className="flex flex-col gap-2 text-[14px] leading-relaxed">
          <p className="text-pretty font-medium text-[#172033]">Start with the legal business name.</p>
          <p className="text-pretty text-[#3D4A5C]">
            You can fill in more details after creating the application, then share it with the merchant to review, update, and submit.
          </p>
        </div>
      </header>

      <form onSubmit={createApplication} className="flex flex-col gap-10">
        <div className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-[14px] font-medium text-[#172033]">
            Legal Business Name
          </label>
          <input
            ref={nameInput}
            id={inputId}
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            disabled={!hydrated} readOnly={!!intent || pending}
            autoFocus
            required
            autoComplete="organization"
            className="h-12 w-full rounded-none border-0 border-b border-[#C5CED8] bg-transparent px-0 text-[20px] text-[#172033] caret-[#0F766E] outline-none transition-colors focus:border-b-[#0F766E] focus:shadow-[0_1px_0_0_#0F766E]"
          />
        </div>

        <div className="flex flex-col gap-3">
          <button
            type="submit"
            disabled={!ready || !hydrated}
            aria-disabled={pending}
            aria-busy={pending}
            className={cn(
              actionButton,
              pending && "cursor-default active:scale-100",
              "group w-full bg-[#0F766E] text-[#FFFFFF] shadow-[0_1px_2px_rgba(15,118,110,0.25),0_4px_12px_-2px_rgba(15,118,110,0.3)] hover:bg-[#0B635C] hover:shadow-[0_1px_2px_rgba(15,118,110,0.3),0_8px_20px_-4px_rgba(15,118,110,0.4)]",
              focusRing,
            )}
          >
            {pending ? needsCheck ? "Checking…" : "Creating application…" : intent?.complete ? "Open application" : needsCheck ? "Check for it" : intent ? "Try again" : "Create application"}
            {pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={2} aria-hidden /> : intent && !intent.complete ? <RefreshCw className="size-4" strokeWidth={2} aria-hidden /> : <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2} aria-hidden />}
          </button>
          <span className="sr-only" role="status">{pending ? needsCheck ? "Checking whether the application was created" : "Creating application" : ""}</span>
          {intent && !error && !pending ? <p className="text-[14px] leading-relaxed text-[#3D4A5C]" role="status">{intent.complete ? "Your Application was created. Open it to continue." : intent.applicationId ? "Your Application is saved. Recover it to finish the requested signature and merchant link." : "A previous creation request is unresolved. Recover it using your original name and signature choice."}</p> : null}
          {error ? <p className="flex items-start gap-1.5 text-[13px] leading-relaxed text-[#172033]" role="alert"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[#B42318]" aria-hidden /><span>{error}</span></p> : null}
          {intent?.applicationId && error ? <Link href={`/applications/${intent.applicationId}`} className={cn("text-[14px] text-[#0F766E] underline", focusRing)}>Open application</Link> : null}
        </div>
      </form>
    </section>
    </div>
  );
}
