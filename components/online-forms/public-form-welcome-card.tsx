"use client";

import { type FormEvent, useActionState, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  Mail,
  Shield,
} from "lucide-react";

import {
  capturePublicSubmissionSessionEmail,
  type CapturePublicSubmissionSessionEmailState,
  startPublicSubmissionSessionWithEmail,
} from "@/modules/online-forms/actions";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";
import { PublicFormHelpCopy } from "@/components/online-forms/public-form-help-copy";
import { PublicFormWelcomeSections } from "@/components/online-forms/public-form-welcome-sections";
import {
  captureWorkflowEvent,
  getPublicFormRouteTemplate,
} from "@/modules/workflow/client-analytics";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

type PublicFormWelcomeCardProps = {
  form: {
    slug: string;
    name: string;
    publicTitle: string | null;
    productType: string;
    packetPackage: string;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
    canonicalOnlineEntry?: boolean;
  };
  initialEmail: string | null;
  showSavedMessage: boolean;
  publicContact?: PublicFormContact | null;
  submitMode?: "start" | "capture";
  utmParamsJson?: string;
  referrer?: string;
  landingPageUrl?: string;
  embedOrigin?: string;
};

type EmailState = "empty" | "invalid" | "loading" | "ready";

const INITIAL_STATE: CapturePublicSubmissionSessionEmailState = {
  error: null,
};
const INVALID_EMAIL_ERROR_MESSAGE = "Please enter a valid email address.";

function formatLabel(value: string) {
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isStandardPreApplicationPacket(packetPackage: string) {
  return packetPackage === "pre_application";
}

export function PublicFormWelcomeCard({
  form,
  initialEmail,
  showSavedMessage,
  publicContact,
  submitMode = "capture",
  utmParamsJson = "{}",
  referrer = "",
  landingPageUrl = "",
  embedOrigin = "",
}: PublicFormWelcomeCardProps) {
  const title = form.publicTitle ?? form.name;
  const emailAction =
    submitMode === "start"
      ? startPublicSubmissionSessionWithEmail
      : capturePublicSubmissionSessionEmail;
  const [state, formAction, isPending] = useActionState(
    emailAction,
    INITIAL_STATE,
  );
  const [email, setEmail] = useState(initialEmail ?? "");
  const [emailState, setEmailState] = useState<EmailState>(() => {
    if (!initialEmail) {
      return "empty";
    }

    return validateEmail(initialEmail) ? "ready" : "invalid";
  });
  const [touched, setTouched] = useState(Boolean(initialEmail));
  const [serverError, setServerError] = useState<string | null>(null);
  const productLabel = formatLabel(form.productType);
  const packageLabel = getRuntimePackageDisplayName(
    form.packetPackage,
    formatLabel(form.packetPackage),
  );
  const isStandardPreApplication = isStandardPreApplicationPacket(
    form.packetPackage,
  );
  const isSavingEmail = isPending || emailState === "loading";
  const route = getPublicFormRouteTemplate(form.slug);
  const formType: "individual" | "reusable" = form.slug.startsWith("packet/")
    ? "individual"
    : "reusable";
  const baseAnalyticsProperties = useMemo(
    () => ({
      workflow_area: "public_form" as const,
      route,
      package_key: form.packetPackage,
      form_type: formType,
      packet_type: formType,
    }),
    [form.packetPackage, formType, route],
  );

  useEffect(() => {
    if (state.error) {
      setServerError(state.error);
      setTouched(true);
      setEmailState("invalid");
    }
  }, [state]);

  useEffect(() => {
    const nextEmail = initialEmail ?? "";

    setEmail(nextEmail);
    setTouched(Boolean(nextEmail));
    setEmailState(
      !nextEmail ? "empty" : validateEmail(nextEmail) ? "ready" : "invalid",
    );
  }, [initialEmail]);

  useEffect(() => {
    captureWorkflowEvent("workflow_public_form_started", baseAnalyticsProperties);
  }, [baseAnalyticsProperties]);

  useEffect(() => {
    if (!showSavedMessage) {
      return;
    }

    captureWorkflowEvent("workflow_public_email_captured", {
      ...baseAnalyticsProperties,
      response_status: "success",
    });
  }, [baseAnalyticsProperties, showSavedMessage]);

  const handleEmailChange = (value: string) => {
    setEmail(value);

    if (serverError === INVALID_EMAIL_ERROR_MESSAGE && validateEmail(value)) {
      setServerError(null);
    }

    if (!value) {
      setEmailState("empty");
    } else if (validateEmail(value)) {
      setEmailState("ready");
    } else if (touched) {
      setEmailState("invalid");
    } else {
      setEmailState("empty");
    }
  };

  const handleBlur = () => {
    setTouched(true);

    if (!email) {
      setEmailState("empty");
    } else if (!validateEmail(email)) {
      setEmailState("invalid");
    } else {
      setEmailState("ready");
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (form.canonicalOnlineEntry) {
      const key = `application-start:${form.slug}`;
      const operation = sessionStorage.getItem(key) || crypto.randomUUID();
      sessionStorage.setItem(key, operation);
      (event.currentTarget.elements.namedItem("startOperationId") as HTMLInputElement).value = operation;
    }
    if (!validateEmail(email)) {
      event.preventDefault();
      setTouched(true);
      setEmailState("invalid");
      captureWorkflowEvent("workflow_public_submit_blocked", {
        ...baseAnalyticsProperties,
        blocker_code: email.trim() ? "email_invalid" : "email_required",
        response_status: "blocked",
        step_key: "email",
      });
    } else {
      setServerError(null);
      flushSync(() => setEmailState("loading"));
    }
  };

  const isDisabled = !validateEmail(email) || isSavingEmail;

  return (
    <div className="w-full max-w-[520px]">
      <div className="overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white shadow-[0_4px_24px_rgba(23,32,51,0.04)]">
        <div className="px-6 py-8 sm:px-8">
          <div className="mb-6 flex justify-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#CDE5E1] bg-[#EAF6F4] px-4 py-2">
              <Shield className="size-4 text-[#0F766E]" strokeWidth={2} />
              <span className="text-[13px] font-medium text-[#0B5E59]">
                Secure application
              </span>
            </div>
          </div>

          <div className="mb-6 text-center">
            <h1 className="mb-3 text-[23px] font-semibold leading-[1.15] tracking-normal text-[#172033] sm:text-[24px] sm:leading-[1.15]">
              Complete your merchant application
            </h1>
            <p className="text-[14px] leading-relaxed text-[#536170]">
              We&apos;ll guide you through a few short steps so your application
              packet can be prepared for review.
            </p>
          </div>

          <div className="mb-6 rounded-xl border border-[#E5EAF0] bg-[#FBFCFD] p-4">
            <div className="mb-3 flex items-center gap-3 border-b border-[#EEF2F6] pb-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-[#EAF6F4] text-[#0F766E]">
                <Building2 className="size-5" strokeWidth={1.5} />
              </div>
              <div>
                <p className="text-[14px] font-semibold text-[#172033]">
                  {title}
                </p>
                <p className="text-[12px] text-[#536170]">
                  {productLabel} · {packageLabel}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[13px] text-[#7A8696]">
              <Clock className="size-4" strokeWidth={1.5} />
              <span>
                Estimated time:{" "}
                <span className="font-medium text-[#172033]">5–7 minutes</span>
              </span>
            </div>
          </div>

          <div className="mb-8">
            <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#7A8696]">
              What you&apos;ll complete
            </h3>
            <PublicFormWelcomeSections form={form} />
          </div>

          <div className="border-t border-[#EEF2F6] pt-6">
            {showSavedMessage ? (
              <div className="mb-4 flex gap-3 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#0F766E]" />
                <div>
                  <p className="text-[14px] font-semibold text-[#172033]">
                    Email saved
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
                    {isStandardPreApplication
                      ? "Your session is updated. Continue through the Standard PreApplication packet steps when you are ready."
                      : "Your session is updated. The next guided packet steps stay intentionally out of scope in this slice."}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="mb-2 flex items-center gap-2">
              <Mail className="size-4 text-[#7A8696]" strokeWidth={1.5} />
              <h3 className="text-[13px] font-semibold text-[#172033]">
                Get started
              </h3>
            </div>
            <p className="mb-4 text-[12px] text-[#7A8696]">
              {form.canonicalOnlineEntry
                ? "Enter your email to start. Keep your Application link to resume later, including on another device."
                : "Enter your email to save your progress and resume later if needed."}
            </p>

            <form action={formAction} onSubmit={handleSubmit} noValidate>
              <input type="hidden" name="startOperationId" />
              <input type="hidden" name="slug" value={form.slug} />
              <input type="hidden" name="utmParams" value={utmParamsJson} />
              <input type="hidden" name="referrer" value={referrer} />
              <input
                type="hidden"
                name="landingPageUrl"
                value={landingPageUrl}
              />
              <input type="hidden" name="embedOrigin" value={embedOrigin} />

              <div className="mb-4 space-y-1.5">
                <div className="relative">
                  <input
                    type="email"
                    name="email"
                    value={email}
                    onChange={(event) => handleEmailChange(event.target.value)}
                    onBlur={handleBlur}
                    placeholder="you@example.com"
                    inputMode="email"
                    autoComplete="email"
                    className={`keeper-ignore h-[48px] w-full rounded-xl border bg-white px-4 text-[14px] text-[#172033] placeholder:text-[#94A3B8] transition-all focus:outline-none focus:ring-2 ${
                      touched && emailState === "invalid"
                        ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
                        : emailState === "ready" || isSavingEmail
                          ? "border-[#0F766E] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
                          : "border-[#DCE3EA] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
                    }`}
                  />
                  {emailState === "ready" && !isSavingEmail ? (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      <CheckCircle2 className="size-5 text-[#0F766E]" strokeWidth={2} />
                    </div>
                  ) : null}
                </div>

                {((touched && emailState === "invalid") || serverError) ? (
                  <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
                    <AlertCircle className="size-3" />
                    {serverError ?? INVALID_EMAIL_ERROR_MESSAGE}
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={isDisabled}
                className={`flex h-[48px] w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white transition-all ${
                  isDisabled
                    ? "cursor-not-allowed bg-[#DCE3EA]"
                    : "bg-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
                }`}
              >
                {isSavingEmail ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={2} />
                ) : null}
                {/* Keep translated text inside a stable element during state changes. */}
                <span>{isSavingEmail ? "Starting..." : "Start application"}</span>
                {!isSavingEmail ? (
                  <ArrowRight className="size-4" strokeWidth={2} />
                ) : null}
              </button>
            </form>
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-col items-center gap-3">
        <div className="flex items-center gap-1.5 text-[12px] text-[#7A8696]">
          <HelpCircle className="size-3.5" strokeWidth={1.5} />
          <span>
            <PublicFormHelpCopy publicContact={publicContact} />
          </span>
        </div>
      </div>
    </div>
  );
}
