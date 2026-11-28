"use client";
import { useId, useState, type FormEvent } from "react";
import { decimal, roundCents, formatUsd } from "@/modules/residuals/decimal";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  inputClass,
  labelClass,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";
import {
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
} from "./pinned/dialog";
import { Field, DialogButtons } from "./pinned/form-fields";
const formatMonth = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const usd = (value: string | null) =>
  value === null ? "Not available" : formatUsd(value);
export function AdjustmentForm({
  month,
  recipients,
  onCancel,
  onSave,
}: {
  month: string;
  recipients: {
    id: string;
    name: string;
    current: string | null;
    partial?: boolean;
  }[];
  onCancel: () => void;
  onSave: (c: { payeeId: string; cents: string; reason: string }) => void;
}) {
  const formId = useId();
  const [recipientId, setRecipientId] = useState(recipients[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>(
    {},
  );
  const recipient = recipients.find((r) => r.id === recipientId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = amount.trim().replace(/^\$/, "").replace(/,/g, "");
    const next = {
      amount: /^-?\d{1,15}(\.\d{1,2})?$/.test(value)
        ? undefined
        : "Enter an amount, e.g. 347.65.",
      reason: reason.trim() ? undefined : "Enter a reason.",
    };
    setErrors(next);
    if (next.amount || next.reason || !recipient) return;
    onSave({
      payeeId: recipientId,
      cents: roundCents(decimal(value)),
      reason: reason.trim(),
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle>Adjust earnings · {formatMonth(month)}</DialogTitle>
        <DialogDescription>
          Adds or subtracts an amount this month only. Calculated earnings and
          the adjustment stay separate in history.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="gap-5">
        <Field id={`${formId}-recipient`} label="Recipient">
          <AppSelect
            id={`${formId}-recipient`}
            value={recipientId}
            onValueChange={setRecipientId}
            options={recipients.map((r) => ({ value: r.id, label: r.name }))}
            className={inputClass}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>Existing amount</span>
          <span className="text-[14px] tabular-nums text-[#172033]">
            {usd(recipient?.current ?? null)}
            {recipient?.partial ? " · known subtotal" : ""}
          </span>
        </div>
        <Field
          id={`${formId}-amount`}
          label="Adjustment amount"
          error={errors.amount}
        >
          <input
            id={`${formId}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={
              errors.amount ? `${formId}-amount-err` : undefined
            }
            className={cn(inputClass, "tabular-nums")}
          />
        </Field>
        <Field id={`${formId}-reason`} label="Reason" error={errors.reason}>
          <input
            id={`${formId}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={
              errors.reason ? `${formId}-reason-err` : undefined
            }
            className={inputClass}
          />
        </Field>
      </DialogBody>
      <DialogButtons onCancel={onCancel} />
    </form>
  );
}
