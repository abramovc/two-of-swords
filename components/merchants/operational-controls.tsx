"use client";
import { useCallback, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, Copy, Pencil } from "lucide-react";
import { ListEditorTrigger } from "@/components/lists/list-editor-trigger";
import { ListMenuSurface, useListMenu } from "@/components/lists/list-menu";
import { cn } from "@/lib/utils";
import { updateMerchantOperationAction } from "@/modules/merchants/operations-actions";
import {
  MERCHANT_REASONS,
  MERCHANT_STATUS_LABELS,
  merchantWaitingLabel,
  merchantStatusLabel,
  type MerchantOperationInput,
  type MerchantOperations,
  type MerchantPersonOption,
  type MerchantStatus,
} from "@/modules/merchants/operations";

const statusText = {
  boarding: "text-[#2B3A4D]",
  live: "text-[#1B7F45]",
  canceled: "text-[#B45309]",
  closed: "text-[#B42318]",
};
const statusDot = {
  boarding: "bg-[#2563EB]",
  live: "bg-[#16A34A]",
  canceled: "bg-[#D97706]",
  closed: "bg-[#DC2626]",
};
const errorMessage = {
  invalid: "Check the value and try again.",
  denied: "You no longer have permission to make this change.",
  conflict:
    "This Merchant changed. Review the refreshed values before trying again.",
  unconfirmed:
    "Couldn’t confirm this change. Review the refreshed value before trying again.",
};

type Field = "status" | "waitingOn" | "assigneeUserId";
export function MerchantOperationalLabel({
  operations: o,
  field,
  strip = false,
  stackReason = false,
}: {
  operations: MerchantOperations;
  field: Field;
  strip?: boolean;
  stackReason?: boolean;
}) {
  if (field === "status")
    return (
      <span className={cn("inline-flex min-w-0", stackReason ? "flex-col items-start gap-0.5" : "items-baseline gap-1.5")}>
        <span
          className={cn(
            "inline-flex items-center gap-2 font-medium",
            strip
              ? `text-[15px] font-semibold ${o.status ? statusText[o.status] : "text-[#94A3B8]"}`
              : `text-[12.5px] ${o.status ? statusText[o.status] : "text-[#94A3B8]"}`,
          )}
        >
          {strip && (
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                o.status ? statusDot[o.status] : "bg-[#94A3B8]",
              )}
            />
          )}
          <span>{merchantStatusLabel(o.status)}</span>
        </span>
        {!strip && o.statusReason && (
          <span className="text-[11.5px] text-[#94A3B8]">{o.statusReason}</span>
        )}
      </span>
    );
  if (field === "waitingOn")
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap font-medium",
          strip ? "text-[15px]" : "text-[12.5px]",
        )}
      >
        {!strip && (
          <span
            aria-hidden
            className={cn(
              "size-2 shrink-0 rounded-full",
              o.waitingOn === "payline"
                ? "bg-[#0F766E]"
                : o.waitingOn === "merchant"
                  ? "bg-[#D97706]"
                  : o.recordOrigin === "minimal" && !o.waitingKnown ? "bg-[#94A3B8]" : "bg-[#5FA97E]",
            )}
          />
        )}{" "}
        {merchantWaitingLabel(o.waitingOn, o.recordOrigin, o.waitingKnown)}
      </span>
    );
  return (
    <span
      className={cn(
        "truncate",
        strip ? "text-[15px]" : "text-[13px]",
        strip
          ? "text-[#172033]"
          : o.assigneeUserId
            ? "text-[#2B3A4D]"
            : "text-[#94A3B8]",
      )}
    >
      {o.assigneeName}
    </span>
  );
}

export function MerchantOperationalControl({
  merchantId,
  operations,
  field,
  people = [],
  cell = false,
  strip = false,
  stackReason = false,
}: {
  merchantId: string;
  operations: MerchantOperations;
  field: Field;
  people?: MerchantPersonOption[];
  cell?: boolean;
  strip?: boolean;
  stackReason?: boolean;
}) {
  const router = useRouter();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [reasonFor, setReasonFor] = useState<"canceled" | "closed" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const editable =
    (field === "assigneeUserId" ? operations.canAssign : operations.canEdit) && !(field === "waitingOn" && operations.status === null);
  const label =
    field === "status"
      ? "Status"
      : field === "waitingOn"
        ? "Waiting on"
        : "Assignee";
  const options: { value: string | null; label: string; next?: boolean }[] =
    reasonFor
      ? MERCHANT_REASONS[reasonFor].map((reason) => ({
          value: reason,
          label: reason,
        }))
      : field === "status"
        ? Object.entries(MERCHANT_STATUS_LABELS).map(([value, label]) => ({
            value,
            label,
            next: value === "canceled" || value === "closed",
          }))
        : field === "waitingOn"
          ? [
              { value: "payline", label: "Two of Swords" },
              { value: "merchant", label: "Merchant" },
              { value: null, label: "Complete" },
            ]
          : [
              ...people.map((person) => ({
                value: person.userId,
                label: person.name,
              })),
              { value: null, label: "Unassigned" },
            ];
  const selectedValue = reasonFor
    ? operations.status === reasonFor
      ? operations.statusReason
      : undefined
    : field === "waitingOn" && operations.waitingOn === null && operations.recordOrigin === "minimal" && !operations.waitingKnown
      ? undefined
      : operations[field];
  const changeOpen = useCallback((value: boolean) => {
    setOpen(value);
    if (!value) setReasonFor(null);
  }, []);
  const menu = useListMenu({
    open,
    setOpen: changeOpen,
    optionCount: options.length,
    selectedIndex: options.findIndex(
      (option) => option.value === selectedValue,
    ),
  });
  function select(value: string | null) {
    if (
      !reasonFor &&
      field === "status" &&
      (value === "canceled" || value === "closed")
    ) {
      setReasonFor(value);
      requestAnimationFrame(() => menu.optionRefs.current[0]?.focus());
      return;
    }
    const status = reasonFor;
    menu.closeMenu(true);
    setError(null);
    startTransition(async () => {
      try {
        const result = await updateMerchantOperationAction({
          merchantId,
          field,
          value: status ?? value,
          reason: status ? value : null,
          expectedRevision: operations.revision,
        });
        if (!result.ok) setError(errorMessage[result.error]);
      } catch {
        setError(errorMessage.unconfirmed);
      }
      router.refresh();
    });
  }
  if (!editable)
    return (
      <div className={cell ? "px-3 py-3.5" : undefined}>
        <MerchantOperationalLabel
          operations={operations}
          field={field}
          strip={strip}
          stackReason={stackReason}
        />
      </div>
    );
  return (
    <div
      className={cn(
        "inline-flex max-w-full flex-col items-start gap-1",
        cell && "h-full w-full",
      )}
      onClick={(event) => event.stopPropagation()}
    >
      <ListEditorTrigger
        ref={menu.triggerRef}
        cell={cell}
        strip={strip}
        disabled={pending}
        aria-label={`${label}: ${field === "status" ? merchantStatusLabel(operations.status) : field === "waitingOn" ? merchantWaitingLabel(operations.waitingOn, operations.recordOrigin, operations.waitingKnown) : operations.assigneeName}. Change`}
        aria-haspopup={strip ? "menu" : "listbox"}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? menu.closeMenu(false) : menu.openMenu())}
        onKeyDown={menu.onTriggerKeyDown}
      >
        <MerchantOperationalLabel
          operations={operations}
          field={field}
          strip={strip}
          stackReason={stackReason}
        />
      </ListEditorTrigger>
      {error && (
        <span role="alert" className="max-w-[230px] text-[11px] text-[#B42318]">
          {error}
        </span>
      )}
      {open && (
        <ListMenuSurface
          id={menuId}
          label={reasonFor ? `Why ${reasonFor}?` : `Select ${label}`}
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          role={strip ? "menu" : "listbox"}
          className={
            strip
              ? "rounded-md border-border bg-popover p-1 text-popover-foreground shadow-md"
              : undefined
          }
          widthClass={
            strip && !reasonFor
              ? field === "status"
                ? "w-52 max-h-80"
                : "w-44"
              : reasonFor
                ? "w-[220px]"
                : field === "status"
                  ? "w-[200px]"
                  : field === "assigneeUserId"
                    ? "w-[210px]"
                    : "w-[180px]"
          }
          onKeyDown={menu.onMenuKeyDown}
        >
          {reasonFor && (
            <div className="border-b border-[#EEF2F6] px-3 py-2">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[12px] text-[#7A8696]"
                onClick={() => {
                  setReasonFor(null);
                  requestAnimationFrame(() =>
                    menu.optionRefs.current[0]?.focus(),
                  );
                }}
              >
                <ChevronLeft className="size-3" />
                Status
              </button>
              <p className="mt-1 text-[13px] font-medium">Why {reasonFor}?</p>
            </div>
          )}
          {options.map((option, index) => (
            <button
              key={option.value ?? "unassigned"}
              ref={(element) => {
                menu.optionRefs.current[index] = element;
              }}
              type="button"
              role={strip ? "menuitemradio" : "option"}
              aria-selected={strip ? undefined : selectedValue === option.value}
              aria-checked={strip ? selectedValue === option.value : undefined}
              onClick={() => select(option.value)}
              className={
                strip
                  ? "relative flex w-full cursor-default select-none items-center gap-2 rounded-sm py-1.5 pl-8 pr-2 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
                  : "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-[#3B4A5C] hover:bg-[#F3F5F8] focus:bg-[#F3F5F8] focus:outline-none"
              }
            >
              {strip && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center"
                >
                  {selectedValue === option.value && (
                    <span className="size-2 rounded-full bg-current" />
                  )}
                </span>
              )}
              {strip && field === "status" && !reasonFor && (
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    statusDot[option.value as MerchantStatus],
                  )}
                />
              )}
              <span
                className={cn(
                  "truncate",
                  !strip &&
                    field === "waitingOn" &&
                    "inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium text-[#2B3A4D]",
                  !strip &&
                    field === "assigneeUserId" &&
                    option.value === null &&
                    "italic text-[#94A3B8]",
                  field === "status" &&
                    !reasonFor &&
                    statusText[option.value as MerchantStatus],
                )}
              >
                {!strip && field === "waitingOn" && (
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      option.value === "payline"
                        ? "bg-[#0F766E]"
                        : option.value === "merchant"
                          ? "bg-[#D97706]"
                          : "bg-[#5FA97E]",
                    )}
                  />
                )}
                {option.label}
              </span>
              {option.next ? (
                <ChevronRight className="ml-auto size-3.5" />
              ) : !strip && selectedValue === option.value ? (
                <Check className="size-3.5 text-[#0F766E]" />
              ) : null}
            </button>
          ))}
        </ListMenuSurface>
      )}
    </div>
  );
}

export function MerchantMidControl({
  merchantId,
  operations,
}: {
  merchantId: string;
  operations: MerchantOperations;
}) {
  const router = useRouter();
  const inputId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [requestId, setRequestId] = useState("");
  const [unconfirmedInput, setUnconfirmedInput] = useState<MerchantOperationInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const action =
    "inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] font-medium text-[#66727F] hover:bg-[#F5FAF9] hover:text-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
  function start() {
    setDraft(operations.mid ?? "");
    setRequestId(crypto.randomUUID());
    setError(null);
    setEditing(true);
  }
  function save() {
    const value = draft.trim();
    if (value && !/^[0-9]+$/.test(value)) {
      setError("A MID must contain numbers only.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const input: MerchantOperationInput = unconfirmedInput ?? {merchantId, field:"mid", requestId,
          accountId:operations.legacyAccountId??undefined, expectedAccountVersion:operations.legacyAccountVersion??undefined,
          value:value||null,expectedRevision:operations.revision};
        setUnconfirmedInput(input);
        const result = await updateMerchantOperationAction(input);
        if (result.ok) { setUnconfirmedInput(null);setEditing(false); }
        else { setError(errorMessage[result.error]);if(result.error!=="unconfirmed")setUnconfirmedInput(null); }
      } catch {
        setError(errorMessage.unconfirmed);
      }
      router.refresh();
    });
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={editing ? inputId : undefined}
          className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#7A8696]"
        >
          {operations.legacyAccountId ? "MID" : "Legacy MID"}
        </label>
        {editing ? (
          <>
            <input
              id={inputId}
              autoFocus
              inputMode="numeric"
              autoComplete="off"
              value={draft}
              disabled={pending || !!unconfirmedInput}
              aria-invalid={!!error}
              aria-describedby={error ? `${inputId}-error` : undefined}
              placeholder="Numbers only"
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !pending && !unconfirmedInput) setEditing(false);
                if (
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  !pending
                )
                  save();
              }}
              className={cn(
                "h-8 w-52 rounded-md border bg-white px-2.5 font-mono text-[14px] tracking-[0.04em] text-[#172033] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#A6B0BC] focus:outline-none focus:ring-2",
                error
                  ? "border-[#B42318]/50 focus:ring-[#B42318]/25"
                  : "border-[#D5DCE4] focus:border-[#0F766E]/50 focus:ring-[#0F766E]/20",
              )}
            />
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="h-8 rounded-md bg-[#0F766E] px-3 text-[12.5px] font-medium text-white disabled:opacity-60"
            >
              {pending ? "Saving…" : unconfirmedInput ? "Check or retry save" : "Save"}
            </button>
            <button
              type="button"
              disabled={pending || !!unconfirmedInput}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              className={action}
            >
              Cancel
            </button>
          </>
        ) : operations.mid ? (
          <>
            <span className="font-mono text-[17px] tracking-[0.06em] text-[#172033]">
              {operations.mid}
            </span>
            <button
              type="button"
              className={action}
              aria-label={copied ? "MID copied" : "Copy MID"}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(operations.mid!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  setError("MID could not be copied.");
                }
              }}
            >
              {copied ? (
                <Check className="size-3.5" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
            {operations.canEdit && (
              <button
                type="button"
                onClick={start}
                aria-label="Edit MID"
                className={action}
              >
                <Pencil className="size-3.5" />
                Edit
              </button>
            )}
          </>
        ) : operations.canEdit ? (
          <button
            type="button"
            onClick={start}
            className="rounded text-[13px] font-medium text-[#0F766E] hover:underline focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            Add MID
          </button>
        ) : (
          <span className="text-[#7A8696]">—</span>
        )}
      </div>
      {error && (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="text-[12px] text-[#B42318]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
