"use client";

import { useSession, useUser } from "@clerk/nextjs";
import {
  AlertCircle,
  Check,
  Copy,
  EyeOff,
  Landmark,
  Loader2,
  Mail,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { usePathname } from "next/navigation";
import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { selectVerifiedCompanyEmailCodeFactor } from "@/lib/auth/company-email-code-factor";
import {
  CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES,
  evaluateClerkRecentFirstFactor,
} from "@/lib/auth/recent-first-factor";
import {
  getSensitiveDataRevealFailureClass,
  SENSITIVE_DATA_REVEAL_REQUEST_HEADER,
  type SensitiveDataRevealField,
  type SensitiveDataRevealResponse,
  type SensitiveDataRevealSuccess,
} from "@/modules/applications/sensitive-data-reveal-contract";
import {
  getSensitiveDataRevealFailurePresentation,
  type SensitiveDataRevealFailurePresentation
} from "@/modules/applications/sensitive-data-reveal-presentation";

type ModalMode =
  | "loading"
  | "verification_code"
  | "revealed"
  | "expired"
  | "error";

const FIELD_STATUS_LABELS: Record<
  Exclude<SensitiveDataRevealField["status"], "revealed">,
  string
> = {
  not_saved: "Not saved",
  not_applicable: "Not available for this Application",
  unreadable: "Could not be read securely",
};

function isRevealResponse(value: unknown): value is SensitiveDataRevealResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean"
  );
}

function getFocusableElements(dialog: HTMLDivElement | null) {
  return Array.from(
    dialog?.querySelectorAll<HTMLElement>(
      "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
    ) ?? [],
  );
}

function SensitiveFieldRow({
  fieldKey,
  label,
  field,
  copiedFieldKey,
  onCopy,
}: {
  fieldKey: string;
  label: string;
  field: SensitiveDataRevealField;
  copiedFieldKey: string | null;
  onCopy: (fieldKey: string, label: string, value: string) => Promise<void>;
}) {
  const copied = copiedFieldKey === fieldKey;

  return (
    <div className="flex min-w-0 items-center justify-between gap-3 border-t border-[#EEF2F6] px-3 py-3 first:border-t-0">
      <div className="min-w-0">
        <p className="text-[11.5px] font-medium uppercase tracking-wide text-[#94A3B8]">
          {label}
        </p>
        {field.status === "revealed" ? (
          <p className="mt-1 select-text break-all font-mono text-[14px] font-semibold tracking-[0.02em] text-[#172033]">
            {field.value}
          </p>
        ) : (
          <p className="mt-1 text-[12.5px] text-[#64748B]">
            {FIELD_STATUS_LABELS[field.status]}
          </p>
        )}
      </div>
      {field.status === "revealed" ? (
        <button
          type="button"
          aria-label={`Copy ${label}`}
          onClick={() => onCopy(fieldKey, label, field.value)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[#DCE6E4] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0F766E] transition-colors hover:bg-[#EAF6F4]"
        >
          {copied ? (
            <Check className="size-3.5" strokeWidth={2.2} />
          ) : (
            <Copy className="size-3.5" strokeWidth={2} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      ) : null}
    </div>
  );
}

export function SensitiveDataRevealModal({
  open,
  applicationId,
  onClose,
  onNoRevealableValues,
}: {
  open: boolean;
  applicationId: string;
  onClose: () => void;
  onNoRevealableValues: () => void;
}) {
  const pathname = usePathname();
  const { session, isLoaded: sessionLoaded } = useSession();
  const { user, isLoaded: userLoaded } = useUser();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const startedForOpenRef = useRef(false);
  const openPathRef = useRef(pathname);
  const revealRequestRef = useRef<AbortController | null>(null);
  const revealLifecycleGenerationRef = useRef(0);
  const [mode, setMode] = useState<ModalMode>("loading");
  const [reveal, setReveal] = useState<SensitiveDataRevealSuccess | null>(null);
  const [expectedEmail, setExpectedEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);
  const [safeError, setSafeError] = useState<string | null>(null);
  const [failurePresentation, setFailurePresentation] =
    useState<SensitiveDataRevealFailurePresentation | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    fieldKey: string | null;
    message: "Copied" | "Copy failed" | null;
  }>({ fieldKey: null, message: null });

  const clearSensitiveState = useCallback(() => {
    setReveal(null);
    setVerificationCode("");
    setCopyFeedback({ fieldKey: null, message: null });
  }, []);

  const abortRevealRequest = useCallback(() => {
    revealRequestRef.current?.abort();
    revealRequestRef.current = null;
  }, []);

  const invalidateRevealLifecycle = useCallback(() => {
    revealLifecycleGenerationRef.current += 1;
    abortRevealRequest();
  }, [abortRevealRequest]);

  const isRevealLifecycleCurrent = useCallback(
    (generation: number) =>
      revealLifecycleGenerationRef.current === generation,
    [],
  );

  const closeAndClear = useCallback(() => {
    invalidateRevealLifecycle();
    clearSensitiveState();
    setExpectedEmail("");
    setSafeError(null);
    setFailurePresentation(null);
    setMode("loading");
    onClose();
  }, [clearSensitiveState, invalidateRevealLifecycle, onClose]);

  const setExpired = useCallback(() => {
    invalidateRevealLifecycle();
    clearSensitiveState();
    setSafeError(null);
    setFailurePresentation(null);
    setMode("expired");
  }, [clearSensitiveState, invalidateRevealLifecycle]);

  const beginEmailVerification = useCallback(
    async (email: string, generation: number) => {
      if (!isRevealLifecycleCurrent(generation)) {
        return null;
      }

      if (!session || !user) {
        clearSensitiveState();
        const presentation = getSensitiveDataRevealFailurePresentation({
          ok: false,
          code: "not_authenticated"
        });
        setSafeError(presentation.message);
        setFailurePresentation(presentation);
        setMode("error");
        return;
      }

      setVerificationPending(true);
      try {
        const verification = await session.startVerification({
          level: "first_factor",
        });
        if (!isRevealLifecycleCurrent(generation)) {
          return null;
        }

        if (verification.status === "complete") {
          const token = await session.getToken({ skipCache: true });
          if (!isRevealLifecycleCurrent(generation)) {
            return null;
          }
          if (!token) {
            throw new Error("Fresh session token is unavailable.");
          }
          return token;
        }

        const supportedFirstFactors = (
          verification.supportedFirstFactors ?? []
        ).map((factor) =>
          factor.strategy === "email_code"
            ? {
                strategy: factor.strategy,
                emailAddressId: factor.emailAddressId,
              }
            : { strategy: factor.strategy },
        );
        const factor = selectVerifiedCompanyEmailCodeFactor({
          emailAddresses: user.emailAddresses.map((emailAddress) => ({
            id: emailAddress.id,
            emailAddress: emailAddress.emailAddress,
            verification: {
              status: emailAddress.verification?.status ?? null,
            },
          })),
          expectedCompanyEmail: email,
          supportedFirstFactors,
        });

        if (!factor) {
          throw new Error("Expected email-code factor is unavailable.");
        }

        await session.prepareFirstFactorVerification(factor);
        if (!isRevealLifecycleCurrent(generation)) {
          return null;
        }
        setVerificationCode("");
        setMode("verification_code");
        return null;
      } catch {
        if (!isRevealLifecycleCurrent(generation)) {
          return null;
        }
        clearSensitiveState();
        const presentation = {
          title: "Verification is unavailable",
          message:
            "Email verification could not be started for the authorized account.",
          retryable: false
        } satisfies SensitiveDataRevealFailurePresentation;
        setSafeError(presentation.message);
        setFailurePresentation(presentation);
        setMode("error");
        return null;
      } finally {
        if (isRevealLifecycleCurrent(generation)) {
          setVerificationPending(false);
        }
      }
    },
    [clearSensitiveState, isRevealLifecycleCurrent, session, user],
  );

  const requestReveal = useCallback(
    async (
      freshToken?: string,
      generation = revealLifecycleGenerationRef.current,
    ) => {
      if (!isRevealLifecycleCurrent(generation)) {
        return;
      }

      if (!sessionLoaded || !userLoaded) {
        return;
      }

      if (!session || !user) {
        clearSensitiveState();
        const presentation = getSensitiveDataRevealFailurePresentation({
          ok: false,
          code: "not_authenticated"
        });
        setSafeError(presentation.message);
        setFailurePresentation(presentation);
        setMode("error");
        return;
      }

      setSafeError(null);
      setFailurePresentation(null);
      setMode("loading");
      abortRevealRequest();
      const requestController = new AbortController();
      revealRequestRef.current = requestController;

      try {
        const token = freshToken ?? (await session.getToken());
        if (!isRevealLifecycleCurrent(generation)) {
          return;
        }
        const response = await fetch(
          `/applications/${encodeURIComponent(applicationId)}/sensitive-data-reveal`,
          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            signal: requestController.signal,
            headers: {
              "Content-Type": "application/json",
              [SENSITIVE_DATA_REVEAL_REQUEST_HEADER]: "1",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({}),
          },
        );
        const payload = await response.json().catch(() => null);

        if (
          requestController.signal.aborted ||
          revealRequestRef.current !== requestController ||
          !isRevealLifecycleCurrent(generation)
        ) {
          return;
        }

        if (!isRevealResponse(payload)) {
          throw new Error("Reveal response is invalid.");
        }

        if (payload.ok) {
          setReveal(payload);
          setExpectedEmail("");
          setMode("revealed");
          return;
        }

        clearSensitiveState();
        const failureClass = getSensitiveDataRevealFailureClass(payload.code);
        if (failureClass === "known_no_data") {
          onNoRevealableValues();
          closeAndClear();
          return;
        }

        if (
          failureClass === "authentication_required" &&
          payload.expectedEmail
        ) {
          setExpectedEmail(payload.expectedEmail);
          const refreshedToken = await beginEmailVerification(
            payload.expectedEmail,
            generation,
          );
          if (refreshedToken) {
            await requestReveal(refreshedToken, generation);
          }
          return;
        }

        const presentation =
          getSensitiveDataRevealFailurePresentation(payload);
        setSafeError(presentation.message);
        setFailurePresentation(presentation);
        setMode("error");
      } catch {
        if (requestController.signal.aborted) {
          return;
        }
        clearSensitiveState();
        const presentation = getSensitiveDataRevealFailurePresentation({
          ok: false,
          code: "service_unavailable"
        });
        setSafeError(presentation.message);
        setFailurePresentation(presentation);
        setMode("error");
      } finally {
        if (revealRequestRef.current === requestController) {
          revealRequestRef.current = null;
        }
      }
    },
    [
      applicationId,
      abortRevealRequest,
      beginEmailVerification,
      clearSensitiveState,
      closeAndClear,
      isRevealLifecycleCurrent,
      onNoRevealableValues,
      session,
      sessionLoaded,
      user,
      userLoaded,
    ],
  );

  useEffect(() => {
    if (!open) {
      startedForOpenRef.current = false;
      return;
    }

    if (!startedForOpenRef.current && sessionLoaded && userLoaded) {
      startedForOpenRef.current = true;
      void requestReveal();
    }
  }, [open, requestReveal, sessionLoaded, userLoaded]);

  useEffect(
    () => () => {
      revealLifecycleGenerationRef.current += 1;
      revealRequestRef.current?.abort();
      revealRequestRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    openPathRef.current = window.location.pathname;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (open && pathname !== openPathRef.current) {
      closeAndClear();
    }
  }, [closeAndClear, open, pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !verificationPending) {
        closeAndClear();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusable = getFocusableElements(dialogRef.current);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeAndClear, open, verificationPending]);

  useEffect(() => {
    if (!open || !reveal) {
      return;
    }

    const conservativeMinutes = Math.max(
      0,
      CLERK_RECENT_FIRST_FACTOR_MAX_AGE_MINUTES -
        reveal.firstFactorAgeMinutes -
        1,
    );
    if (conservativeMinutes === 0) {
      setExpired();
      return;
    }

    const timeout = window.setTimeout(
      setExpired,
      conservativeMinutes * 60 * 1000,
    );
    return () => window.clearTimeout(timeout);
  }, [open, reveal, setExpired]);

  const recheckFreshness = useCallback(async (
    generation = revealLifecycleGenerationRef.current,
  ) => {
    if (!isRevealLifecycleCurrent(generation)) {
      return false;
    }

    if (!session) {
      setExpired();
      return false;
    }

    try {
      const refreshedSession = await session.reload();
      if (!isRevealLifecycleCurrent(generation)) {
        return false;
      }
      const evaluation = evaluateClerkRecentFirstFactor({
        factorVerificationAge: refreshedSession.factorVerificationAge,
        isAuthenticated: refreshedSession.status === "active",
      });
      if (!evaluation.fresh) {
        setExpired();
        return false;
      }
      return true;
    } catch {
      if (isRevealLifecycleCurrent(generation)) {
        setExpired();
      }
      return false;
    }
  }, [isRevealLifecycleCurrent, session, setExpired]);

  useEffect(() => {
    if (!open || !reveal) {
      return;
    }

    const onFocus = () => void recheckFreshness();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void recheckFreshness();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [open, recheckFreshness, reveal]);

  useEffect(() => {
    if (open && sessionLoaded && !session) {
      invalidateRevealLifecycle();
      clearSensitiveState();
      const presentation = getSensitiveDataRevealFailurePresentation({
        ok: false,
        code: "not_authenticated"
      });
      setSafeError(presentation.message);
      setFailurePresentation(presentation);
      setMode("error");
    }
  }, [clearSensitiveState, invalidateRevealLifecycle, open, session, sessionLoaded]);

  const submitVerificationCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const generation = revealLifecycleGenerationRef.current;
    if (!session || !/^\d+$/.test(verificationCode.trim())) {
      setSafeError("Enter the verification code sent to the authorized email.");
      return;
    }

    setVerificationPending(true);
    setSafeError(null);
    setFailurePresentation(null);
    try {
      const verification = await session.attemptFirstFactorVerification({
        strategy: "email_code",
        code: verificationCode.trim(),
      });
      if (!isRevealLifecycleCurrent(generation)) {
        return;
      }
      if (verification.status !== "complete") {
        throw new Error("Verification was not completed.");
      }

      const freshToken = await session.getToken({ skipCache: true });
      if (!isRevealLifecycleCurrent(generation)) {
        return;
      }
      if (!freshToken) {
        throw new Error("Fresh session token is unavailable.");
      }

      setVerificationCode("");
      await requestReveal(freshToken, generation);
    } catch {
      if (!isRevealLifecycleCurrent(generation)) {
        return;
      }
      clearSensitiveState();
      const presentation = {
        title: "Verification was not completed",
        message: "Close this dialog and start Reveal again when you’re ready.",
        retryable: false
      } satisfies SensitiveDataRevealFailurePresentation;
      setSafeError(presentation.message);
      setFailurePresentation(presentation);
      setMode("error");
    } finally {
      if (isRevealLifecycleCurrent(generation)) {
        setVerificationPending(false);
      }
    }
  };

  const copyValue = async (fieldKey: string, _label: string, value: string) => {
    const generation = revealLifecycleGenerationRef.current;
    if (!isRevealLifecycleCurrent(generation)) {
      return;
    }

    const fresh = await recheckFreshness(generation);
    if (!fresh || !isRevealLifecycleCurrent(generation)) {
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      if (isRevealLifecycleCurrent(generation)) {
        setCopyFeedback({ fieldKey, message: "Copied" });
      }
    } catch {
      if (isRevealLifecycleCurrent(generation)) {
        setCopyFeedback({ fieldKey, message: "Copy failed" });
      }
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sensitive-data-reveal-title"
      aria-describedby="sensitive-data-reveal-description"
    >
      <div
        className="absolute inset-0 bg-[#0B1220]/50 backdrop-blur-[1px]"
        onClick={() => {
          if (!verificationPending) {
            closeAndClear();
          }
        }}
        aria-hidden
      />
      <div
        ref={dialogRef}
        className="relative z-[71] flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[18px] border border-[#E8EDF2] bg-white shadow-[0_24px_70px_-14px_rgba(15,23,42,0.5)] sm:rounded-[18px]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-[#EEF2F6] px-5 py-5">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF6F4]">
            <ShieldCheck className="size-5 text-[#0F766E]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="sensitive-data-reveal-title"
              className="text-[17px] font-semibold tracking-[-0.01em] text-[#172033]"
            >
              Sensitive application data
            </h2>
            <p
              id="sensitive-data-reveal-description"
              className="mt-1 text-[12.5px] leading-relaxed text-[#536170]"
            >
              Temporary access for manual processor entry. Access is audited.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeAndClear}
            disabled={verificationPending}
            aria-label="Close sensitive data reveal"
            className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[#94A3B8] transition-colors hover:bg-[#F5F7FA] hover:text-[#536170] disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {mode === "loading" ? (
            <div className="flex min-h-40 flex-col items-center justify-center text-center">
              <Loader2 className="size-6 animate-spin text-[#0F766E]" strokeWidth={2} />
              <p className="mt-3 text-[13px] font-medium text-[#3B4A5C]">
                Checking secure access…
              </p>
            </div>
          ) : null}

          {mode === "verification_code" ? (
            <form onSubmit={submitVerificationCode}>
              <div className="rounded-[12px] border border-[#DCE6E4] bg-[#F7FBFA] p-4">
                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 size-4.5 shrink-0 text-[#0F766E]" strokeWidth={1.9} />
                  <div>
                    <p className="text-[13px] font-semibold text-[#243244]">
                      Verify recent access
                    </p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[#536170]">
                      Enter the code sent to {expectedEmail}.
                    </p>
                  </div>
                </div>
                <label className="mt-4 block text-[12px] font-medium text-[#3B4A5C]">
                  Verification code
                  <input
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={verificationCode}
                    onChange={(event) => setVerificationCode(event.target.value)}
                    className="mt-1.5 h-10 w-full rounded-[8px] border border-[#DCE3EA] bg-white px-3 font-mono text-[15px] tracking-[0.12em] text-[#172033] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                  />
                </label>
                {safeError ? (
                  <p className="mt-2 text-[12px] text-[#B45309]">{safeError}</p>
                ) : null}
                <button
                  type="submit"
                  disabled={verificationPending || !verificationCode.trim()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59] disabled:pointer-events-none disabled:opacity-50"
                >
                  {verificationPending ? (
                    <Loader2 className="size-3.5 animate-spin" strokeWidth={2.2} />
                  ) : (
                    <ShieldCheck className="size-3.5" strokeWidth={2} />
                  )}
                  Verify and reveal
                </button>
              </div>
            </form>
          ) : null}

          {mode === "revealed" && reveal ? (
            <div className="space-y-4">
              {reveal.owners.map((owner) => (
                <section key={owner.ownerIndex}>
                  <div className="mb-2 flex items-center gap-2">
                    <UserRound className="size-4 text-[#64748B]" strokeWidth={1.9} />
                    <h3 className="text-[13px] font-semibold text-[#243244]">
                      Owner {owner.ownerIndex + 1}
                    </h3>
                  </div>
                  <div className="overflow-hidden rounded-[11px] border border-[#E5EAF0] bg-[#FBFCFD]">
                    <SensitiveFieldRow
                      fieldKey={`owner-${owner.ownerIndex}-date-of-birth`}
                      label={`Owner ${owner.ownerIndex + 1} date of birth`}
                      field={owner.fields.date_of_birth}
                      copiedFieldKey={copyFeedback.fieldKey}
                      onCopy={copyValue}
                    />
                    <SensitiveFieldRow
                      fieldKey={`owner-${owner.ownerIndex}-ssn`}
                      label={`Owner ${owner.ownerIndex + 1} SSN`}
                      field={owner.fields.ssn}
                      copiedFieldKey={copyFeedback.fieldKey}
                      onCopy={copyValue}
                    />
                  </div>
                </section>
              ))}

              <section>
                <div className="mb-2 flex items-center gap-2">
                  <Landmark className="size-4 text-[#64748B]" strokeWidth={1.9} />
                  <h3 className="text-[13px] font-semibold text-[#243244]">Bank</h3>
                </div>
                <div className="overflow-hidden rounded-[11px] border border-[#E5EAF0] bg-[#FBFCFD]">
                  <SensitiveFieldRow
                    fieldKey="bank-routing-number"
                    label="Bank routing number"
                    field={reveal.bank.routingNumber}
                    copiedFieldKey={copyFeedback.fieldKey}
                    onCopy={copyValue}
                  />
                  <SensitiveFieldRow
                    fieldKey="bank-account-number"
                    label="Bank account number"
                    field={reveal.bank.accountNumber}
                    copiedFieldKey={copyFeedback.fieldKey}
                    onCopy={copyValue}
                  />
                </div>
              </section>

              {copyFeedback.message === "Copy failed" ? (
                <p role="status" className="text-[12px] text-[#B45309]">
                  Copy failed
                </p>
              ) : null}
            </div>
          ) : null}

          {mode === "expired" ? (
            <div className="rounded-[12px] border border-[#E5EAF0] bg-[#F8FAFC] p-4 text-center">
              <EyeOff className="mx-auto size-5 text-[#64748B]" strokeWidth={1.9} />
              <p className="mt-2 text-[13px] font-semibold text-[#334155]">
                Sensitive values are hidden
              </p>
              <p className="mt-1 text-[12.5px] text-[#64748B]">
                Recent authentication expired. Reveal again to continue.
              </p>
              <button
                type="button"
                onClick={() => void requestReveal()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#0B5E59]"
              >
                <ShieldCheck className="size-3.5" strokeWidth={2} />
                Reveal again
              </button>
            </div>
          ) : null}

          {mode === "error" ? (
            <div className="rounded-[12px] border border-[#F1D5C8] bg-[#FFF8F4] p-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-[#B45309]" strokeWidth={2} />
                <div>
                  <p className="text-[13px] font-semibold text-[#8A3E12]">
                    {failurePresentation?.title ??
                      "Sensitive data is unavailable"}
                  </p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[#8A3E12]">
                    {safeError ?? "Sensitive data reveal is unavailable."}
                  </p>
                </div>
              </div>
              {failurePresentation?.retryable ? (
                <button
                  type="button"
                  onClick={() => void requestReveal()}
                  className="mt-4 rounded-[8px] border border-[#E8CBBE] bg-white px-3 py-2 text-[12.5px] font-medium text-[#8A3E12] hover:bg-[#FFF4EE]"
                >
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#EEF2F6] px-5 py-4">
          <p aria-live="polite" className="text-[12px] text-[#64748B]">
            {copyFeedback.message ?? "Values are not retained on this page."}
          </p>
          <button
            type="button"
            onClick={closeAndClear}
            disabled={verificationPending}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[#DCE3EA] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F8FAFC] disabled:pointer-events-none disabled:opacity-50"
          >
            {mode === "revealed" ? (
              <EyeOff className="size-3.5" strokeWidth={1.9} />
            ) : (
              <X className="size-3.5" strokeWidth={1.9} />
            )}
            {mode === "revealed" ? "Hide" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
