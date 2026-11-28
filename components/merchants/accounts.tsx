"use client";

import { useEffect, useRef, useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy, Pencil, Plus } from "lucide-react";
import { SectionRow } from "@/components/workspace/record-presentation";
import { MerchantMidControl } from "./operational-controls";
import { saveMerchantAccountAction } from "@/modules/merchants/account-actions";
import {
  accountSummary,
  type AccountMutation,
  type AccountView,
  type MerchantAccountsView,
} from "@/modules/merchants/accounts";
import type { MerchantOperations } from "@/modules/merchants/operations";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogBody,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogSegmented,
  DialogTitle,
  dialogInputClass,
  dialogLabelClass,
  dialogPrimaryClass,
} from "@/components/residuals/pinned/dialog";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./pinned-dropdown";

const focus =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const action = cn(
  "inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#F5FAF9] disabled:opacity-50",
  focus,
);
const inputClass = dialogInputClass;
const kindLabel = {
  processor: "Processor MID",
  gateway: "Gateway ID",
} as const;
type Edit = { kind: "create" } | { kind: "correct"; account: AccountView };
export function AccountIdentifiers({ account }: { account: AccountView }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-[#66727F]">
      <span>
        {account.kind === "processor" ? "MID" : "Gateway ID"}{" "}
        <span className="whitespace-pre-wrap break-all font-mono text-[#3A4655]">
          {account.identifier}
        </span>
      </span>
      <span>
        Namespace{" "}
        <span className="whitespace-pre-wrap break-all font-mono text-[#3A4655]">
          {account.namespace}
        </span>
      </span>
    </span>
  );
}

/** Reusable owned link/create interaction; intake orchestration supplies its target
 * and completion callback later. This component creates no draft or terms. */
export function MerchantAccountEditor({
  mode,
  merchantId,
  view,
  onClose,
  onSaved,
  allowMinimal = false,
}: {
  mode: Edit;
  merchantId: string;
  view: MerchantAccountsView;
  onClose: () => void;
  onSaved?: (merchantId: string) => void;
  allowMinimal?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const opener = useRef<HTMLElement | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const close = onClose;
  const account = "account" in mode ? mode.account : null;
  const [target, setTarget] = useState(merchantId);
  const [kind, setKind] = useState<"processor" | "gateway">(
    account?.kind ?? "processor",
  );
  const [minimal, setMinimal] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(form.current?.checkValidity() ?? false);
  }, [minimal]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<AccountMutation | null>(null);
  const [matches, setMatches] = useState<
    { merchantId: string; accountId: string }[]
  >([]);
  const title = mode.kind === "create" ? "Add account" : `Edit ${kindLabel[mode.account.kind]}`;
  async function save(value: AccountMutation) {
    setPending(true);
    setError("");
    setMatches([]);
    try {
      const result = await saveMerchantAccountAction(value);
      if (result.ok) {
        router.refresh();
        onSaved?.(String(result.value.merchantId ?? target));
        close();
      } else {
        if ("matches" in result) setMatches(result.matches);
        setError(
          result.error === "unconfirmed"
            ? "Save is unconfirmed. Check or retry this same request before making another change."
            : result.error === "conflict"
              ? "This record changed or the exact account identity already exists. Close and reopen to review the current record; no automatic merge was made."
              : result.error === "denied"
                ? "You no longer have permission for this record."
                : "Check the supplied facts. A profile risk tier cannot be overridden here.",
        );
        if (result.error !== "unconfirmed") setRequest(null);
        router.refresh();
      }
    } catch {
      setError(
        "Save is unconfirmed. Check or retry this same request before making another change.",
      );
    } finally {
      setPending(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request) {
      void save(request);
      return;
    }
    const data = new FormData(event.currentTarget);
    const get = (key: string) => String(data.get(key) ?? "");
    const common = { requestId: crypto.randomUUID(), reason: get("reason") };
    const evidence = { source: get("evidence") };
    let next: AccountMutation;
    if (mode.kind === "create") {
      const choice = view.choices.find((c) => c.id === target);
      if (!minimal && !choice) {
        setError("Choose a Merchant.");
        return;
      }
      next = {
        ...common,
        operation: "createMerchantAccount",
        merchant: minimal
          ? {
              displayName: get("name"),
              tier: (get("tier") || null) as "low" | "moderate" | "high" | null,
            }
          : { id: target, expectedRevision: choice!.revision },
        provider: get("provider"),
        kind: get("kind") as "processor" | "gateway",
        namespace: get("namespace"),
        identifier: get("identifier"),
        evidence,
      };
    } else {
      const choice = view.choices.find((c) => c.id === target);
      if (!choice) {
        setError("Choose a Merchant.");
        return;
      }
      next = {
        ...common,
        operation: "correctAccount",
        accountId: mode.account.id,
        expectedVersion: mode.account.version,
        merchantId: target,
        productId: choice.productId,
        provider: get("provider"),
        kind: get("kind") as "processor" | "gateway",
        namespace: get("namespace"),
        identifier: get("identifier"),
        evidence,
      };
    }
    setRequest(next);
    void save(next);
  }
  const field = (name: string, label: string, value = "", required = true) => (
    <label
      className={cn("flex min-w-0 flex-col gap-1.5", dialogLabelClass)}
      htmlFor={`${id}-${name}`}
    >
      {label}
      <input
        id={`${id}-${name}`}
        name={name}
        defaultValue={value}
        required={required}
        maxLength={name === "reason" || name === "evidence" ? 2000 : 500}
        autoComplete="off"
        className={cn(
          inputClass,
          (name === "identifier" || name === "namespace") &&
            "font-mono tracking-[0.04em]",
        )}
      />
    </label>
  );
  const risk = (
    <label
      className={cn("flex min-w-0 flex-col gap-1.5", dialogLabelClass)}
      htmlFor={`${id}-tier`}
    >
      Risk tier
      <select
        id={`${id}-tier`}
        name="tier"
        defaultValue=""
        className={inputClass}
      >
        <option value="">Not set</option>
        <option value="low">Low</option>
        <option value="moderate">Moderate</option>
        <option value="high">High</option>
      </select>
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending && !request) close();
      }}
    >
      <DialogContent
        size="form"
        showCloseButton={!pending && !request}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement;
        }}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          if (pending || request) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
      >
        <form
          ref={form}
          onSubmit={submit}
          onChange={(event) => setReady(event.currentTarget.checkValidity())}
          className="flex flex-col"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {mode.kind === "correct"
                ? `Correct an evidenced mistake on ${view.choices.find((choice) => choice.id === target)?.name ?? "this Merchant"} moving forward. If this is a new account, add it instead; historical terms and approved reports stay with their recorded Merchant.`
                : `Link another processor MID or gateway ID to ${minimal ? "the new Merchant" : (view.choices.find((choice) => choice.id === target)?.name ?? "this Merchant")}. Record the exact identity and evidence; existing matches require review.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <fieldset
              disabled={pending || !!request}
              className="flex min-w-0 flex-col gap-5 disabled:opacity-70"
            >
              {(mode.kind === "create" || mode.kind === "correct") && (
                <>
                  {mode.kind === "create" && allowMinimal && (
                    <fieldset className="flex gap-4 text-[14px]">
                      <legend className="mb-2 text-[13px] text-[#66727F]">
                        Merchant
                      </legend>
                      <label>
                        <input
                          type="radio"
                          checked={!minimal}
                          onChange={() => setMinimal(false)}
                        />{" "}
                        Existing Merchant
                      </label>
                      <label>
                        <input
                          type="radio"
                          checked={minimal}
                          onChange={() => setMinimal(true)}
                        />{" "}
                        Create a minimal Merchant
                      </label>
                    </fieldset>
                  )}
                  {minimal ? (
                    <>
                      {field("name", "Business display name")}
                      {risk}
                      <p className="text-[12px] text-[#66727F]">
                        Only supplied facts and this account are recorded; no
                        Application, address or legal identity.
                      </p>
                    </>
                  ) : (
                    <label
                      className={cn(
                        "flex min-w-0 flex-col gap-1.5",
                        dialogLabelClass,
                      )}
                      htmlFor={`${id}-merchant`}
                    >
                      Business Merchant
                      <select
                        id={`${id}-merchant`}
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                        className={inputClass}
                      >
                        {view.choices.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} · {c.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <DialogSegmented
                    legend="Type"
                    name="kind"
                    value={kind}
                    onChange={setKind}
                    disabled={pending || !!request}
                    options={[
                      { value: "processor", label: kindLabel.processor },
                      { value: "gateway", label: kindLabel.gateway },
                    ]}
                  />
                </>
              )}
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                {field("provider", "Provider", account?.provider)}
                {field("identifier", kind === "processor" ? "MID" : "Gateway ID", account?.identifier)}
              </div>
              {field("namespace", "Identifier namespace", account?.namespace)}
              {field("evidence", "Evidence / source")}
              {field("reason", "Reason")}
            </fieldset>
            {error && (
              <p role="alert" className="text-[13px] text-[#B42318]">
                {error}
              </p>
            )}
            {matches.map((match) => (
              <a
                key={match.accountId}
                href={`/merchants/${match.merchantId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-[#0F766E] underline"
              >
                Review existing account {match.accountId} (opens in a new tab)
              </a>
            ))}
          </DialogBody>
          <DialogFooter>
            <DialogCancel disabled={pending || !!request} onClick={close}>
              Cancel
            </DialogCancel>
            <button
              type="submit"
              disabled={pending || (!request && !ready)}
              className={dialogPrimaryClass}
            >
              {pending
                ? "Saving…"
                : request
                  ? "Check or retry save"
                  : mode.kind === "create"
                    ? "Add account"
                    : "Save changes"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const iconAction = cn(
  "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[#66727F] transition-colors hover:bg-[#F5FAF9] hover:text-[#0F766E]",
  focus,
);
function CopyAccountIdentifier({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <>
      <button
        type="button"
        className={iconAction}
        aria-label={state === "copied" ? `${label} copied` : `Copy ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
      >
        {state === "copied" ? (
          <Check className="size-3.5 text-[#0F766E]" aria-hidden />
        ) : (
          <Copy className="size-3.5" strokeWidth={1.75} aria-hidden />
        )}
      </button>
      <span
        role="status"
        className={
          state === "failed" ? "text-[12px] text-[#B42318]" : "sr-only"
        }
      >
        {state === "copied"
          ? "Copied"
          : state === "failed"
            ? "Could not copy. Select the identifier to copy it."
            : ""}
      </span>
    </>
  );
}

export function MerchantAccounts({
  merchantId,
  operations,
  view,
}: {
  merchantId: string;
  operations: MerchantOperations;
  view: MerchantAccountsView;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const router = useRouter();
  const accounts = [...view.accounts].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === "processor" ? -1 : 1,
  );
  return (
    <SectionRow
      title="Accounts"
      value={accountSummary(view.accounts)}
      actionPlacement="inline"
      action={
        view.canManage && (
          <button
            type="button"
            className={cn(action, "text-[13px]")}
            onClick={() => setEdit({ kind: "create" })}
          >
            <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />
            Add account
          </button>
        )
      }
    >
      {accounts.length > 0 ? (
        <ul
          aria-label="Merchant accounts"
          className="flex flex-col divide-y divide-[#F1F4F7] border-y border-[#F1F4F7]"
        >
          {accounts.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-col gap-2 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                <span className="flex w-40 shrink-0 flex-col gap-0.5">
                  <span className="whitespace-pre-wrap break-all text-[14px] font-medium text-[#172033]">
                    {a.provider}
                  </span>
                  <span className="text-[12.5px] text-[#66727F]">
                    {kindLabel[a.kind]}
                  </span>
                </span>
                <span className="flex min-w-0 basis-48 flex-1 items-center gap-1">
                  <span className="min-w-0 whitespace-pre-wrap break-all font-mono text-[15px] tracking-[0.05em] text-[#172033]">
                    {a.identifier}
                  </span>
                  <CopyAccountIdentifier
                    value={a.identifier}
                    label={kindLabel[a.kind]}
                  />
                  {view.canManage && (
                    <button
                      type="button"
                      className={iconAction}
                      aria-label={`Edit ${kindLabel[a.kind]} ${a.identifier}`}
                      onClick={() => setEdit({ kind: "correct", account: a })}
                    >
                      <Pencil
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    </button>
                  )}
                </span>
              </div>
              <p className="text-[12px] text-[#66727F]">
                Namespace{" "}
                <span className="whitespace-pre-wrap break-all font-mono">
                  {a.namespace}
                </span>
              </p>
              {a.references.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center gap-x-3 text-[12px] text-[#66727F]"
                >
                  <span>
                    <span className="whitespace-pre-wrap break-all">
                      {r.namespace}
                    </span>{" "}
                    <span className="whitespace-pre-wrap break-all font-mono text-[#3A4655]">
                      {r.identifier}
                    </span>
                  </span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-[#66727F]">No evidenced accounts.</p>
      )}
      {(operations.mid !== null || view.authorityVersion === 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <MerchantMidControl
            merchantId={merchantId}
            operations={{
              ...operations,
              canEdit:
                operations.canEdit &&
                (view.authorityVersion === 0 || !!view.legacyAccountId),
            }}
          />
          {!view.legacyAccountId && (
            <span className="text-[12px] text-[#66727F]">
              Unresolved account association
            </span>
          )}
        </div>
      )}

      {edit && (
        <MerchantAccountEditor
          mode={edit}
          merchantId={merchantId}
          view={view}
          allowMinimal
          onSaved={(savedMerchantId) => {
            if (savedMerchantId !== merchantId)
              router.push(`/merchants/${savedMerchantId}`);
          }}
          onClose={() => setEdit(null)}
        />
      )}
    </SectionRow>
  );
}

type RiskMutation = Extract<AccountMutation, { operation: "setIntakeRisk" }>;
const riskTones = {
  low: { label: "Low", dot: "bg-[#16A34A]", text: "text-[#172033]" },
  moderate: { label: "Moderate", dot: "bg-[#D97706]", text: "text-[#B45309]" },
  high: { label: "High", dot: "bg-[#DC2626]", text: "text-[#B42318]" },
} as const;

export function MerchantRisk({ merchantId, operations, view }: {
  merchantId: string;
  operations: MerchantOperations;
  view: MerchantAccountsView;
}) {
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [request, setRequest] = useState<RiskMutation | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sending = useRef(false);
  const feedbackId = useId();
  const editable = view.canManage && view.risk.source !== "profile";
  const tier = view.risk.tier as RiskMutation["tier"];
  const tone = tier ? riskTones[tier] : null;
  const busy = pending || refreshing;

  async function save(input: RiskMutation) {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setRequest(input);
    setError("");
    setNotice("");
    try {
      const result = await saveMerchantAccountAction(input);
      if (result.ok) {
        setRequest(null);
        setNotice(input.tier === null ? "Risk cleared." : "Risk saved.");
      } else {
        setError(result.error === "unconfirmed"
          ? "Save is unconfirmed. Check or retry this same request before making another change."
          : result.error === "conflict"
            ? "This record changed. Review the current Risk before selecting again."
            : result.error === "denied"
              ? "You no longer have permission to change Risk."
              : "Risk could not be changed. A profile risk tier cannot be overridden here.");
        if (result.error !== "unconfirmed") setRequest(null);
      }
      refresh(() => router.refresh());
    } catch {
      setError("Save is unconfirmed. Check or retry this same request before making another change.");
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  function select(next: RiskMutation["tier"]) {
    if (!editable || busy || request || sending.current || next === tier) return;
    void save({ operation: "setIntakeRisk", requestId: crypto.randomUUID(), merchantId,
      expectedRevision: operations.revision, tier: next });
  }

  const value = <>
    {tone && <span aria-hidden className={cn("size-1.5 rounded-full", tone.dot)} />}
    {tone ? `${tone.label} risk` : "Set risk"}
  </>;
  const itemClass = "flex items-center gap-2 text-[14px] text-[#172033] focus:bg-[#EEF6F4] focus:text-[#0F766E]";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" aria-busy={busy}>
      <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]">Risk</span>
      {editable ? (
        <DropdownMenu open={open} onOpenChange={(next) => {
          if (!next || (!busy && !request && !sending.current)) setOpen(next);
        }}>
          <DropdownMenuTrigger
            aria-label={`Risk level: ${tier ?? "Not set"}. Change`}
            aria-describedby={error || busy || notice ? feedbackId : undefined}
            aria-disabled={busy || !!request}
            className={cn("-mx-1.5 inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[15px] transition-colors hover:bg-[#F5FAF9] aria-disabled:opacity-50", tone ? tone.text : "text-[#0F766E]", focus)}
          >
            {value}
            <ChevronDown className="size-3.5 text-[#66727F]" strokeWidth={1.75} aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44 bg-[#FFFFFF]">
            {(["low", "moderate", "high"] as const).map((choice) => (
              <DropdownMenuItem key={choice} onSelect={() => select(choice)} className={itemClass}>
                <span aria-hidden className={cn("size-1.5 rounded-full", riskTones[choice].dot)} />
                <span className="flex-1">{riskTones[choice].label} risk</span>
                {choice === tier && <Check className="size-3.5 text-[#0F766E]" strokeWidth={2} aria-hidden />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => select(null)} className={cn(itemClass, "mt-1 border-t border-[#E5EAF0] pt-2")}>
              <span className="flex-1">Clear risk</span>
              {tier === null && <Check className="size-3.5 text-[#0F766E]" strokeWidth={2} aria-hidden />}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span className={cn("inline-flex items-center gap-1.5 text-[15px]", tone?.text ?? "text-[#172033]")}>
          {tone ? value : "Not set"}
        </span>
      )}
      {view.risk.source === "profile" && <span className="text-[12px] text-[#66727F]">Economics profile</span>}
      {(busy || error || notice) && <span id={feedbackId} role={error && !busy ? "alert" : "status"} className={cn("text-[12px]", error && !busy ? "text-[#B42318]" : "text-[#66727F]")}>
        {pending ? "Saving Risk…" : refreshing ? "Refreshing Risk…" : error || notice}
      </span>}
      {request && !busy && <button type="button" className={action} onClick={() => void save(request)}>Check or retry save</button>}
    </div>
  );
}
