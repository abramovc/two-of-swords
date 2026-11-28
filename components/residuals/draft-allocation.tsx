"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { DraftEconomicsView } from "@/modules/residuals/economics-queries";
import type {
  EconomicsMutation,
  AllocationRow,
} from "@/modules/residuals/economics-contracts";
import { effectiveTerm } from "@/modules/residuals/economics-contracts";
import { resolveTerms } from "@/modules/residuals/calculator";
import {
  asPercent,
  formatUsd,
  percentage,
  decimalText,
  fromCents,
  add,
  zero,
  decimal,
} from "@/modules/residuals/decimal";
import {
  calculateDraftAction,
  saveEconomicsAction,
  adjustDraftEarningsAction,
} from "@/modules/residuals/economics-actions";
import {
  EditAllocationDialog,
  TermsConflictPanel,
  type Allocation,
  type AllocationChange,
} from "./allocation-dialog";
import { AdjustmentForm } from "./adjustment-form";
import { Dialog, DialogContent } from "./pinned/dialog";
import { termText } from "./residual-result-evidence";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import {
  primaryButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
/** Controlled integration for the 943 monthly host; no standalone monthly page. */
export function DraftAllocation({
  view,
  mode,
  onModeChange,
  conflictEmbedded = false,
}: {
  view: DraftEconomicsView;
  mode: "allocation" | "adjustment" | "conflict" | null;
  onModeChange: (mode: "allocation" | "adjustment" | "conflict" | null) => void;
  conflictEmbedded?: boolean;
}) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const adjustment = useRef<
    Parameters<typeof adjustDraftEarningsAction>[0] | null
  >(null);
  const pending = useRef<EconomicsMutation | null>(null),
    calculation = useRef<Parameters<typeof calculateDraftAction>[0] | null>(
      null,
    );
  const scopesFor = (inputs = view.inputs) =>
    inputs.scopes.filter(
      (s) =>
        s.merchant_id === view.merchantId &&
        (!s.account_id ||
          inputs.accounts.some(
            (a) => a.id === s.account_id && a.merchant_id === view.merchantId,
          )),
    );
  const scopes = scopesFor();
  const options = view.partners.map((p) => ({ value: p.id, label: p.name }));
  const list = (changes: boolean, inputs = view.inputs): Allocation[] => {
    const grouped = new Map<string, Allocation[]>();
    const applicable = scopesFor(inputs).filter(
      (s) =>
        effectiveTerm(inputs.terms, s.id, inputs.month) ||
        (changes && inputs.changes.some((c) => c.schedule_id === s.id)),
    );
    const currentAccounts = inputs.accounts.filter(
      (a) => a.merchant_id === view.merchantId,
    );
    const selected = applicable.filter(
      (s) =>
        s.account_id ||
        !currentAccounts.length ||
        currentAccounts.some(
          (a) =>
            !applicable.some(
              (override) =>
                override.payee_id === s.payee_id &&
                override.component === s.component &&
                override.account_id === a.id,
            ),
        ),
    );
    for (const s of selected) {
      if (
        !effectiveTerm(inputs.terms, s.id, inputs.month) &&
        !(changes && inputs.changes.some((c) => c.schedule_id === s.id))
      )
        continue;
      const { values: v } = resolveTerms(
        {
          ...inputs,
          changes: changes ? inputs.changes : [],
        },
        s,
      );
      if (v?.mode === "no_residual") continue;
      const tier = inputs.risk.find(
        (r) => r.merchant_id === view.merchantId,
      )?.risk_tier;
      const rate =
        v?.mode === "percent"
          ? v.rate
          : v?.mode === "risk_rates"
            ? tier === "low"
              ? v.low_rate
              : tier === "moderate"
                ? v.moderate_rate
                : tier === "high"
                  ? v.high_rate
                  : null
            : null;
      const row: Allocation = {
        partnerId: s.payee_id,
        rate: rate === null ? "" : asPercent(rate),
        description:
          v?.mode === "source_payout" ? "Source Payouts · this month only" : v?.mode === "fixed"
            ? `${formatUsd(decimalText(fromCents(v.monthly_cents!)))} per month`
            : rate === null
              ? "Not available"
              : undefined,
      };
      grouped.set(s.payee_id, [...(grouped.get(s.payee_id) ?? []), row]);
    }
    return [...grouped].map(([partnerId, rows]) =>
      new Set(rows.map((r) => `${r.rate}:${r.description}`)).size === 1
        ? rows[0]
        : { partnerId, rate: "", description: "Rates vary by account" },
    );
  };
  const changes = view.inputs.changes.filter((c) =>
    scopes.some((s) => s.id === c.schedule_id),
  );
  const existing: AllocationChange | undefined = changes.length
    ? {
        scope: changes.some((c) => c.intent === "recurring")
          ? "recurring"
          : "month",
        allocations: list(true),
        reason: changes[0].reason ?? "",
      }
    : undefined;
  const later = [
    ...new Set(
      view.inputs.terms
        .filter(
          (t) =>
            scopes.some(
              (s) =>
                s.id === t.schedule_id ||
                s.agreement_schedule_id === t.schedule_id,
            ) &&
            t.effective_month > view.month &&
            !t.cancelled,
        )
        .map((t) => t.effective_month),
    ),
  ]
    .sort()
    .map((m) => ({
      effectiveFrom: m.slice(0, 7),
      allocations: list(false, { ...view.inputs, month: m }),
    }));
  async function adjust(
    value: Parameters<typeof AdjustmentForm>[0]["onSave"] extends (
      v: infer V,
    ) => void
      ? V
      : never,
  ) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!calculation.current) {
        adjustment.current ??= {
          ...value,
          requestId: crypto.randomUUID(),
          revisionId: view.revisionId,
          expectedGeneration: view.generation,
          merchantId: view.merchantId,
        };
        const saved = await adjustDraftEarningsAction(adjustment.current);
        if (!saved.ok) {
          setError(saved.error);
          if (saved.error !== "unconfirmed") adjustment.current = null;
          return;
        }
        adjustment.current = null;
        calculation.current = {
          requestId: crypto.randomUUID(),
          preparationRequestId: crypto.randomUUID(),
          revisionId: view.revisionId,
          expectedGeneration: Number(saved.value.generation),
        };
      }
      const result = await calculateDraftAction(calculation.current);
      if (!result.ok) {
        setError(`calculation:${result.error}`);
        if (result.error !== "unconfirmed") {
          calculation.current = null;
          // The adjustment already committed. Leave this form so another Save
          // cannot submit the same delta as a new adjustment.
          onModeChange(null);
          router.refresh();
        }
        return;
      }
      calculation.current = null;
      onModeChange(null);
      router.refresh();
    } catch {
      setError("unconfirmed");
    } finally {
      setBusy(false);
    }
  }

  async function submit(
    change: Omit<AllocationChange, "by" | "at"> | null,
    action: "replace" | "remove" | "current" | "reconfirm" = "replace",
  ) {
    if (busy) return;
    try {
      if (!calculation.current) {
        pending.current ??= {
          operation: "saveDraftAllocation",
          expectedDependencyDigest: view.dependencyDigest,
          requestId: crypto.randomUUID(),
          revisionId: view.revisionId,
          expectedGeneration: view.generation,
          merchantId: view.merchantId,
          intent: change?.scope === "recurring" ? "recurring" : "month_only",
          rows: (action === "replace" ? (change?.allocations ?? []) : []).map(
            (r): AllocationRow => {
              if (r.rate === "" && r.description) {
                const own = scopes.filter((s) => s.payee_id === r.partnerId);
                const ids = new Set(
                  own.flatMap((s) => [
                    s.id,
                    ...(s.agreement_schedule_id
                      ? [s.agreement_schedule_id]
                      : []),
                  ]),
                );
                return {
                  payeeId: r.partnerId,
                  retain: view.inputs.scopes
                    .filter((s) => ids.has(s.id))
                    .map((s) => ({ id: s.id, generation: s.generation })),
                };
              }
              return { payeeId: r.partnerId, rate: percentage(r.rate) };
            },
          ),
          reason: change?.reason || "Explicitly reviewed current terms",
          action: change === null && action === "replace" ? "remove" : action,
        };
      }
    } catch {
      setError("invalid");
      return;
    }
    await reconcileAllocation();
  }

  async function reconcileAllocation() {
    // Recovery may only replay a captured request. In particular, a definite
    // rejection clears pending; checking its outcome must never mean "remove".
    if (busy || (!pending.current && !calculation.current)) return;
    setBusy(true);
    setError(null);
    try {
      if (!calculation.current) {
        if (!pending.current) return;
        const r = await saveEconomicsAction(pending.current);
        if (!r.ok) {
          setError(r.error);
          if (r.error !== "unconfirmed") pending.current = null;
          return;
        }
        pending.current = null;
        calculation.current = {
          requestId: crypto.randomUUID(),
          preparationRequestId: crypto.randomUUID(),
          revisionId: view.revisionId,
          expectedGeneration: Number(r.value.generation),
        };
      }
      const r = await calculateDraftAction(calculation.current);
      if (!r.ok) {
        setError(`calculation:${r.error}`);
        if (r.error !== "unconfirmed") {
          calculation.current = null;
          onModeChange(null);
          router.refresh();
        }
        return;
      }
      calculation.current = null;
      onModeChange(null);
      router.refresh();
    } catch {
      setError("unconfirmed");
    } finally {
      setBusy(false);
    }
  }
  const recipients = view.partners.map((p) => {
    const result = view.preview?.recipients.find((r) => r.payeeId === p.id);
    const lines =
      result?.detail.lines.filter((l) => l.merchantId === view.merchantId) ??
      [];
    const amounts = lines.flatMap((l) =>
      l.amount === null ? [] : [decimal(l.amount)],
    );
    const adjustments =
      result?.detail.adjustments.filter(
        (a) => a.merchant_id === view.merchantId,
      ) ?? [];
    const total = [
      ...amounts,
      ...adjustments.map((a) => fromCents(a.cents)),
    ].reduce(add, zero());
    return {
      id: p.id,
      name: p.name,
      current: amounts.length || adjustments.length ? decimalText(total) : null,
      partial: lines.some((l) => l.amount === null),
    };
  });
  const names = (rows: Allocation[]) =>
    rows.map((r) => ({
      ...r,
      partnerId:
        options.find((o) => o.value === r.partnerId)?.label ?? "Partner",
    }));
  const reviewed = view.reviewedInputs;
  const relevant = [...scopesFor(), ...(reviewed ? scopesFor(reviewed) : [])];
  const scheduleIds = new Set(
    relevant.flatMap((s) => [s.id, s.agreement_schedule_id].filter(Boolean)),
  );
  const scheduleFacts = [
    ...new Set(
      [...(reviewed?.terms ?? []), ...view.inputs.terms]
        .filter((t) => scheduleIds.has(t.schedule_id))
        .map((t) => t.id),
    ),
  ].flatMap((id) => {
    const before = reviewed?.terms.find((t) => t.id === id),
      after = view.inputs.terms.find((t) => t.id === id);
    if (before && after && before.cancelled === after.cancelled) return [];
    const term = after ?? before!;
    const scope = [...view.inputs.scopes, ...(reviewed?.scopes ?? [])].find(
      (s) => s.id === term.schedule_id,
    );
    const name =
      options.find((p) => p.value === scope?.payee_id)?.label ?? "Partner";
    const describe = (t: typeof before) =>
      !t ? "Absent" : `${termText(t)}${t.cancelled ? " (cancelled)" : ""}`;
    return [
      `${name} · ${scope?.merchant_id ? "Merchant terms" : "Inherited agreement"} · ${formatMonth(term.effective_month)}: Reviewed ${describe(before)} → Current ${describe(after)}`,
    ];
  });
  for (const scope of scopes)
    if (reviewed && !reviewed.scopes.some((s) => s.id === scope.id))
      scheduleFacts.push(
        `New entitlement: ${options.find((p) => p.value === scope.payee_id)?.label ?? "Partner"}${scope.account_id ? " · account-specific" : " · all accounts"}.`,
      );
  return (
    <div className="flex flex-col gap-5">
      {mode === "conflict" && view.changed && (
        <>
          <TermsConflictPanel
            embedded={conflictEmbedded}
            d={{
              terms: {},
              conflicts: [
                {
                  merchantId: view.merchantId,
                  merchantName: view.name,
                  reviewed: view.reviewedInputs
                    ? names(list(false, view.reviewedInputs))
                    : null,
                  current: names(list(false)),
                  note: scheduleFacts.join("; ") || undefined,
                  proposed: existing ? names(list(true)) : null,
                },
              ],
            }}
            editable={!busy}
            onUseCurrent={() => void submit(null, "current")}
            onKeep={() => void submit(existing ?? null, "reconfirm")}
            onRevise={() => onModeChange("allocation")}
          />
        </>
      )}
      {error && (
        <div role="alert" className="text-sm text-[#B42318]">
          <p>
            {error.startsWith("calculation:")
              ? "Change saved; calculation has not been confirmed. "
              : ""}
            {error.includes("conflict")
              ? "Inputs changed. Refresh and review updated terms."
              : error.includes("invalid")
                ? "Calculation requires review of the recorded inputs."
                : "Outcome unconfirmed. Check the same request before editing."}
          </p>
          {(pending.current || calculation.current) && (
            <button
              className={primaryButton}
              disabled={busy}
              onClick={() => void reconcileAllocation()}
            >
              Check save and calculation
            </button>
          )}
        </div>
      )}
      <Dialog
        open={mode === "adjustment"}
        onOpenChange={(v) => {
          if (!busy && !adjustment.current && !calculation.current)
            onModeChange(v ? "adjustment" : null);
        }}
      >
        <DialogContent
          showCloseButton={!busy && !adjustment.current && !calculation.current}
        >
          <fieldset
            className="contents"
            disabled={busy || !!adjustment.current || !!calculation.current}
          >
            <AdjustmentForm
              month={view.month}
              recipients={recipients}
              onCancel={() => onModeChange(null)}
              onSave={(v) => void adjust(v)}
            />
          </fieldset>
          {error && (
            <p role="alert" className="px-8 pb-6 text-sm text-[#B42318]">
              {error}
            </p>
          )}
          {error && (adjustment.current || calculation.current) && (
            <button
              className={primaryButton}
              disabled={busy}
              onClick={() =>
                void adjust(
                  adjustment.current ?? { payeeId: "", cents: "", reason: "" },
                )
              }
            >
              Check save and calculation
            </button>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={mode === "allocation"}
        onOpenChange={(v) => {
          if (!busy && !pending.current && !calculation.current)
            onModeChange(v ? "allocation" : null);
        }}
      >
        <DialogContent
          showCloseButton={!busy && !pending.current && !calculation.current}
        >
          <fieldset
            disabled={busy || !!pending.current || !!calculation.current}
            className="contents"
          >
            <EditAllocationDialog
              options={options}
              merchantName={view.name}
              month={view.month.slice(0, 7)}
              info={{ applicable: list(false), later }}
              existing={existing}
              onCancel={() => onModeChange(null)}
              onSave={(c) => void submit(c)}
            />
          </fieldset>
          {error && (
            <div role="alert" className="px-8 pb-6 text-sm text-[#B42318]">
              {error}
              {pending.current || calculation.current ? (
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={busy}
                  onClick={() => void reconcileAllocation()}
                >
                  Check save and calculation
                </button>
              ) : (
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={busy}
                  onClick={() => {
                    setError(null);
                    onModeChange(null);
                    router.refresh();
                  }}
                >
                  Refresh and review
                </button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
