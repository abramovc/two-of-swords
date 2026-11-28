"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  effectiveTerm,
  emptyTerms,
  type MerchantEconomicsView,
} from "@/modules/residuals/economics-contracts";
import {
  continueCompanyTreatmentAction,
  initializeCompanyTreatmentAction,
} from "@/modules/residuals/economics-actions";
import {
  FormPanel,
  MonthYearPicker,
  inputClass,
  labelClass,
  secondaryButton,
  errorClass,
} from "@/components/partners/pinned/term-controls";
import { AppSelect } from "@/components/partners/pinned/app-select";
import { SaveControls } from "@/components/partners/forms";
import { formatMonth } from "@/components/partners/presentation";

/** Explicit account setup or continuation, never an Owner-based entitlement. */
export function CompanyTreatment({ data }: { data: MerchantEconomicsView }) {
  const id = useId(),
    router = useRouter();
  const candidates = (data.treatments ?? []).filter(
    (t) =>
      t.timelineDigest &&
      t.terms.some(
        (v) =>
          v.mode === "no_residual" &&
          effectiveTerm(t.terms, t.id, v.effective_month)?.id === v.id,
      ),
  );
  const unconfigured = data.accounts.filter(
    (a) => !(data.treatments ?? []).some((t) => t.account_id === a.id),
  );
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState(false);
  const [accountId, setAccountId] = useState(candidates[0]?.account_id ?? "");
  const [month, setMonth] = useState(data.month.slice(0, 7));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const pending = useRef<
    | {
        initial: true;
        input: Parameters<typeof initializeCompanyTreatmentAction>[0];
      }
    | {
        initial: false;
        input: Parameters<typeof continueCompanyTreatmentAction>[0];
      }
    | null
  >(null);
  const selected = candidates.find((t) => t.account_id === accountId);
  const locked = busy || error === "unconfirmed";
  const optionAccountIds = initial
    ? unconfigured.map((a) => a.id)
    : candidates.map((t) => t.account_id);
  // Revalidation may remove a committed account from the unconfigured list
  // before its acknowledgement arrives. Retain only that pending identity
  // while the locked form reconciles the same request.
  if (
    initial &&
    pending.current?.initial &&
    !optionAccountIds.includes(pending.current.input.accountId)
  )
    optionAccountIds.push(pending.current.input.accountId);
  if (!data.admin || (!candidates.length && !unconfigured.length)) return null;
  const title = initial
    ? "Set company treatment"
    : "Continue company treatment";
  return (
    <div className="flex flex-col gap-3">
      {!open ? (
        <div className="flex flex-wrap gap-2">
          {candidates.length > 0 && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setInitial(false);
                setAccountId(candidates[0].account_id);
                setError(null);
                setOpen(true);
              }}
            >
              Continue company treatment
            </button>
          )}
          {unconfigured.length > 0 && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setInitial(true);
                setAccountId(unconfigured[0].id);
                setError(null);
                setOpen(true);
              }}
            >
              Set company treatment
            </button>
          )}
        </div>
      ) : (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            if (
              !pending.current &&
              (!(initial
                ? unconfigured.some((a) => a.id === accountId)
                : selected) ||
                !reason.trim() ||
                !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
            ) {
              setError("invalid");
              return;
            }
            const common = {
              requestId: crypto.randomUUID(),
              merchantId: data.merchantId,
              accountId,
              effectiveMonth: `${month}-01`,
              reason,
            };
            pending.current ??= initial
              ? { initial: true, input: common }
              : {
                  initial: false,
                  input: {
                    operation: "configureAccountTerms",
                    ...common,
                    kind: "company",
                    payeeId: null,
                    preserveFromMonth: null,
                    terms: emptyTerms("no_residual"),
                    expectedScheduleId: selected!.id,
                    expectedGeneration: selected!.generation,
                    expectedTimelineDigest: selected!.timelineDigest!,
                  },
                };
            setBusy(true);
            try {
              const result = pending.current.initial
                ? await initializeCompanyTreatmentAction(pending.current.input)
                : await continueCompanyTreatmentAction(pending.current.input);
              if (result.ok) {
                pending.current = null;
                setError(null);
                setOpen(false);
                setReason("");
                router.refresh();
              } else {
                setError(result.error);
                if (result.error !== "unconfirmed") pending.current = null;
              }
            } catch {
              setError("unconfirmed");
            } finally {
              setBusy(false);
            }
          }}
        >
          <FormPanel
            title={title}
            description={
              initial
                ? "Record evidenced company treatment for this account from the selected month onward, with no end date. Existing Merchant arrangements and additional-recipient rights cannot be replaced."
                : "Continue recorded company treatment for this account from the selected month. Earlier treatment and later dated changes stay unchanged. Partner rights on other accounts are not changed."
            }
          >
            <label className={labelClass} htmlFor={`${id}-account`}>
              Account
            </label>
            <AppSelect
              id={`${id}-account`}
              className={inputClass}
              value={accountId}
              onValueChange={setAccountId}
              disabled={locked}
              options={optionAccountIds.map((optionAccountId) => {
                const a = data.accounts.find((a) => a.id === optionAccountId);
                return {
                  value: optionAccountId,
                  label: a
                    ? `${a.provider} ${a.kind} · ${a.identifier}`
                    : optionAccountId,
                };
              })}
            />
            {!initial && selected && (
              <p className="text-[13px] text-[#66727F]">
                Recorded company treatment:{" "}
                {selected.terms
                  .filter(
                    (t) =>
                      t.mode === "no_residual" &&
                      effectiveTerm(
                        selected.terms,
                        selected.id,
                        t.effective_month,
                      )?.id === t.id,
                  )
                  .map((t) => formatMonth(t.effective_month))
                  .join(", ")}
                . Current treatment:{" "}
                {effectiveTerm(selected.terms, selected.id, data.month)
                  ?.mode === "no_residual"
                  ? "Company retained"
                  : "Follow applicable terms"}
                .
              </p>
            )}
            <MonthYearPicker
              id={`${id}-start`}
              currentMonth={data.month}
              value={month}
              onChange={setMonth}
              disabled={locked}
            />
            <label className={labelClass} htmlFor={`${id}-reason`}>
              Evidence and reason
            </label>
            <input
              id={`${id}-reason`}
              className={inputClass}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={locked}
            />
            {error === "invalid" && (
              <p role="alert" className={errorClass}>
                {initial
                  ? "Choose an account without company treatment, a starting month and its evidence and reason. Company treatment cannot replace recorded Merchant arrangements or recipient rights."
                  : "Choose a month after the recorded company treatment and add its evidence and reason. Company treatment cannot replace recorded recipient rights."}
              </p>
            )}
            <SaveControls
              busy={busy}
              error={error}
              label={initial ? "Save company treatment" : "Continue treatment"}
              cancel={
                locked
                  ? undefined
                  : () => {
                      setOpen(false);
                      setError(null);
                    }
              }
            />
          </FormPanel>
        </form>
      )}
    </div>
  );
}
