"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";

type PublicFormStickyActionBarProps = {
  formId: string;
  submitLabel?: string;
  pendingLabel?: string;
  showBack?: boolean;
  onBack?: () => void;
  onSubmitClick?: () => void;
  isPending?: boolean;
  disabled?: boolean;
  trackSubmitClickPending?: boolean;
  helper?: ReactNode;
};

export function PublicFormStickyActionBar({
  formId,
  submitLabel = "Start application",
  pendingLabel = "Saving...",
  showBack = false,
  onBack,
  onSubmitClick,
  isPending = false,
  disabled = false,
  trackSubmitClickPending = false,
  helper,
}: PublicFormStickyActionBarProps) {
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const pendingContentRef = useRef<HTMLSpanElement>(null);
  const idleContentRef = useRef<HTMLSpanElement>(null);
  const submitStartedRef = useRef(false);
  const submitEventStartedRef = useRef(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [clicked, setClicked] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [pendingStarted, setPendingStarted] = useState(false);
  const canTrackSubmitClick = trackSubmitClickPending && !onSubmitClick;
  const isButtonPending = isPending || (canTrackSubmitClick && submitted);
  const showButtonPending = isButtonPending || (canTrackSubmitClick && clicked);
  const isDisabled =
    isButtonPending || disabled || (canTrackSubmitClick && !isHydrated);
  const showImmediatePending = useCallback(() => {
    submitButtonRef.current?.setAttribute("data-start-pending", "true");
    submitButtonRef.current?.setAttribute("aria-label", pendingLabel);

    if (pendingContentRef.current) {
      pendingContentRef.current.style.display = "inline-flex";
      pendingContentRef.current.setAttribute("aria-hidden", "false");
    }

    if (idleContentRef.current) {
      idleContentRef.current.style.display = "none";
      idleContentRef.current.setAttribute("aria-hidden", "true");
    }
  }, [pendingLabel]);

  useEffect(() => {
    if (!canTrackSubmitClick) {
      setIsHydrated(true);
      return;
    }

    const button = submitButtonRef.current;
    const form = button?.form;

    if (!button || !form) {
      return;
    }

    const handleClick = (event: MouseEvent) => {
      if (submitStartedRef.current) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      submitStartedRef.current = true;
      showImmediatePending();
      flushSync(() => setClicked(true));
      requestAnimationFrame(() => {
        try {
          form.requestSubmit(button);
        } catch {
          form.requestSubmit();
        }
      });
    };

    const handleSubmit = (event: SubmitEvent) => {
      if (submitEventStartedRef.current) {
        event.preventDefault();
        return;
      }

      submitStartedRef.current = true;
      submitEventStartedRef.current = true;
      showImmediatePending();
      flushSync(() => {
        setClicked(true);
        setSubmitted(true);
      });
    };

    button.addEventListener("click", handleClick);
    form.addEventListener("submit", handleSubmit, { capture: true });
    setIsHydrated(true);

    return () => {
      button.removeEventListener("click", handleClick);
      form.removeEventListener("submit", handleSubmit, { capture: true });
    };
  }, [canTrackSubmitClick, formId, showImmediatePending]);

  useEffect(() => {
    if (isPending) {
      setPendingStarted(true);
    }
  }, [isPending]);

  useEffect(() => {
    if (!isPending && pendingStarted) {
      submitStartedRef.current = false;
      submitEventStartedRef.current = false;
      submitButtonRef.current?.setAttribute("data-start-pending", "false");
      submitButtonRef.current?.setAttribute("aria-label", submitLabel);
      if (pendingContentRef.current) {
        pendingContentRef.current.style.display = "none";
        pendingContentRef.current.setAttribute("aria-hidden", "true");
      }
      if (idleContentRef.current) {
        idleContentRef.current.style.display = "contents";
        idleContentRef.current.setAttribute("aria-hidden", "false");
      }
      setClicked(false);
      setSubmitted(false);
      setPendingStarted(false);
    }
  }, [isPending, pendingStarted, submitLabel]);

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 w-full border-t border-[#E5EAF0] bg-white px-4 py-3 lg:hidden">
      {helper ? <div className="mb-2 min-w-0">{helper}</div> : null}
      <div className="flex min-w-0 gap-3">
        <button
          ref={submitButtonRef}
          type={onSubmitClick ? "button" : "submit"}
          form={onSubmitClick ? undefined : formId}
          aria-label={showButtonPending ? pendingLabel : submitLabel}
          data-start-pending={showButtonPending ? "true" : "false"}
          onClick={(event) => {
            if (isDisabled) {
              event.preventDefault();
              return;
            }

            onSubmitClick?.();
          }}
          disabled={isDisabled}
          className={`order-2 flex h-[48px] min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold transition-all sm:px-6 ${
            isDisabled
              ? "cursor-not-allowed bg-[#DCE3EA] text-[#7A8696] shadow-none"
              : "bg-[#0F766E] text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
          }`}
        >
          <span
            ref={pendingContentRef}
            aria-hidden={!showButtonPending}
            className="items-center gap-2"
            style={{ display: showButtonPending ? "inline-flex" : "none" }}
          >
            <Loader2 className="size-4 animate-spin" strokeWidth={2} />
            {pendingLabel}
          </span>
          <span
            ref={idleContentRef}
            aria-hidden={showButtonPending}
            style={{ display: showButtonPending ? "none" : "contents" }}
          >
            <span className="min-w-0 truncate">{submitLabel}</span>
            <ArrowRight className="size-4 shrink-0" />
          </span>
        </button>
        {showBack ? (
          <button
            type="button"
            onClick={onBack}
            className="order-1 flex h-[48px] shrink-0 items-center gap-2 rounded-xl border border-[#DCE3EA] bg-white px-4 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9] sm:px-5"
          >
            <ArrowLeft className="size-4" strokeWidth={2} />
            Back
          </button>
        ) : null}
      </div>
    </div>
  );
}
