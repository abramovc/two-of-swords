import { Check, Link2, Plus, Trash2, User } from "lucide-react";

import { SectionCard } from "./section-card";
import {
  builderFocusClassName,
  builderInputClassName,
  cn
} from "./styles";
import type { OwnerPrincipalDraft } from "./types";

type OwnersInformationSectionProps = {
  owners: OwnerPrincipalDraft[];
  useRecipientSignerAsOwnerOne: boolean;
  onUseRecipientSignerAsOwnerOneChange: (checked: boolean) => void;
  onOwnerChange: (
    ownerId: string,
    field: keyof OwnerPrincipalDraft,
    value: string
  ) => void;
  onAddOwner: () => void;
  onRemoveOwner: (ownerId: string) => void;
};

const maxOwners = 3;

export function OwnersInformationSection({
  owners,
  useRecipientSignerAsOwnerOne,
  onUseRecipientSignerAsOwnerOneChange,
  onOwnerChange,
  onAddOwner,
  onRemoveOwner
}: OwnersInformationSectionProps) {
  const canAddOwner = owners.length < maxOwners;

  return (
    <SectionCard
      title="Owners"
      action={
        <button
          type="button"
          onClick={onAddOwner}
          disabled={!canAddOwner}
          className={cn(
            `flex items-center gap-1 text-[12.5px] font-medium text-[#087F7A] transition-colors hover:text-[#065F5C] ${builderFocusClassName}`,
            !canAddOwner && "cursor-not-allowed opacity-45 hover:text-[#087F7A]"
          )}
        >
          <Plus className="size-3" strokeWidth={2.5} />
          Add owner
        </button>
      }
    >
      <div className="mb-3 flex items-start justify-between gap-3 border-b border-[#EEF2F6] pb-3">
        <label className="flex cursor-pointer items-start gap-2 text-left">
          <span className="relative mt-0.5 flex size-4 shrink-0">
            <input
              type="checkbox"
              checked={useRecipientSignerAsOwnerOne}
              onChange={(event) =>
                onUseRecipientSignerAsOwnerOneChange(event.target.checked)
              }
              className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-[#D0D5DD] bg-white transition-colors checked:border-[#0ABAB5] checked:bg-[#0ABAB5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0ABAB5]/20 focus-visible:ring-offset-1"
            />
            <Check
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 text-white opacity-0 transition-opacity peer-checked:opacity-100"
              strokeWidth={3}
            />
          </span>
          <span>
            <span className="block text-[12.5px] font-medium leading-tight text-[#172033]">
              Use Recipient / Signer as Owner 1
            </span>
            <span className="mt-1 block max-w-[620px] text-[12px] leading-5 text-[#7A8696]">
              Recipient / Signer and Owner are separate records. This only
              copies starter contact fields into Owner 1.
            </span>
          </span>
        </label>
      </div>

      <div className="space-y-3">
        {owners.map((owner, index) => (
          <OwnerCard
            key={owner.id}
            owner={owner}
            ownerNumber={index + 1}
            canRemove={index > 0}
            isSyncedFromRecipientSigner={
              index === 0 && useRecipientSignerAsOwnerOne
            }
            onOwnerChange={onOwnerChange}
            onRemoveOwner={onRemoveOwner}
          />
        ))}
      </div>
      <p className="mt-4 text-[12.5px] leading-5 text-[#7A8696]">
        Owners/principals are separate from Recipient / Signer records. An owner
        can also be a signer later, but this tab does not create signature
        routing or stored owner records.
      </p>
    </SectionCard>
  );
}

function OwnerCard({
  owner,
  ownerNumber,
  canRemove,
  isSyncedFromRecipientSigner,
  onOwnerChange,
  onRemoveOwner
}: {
  owner: OwnerPrincipalDraft;
  ownerNumber: number;
  canRemove: boolean;
  isSyncedFromRecipientSigner: boolean;
  onOwnerChange: (
    ownerId: string,
    field: keyof OwnerPrincipalDraft,
    value: string
  ) => void;
  onRemoveOwner: (ownerId: string) => void;
}) {
  const ownerName = [owner.firstName, owner.lastName]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(" ");
  const hasContactDetails = Boolean(
    ownerName || owner.email.trim() || owner.ownershipPct.trim()
  );

  return (
    <div
      className={cn(
        "rounded-lg border p-3.5",
        hasContactDetails ? "border-[#D7F7F4] bg-[#FBFEFE]" : "border-[#E5EAF0]"
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              "flex size-8 items-center justify-center rounded-full",
              hasContactDetails ? "bg-[#E6FFFA]" : "bg-[#F5F7F9]"
            )}
          >
            {ownerName ? (
              <span className="text-[12px] font-semibold text-[#087F7A]">
                {ownerName.slice(0, 1).toUpperCase()}
              </span>
            ) : (
              <User className="size-[14px] text-[#94A3B8]" strokeWidth={2} />
            )}
          </div>
          <div>
            <span className="block text-[13px] font-semibold leading-tight text-[#172033]">
              {ownerName || `Owner ${ownerNumber}`}
            </span>
            <span className="text-[11.5px] text-[#7A8696]">
              {owner.title.trim() || "Owner / Principal"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
              hasContactDetails
                ? "border-[#D7F7F4] bg-[#F3FFFD] text-[#087F7A]"
                : "border-[#E5EAF0] bg-[#F5F7F9] text-[#536170]"
            )}
          >
            Local only
          </span>
          {canRemove ? (
            <button
              type="button"
              aria-label={`Remove Owner ${ownerNumber}`}
              onClick={() => onRemoveOwner(owner.id)}
              className={`flex size-7 items-center justify-center rounded-[7px] border border-[#E5EAF0] bg-white text-[#7A8696] transition-colors hover:border-[#F1C7C7] hover:bg-[#FFF8F8] hover:text-[#B44545] ${builderFocusClassName}`}
            >
              <Trash2 className="size-3.5" strokeWidth={2} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="border-t border-[#EEF2F6] pt-3">
        <div className="grid grid-cols-2 gap-x-5 gap-y-4">
          <OwnerField
            label="First Name"
            value={owner.firstName}
            onChange={(value) => onOwnerChange(owner.id, "firstName", value)}
            placeholder="John"
            disabled={isSyncedFromRecipientSigner}
            synced={isSyncedFromRecipientSigner}
          />
          <OwnerField
            label="Last Name"
            value={owner.lastName}
            onChange={(value) => onOwnerChange(owner.id, "lastName", value)}
            placeholder="Smith"
            disabled={isSyncedFromRecipientSigner}
            synced={isSyncedFromRecipientSigner}
          />
          <OwnerField
            label="Email"
            value={owner.email}
            onChange={(value) => onOwnerChange(owner.id, "email", value)}
            placeholder="john@example.test"
            type="email"
            disabled={isSyncedFromRecipientSigner}
            synced={isSyncedFromRecipientSigner}
          />
          <OwnerField
            label="Phone Number"
            value={owner.phoneNumber}
            onChange={(value) => onOwnerChange(owner.id, "phoneNumber", value)}
            placeholder="16027507777"
            type="tel"
            mono
          />
          <OwnerField
            label="Ownership Pct"
            value={owner.ownershipPct}
            onChange={(value) => onOwnerChange(owner.id, "ownershipPct", value)}
            placeholder="50"
            type="number"
            suffix="%"
          />
          <OwnerField
            label="Title"
            value={owner.title}
            onChange={(value) => onOwnerChange(owner.id, "title", value)}
            placeholder="President"
          />
          <OwnerField
            label="Country"
            value={owner.country}
            onChange={(value) => onOwnerChange(owner.id, "country", value)}
            placeholder="United States"
          />
        </div>
      </div>
    </div>
  );
}

function OwnerField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  mono,
  suffix,
  disabled,
  synced,
  className
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "email" | "number" | "password" | "tel";
  mono?: boolean;
  suffix?: string;
  disabled?: boolean;
  synced?: boolean;
  className?: string;
}) {
  const hasValue = Boolean(value.trim());

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <OwnerLabel label={label} isEdited={hasValue} isSynced={Boolean(synced)} />
      <div className="relative">
        <input
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={cn(
            builderInputClassName,
            mono && "font-mono tabular-nums",
            suffix && "pr-10",
            disabled &&
              "cursor-not-allowed bg-[#F8FAFB] text-[#172033] opacity-100 disabled:text-[#172033] disabled:opacity-100"
          )}
        />
        {suffix ? (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]">
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function OwnerLabel({
  label,
  isEdited,
  isSynced
}: {
  label: string;
  isEdited: boolean;
  isSynced?: boolean;
}) {
  const statusLabel = isSynced ? "Synced" : isEdited ? "Edited" : "Optional";

  return (
    <div className="flex items-center justify-between">
      <label className="text-[12.5px] font-medium text-[#536170]">
        {label}
      </label>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
          isSynced
            ? "bg-[#E6FFFA] text-[#087F7A]"
            : isEdited
            ? "bg-[#E6FFFA] text-[#087F7A]"
            : "bg-[#F5F7F9] text-[#64748B]"
        )}
      >
        {isSynced ? <Link2 className="size-2.5" strokeWidth={2.5} /> : null}
        {statusLabel}
      </span>
    </div>
  );
}
