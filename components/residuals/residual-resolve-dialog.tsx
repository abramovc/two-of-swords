"use client";
// Inline composition port of UI3e0e901 residual-resolve-dialog;940 owns Earnings/editor controls.
import { useEffect, useId, useState } from "react";
import type {
  ResidualResult,
  ResultEvidence,
} from "@/modules/residuals/results-contracts";
import type { ResolutionCommand } from "@/modules/residuals/resolution-contracts";
import { validResolution } from "@/modules/residuals/resolution-contracts";
import {
  accountTermsLabel,
  usd,
  sum,
} from "@/modules/residuals/results-presentation";
import { percentage } from "@/modules/residuals/decimal";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { ReportingMonthTerms } from "./reporting-month-terms";
import { useResolutionSave } from "./resolution-save";
import { Field } from "./pinned/form-fields";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  eyebrowClass,
  hintClass,
  inputClass,
  labelClass,
  primaryButton,
  quietButton,
  MonthYearPicker,
} from "@/components/partners/pinned/term-controls";
import {
  OTHER_PROCESSORS,
  processorKey,
  processorNamespace,
  sourceReview,
} from "@/modules/residuals/other-processors";
import { cn } from "@/lib/utils";
export function ResolveDialog({
  result: r,
  lines,
  kind,
  onCancel,
  onEditTerms,
  onPendingChange,
  intent,
  suggestedAccount,
}: {
  intent?: "match" | "source";
  suggestedAccount?: { id: string; merchantId: string };
  onPendingChange: (pending: boolean) => void;
  result: ResidualResult;
  lines: ResultEvidence[];
  kind: "amount" | "allocation" | "group";
  onCancel: () => void;
  onEditTerms: (id: string) => void;
}) {
  const id = useId(),
    first = lines[0],
    month = formatMonth(r.month);
  const [mode, setMode] = useState<
    "supply" | "exclude" | "link" | "restore" | "source"
  >(
    intent === "source"
      ? "source"
      : kind === "amount"
        ? "supply"
        : kind === "group"
          ? "exclude"
          : "link",
  );
  const sourceLine = r.inputs.lines.find((l) => l.id === first.id);
  const source =
    sourceLine && sourceReview(sourceLine, r.inputs.lines, r.inputs.decisions);
  const [treatment, setTreatment] = useState<
    "retained" | "merchant_terms" | "distinct" | "duplicate"
  >(source?.other ? "retained" : "distinct");
  const [counterpart, setCounterpart] = useState("");
  const [reason, setReason] = useState(""),
    [amount, setAmount] = useState(""),
    [create, setCreate] = useState(false),
    [merchant, setMerchant] = useState(
      suggestedAccount?.merchantId ?? first.merchantId ?? "",
    ),
    [name, setName] = useState(""),
    [account, setAccount] = useState(
      suggestedAccount?.id ?? first.accountId ?? "new",
    );
  const [earnings, setEarnings] = useState<
      "merchant-terms" | "change" | "no-residual"
    >("merchant-terms"),
    [newNoResidual, setNewNoResidual] = useState(false),
    [partner, setPartner] = useState(""),
    [rate, setRate] = useState(""),
    [effective, setEffective] = useState(r.month.slice(0, 7)),
    [error, setError] = useState("");
  const save = useResolutionSave(() => {
    onCancel();
    if (
      intent !== "match" &&
      mode === "link" &&
      !create &&
      earnings === "change" &&
      merchant
    )
      onEditTerms(merchant);
  });
  useEffect(() => {
    onPendingChange(save.busy || save.pending);
    return () => onPendingChange(false);
  }, [save.busy, save.pending, onPendingChange]);
  const base = {
    operation: "resolveResidual" as const,
    requestId: "",
    revisionId: r.revisionId,
    expectedGeneration: r.generation,
    dependencyDigest: r.dependencyDigest,
    contributionIds: lines.map((l) => l.id),
    reason,
  };
  const choicesFor = (merchantId: string) =>
    r.accounts.filter(
      (a) =>
        a.merchantId === merchantId &&
        (first.catalogId === OTHER_PROCESSORS
          ? processorKey(a.provider) === processorKey(first.provider) ||
            a.id === first.accountId ||
            a.sourceReferences?.some(
              (x) =>
                x.namespace ===
                  processorNamespace(processorKey(first.provider)) &&
                x.identifier === first.identifier,
            )
          : a.provider.toLowerCase() === first.provider.toLowerCase()) &&
        a.kind === first.accountKind,
    );
  const choices = choicesFor(merchant);
  const exactChoices = (merchantId: string) =>
    choicesFor(merchantId).filter((a) => a.identifier === first.identifier);
  const income = sum(
    lines.map(
      (l) => r.summary.contributions.find((c) => c.id === l.id)?.amount ?? null,
    ),
  );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        let command: ResolutionCommand;
        try {
          const b = { ...base, requestId: crypto.randomUUID() };
          command =
            mode === "source"
              ? {
                  ...b,
                  action: "review_source",
                  treatment,
                  ...(treatment === "duplicate"
                    ? { counterpartId: counterpart }
                    : {}),
                }
              : mode === "supply"
                ? { ...b, action: "amount", amount }
                : mode === "restore"
                  ? { ...b, action: "clear_revenue" }
                  : mode === "exclude"
                    ? {
                        ...b,
                        action:
                          kind === "amount"
                            ? "exclude_revenue"
                            : "exclude_allocation",
                      }
                    : {
                        ...b,
                        action: "link",
                        account: create
                          ? { merchant: { displayName: name, tier: null } }
                          : account !== "new"
                            ? { id: account }
                            : {
                                merchant: {
                                  id: merchant,
                                  expectedRevision:
                                    r.merchants.find((m) => m.id === merchant)
                                      ?.revision ?? -1,
                                },
                              },
                        earnings: create
                          ? newNoResidual
                            ? "no-residual"
                            : "term"
                          : intent === "match"
                            ? "change"
                            : earnings,
                        ...(create && !newNoResidual
                          ? {
                              term: {
                                payeeId: partner,
                                rate: percentage(rate),
                                effectiveMonth: effective + "-01",
                              },
                            }
                          : {}),
                      };
          if (!validResolution(command)) throw Error();
        } catch {
          setError(
            "Complete the resolution, exact amount or rate, and a reason.",
          );
          return;
        }
        void save.run(command);
      }}
    >
      <fieldset
        disabled={save.busy || save.pending}
        className="flex flex-col gap-5"
      >
        <dl className="grid grid-cols-2 gap-x-6 rounded-xl border border-[#E5EAF0] px-5 py-4 text-[14px]">
          <div className="flex flex-col gap-1">
            <dt className={eyebrowClass}>Source</dt>
            <dd className="break-words text-[#172033]">
              {first.provider} ·{" "}
              {lines.length === 1
                ? first.coordinate
                : `${lines.length} financial lines`}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className={eyebrowClass}>
              {kind === "amount" ? "Source value" : "Known income"}
            </dt>
            <dd className="tabular-nums text-[#172033]">
              {kind === "amount"
                ? `${first.rawAmount || "Blank"} · kept as supplied`
                : usd(income)}
            </dd>
          </div>
        </dl>
        {kind === "group" ? (
          <div className="text-[14px] text-[#172033]">
            <p>
              Exclude allocation for{" "}
              {new Set(lines.map((l) => `${l.provider}:${l.identifier}`)).size}{" "}
              accounts in {month}.
            </p>
            <ul className="mt-2 list-inside list-disc break-all text-[12px]">
              {[
                ...new Set(
                  lines.map(
                    (l) => `${l.provider} ${l.accountKind} ${l.identifier}`,
                  ),
                ),
              ].map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className={cn(labelClass, "mb-2")}>Resolution</legend>
            {(kind === "amount"
              ? [
                  "supply",
                  "exclude",
                  ...(r.decisions.some(
                    (d) =>
                      d.contribution_id === first.id &&
                      (d.kind === "amount" ||
                        (d.kind === "exclude" &&
                          d.evidence.scope === "revenue")),
                  )
                    ? ["restore"]
                    : []),
                ]
              : [
                  "link",
                  "exclude",
                  ...(source && lines.length === 1 ? ["source"] : []),
                ]
            ).map((v) => (
              <Radio
                key={v}
                name={id + "mode"}
                checked={mode === v}
                onChange={() => setMode(v as typeof mode)}
              >
                {v === "supply"
                  ? "Supply amount this month"
                  : v === "restore"
                    ? "Use original source amount this month"
                    : v === "source"
                      ? "Review this source contribution"
                      : v === "link"
                        ? "Link to a Merchant"
                        : kind === "amount"
                          ? "Exclude amount this month"
                          : "Exclude allocation this month"}
              </Radio>
            ))}
          </fieldset>
        )}
        {mode === "source" && source && (
          <>
            <Field id={id + "treatment"} label="Source treatment">
              <AppSelect
                id={id + "treatment"}
                value={treatment}
                onValueChange={(v) => setTreatment(v as typeof treatment)}
                className={inputClass}
                options={[
                  ...(source.other
                    ? [
                        {
                          value: "retained",
                          label: "Two of Swords retained · no Partner payout",
                        },
                        {
                          value: "merchant_terms",
                          label: "Authorized exception · use Merchant terms",
                        },
                      ]
                    : []),
                  {
                    value: "distinct",
                    label: "Reviewed as distinct additive revenue",
                  },
                  ...(source.candidates.length
                    ? [
                        {
                          value: "duplicate",
                          label: "Duplicate · use another source once",
                        },
                      ]
                    : []),
                ]}
              />
            </Field>
            <p className={hintClass}>
              {source.other
                ? "Other processors defaults to Two of Swords retained for this contribution only. "
                : ""}
              An overlap decision does not change payout rights. Record the
              source evidence for this decision.
            </p>
            {source.candidates.length > 0 && (
              <p className={hintClass}>
                Possible overlap:{" "}
                {source.candidates
                  .map((c) => `${c.sourceIdentity?.provider} · ${c.coordinate}`)
                  .join("; ")}
                . Equal identifiers alone do not establish duplicate income.
              </p>
            )}
            {treatment === "duplicate" && (
              <Field
                id={id + "counterpart"}
                label="Authoritative source contribution"
              >
                <AppSelect
                  id={id + "counterpart"}
                  value={counterpart}
                  onValueChange={setCounterpart}
                  placeholder="Choose retained revenue source"
                  className={inputClass}
                  options={source.candidates.map((c) => ({
                    value: c.id,
                    label: `${r.sources.find((s) => s.id === c.source_id)?.filename} · ${c.coordinate} · ${c.amount ?? "Unknown amount"}`,
                  }))}
                />
              </Field>
            )}
          </>
        )}
        {mode === "supply" && (
          <Field id={id + "amount"} label="Supplied amount">
            <input
              id={id + "amount"}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={cn(inputClass, "tabular-nums")}
            />
            <p className={hintClass}>
              Month-only revenue correction, to two decimal places. Original
              source precision is preserved.
            </p>
          </Field>
        )}
        {mode === "link" && (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className={cn(labelClass, "mb-2")}>Merchant</legend>
              <Radio
                name={id + "merchant"}
                checked={!create}
                onChange={() => setCreate(false)}
              >
                Existing Merchant
              </Radio>
              <Radio
                name={id + "merchant"}
                checked={create}
                onChange={() => setCreate(true)}
              >
                Create a minimal Merchant
              </Radio>
            </fieldset>
            {create ? (
              <Field id={id + "name"} label="Business display name">
                <input
                  id={id + "name"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputClass}
                />
              </Field>
            ) : (
              <>
                <Field id={id + "merchantId"} label="Business Merchant">
                  <AppSelect
                    id={id + "merchantId"}
                    value={merchant}
                    onValueChange={(v) => {
                      setMerchant(v);
                      const exact = exactChoices(v);
                      setAccount(
                        exact.length === 1
                          ? exact[0].id
                          : exact.length
                            ? ""
                            : "new",
                      );
                    }}
                    placeholder="Choose Merchant"
                    options={r.merchants.map((m) => ({
                      value: m.id,
                      label: m.name,
                    }))}
                    className={inputClass}
                  />
                </Field>
                {choices.length > 0 && (
                  <Field id={id + "account"} label="Account">
                    <AppSelect
                      id={id + "account"}
                      value={account}
                      onValueChange={setAccount}
                      options={[
                        ...(exactChoices(merchant).length
                          ? []
                          : [
                              {
                                value: "new",
                                label: "Record this source account",
                              },
                            ]),
                        ...choices.map((a) => ({
                          value: a.id,
                          label: `${a.provider} ${a.identifier}`,
                        })),
                      ]}
                      className={inputClass}
                    />
                  </Field>
                )}
              </>
            )}
            <p className={hintClass}>
              Staging links these uploaded rows and saves the source reference
              for future months. Correcting an account record alone does not
              link existing rows.{" "}
              {source?.other &&
                "This contribution remains Two of Swords retained unless a source exception is explicitly reviewed. "}
              {create &&
                "Only the display name and this account are recorded; no Application, address or legal identity."}
            </p>
            {!create && intent === "match" ? null : !create ? (
              <ReportingMonthTerms
                merchantName={
                  r.merchants.find((m) => m.id === merchant)?.name ??
                  "the Merchant"
                }
                month={month}
                mode={earnings}
                onChange={setEarnings}
                terms={
                  merchant
                    ? account
                      ? accountTermsLabel(
                          r,
                          merchant,
                          account === "new" ? null : account,
                        )
                      : "Choose an account to see its terms."
                    : "Choose a Merchant to see its terms."
                }
              />
            ) : (
              <>
                <fieldset className="flex flex-col gap-2">
                  <legend className={cn(labelClass, "mb-2")}>Earnings</legend>
                  <Radio
                    name={id + "earnings"}
                    checked={!newNoResidual}
                    onChange={() => setNewNoResidual(false)}
                  >
                    Assign a Partner and rate to this account
                  </Radio>
                  <Radio
                    name={id + "earnings"}
                    checked={newNoResidual}
                    onChange={() => setNewNoResidual(true)}
                  >
                    Explicit no downstream residual
                  </Radio>
                </fieldset>
                {!newNoResidual && (
                  <div className="flex flex-col gap-4 rounded-[8px] border border-[#E3E8EE] px-3 py-3">
                    <Field id={id + "partner"} label="Partner">
                      <AppSelect
                        id={id + "partner"}
                        value={partner}
                        onValueChange={setPartner}
                        placeholder="Choose Partner"
                        options={r.partners.map((p) => ({
                          value: p.id,
                          label: p.name,
                        }))}
                        className={inputClass}
                      />
                    </Field>
                    <Field id={id + "rate"} label="Rate (% of account income)">
                      <input
                        id={id + "rate"}
                        inputMode="decimal"
                        value={rate}
                        onChange={(e) => setRate(e.target.value)}
                        className={cn(inputClass, "w-32 tabular-nums")}
                      />
                    </Field>
                    <MonthYearPicker
                      id={id + "effective"}
                      currentMonth={r.month.slice(0, 7)}
                      value={effective}
                      onChange={setEffective}
                    />
                    <p className={hintClass}>
                      Staged from {month}; recurring terms are applied only on
                      approval. This draft must use its reporting month.
                    </p>
                  </div>
                )}
              </>
            )}
          </>
        )}
        <Field
          id={id + "reason"}
          label={
            mode === "link" &&
            ((create && newNoResidual) ||
              (!create && earnings === "no-residual"))
              ? "Evidence for no downstream residual"
              : "Reason"
          }
        >
          <input
            id={id + "reason"}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={inputClass}
          />
        </Field>
        {mode === "exclude" && (
          <p className={hintClass}>
            {kind === "amount"
              ? "This revenue is excluded from the included total. Its original amount stays unknown, not $0."
              : "Known revenue stays in the month total as not allocated; earnings show as excluded, not $0."}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={cn(
              quietButton,
              "h-9 px-3 text-[#66727F] hover:text-[#172033]",
            )}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button type="submit" className={primaryButton}>
            {intent === "match"
              ? "Save match"
              : kind === "group"
                ? "Stage exclusion"
                : "Stage in draft"}
          </button>
        </div>
      </fieldset>
      <p role="status" className="text-[13px] text-[#B42318]">
        {error || save.message}
      </p>
      {save.pending && (
        <button
          type="button"
          disabled={save.busy}
          className={primaryButton}
          onClick={() => void save.run()}
        >
          Check save and calculation
        </button>
      )}
    </form>
  );
}
function Radio({
  name,
  checked,
  onChange,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2.5 text-[14px] text-[#172033]">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-4 accent-[#0F766E]"
      />
      {children}
    </label>
  );
}
