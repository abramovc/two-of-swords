"use client";
import { useId, useState, type FormEvent } from "react";
import { CalendarPlus, Trash2 } from "lucide-react";
import type { PartnerDetail, TermRow } from "@/modules/partners/contracts";
import { percent } from "@/modules/partners/contracts";
import {
  FormPanel,
  MonthYearPicker,
  PercentInput,
  SectionHeader,
  StatusTag,
  errorClass,
  quietButton,
  secondaryButton,
  inputClass,
  labelClass,
} from "./pinned/term-controls";
import { cn } from "@/lib/utils";
import { formatMonth, formatRate } from "./presentation";
import { SaveControls, usePartnerSave } from "./forms";
import { Cancellation } from "./mutations";
type RiskTier = "low" | "moderate" | "high";
type AgreementTerm = TermRow & {
  effectiveFrom: string;
  recordedBy: string;
  rates: Record<RiskTier, string>;
  pct: string;
};
type ReferralTerm = AgreementTerm;
type BaselineRates = { rates: Record<RiskTier, string | null> };
type ReferralTrack = "merchant";
const TRACK_LABEL = { merchant: "Merchant referral" };
const formatPct = (value: string) => formatRate(value);
const cleanRate = (value: string) => formatRate(value).slice(0, -1);
const rateError = (value: string) =>
  percent(value.trim()) ? null : "Enter 0–100%.";
const scheduleError = (value: string, current: string) =>
  !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || `${value}-01` < current
    ? "Choose the current or a future month."
    : null;
const th =
  "px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]";
const td = "px-3 py-3 text-[14px] text-[#172033] align-middle";
function firstOpenMonth(terms: AgreementTerm[], current: string) {
  const date = new Date(`${current}T12:00:00Z`);
  do {
    date.setUTCMonth(date.getUTCMonth() + 1);
  } while (
    terms.some(
      (t) =>
        t.effectiveFrom === date.toISOString().slice(0, 7) &&
        t.status !== "Cancelled" &&
        t.status !== "Superseded",
    )
  );
  return date.toISOString().slice(0, 7);
}
export function PartnerEconomics({ detail }: { detail: PartnerDetail }) {
  const terms = detail.terms
    .map((t) => ({
      ...t,
      effectiveFrom: t.month.slice(0, 7),
      recordedBy: t.actor,
      rates: {
        low: t.low ?? "",
        moderate: t.moderate ?? "",
        high: t.high ?? "",
      },
      pct: t.rate ?? "",
    }))
    .reverse();
  return (
    <div className="flex flex-col gap-12">
      {detail.partner.kind === "referral" ? (
        <ReferralRates
          key={detail.generation}
          detail={detail}
          track="merchant"
          terms={terms}
          canEdit={detail.admin}
        />
      ) : (
        <AgreedRates
          key={detail.generation}
          detail={detail}
          terms={terms}
          canEdit={detail.admin}
        />
      )}
    </div>
  );
}
function AgreedRates({
  detail,
  terms,
  baseline,
  canEdit,
}: {
  detail: PartnerDetail;
  terms: AgreementTerm[];
  baseline?: BaselineRates;
  canEdit: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const rows = terms;
  const [cancelled, setCancelled] = useState<TermRow | null>(null);
  const tierCell = (tier: RiskTier) => {
    const v = baseline?.rates[tier] ?? null;
    return (
      <td className={cn(td, "text-right tabular-nums")}>
        {v === null ? "—" : formatPct(v)}
      </td>
    );
  };

  return (
    <section aria-labelledby="agreed-rates" className="flex flex-col gap-5">
      <SectionHeader
        id="agreed-rates"
        title="Agreed rates"
        action={
          canEdit && !adding && !correcting ? (
            <div className="flex flex-wrap gap-2">
              {terms.some(
                (t) => t.status !== "Cancelled" && t.status !== "Superseded",
              ) && (
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={() => setCorrecting(true)}
                >
                  Correct starting month
                </button>
              )}
              <button
                type="button"
                className={secondaryButton}
                onClick={() => setAdding(true)}
              >
                <CalendarPlus
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden
                />
                Schedule new rates
              </button>
            </div>
          ) : null
        }
      />

      {correcting && (
        <AgreementStartForm
          detail={detail}
          onDone={() => setCorrecting(false)}
        />
      )}
      {cancelled && (
        <Cancellation
          detail={detail}
          term={cancelled}
          close={() => setCancelled(null)}
        />
      )}
      {adding && (
        <AgreedRatesForm
          detail={detail}
          terms={terms}
          baseline={baseline}
          onDone={() => setAdding(false)}
        />
      )}

      {rows.length > 0 && !rows.some((t) => t.status === "Current") && (
        <p className="text-[14px] text-[#66727F]">Current terms: Not set.</p>
      )}
      {rows.length === 0 && !baseline ? (
        <EmptyTerms canEdit={canEdit} text="No rates yet." />
      ) : (
        <div className="overflow-x-auto border-y border-[#C9D1DB]">
          <table className="w-full min-w-[560px] border-collapse">
            <thead className="border-b border-[#E3E8EE]">
              <tr>
                <th scope="col" className={th}>
                  Effective starting
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Low Risk
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Moderate Risk
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  High Risk
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Status</span>
                </th>
                {canEdit && (
                  <th scope="col" className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {baseline && (
                <tr>
                  <td className={td}>
                    <span className="flex flex-col">
                      <span className="font-medium">Starting rates</span>
                      <span className="text-[12px] text-[#66727F]">
                        No effective date recorded
                      </span>
                    </span>
                  </td>
                  {tierCell("low")}
                  {tierCell("moderate")}
                  {tierCell("high")}
                  <td className={td} />
                  {canEdit && <td className={td} />}
                </tr>
              )}
              {rows.map((t) => (
                <tr
                  key={t.id}
                  className={t.status === "Past" ? "text-[#66727F]" : undefined}
                >
                  <td
                    className={cn(td, t.status === "Past" && "text-[#66727F]")}
                  >
                    <span className="flex flex-col">
                      <span className="font-medium">
                        {formatMonth(t.effectiveFrom)}
                      </span>
                      <span className="text-[12px] text-[#66727F]">
                        Recorded by {t.recordedBy}
                      </span>
                      <span className="text-[12px] text-[#66727F]">
                        {t.reason}
                      </span>
                      {t.cancellationReason && (
                        <span className="text-[12px] text-[#66727F]">
                          Cancelled: {t.cancellationReason}
                        </span>
                      )}
                    </span>
                  </td>
                  <td
                    className={cn(
                      td,
                      "text-right tabular-nums",
                      t.status === "Past" && "text-[#66727F]",
                    )}
                  >
                    {formatPct(t.rates.low)}
                  </td>
                  <td
                    className={cn(
                      td,
                      "text-right tabular-nums",
                      t.status === "Past" && "text-[#66727F]",
                    )}
                  >
                    {formatPct(t.rates.moderate)}
                  </td>
                  <td
                    className={cn(
                      td,
                      "text-right tabular-nums",
                      t.status === "Past" && "text-[#66727F]",
                    )}
                  >
                    {formatPct(t.rates.high)}
                  </td>
                  <td className={td}>
                    <StatusTag status={t.status} />
                  </td>
                  {canEdit && (
                    <td className={cn(td, "w-12 text-right")}>
                      {t.status === "Scheduled" && (
                        <RemoveButton
                          label={`Remove rates starting ${formatMonth(t.effectiveFrom)}`}
                          onRemove={() => setCancelled(t)}
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AgreedRatesForm({
  detail,
  terms,
  baseline,
  onDone,
}: {
  detail: PartnerDetail;
  terms: AgreementTerm[];
  baseline?: BaselineRates;
  onDone: () => void;
}) {
  const id = useId();
  const save = usePartnerSave();
  const [reason, setReason] = useState("");
  const latest = terms
    .filter((t) => t.status !== "Cancelled" && t.status !== "Superseded")
    .at(-1);
  const initial = (tier: RiskTier) => {
    const v = latest ? latest.rates[tier] : baseline?.rates[tier];
    return v == null ? "" : cleanRate(v);
  };
  const [month, setMonth] = useState(firstOpenMonth(terms, detail.month));
  const [high, setHigh] = useState(initial("high"));
  const [moderate, setModerate] = useState(initial("moderate"));
  const [low, setLow] = useState(initial("low"));
  const [submitted, setSubmitted] = useState(false);

  const errors = {
    month: scheduleError(month, detail.month),
    high: rateError(high),
    moderate: rateError(moderate),
    low: rateError(low),
  };
  const show = (e: string | null) => (submitted ? e : null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    if (!reason.trim()) return;
    void save.submit(
      {
        operation: "savePartnerTerms",
        payeeId: detail.partner.id,
        expectedGeneration: detail.generation,
        effectiveMonth: `${month}-01`,
        replacesTermVersionId:
          detail.terms
            .filter((t) => t.month === `${month}-01`)
            .sort((a, b) => b.generation - a.generation)[0]?.id ?? null,
        rates: {
          low: low.trim(),
          moderate: moderate.trim(),
          high: high.trim(),
        },
        rate: null,
        reason,
      },
      onDone,
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <FormPanel
        title="Schedule new rates"
        description="These rates take effect on the first of the chosen month. Earlier months keep the rates that applied then."
      >
        <div className="flex flex-col gap-1.5">
          <MonthYearPicker
            currentMonth={detail.month}
            disabled={save.locked}
            id={`${id}-start`}
            value={month}
            onChange={setMonth}
            invalid={!!show(errors.month)}
            describedBy={`${id}-start-err`}
          />
          {show(errors.month) && (
            <p id={`${id}-start-err`} role="alert" className={errorClass}>
              {errors.month}
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <PercentInput
            disabled={save.locked}
            id={`${id}-low`}
            label="Low Risk"
            value={low}
            onChange={setLow}
            error={show(errors.low)}
          />
          <PercentInput
            disabled={save.locked}
            id={`${id}-moderate`}
            label="Moderate Risk"
            value={moderate}
            onChange={setModerate}
            error={show(errors.moderate)}
          />
          <PercentInput
            disabled={save.locked}
            id={`${id}-high`}
            label="High Risk"
            value={high}
            onChange={setHigh}
            error={show(errors.high)}
          />
        </div>
        <Reason value={reason} onChange={setReason} disabled={save.locked} />
        <SaveControls {...save} cancel={onDone} label="Schedule rates" />
      </FormPanel>
    </form>
  );
}

/* ── Referral rate ──────────────────────────────────────────────────────── */

function ReferralRates({
  detail,
  track,
  terms,
  canEdit,
}: {
  detail: PartnerDetail;
  track: ReferralTrack;
  terms: ReferralTerm[];
  canEdit: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const rows = terms;
  const [cancelled, setCancelled] = useState<TermRow | null>(null);
  const sectionId = `referral-rate-${track}`;

  return (
    <section aria-labelledby={sectionId} className="flex flex-col gap-5">
      <SectionHeader
        id={sectionId}
        title={`${TRACK_LABEL[track]} rate`}
        description={
          track === "merchant"
            ? "On revenue Two of Swords receives from merchants they refer."
            : "On revenue Two of Swords receives from merchants where agents they refer earn."
        }
        action={
          canEdit && !adding ? (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setAdding(true)}
            >
              <CalendarPlus className="size-4" strokeWidth={1.75} aria-hidden />
              Schedule new rate
            </button>
          ) : null
        }
      />

      {cancelled && (
        <Cancellation
          detail={detail}
          term={cancelled}
          close={() => setCancelled(null)}
        />
      )}
      {adding && (
        <ReferralRateForm
          detail={detail}
          track={track}
          terms={terms}
          onDone={() => setAdding(false)}
        />
      )}

      {rows.length > 0 && !rows.some((t) => t.status === "Current") && (
        <p className="text-[14px] text-[#66727F]">Current terms: Not set.</p>
      )}
      {rows.length === 0 ? (
        <EmptyTerms canEdit={canEdit} text="Not set." />
      ) : (
        <div className="overflow-x-auto border-y border-[#C9D1DB]">
          <table className="w-full min-w-[480px] border-collapse">
            <thead className="border-b border-[#E3E8EE]">
              <tr>
                <th scope="col" className={th}>
                  Effective starting
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Of top-line revenue
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Status</span>
                </th>
                {canEdit && (
                  <th scope="col" className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F6]">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td
                    className={cn(td, t.status === "Past" && "text-[#66727F]")}
                  >
                    <span className="flex flex-col">
                      <span className="font-medium">
                        {formatMonth(t.effectiveFrom)}
                      </span>
                      <span className="text-[12px] text-[#66727F]">
                        Recorded by {t.recordedBy}
                      </span>
                      <span className="text-[12px] text-[#66727F]">
                        {t.reason}
                      </span>
                      {t.cancellationReason && (
                        <span className="text-[12px] text-[#66727F]">
                          Cancelled: {t.cancellationReason}
                        </span>
                      )}
                    </span>
                  </td>
                  <td
                    className={cn(
                      td,
                      "text-right tabular-nums",
                      t.status === "Past" && "text-[#66727F]",
                    )}
                  >
                    {formatPct(t.pct)}
                  </td>
                  <td className={td}>
                    <StatusTag status={t.status} />
                  </td>
                  {canEdit && (
                    <td className={cn(td, "w-12 text-right")}>
                      {t.status === "Scheduled" && (
                        <RemoveButton
                          label={`Remove rate starting ${formatMonth(t.effectiveFrom)}`}
                          onRemove={() => setCancelled(t)}
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReferralRateForm({
  detail,
  track,
  terms,
  onDone,
}: {
  detail: PartnerDetail;
  track: ReferralTrack;
  terms: ReferralTerm[];
  onDone: () => void;
}) {
  const id = useId();
  const save = usePartnerSave();
  const [reason, setReason] = useState("");
  const latest = terms
    .filter((t) => t.status !== "Cancelled" && t.status !== "Superseded")
    .at(-1);
  const [month, setMonth] = useState(firstOpenMonth(terms, detail.month));
  const [pct, setPct] = useState(latest ? cleanRate(latest.pct) : "");
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    month: scheduleError(month, detail.month),
    pct: rateError(pct),
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.month || errors.pct) return;
    if (!reason.trim()) return;
    void save.submit(
      {
        operation: "savePartnerTerms",
        payeeId: detail.partner.id,
        expectedGeneration: detail.generation,
        effectiveMonth: `${month}-01`,
        replacesTermVersionId:
          detail.terms
            .filter((t) => t.month === `${month}-01`)
            .sort((a, b) => b.generation - a.generation)[0]?.id ?? null,
        rates: null,
        rate: pct.trim(),
        reason,
      },
      onDone,
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <FormPanel title={`Schedule ${TRACK_LABEL[track].toLowerCase()} rate`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex flex-col gap-1.5">
            <MonthYearPicker
              currentMonth={detail.month}
              disabled={save.locked}
              id={`${id}-start`}
              value={month}
              onChange={setMonth}
              invalid={submitted && !!errors.month}
            />
            {submitted && errors.month && (
              <p role="alert" className={errorClass}>
                {errors.month}
              </p>
            )}
          </div>
          <div className="sm:w-48">
            <PercentInput
              disabled={save.locked}
              id={`${id}-pct`}
              label="Of top-line revenue"
              value={pct}
              onChange={setPct}
              error={submitted ? errors.pct : null}
            />
          </div>
        </div>
        <Reason value={reason} onChange={setReason} disabled={save.locked} />
        <SaveControls {...save} cancel={onDone} label="Schedule rate" />
      </FormPanel>
    </form>
  );
}

function EmptyTerms({ canEdit, text }: { canEdit: boolean; text: string }) {
  return (
    <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
      {text}{" "}
      {canEdit
        ? "Schedule the first row to set this partner’s terms."
        : "Two of Swords will add your terms here."}
    </p>
  );
}

export function RemoveButton({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title="Cancel scheduled change"
      onClick={onRemove}
      className={cn(
        quietButton,
        "size-8 p-0 text-[#66727F] hover:text-[#B42318]",
      )}
    >
      <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
    </button>
  );
}

function Reason({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        Reason
      </label>
      <input
        id={id}
        required
        maxLength={2000}
        disabled={disabled}
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function AgreementStartForm({
  detail,
  onDone,
}: {
  detail: PartnerDetail;
  onDone: () => void;
}) {
  const id = useId(),
    save = usePartnerSave();
  const first = detail.terms
    .filter((t) => t.status !== "Cancelled" && t.status !== "Superseded")
    .sort((a, b) => a.month.localeCompare(b.month))[0];
  const previous = new Date(`${first.month.slice(0, 7)}-01T12:00:00Z`);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const [month, setMonth] = useState(previous.toISOString().slice(0, 7));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.locked && (!reason.trim() || `${month}-01` >= first.month)) {
          setError(
            "Choose an earlier starting month and record the evidence and reason.",
          );
          return;
        }
        void save.submit(
          {
            operation: "extendPartnerAgreement",
            payeeId: detail.partner.id,
            expectedGeneration: detail.generation,
            firstTermVersionId: first.id,
            effectiveMonth: `${month}-01`,
            reason,
          },
          onDone,
        );
      }}
    >
      <FormPanel
        title="Correct starting month"
        description={`Apply the existing starting rates before ${formatMonth(first.month)}. Later rates and recorded monthly results stay unchanged.`}
      >
        <p className="text-[14px] text-[#172033]">
          Low {formatPct(first.low!)} · Moderate {formatPct(first.moderate!)} ·
          High {formatPct(first.high!)}
        </p>
        <MonthYearPicker
          id={id}
          currentMonth={detail.month}
          value={month}
          onChange={setMonth}
          disabled={save.locked}
        />
        <label className={labelClass} htmlFor={`${id}-reason`}>
          Evidence and reason
        </label>
        <input
          id={`${id}-reason`}
          className={inputClass}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={save.locked}
        />
        {error && (
          <p role="alert" className={errorClass}>
            {error}
          </p>
        )}
        <SaveControls
          busy={save.busy}
          error={save.error}
          label="Save starting month"
          cancel={save.locked ? undefined : onDone}
        />
      </FormPanel>
    </form>
  );
}
