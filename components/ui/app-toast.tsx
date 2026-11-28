"use client";

import { CircleAlert, X } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";

const DEFAULT_TOAST_DURATION_MS = 5_000;

type AppToastInput = {
  id: string;
  title: string;
  description: string;
  durationMs?: number;
  placement?: "top" | "bottom";
};

type ActiveToast = AppToastInput & {
  durationMs: number;
  sequence: number;
};

type PauseReason = "focus" | "pointer";

const AppToastContext = createContext<{
  showToast: (toast: AppToastInput) => void;
} | null>(null);

export function AppToastProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const remainingMsRef = useRef(DEFAULT_TOAST_DURATION_MS);
  const pauseReasonsRef = useRef(new Set<PauseReason>());
  const sequenceRef = useRef(0);

  const clearDismissTimer = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    startedAtRef.current = null;
  }, []);

  const dismissToast = useCallback(() => {
    clearDismissTimer();
    pauseReasonsRef.current.clear();
    setToast(null);
  }, [clearDismissTimer]);

  const scheduleDismiss = useCallback(
    (durationMs: number) => {
      clearDismissTimer();
      remainingMsRef.current = durationMs;

      if (pauseReasonsRef.current.size > 0) {
        return;
      }

      startedAtRef.current = Date.now();
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        startedAtRef.current = null;
        setToast(null);
      }, durationMs);
    },
    [clearDismissTimer]
  );

  const showToast = useCallback(
    (nextToast: AppToastInput) => {
      const durationMs = nextToast.durationMs ?? DEFAULT_TOAST_DURATION_MS;
      sequenceRef.current += 1;
      setToast({
        ...nextToast,
        durationMs,
        sequence: sequenceRef.current
      });
      scheduleDismiss(durationMs);
    },
    [scheduleDismiss]
  );

  const pauseDismiss = useCallback(
    (reason: PauseReason) => {
      if (pauseReasonsRef.current.has(reason)) {
        return;
      }

      pauseReasonsRef.current.add(reason);
      if (timeoutRef.current !== null && startedAtRef.current !== null) {
        remainingMsRef.current = Math.max(
          0,
          remainingMsRef.current - (Date.now() - startedAtRef.current)
        );
      }
      clearDismissTimer();
    },
    [clearDismissTimer]
  );

  const resumeDismiss = useCallback(
    (reason: PauseReason) => {
      pauseReasonsRef.current.delete(reason);
      if (!toast || pauseReasonsRef.current.size > 0) {
        return;
      }

      if (remainingMsRef.current <= 0) {
        dismissToast();
        return;
      }

      scheduleDismiss(remainingMsRef.current);
    },
    [dismissToast, scheduleDismiss, toast]
  );

  useEffect(() => {
    setMounted(true);
    return clearDismissTimer;
  }, [clearDismissTimer]);

  useEffect(() => {
    dismissToast();
  }, [dismissToast, pathname]);

  const contextValue = useMemo(() => ({ showToast }), [showToast]);

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    resumeDismiss("focus");
  }

  return (
    <AppToastContext.Provider value={contextValue}>
      {children}
      {mounted && toast
        ? createPortal(
            <div
              className={`pointer-events-none fixed inset-x-4 z-[100] flex justify-end sm:left-auto sm:right-6 sm:w-[380px] ${
                toast.placement === "bottom" ? "bottom-6" : "top-[72px]"
              }`}
            >
              <div
                key={`${toast.id}-${toast.sequence}`}
                role="status"
                aria-live="polite"
                aria-atomic="true"
                onMouseEnter={() => pauseDismiss("pointer")}
                onMouseLeave={() => resumeDismiss("pointer")}
                onFocusCapture={() => pauseDismiss("focus")}
                onBlurCapture={handleBlur}
                className="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-[#E7D9B0] bg-white px-4 py-3.5 text-left shadow-[0_16px_40px_-14px_rgba(16,24,40,0.3)]"
              >
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[#FFF8E7] text-[#A86517]">
                  <CircleAlert className="size-4.5" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-[#172033]">
                    {toast.title}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-relaxed text-[#536170]">
                    {toast.description}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={dismissToast}
                  className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-[#7A8696] transition-colors hover:bg-[#F3F5F8] hover:text-[#3B4A5C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B7791F]/35"
                >
                  <X className="size-4" strokeWidth={2} />
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
    </AppToastContext.Provider>
  );
}

export function useAppToast() {
  const context = useContext(AppToastContext);

  if (!context) {
    throw new Error("useAppToast must be used within AppToastProvider.");
  }

  return context;
}
