"use client";

import Link from "next/link";
import { CompanyTreatment } from "./company-treatment";
import { useId, useState, useRef, type FormEvent, type ReactNode } from "react";
import { ChevronDown, History, PencilLine, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  asPercent,
  percentage,
  decimal,
  decimalText,
  fromCents,
  roundCents,
  formatUsd,
} from "@/modules/residuals/decimal";
import {
  effectiveTerm,
  emptyTerms,
  type MerchantEconomicsView,
} from "@/modules/residuals/economics-contracts";
import {
  saveEconomicsAction,
  cancelMerchantTermAction,
} from "@/modules/residuals/economics-actions";
import {
  MonthYearPicker,
  SectionHeader,
  eyebrowClass,
  focusRing,
  inputClass,
  labelClass,
  quietButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  DialogButtons,
  Field,
} from "@/components/residuals/pinned/form-fields";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/residuals/pinned/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/residuals/pinned/sheet";
type GroupAccount = {
  id: string;
  provider: string;
  kind: string;
  identifier: string;
  processorMid?: string;
  gatewayAccountId?: string;
  externalReference?: string;
};
const accountTitle = (a: GroupAccount) => `${a.provider} ${a.kind}`;
const partnerHref = (id: string) => `/partners/${id}`;
const formatMonth = (m: string) =>
  new Date(`${m.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const formatShare = (s: string) => `${asPercent(s)}%`;
const formatUsdDecimal = formatUsd;
import { cn } from "@/lib/utils";

type Basis = "agreement" | "merchant";
type TermsKind = "percent" | "fixed";

/** One Partner's applicable terms on this Merchant. Shares are decimal strings (0.5 = 50%). */
type TermRow = {
  id: string;
  partnerId: string;
  basis: Basis;
  kind: TermsKind;
  accounts: { accountId: string; share: string | null }[];
  fixed: string | null;
  effective: string | null;
  source: "preview" | "edited";
  accountId: string | null;
  generation: number;
  termId: string | null;
  reason: string;
  scheduled: boolean;
  rate: string | null;
  noResidual: boolean;
  preserveExceptions?: boolean;
};

type HistoryEntry = {
  id: string;
  partnerId: string;
  summary: string;
  effective: string | null;
  by: string;
  at: string;
};

const COLS = "sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_5rem]";
const PERCENT = /^\d+(\.\d+)?$/;

const monthsFrom = (from: string, count: number) => {
  const [y, m] = from.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(y, m - 1 + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
};

const isScheduled = (t: TermRow) => t.scheduled;

function termsLabel(t: TermRow) {
  if (t.noResidual) return "No downstream residual";
  if (t.kind === "percent" && t.basis === "merchant" && t.accounts.length === 0)
    return t.rate === null
      ? "Not available"
      : `${formatShare(t.rate)} of revenue`;
  if (t.basis === "agreement") return "Partner agreement";
  if (t.kind === "fixed")
    return t.fixed ? `${formatUsdDecimal(t.fixed)} per month` : "Not available";
  const shares = [...new Set(t.accounts.map((a) => a.share))];
  if (shares.length === 1)
    return shares[0] === null
      ? "Not available"
      : `${formatShare(shares[0])} of revenue`;
  return "Rates vary";
}

export function BusinessGroupEconomics({
  data,
}: {
  data: MerchantEconomicsView;
}) {
  const router = useRouter(),
    isAdmin = data.admin,
    partnerId = data.ownPayeeId;
  const [editing, setEditing] = useState<TermRow | "new" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const pending = useRef<Parameters<typeof saveEconomicsAction>[0] | null>(
    null,
  );
  const accounts = data.accounts.map((a) => ({
    ...a,
    ...(a.kind === "processor"
      ? { processorMid: a.identifier }
      : { gatewayAccountId: a.identifier }),
  }));
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const scopeRows: TermRow[] = data.scopes
    .filter((s) => !s.account_id || accounts.some((a) => a.id === s.account_id))
    .flatMap((scope) => {
      const current = effectiveTerm(data.terms, scope.id, data.month);
      const future = data.terms.filter(
        (t) =>
          t.schedule_id === scope.id &&
          t.effective_month > data.month &&
          !t.cancelled &&
          !data.terms.some(
            (n) =>
              n.schedule_id === t.schedule_id &&
              n.effective_month === t.effective_month &&
              n.generation > t.generation,
          ),
      );
      return [current, ...future]
        .filter((t) => t !== null)
        .map((t) => ({
          id: `${scope.id}:${t!.id}`,
          partnerId: scope.payee_id,
          basis:
            t!.mode === "follow"
              ? ("agreement" as const)
              : ("merchant" as const),
          kind: t!.mode === "fixed" ? ("fixed" as const) : ("percent" as const),
          accounts: (scope.account_id
            ? accounts.filter((a) => a.id === scope.account_id)
            : accounts.filter(
                (a) =>
                  t!.effective_month <= data.month ||
                  !data.scopes.some(
                    (s) =>
                      s.payee_id === scope.payee_id &&
                      s.account_id === a.id &&
                      effectiveTerm(data.terms, s.id, t!.effective_month),
                  ),
              )
          ).map((a) => ({
            accountId: a.id,
            share: t!.mode === "percent" ? t!.rate : null,
          })),
          fixed:
            t!.monthly_cents === null
              ? null
              : decimalText(fromCents(t!.monthly_cents)),
          effective: t!.effective_month.slice(0, 7),
          source: "edited" as const,
          accountId: scope.account_id,
          generation: scope.generation,
          termId: t!.id,
          reason: "",
          scheduled: t!.effective_month > data.month,
          rate: t!.rate,
          noResidual: t!.mode === "no_residual",
        }));
    });
  // The pinned view groups current account rates under one Partner, with its
  // Rates vary disclosure. Schedule identities remain separate for targeted edits.
  const rows: TermRow[] = [];
  for (const payee of [...new Set(scopeRows.map((r) => r.partnerId))]) {
    const all = scopeRows.filter((r) => r.partnerId === payee),
      current = all.filter((r) => !r.scheduled);
    const currentFixed = current.filter(
      (r) =>
        r.kind === "fixed" &&
        (r.accountId !== null ||
          !accounts.length ||
          accounts.some((a) => !current.some((s) => s.accountId === a.id))),
    );
    const currentFixedValues = new Set(currentFixed.map((r) => r.fixed));
    if (currentFixed.length)
      rows.push({
        ...currentFixed[0],
        accountId: null,
        accounts: accounts.map((a) => ({ accountId: a.id, share: null })),
        fixed: currentFixedValues.size === 1 ? currentFixed[0].fixed : null,
      });
    const percentageRows = current.filter((r) => r.kind !== "fixed");
    if (percentageRows.length) {
      const base =
        percentageRows.find((r) => r.accountId === null) ?? percentageRows[0];
      const chosen = accounts.flatMap((a) => {
        const row =
          percentageRows.find((r) => r.accountId === a.id) ??
          percentageRows.find((r) => r.accountId === null);
        if (!row) return [];
        let share = row.noResidual ? "0" : row.rate;
        if (row.basis === "agreement") {
          const schedule = data.scopes.find(
            (s) => s.id === row.id.split(":")[0],
          );
          const agreement = schedule?.agreement_schedule_id
            ? effectiveTerm(
                data.terms,
                schedule.agreement_schedule_id,
                data.month,
              )
            : null;
          share =
            agreement?.mode === "percent"
              ? agreement.rate
              : agreement?.mode === "risk_rates"
                ? data.risk?.risk_tier === "low"
                  ? agreement.low_rate
                  : data.risk?.risk_tier === "moderate"
                    ? agreement.moderate_rate
                    : data.risk?.risk_tier === "high"
                      ? agreement.high_rate
                      : null
                : null;
        }
        return [{ accountId: a.id, share }];
      });
      rows.push({
        ...base,
        accounts: chosen,
        basis: percentageRows.every((r) => r.basis === "agreement")
          ? "agreement"
          : "merchant",
        accountId: percentageRows.length === 1 ? base.accountId : null,
        noResidual: percentageRows.every((r) => r.noResidual),
        rate:
          new Set(chosen.map((a) => a.share)).size === 1
            ? (chosen[0]?.share ?? base.rate)
            : null,
      });
    }
    rows.push(
      ...all
        .filter((r) => r.scheduled)
        .sort((a, b) => a.effective!.localeCompare(b.effective!)),
    );
  }
  const visible = rows;
  const available = data.partners.filter(
    (p) => !rows.some((r) => r.partnerId === p.id),
  );
  const names = new Map(data.partners.map((p) => [p.id, p.name]));
  const nameOf = (id: string) => names.get(id) ?? "Partner";
  const termLabel = (t: MerchantEconomicsView["terms"][number]) =>
    t.mode === "follow"
      ? "Partner agreement"
      : t.mode === "fixed"
        ? `$${decimalText(fromCents(t.monthly_cents!))} per month`
        : t.mode === "percent"
          ? `${formatShare(t.rate!)} of revenue`
          : t.mode === "no_residual"
            ? "No downstream residual"
            : "Risk rates";
  const history: HistoryEntry[] = data.terms
    .filter((t) => data.scopes.some((s) => s.id === t.schedule_id))
    .sort(
      (a, b) =>
        (b.created_at ?? "").localeCompare(a.created_at ?? "") ||
        b.generation - a.generation,
    )
    .flatMap((t) => {
      const previous = data.terms.find(
        (p) => p.id === t.replaces_term_version_id,
      );
      const entry = {
        id: t.id,
        partnerId: data.scopes.find((s) => s.id === t.schedule_id)!.payee_id,
        summary: `${previous ? `${termLabel(previous)} → ` : "Added · "}${termLabel(t)} · ${t.reason}`,
        effective: t.effective_month.slice(0, 7),
        by: t.actor,
        at: t.created_at
          ? new Date(t.created_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : `Version ${t.generation}`,
      };
      return t.cancellation
        ? [
            {
              ...entry,
              id: `cancel-${t.id}`,
              summary: `Cancelled scheduled change · ${t.cancellation.reason}`,
              by: t.cancellation.actor,
              at: new Date(t.cancellation.at).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
            },
            entry,
          ]
        : [entry];
    });
  const view = {
    accounts,
    partnerOptions: data.partners,
    partners: Object.fromEntries(data.partners.map((p) => [p.id, p])),
    economics: data.recorded,
  };
  const save = async (next: TermRow) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    if (pending.current) {
      try {
        const result = await saveEconomicsAction(pending.current);
        if (result.ok) {
          pending.current = null;
          setEditing(null);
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
      return;
    }
    const scope = data.scopes.find(
      (s) =>
        s.payee_id === next.partnerId &&
        s.account_id === (next.kind === "fixed" ? null : next.accountId),
    );
    const boundary = data.terms
      .filter(
        (t) =>
          t.schedule_id === scope?.id &&
          t.effective_month === `${next.effective}-01`,
      )
      .sort((a, b) => b.generation - a.generation)[0];
    pending.current ??= {
      operation: "saveMerchantTerms",
      requestId: crypto.randomUUID(),
      merchantId: data.merchantId,
      accountId: next.kind === "fixed" ? null : next.accountId,
      payeeId: next.partnerId,
      expectedGeneration: scope?.generation ?? 0,
      allAccounts:
        (next.kind === "fixed" || next.accountId === null) &&
        !next.preserveExceptions
          ? {
              ids: data.accounts.map((a) => a.id),
              scopes: data.scopes
                .filter(
                  (s) =>
                    s.payee_id === next.partnerId &&
                    s.account_id &&
                    data.accounts.some((a) => a.id === s.account_id),
                )
                .map((s) => ({
                  id: s.id,
                  generation: s.generation,
                  predecessor:
                    data.terms
                      .filter(
                        (t) =>
                          t.schedule_id === s.id &&
                          t.effective_month === `${next.effective}-01`,
                      )
                      .sort((a, b) => b.generation - a.generation)[0]?.id ??
                    null,
                })),
            }
          : undefined,
      effectiveMonth: `${next.effective}-01`,
      replacesTermVersionId: boundary?.id ?? null,
      reason: next.reason,
      terms:
        next.basis === "agreement"
          ? emptyTerms("follow")
          : next.kind === "fixed"
            ? {
                ...emptyTerms("no_residual"),
                mode: "fixed",
                basis: "business_month",
                monthly_cents: roundCents(decimal(next.fixed!)),
              }
            : {
                ...emptyTerms("no_residual"),
                mode: "percent",
                basis: "payline_top_line",
                rate: next.rate,
              },
    };
    if (
      (!scope || data.initializableScopeIds?.includes(scope.id)) &&
      next.kind !== "fixed" &&
      (next.accountId !== null || next.preserveExceptions)
    ) {
      pending.current = {
        operation: "initializeMerchantTerms",
        requestId: pending.current.requestId,
        merchantId: data.merchantId,
        accountId: next.accountId,
        payeeId: next.partnerId,
        expectedGeneration: 0,
        entries: [
          {
            effectiveMonth: `${next.effective}-01`,
            terms: pending.current.terms,
          },
        ],
        reason: next.reason,
      };
    }
    try {
      const result = await saveEconomicsAction(pending.current);
      if (result.ok) {
        pending.current = null;
        setEditing(null);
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
  };

  return (
    <section
      aria-labelledby="merchant-economics"
      className="flex flex-col gap-5"
    >
      <SectionHeader
        id="merchant-economics"
        title="Economics"
        description="Changes apply from their effective month. Recorded months stay as they are."
        action={
          isAdmin && available.length > 0 ? (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setEditing("new")}
            >
              <Plus className="size-4" strokeWidth={1.75} aria-hidden />
              Add Partner
            </button>
          ) : undefined
        }
      />

      {visible.length === 0 ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          No terms for you on this merchant.
        </p>
      ) : (
        <div className="flex flex-col border-y border-[#C9D1DB]">
          <div
            aria-hidden
            className={cn(
              "hidden items-center gap-4 border-b border-[#E3E8EE] px-3 py-2.5 sm:grid",
              COLS,
            )}
          >
            <span className={eyebrowClass}>Partner</span>
            <span className={eyebrowClass}>Applies to</span>
            <span className={eyebrowClass}>Terms</span>
            <span className={cn(eyebrowClass, "text-right")}>
              {isAdmin ? "Edit" : ""}
            </span>
          </div>
          <ul className="flex flex-col divide-y divide-[#EEF2F6]">
            {visible.map((t) => (
              <TermsRow
                key={t.id}
                t={t}
                name={isAdmin ? nameOf(t.partnerId) : "You"}
                accountsById={accountsById}
                totalAccounts={view.accounts.length}
                onEdit={isAdmin ? () => setEditing(t) : undefined}
                cancellation={
                  isAdmin && t.scheduled ? (
                    <CancelScheduled row={t} data={data} />
                  ) : undefined
                }
              />
            ))}
          </ul>
        </div>
      )}

      {isAdmin && <CompanyTreatment data={data} />}

      <button
        type="button"
        onClick={() => setHistoryOpen(true)}
        className={cn(
          quietButton,
          "h-8 gap-1.5 self-start px-2 text-[13px] text-[#3A4655] hover:text-[#0F766E]",
        )}
      >
        <History className="size-4" strokeWidth={1.75} aria-hidden />
        View history
      </button>

      <Dialog
        open={!!editing}
        onOpenChange={(o) =>
          !o && !busy && !pending.current && setEditing(null)
        }
      >
        <DialogContent showCloseButton={!busy && !pending.current}>
          {editing && (
            <TermsForm
              busy={busy}
              saveError={error}
              initial={editing === "new" ? null : editing}
              partnerName={editing === "new" ? null : nameOf(editing.partnerId)}
              partnerChoices={available}
              accounts={view.accounts}
              data={data}
              months={monthsFrom(data.month.slice(0, 7), 12)}
              onCancel={() => {
                if (!busy && !pending.current) {
                  setEditing(null);
                  setError(null);
                }
              }}
              onSave={(next) => void save(next)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent className="w-full gap-0 overflow-y-auto bg-white sm:max-w-[520px]">
          <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
            <SheetTitle className="text-[17px] font-medium text-[#172033]">
              Terms history
            </SheetTitle>
            <SheetDescription className="text-[13px] text-[#66727F]">
              Term changes and the rates recorded in past months.
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-7 px-5 py-5">
            <section className="flex flex-col gap-2">
              <h3 className={eyebrowClass}>Edits</h3>
              {history.filter((h) => isAdmin || h.partnerId === partnerId)
                .length === 0 ? (
                <p className="text-[13px] text-[#66727F]">No edits yet.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
                  {history
                    .filter((h) => isAdmin || h.partnerId === partnerId)
                    .map((h) => (
                      <li
                        key={h.id}
                        className="flex flex-col gap-0.5 py-2.5 text-[13px]"
                      >
                        <span className="text-[#172033]">
                          {isAdmin ? nameOf(h.partnerId) : "You"}: {h.summary}
                        </span>
                        <span className="text-[#66727F]">
                          {h.effective
                            ? `From ${formatMonth(h.effective)}`
                            : "Immediately"}{" "}
                          · {h.by} · {h.at}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </section>
            <section className="flex flex-col gap-2">
              <h3 className={eyebrowClass}>Recorded in past months</h3>
              <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
                {[...view.economics]
                  .filter((e) => isAdmin || e.partnerId === partnerId)
                  .sort((a, b) => b.month.localeCompare(a.month))
                  .map((e) => (
                    <li
                      key={e.id}
                      className="flex flex-col gap-1 py-2.5 text-[13px]"
                    >
                      <span className="text-[#172033]">
                        {formatMonth(e.month)} ·{" "}
                        {isAdmin ? nameOf(e.partnerId) : "You"}
                        <span className="text-[#66727F]">
                          {" "}
                          · {e.kind === "primary" ? "Primary" : "Additional"}
                        </span>
                      </span>
                      {e.terms.length === 0 ? (
                        <span className="text-[#66727F]">
                          Reported only · no recorded rate
                        </span>
                      ) : (
                        <ul className="flex flex-col gap-0.5">
                          {e.terms.map((t) => (
                            <li
                              key={t.lookupId}
                              className="flex justify-between gap-4 text-[12px] text-[#66727F]"
                            >
                              <span className="min-w-0 whitespace-pre-wrap break-all font-mono">
                                {t.lookupId}
                              </span>
                              <span className="shrink-0 tabular-nums text-[#172033]">
                                {t.share === null
                                  ? "Not available"
                                  : formatShare(t.share)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
              </ul>
            </section>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

function TermsRow({
  t,
  name,
  accountsById,
  totalAccounts,
  onEdit,
  cancellation,
}: {
  t: TermRow;
  name: string;
  accountsById: Map<string, GroupAccount>;
  totalAccounts: number;
  onEdit?: () => void;
  cancellation?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const label = termsLabel(t);
  const varies = label === "Rates vary";
  const single =
    t.accounts.length === 1
      ? accountsById.get(t.accounts[0].accountId)
      : undefined;
  const appliesTo =
    t.kind === "fixed"
      ? `Business · once per month${t.scheduled ? (t.accountId ? ` · ${accountTitle(accountsById.get(t.accountId)!)}` : " · Default") : ""}`
      : single && totalAccounts > 1
        ? accountTitle(single)
        : t.accounts.length === totalAccounts
          ? `All accounts (${t.accounts.length})`
          : `${t.accounts.length} accounts`;
  const scheduled = isScheduled(t);
  const basisLabel =
    t.basis === "agreement" ? "Follows Partner agreement" : "Merchant-specific";
  const timing = scheduled
    ? `From ${formatMonth(t.effective!)}`
    : t.effective
      ? `Current · since ${formatMonth(t.effective)}`
      : "Current";

  return (
    <li>
      <div
        className={cn(
          "grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1.5 px-3 py-3",
          COLS,
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            {name === "You" ? (
              <span className="text-[15px] font-medium text-[#172033]">
                You
              </span>
            ) : (
              <Link
                href={partnerHref(t.partnerId)}
                className={cn(
                  "rounded-sm text-[15px] font-medium text-[#0F766E] hover:underline",
                  focusRing,
                )}
              >
                {name}
              </Link>
            )}
            {scheduled && (
              <span className="rounded-full border border-[#0F766E]/40 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[#0F766E]">
                Scheduled
              </span>
            )}
          </span>
          <span className="text-[12px] text-[#66727F]">
            {basisLabel} · {timing}
          </span>
        </span>
        <span className="order-3 col-span-2 text-[14px] text-[#172033] sm:order-none sm:col-span-1">
          <span className="sr-only">Applies to </span>
          {appliesTo}
        </span>
        <span className="order-4 col-span-2 text-[14px] text-[#172033] sm:order-none sm:col-span-1">
          <span className="sr-only">Terms </span>
          {varies ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((o) => !o)}
              className={cn(
                "inline-flex items-center gap-1 rounded-sm text-[#0F766E] hover:underline",
                focusRing,
              )}
            >
              Rates vary
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  open && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>
          ) : (
            label
          )}
        </span>
        <span className="flex justify-end">
          {cancellation}
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit terms for ${name}`}
              className={cn(
                quietButton,
                "h-8 gap-1.5 px-2 text-[13px] text-[#3A4655] hover:text-[#0F766E]",
              )}
            >
              <PencilLine className="size-4" strokeWidth={1.75} aria-hidden />
              <span className="sm:sr-only">Edit</span>
            </button>
          )}
        </span>
      </div>
      {varies && open && (
        <ul
          id={panelId}
          className="flex flex-col divide-y divide-[#EEF2F6] px-3 pb-3 sm:ml-[calc((100%-5rem)*0.38)]"
        >
          {t.accounts.map((a) => {
            const acct = accountsById.get(a.accountId);
            const id =
              acct?.processorMid ??
              acct?.gatewayAccountId ??
              acct?.externalReference;
            return (
              <li
                key={a.accountId}
                className="flex items-baseline justify-between gap-4 py-2 text-[13px]"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-[#172033]">
                    {acct ? accountTitle(acct) : "Account"}
                  </span>
                  {id && (
                    <span className="whitespace-pre-wrap break-all font-mono text-[12px] text-[#66727F]">
                      {id}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-[#172033]">
                  {a.share === null ? "Not available" : formatShare(a.share)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

function TermsForm({
  busy,
  saveError,
  initial,
  partnerName,
  partnerChoices,
  accounts,
  data,
  months,
  onCancel,
  onSave,
}: {
  busy: boolean;
  saveError: string | null;
  initial: TermRow | null;
  partnerName: string | null;
  partnerChoices: { id: string; name: string }[];
  accounts: GroupAccount[];
  data: MerchantEconomicsView;
  months: string[];
  onCancel: () => void;
  onSave: (t: TermRow) => void;
}) {
  const formId = useId();
  const singleShare =
    initial?.rate ??
    (initial && new Set(initial.accounts.map((a) => a.share)).size === 1
      ? initial.accounts[0]?.share
      : null);
  const [partner, setPartner] = useState(
    initial?.partnerId ?? partnerChoices[0]?.id ?? "",
  );
  const [scope, setScope] = useState<string>(initial?.accountId ?? "default");
  const [basis, setBasis] = useState<Basis>(initial?.basis ?? "merchant");
  const [kind, setKind] = useState<TermsKind>(initial?.kind ?? "percent");
  const [value, setValue] = useState(
    initial?.kind === "fixed"
      ? (initial.fixed ?? "")
      : singleShare
        ? asPercent(singleShare)
        : "",
  );
  const [effective, setEffective] = useState(
    initial?.effective && months.includes(initial.effective)
      ? initial.effective
      : months[0],
  );
  const [error, setError] = useState<string>();
  const [reason, setReason] = useState("");

  const selectedScope = data.scopes.find(
    (s) =>
      s.payee_id === partner &&
      s.account_id === (scope === "all" || scope === "default" ? null : scope),
  );
  const initialSetup =
    (!selectedScope ||
      data.initializableScopeIds?.includes(selectedScope.id)) &&
    kind !== "fixed" &&
    scope !== "all";
  const scopedShare = (accountId: string) =>
    initial?.accounts.find((a) => a.accountId === accountId)?.share ?? null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saveError === "unconfirmed") {
      onSave(initial!);
      return;
    }
    if (!reason.trim()) {
      setError("Add a reason for the history.");
      return;
    }
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(effective) ||
      (!initialSetup && effective < months[0])
    ) {
      setError("Existing terms can change from the current month onward.");
      return;
    }
    const raw = value.trim().replace(/^\$/, "").replace(/[,%]/g, "");
    if (basis === "merchant") {
      if (
        kind === "percent"
          ? !PERCENT.test(raw) || Number(raw) > 100
          : !/^-?\d+(\.\d+)?$/.test(raw)
      ) {
        setError(
          kind === "percent"
            ? "Enter a percentage from 0 to 100."
            : "Enter an amount, e.g. 250.",
        );
        return;
      }
    }
    const share =
      basis === "merchant" && kind === "percent" ? percentage(raw) : null;
    const base = initial?.accounts.length
      ? initial.accounts
      : accounts.map((a) => ({ accountId: a.id, share: null }));
    if (
      basis === "merchant" &&
      kind === "fixed" &&
      !/^-?\d+(\.\d{1,2})?$/.test(raw)
    ) {
      setError("Enter an amount in cents.");
      return;
    }
    onSave({
      id: initial?.id ?? `${partner}-${Date.now()}`,
      partnerId: partner,
      basis,
      kind: basis === "agreement" ? "percent" : kind,
      accounts: (scope === "all" || scope === "default"
        ? base
        : base.filter((a) => a.accountId === scope)
      ).map((a) => ({ ...a, share })),
      fixed: basis === "merchant" && kind === "fixed" ? raw : null,
      effective,
      source: "edited",
      accountId: scope === "all" || scope === "default" ? null : scope,
      preserveExceptions: scope === "default",
      generation: initial?.generation ?? 0,
      termId: initial?.termId ?? null,
      reason,
      scheduled: effective > months[0],
      rate: share,
      noResidual: false,
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={busy || saveError === "unconfirmed"}
        className="contents"
      >
        <DialogHeader>
          <DialogTitle>
            {initial
              ? `${isScheduled(initial) ? "Edit scheduled terms" : "Edit terms"} · ${partnerName}`
              : "Add Partner"}
          </DialogTitle>
          <DialogDescription>
            Applies from the selected month. Earlier monthly results stay as
            recorded.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-5">
          {!initial && (
            <Field id={`${formId}-partner`} label="Partner">
              <AppSelect
                id={`${formId}-partner`}
                value={partner}
                onValueChange={setPartner}
                options={partnerChoices.map((p) => ({
                  value: p.id,
                  label: p.name,
                }))}
                className={inputClass}
              />
            </Field>
          )}
          <Field id={`${formId}-scope`} label="Account scope">
            <AppSelect
              id={`${formId}-scope`}
              value={scope}
              onValueChange={(next) => {
                setScope(next);
                const s =
                  next === "all" || next === "default"
                    ? singleShare
                    : scopedShare(next);
                if (kind === "percent" && s) setValue(asPercent(s));
              }}
              disabled={basis === "merchant" && kind === "fixed"}
              className={inputClass}
              options={[
                {
                  value: "default",
                  label: "Merchant default · keep account exceptions",
                },
                { value: "all", label: `All accounts (${accounts.length})` },
                ...accounts.map((a) => ({
                  value: a.id,
                  label: `${accountTitle(a)}${a.processorMid || a.gatewayAccountId ? ` · ${a.processorMid ?? a.gatewayAccountId}` : ""}`,
                })),
              ]}
            />
          </Field>
          {scope === "default" && (
            <p className="text-[12px] leading-relaxed text-[#66727F]">
              Applies to processor and gateway accounts without their own terms
              for this Partner. Account exceptions and other recipients stay
              unchanged.
            </p>
          )}
          <Choice
            legend="Basis"
            name={`${formId}-basis`}
            value={basis}
            onChange={(v) => setBasis(v as Basis)}
            options={[
              { value: "agreement", label: "Follow Partner agreement" },
              { value: "merchant", label: "Merchant-specific terms" },
            ]}
          />
          {basis === "merchant" && (
            <>
              <Choice
                legend="Terms"
                name={`${formId}-kind`}
                value={kind}
                onChange={(v) => {
                  setKind(v as TermsKind);
                  setValue("");
                  setError(undefined);
                }}
                options={[
                  { value: "percent", label: "Percentage" },
                  { value: "fixed", label: "Fixed monthly amount" },
                ]}
              />
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${formId}-value`} className={labelClass}>
                  {kind === "percent"
                    ? "Percentage of revenue"
                    : "Amount per month"}
                </label>
                <div className="relative">
                  {kind === "fixed" && (
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-[#66727F]">
                      $
                    </span>
                  )}
                  <input
                    id={`${formId}-value`}
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => {
                      setValue(e.target.value);
                      setError(undefined);
                    }}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${formId}-value-err` : undefined}
                    className={cn(
                      inputClass,
                      "tabular-nums",
                      kind === "fixed" ? "pl-7" : "pr-8",
                    )}
                  />
                  {kind === "percent" && (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[14px] text-[#66727F]">
                      %
                    </span>
                  )}
                </div>
                {error && (
                  <p
                    id={`${formId}-value-err`}
                    className="text-[12px] leading-relaxed text-[#B42318]"
                  >
                    {error}
                  </p>
                )}
              </div>
            </>
          )}
          {initialSetup ? (
            <MonthYearPicker
              id={`${formId}-effective`}
              currentMonth={data.month}
              value={effective}
              onChange={setEffective}
            />
          ) : (
            <Field id={`${formId}-effective`} label="Effective month">
              <AppSelect
                id={`${formId}-effective`}
                value={effective}
                onValueChange={setEffective}
                options={months.map((m) => ({
                  value: m,
                  label: formatMonth(m),
                }))}
                className={inputClass}
              />
            </Field>
          )}
          {error && basis === "agreement" && (
            <p role="alert" className="text-[12px] text-[#B42318]">
              {error}
            </p>
          )}
          <Field id={`${formId}-reason`} label="Reason">
            <input
              id={`${formId}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={inputClass}
            />
          </Field>
          {saveError && (
            <p role="alert" className="text-sm text-[#B42318]">
              {saveError === "conflict"
                ? "Terms changed. Reload and review before saving."
                : saveError === "unconfirmed"
                  ? "Save outcome unconfirmed. Check the same request before editing."
                  : "Could not save terms."}
            </p>
          )}
        </DialogBody>
      </fieldset>
      <DialogButtons
        submitLabel={
          busy ? "Saving…" : saveError === "unconfirmed" ? "Check save" : "Save"
        }
        onCancel={onCancel}
      />
    </form>
  );
}

function Choice({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={cn(labelClass, "mb-1.5")}>{legend}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((o) => {
          const checked = value === o.value;
          return (
            <label
              key={o.value}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center rounded-[8px] border px-4 py-2.5 text-center text-[14px] font-medium transition-colors",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0F766E]",
                checked
                  ? "border-[#0F766E] bg-[#0F766E]/[0.06] text-[#0F766E]"
                  : "border-[#E3E8EE] bg-white text-[#172033] hover:border-[#0F766E]/40 hover:text-[#0F766E]",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function CancelScheduled({
  row,
  data,
}: {
  row: TermRow;
  data: MerchantEconomicsView;
}) {
  const router = useRouter(),
    [open, setOpen] = useState(false),
    [reason, setReason] = useState(""),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    request = useRef<Parameters<typeof cancelMerchantTermAction>[0] | null>(
      null,
    );
  return (
    <>
      <button
        type="button"
        aria-label={`Cancel scheduled change for ${data.partners.find((p) => p.id === row.partnerId)?.name} from ${formatMonth(row.effective!)}`}
        title="Cancel scheduled change"
        onClick={() => setOpen(true)}
        className={cn(
          quietButton,
          "size-8 p-0 text-[#66727F] hover:text-[#B42318]",
        )}
      >
        <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy && !request.current) setOpen(v);
        }}
      >
        <DialogContent showCloseButton={!busy && !request.current}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              request.current ??= {
                requestId: crypto.randomUUID(),
                merchantId: data.merchantId,
                scheduleId: row.id.split(":")[0],
                termVersionId: row.termId!,
                expectedGeneration: row.generation,
                reason,
              };
              try {
                const r = await cancelMerchantTermAction(request.current);
                if (r.ok) {
                  request.current = null;
                  setOpen(false);
                  router.refresh();
                } else {
                  setError(r.error);
                  if (r.error !== "unconfirmed") request.current = null;
                }
              } catch {
                setError("unconfirmed");
              } finally {
                setBusy(false);
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Cancel scheduled change</DialogTitle>
              <DialogDescription>
                History and unrelated scheduled terms stay unchanged.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Field id="cancel-reason" label="Reason">
                <input
                  id="cancel-reason"
                  required
                  className={inputClass}
                  disabled={busy || !!request.current}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              {error && <p role="alert">{error}</p>}
            </DialogBody>
            <DialogButtons
              onCancel={() => {
                if (!busy && !request.current) setOpen(false);
              }}
              submitLabel={
                error === "unconfirmed"
                  ? "Check cancellation"
                  : "Cancel scheduled change"
              }
            />
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
