"use client";

import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatMonth, ErrorMessage } from "./presentation";
import { usePartnerSave } from "./forms";
const DEFAULT_AGENT_RATES = { low: "80", moderate: "50", high: "50" };
import { DetailHeader, pageMain, primaryButton } from "./pinned/page-shell";
import { cn } from "@/lib/utils";

type Kind = "Agent" | "Referral Partner";
type Tier = "low" | "moderate" | "high";
type Errors = {
  name?: string;
  email?: string;
  phone?: string;
  referral?: string;
} & Partial<Record<Tier, string>>;

const inputClass =
  "h-10 w-full rounded-[8px] border bg-white px-3 text-[14px] text-[#172033] focus-visible:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";
const labelClass = "text-[13px] font-medium text-[#172033]";
const errorClass = "text-[13px] text-[#B42318]";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PCT_RE = /^\d+(\.\d+)?$|^\.\d+$/;

const TIERS: { key: Tier; label: string }[] = [
  { key: "low", label: "Low Risk" },
  { key: "moderate", label: "Moderate Risk" },
  { key: "high", label: "High Risk" },
];

function rateError(raw: string): string | undefined {
  const v = raw.trim();
  if (!v) return "Enter a rate.";
  if (!PCT_RE.test(v) || Number(v) > 100) return "Enter 0–100%.";
  return undefined;
}

export function PartnerCreate({ month: CURRENT_MONTH }: { month: string }) {
  const save = usePartnerSave();
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<Kind>("Agent");
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [rates, setRates] = useState<Record<Tier, string>>({
    low: String(DEFAULT_AGENT_RATES.low),
    moderate: String(DEFAULT_AGENT_RATES.moderate),
    high: String(DEFAULT_AGENT_RATES.high),
  });
  const [referralRate, setReferralRate] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const duplicate = save.matches[0];

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const person = fullName.trim();
    const business = businessName.trim();
    const contactEmail = email.trim();
    const contactPhone = phone.trim();
    const next: Errors = {};
    if (!person) next.name = "Enter a full name.";
    if (!contactEmail) next.email = "Enter an email.";
    else if (!EMAIL_RE.test(contactEmail)) next.email = "Enter a valid email.";

    if (kind === "Agent") {
      for (const t of TIERS) {
        const err = rateError(rates[t.key]);
        if (err) next[t.key] = err;
      }
    } else if (referralRate.trim()) {
      const err = rateError(referralRate);
      if (err) next.referral = err;
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    void save.submit(
      {
        operation: "createPartner",
        kind: kind === "Agent" ? "agent" : "referral",
        name: person,
        businessName: business || null,
        email: contactEmail,
        phone: contactPhone || null,
        rates:
          kind === "Agent"
            ? {
                low: rates.low.trim(),
                moderate: rates.moderate.trim(),
                high: rates.high.trim(),
              }
            : null,
        referralRate:
          kind === "Referral Partner" ? referralRate.trim() || null : null,
      },
      (value) => router.push(`/partners/${value.payeeId}`),
    );
  };

  return (
    <main className={pageMain}>
      <DetailHeader
        backHref="/partners"
        backLabel="Partners"
        title="New partner"
      />

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-8">
        <fieldset disabled={save.locked} className="contents">
          <Choice
            disabled={save.locked}
            legend="Partner type"
            name="partner-kind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "Agent", label: "Agent" },
              { value: "Referral Partner", label: "Referral Partner" },
            ]}
          />

          <div className="flex flex-col gap-5 border-t border-[#C9D1DB] pt-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id={`${id}-full-name`}
                label="Full name"
                value={fullName}
                onChange={setFullName}
                error={errors.name}
                autoComplete="name"
              />
              <Field
                id={`${id}-business-name`}
                label="Business name"
                optional
                value={businessName}
                onChange={setBusinessName}
                autoComplete="organization"
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id={`${id}-email`}
                label="Email"
                type="email"
                value={email}
                onChange={setEmail}
                error={
                  errors.email ||
                  (duplicate
                    ? `${duplicate.name} already uses this email.`
                    : undefined)
                }
                autoComplete="email"
                errorLink={
                  duplicate
                    ? {
                        href: `/partners/${duplicate.id}`,
                        label: "Open their record",
                      }
                    : undefined
                }
              />
              <Field
                id={`${id}-phone`}
                label="Phone"
                optional
                type="tel"
                value={phone}
                onChange={setPhone}
                error={errors.phone}
                autoComplete="tel"
              />
            </div>
          </div>

          {kind === "Agent" ? (
            <fieldset className="flex flex-col gap-3 border-t border-[#C9D1DB] pt-6">
              <legend className={cn(labelClass, "float-left mb-3 w-full")}>
                Starting terms
              </legend>
              <div className="grid gap-5 sm:grid-cols-3">
                {TIERS.map((t) => (
                  <RateField
                    key={t.key}
                    id={`${id}-rate-${t.key}`}
                    label={t.label}
                    value={rates[t.key]}
                    onChange={(v) => setRates((r) => ({ ...r, [t.key]: v }))}
                    error={errors[t.key]}
                  />
                ))}
              </div>
              <p className="text-[13px] text-[#66727F]">
                Effective from {formatMonth(CURRENT_MONTH)}
              </p>
            </fieldset>
          ) : (
            <fieldset className="flex flex-col gap-3 border-t border-[#C9D1DB] pt-6">
              <legend className={cn(labelClass, "float-left mb-3 w-full")}>
                Starting terms
              </legend>
              <div className="grid gap-5 sm:grid-cols-3">
                <RateField
                  id={`${id}-rate-referral`}
                  label="Merchant referral"
                  value={referralRate}
                  onChange={setReferralRate}
                  error={errors.referral}
                />
              </div>
              <p className="text-[13px] text-[#66727F]">
                {referralRate.trim()
                  ? `Effective from ${formatMonth(CURRENT_MONTH)}`
                  : "Not set until a rate is entered."}
              </p>
            </fieldset>
          )}
        </fieldset>
        <ErrorMessage error={save.error} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-[#66727F] text-pretty">
            Creating a Partner does not send an invitation.
          </p>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              aria-disabled={save.locked}
              onClick={(e) => {
                if (save.locked) e.preventDefault();
              }}
              href="/partners"
              className="inline-flex h-9 items-center justify-center rounded-[8px] px-3.5 text-[13px] font-medium text-[#66727F] transition-colors hover:text-[#172033]"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={save.busy}
              className={cn(
                primaryButton,
                "justify-center",
                save.busy && "opacity-50",
              )}
            >
              {save.busy
                ? "Saving…"
                : save.error === "unconfirmed"
                  ? "Retry same request"
                  : `Create ${kind}`}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}

function Choice<T extends string>({
  disabled,
  legend,
  name,
  value,
  onChange,
  options,
}: {
  disabled?: boolean;
  legend: string;
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <fieldset
      disabled={disabled}
      className="flex flex-col gap-2 sm:max-w-[calc(50%-10px)]"
    >
      <legend className={cn(labelClass, "mb-2")}>{legend}</legend>
      <div className="flex gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex h-10 flex-1 cursor-pointer items-center gap-2.5 rounded-[8px] border bg-white px-3 text-[14px] text-[#172033] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40",
              value === o.value
                ? "border-[#0F766E] bg-[#EAF6F4]"
                : "border-[#C9D1DB] hover:border-[#0F766E]",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="size-4 accent-[#0F766E]"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function RateField({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(
            inputClass,
            "pr-8 tabular-nums",
            error ? "border-[#B42318]" : "border-[#C9D1DB]",
          )}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[14px] text-[#66727F]"
        >
          %
        </span>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className={errorClass}>
          {error}
        </p>
      )}
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  invalid,
  describedBy,
  optional,
  type = "text",
  autoComplete,
  errorLink,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  invalid?: boolean;
  describedBy?: string;
  optional?: boolean;
  type?: string;
  autoComplete?: string;
  errorLink?: { href: string; label: string };
}) {
  const isInvalid = invalid || !!error;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
        {optional && (
          <span className="ml-1.5 font-normal text-[#66727F]">Optional</span>
        )}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={isInvalid ? true : undefined}
        aria-describedby={error ? `${id}-error` : describedBy}
        className={cn(
          inputClass,
          isInvalid ? "border-[#B42318]" : "border-[#C9D1DB]",
        )}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className={errorClass}>
          {error}
          {errorLink && (
            <>
              {" "}
              <Link
                href={errorLink.href}
                className="font-medium text-[#0F766E] underline underline-offset-2"
              >
                {errorLink.label}
              </Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
