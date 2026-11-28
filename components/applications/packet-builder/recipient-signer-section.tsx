import { Check, Plus, Trash2, User } from "lucide-react";

import { SectionCard } from "./section-card";
import { builderFocusClassName, cn } from "./styles";
import type { RecipientSignerDraft, SignatureRequired } from "./types";

type RecipientSignerSectionProps = {
  primaryRecipient: RecipientSignerDraft;
  secondaryRecipient: RecipientSignerDraft;
  hasSecondaryRecipient: boolean;
  signatureRequired: SignatureRequired;
  isPrimaryRecipientReady: boolean;
  onPrimaryRecipientChange: (
    field: keyof RecipientSignerDraft,
    value: string
  ) => void;
  onSecondaryRecipientChange: (
    field: keyof RecipientSignerDraft,
    value: string
  ) => void;
  onSignatureRequiredChange: (value: boolean) => void;
  onAddSecondaryRecipient: () => void;
  onRemoveSecondaryRecipient: () => void;
};

export function RecipientSignerSection({
  primaryRecipient,
  secondaryRecipient,
  hasSecondaryRecipient,
  signatureRequired,
  isPrimaryRecipientReady,
  onPrimaryRecipientChange,
  onSecondaryRecipientChange,
  onSignatureRequiredChange,
  onAddSecondaryRecipient,
  onRemoveSecondaryRecipient
}: RecipientSignerSectionProps) {
  const isRequired = signatureRequired === true;

  return (
    <SectionCard
      title="Recipient / Signer"
      action={
        !hasSecondaryRecipient ? (
          <button
            type="button"
            onClick={onAddSecondaryRecipient}
            className={`flex items-center gap-1 text-[12.5px] font-medium text-[#087F7A] transition-colors hover:text-[#065F5C] ${builderFocusClassName}`}
          >
            <Plus className="size-3" strokeWidth={2.5} />
            Add second recipient/signer
          </button>
        ) : null
      }
    >
      <div className="space-y-4">
        <label className="group flex cursor-pointer items-start gap-3 rounded-lg border border-[#E5EAF0] bg-white p-4 transition-colors hover:border-[#D0D5DD]">
          <span
            className={cn(
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border-2 transition-colors",
              isRequired
                ? "border-[#0ABAB5] bg-[#0ABAB5]"
                : "border-[#D0D5DD] bg-white group-hover:border-[#0ABAB5]/50"
            )}
            aria-hidden="true"
          >
            {isRequired ? (
              <Check className="size-3.5 text-white" strokeWidth={3} />
            ) : null}
          </span>
          <input
            type="checkbox"
            checked={isRequired}
            onChange={(event) =>
              onSignatureRequiredChange(event.target.checked)
            }
            className="sr-only"
          />
          <span>
            <span className="block text-[13px] font-medium text-[#172033]">
              Signature required
            </span>
            <span className="text-[12px] text-[#7A8696]">
              When checked, a signer must be added to receive and sign the
              packet.
            </span>
          </span>
        </label>

        <div className="flex items-start gap-3 rounded-lg border border-[#E5EAF0] bg-white p-3">
          <div
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full",
              isPrimaryRecipientReady ? "bg-[#E6FFFA]" : "bg-[#F5F7F9]"
            )}
          >
            <User
              className={cn(
                "size-4",
                isPrimaryRecipientReady ? "text-[#0ABAB5]" : "text-[#94A3B8]"
              )}
              strokeWidth={2}
            />
          </div>
          <div className="flex-1">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <span className="block text-[13px] font-semibold text-[#172033]">
                  {isRequired ? "Primary Signer" : "Recipient / Signer"}
                </span>
                <span className="text-[12px] text-[#7A8696]">
                  Add first name, last name, and email
                </span>
              </div>
              {!isPrimaryRecipientReady ? (
                <span className="rounded bg-[#FEF3F0] px-2 py-0.5 text-[11px] font-medium text-[#E07A5F]">
                  {isRequired ? "Signer needed" : "Recipient needed"}
                </span>
              ) : null}
            </div>

            <RecipientSignerFields
              idPrefix="primaryRecipientSigner"
              recipient={primaryRecipient}
              emailPlaceholder={
                isRequired ? "signer@example.com" : "recipient@example.com"
              }
              onChange={onPrimaryRecipientChange}
            />
          </div>
        </div>

        {hasSecondaryRecipient ? (
          <div className="flex items-start gap-3 rounded-lg border border-[#E5EAF0] bg-white p-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F5F7F9]">
              <User className="size-4 text-[#94A3B8]" strokeWidth={2} />
            </div>
            <div className="flex-1">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <span className="block text-[13px] font-semibold text-[#172033]">
                    Second Recipient / Signer
                  </span>
                  <span className="text-[12px] text-[#7A8696]">
                    Add first name, last name, and email
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Remove second recipient/signer"
                  onClick={onRemoveSecondaryRecipient}
                  className={`flex size-7 items-center justify-center rounded-[7px] border border-[#E5EAF0] bg-white text-[#7A8696] transition-colors hover:border-[#F1C7C7] hover:bg-[#FFF8F8] hover:text-[#B44545] ${builderFocusClassName}`}
                >
                  <Trash2 className="size-3.5" strokeWidth={2} />
                </button>
              </div>
              <RecipientSignerFields
                idPrefix="secondaryRecipientSigner"
                recipient={secondaryRecipient}
                emailPlaceholder={
                  isRequired ? "signer@example.com" : "recipient@example.com"
                }
                onChange={onSecondaryRecipientChange}
              />
            </div>
          </div>
        ) : null}

        <p className="text-[12px] text-[#7A8696]">
          {isRequired
            ? "Signer records are separate from owner/principal records. No link is generated and no email is sent in this slice."
            : "Recipient records are separate from owner/principal records. No link is generated and no email is sent in this slice."}
        </p>
      </div>
    </SectionCard>
  );
}

function RecipientSignerFields({
  idPrefix,
  recipient,
  emailPlaceholder,
  onChange
}: {
  idPrefix: string;
  recipient: RecipientSignerDraft;
  emailPlaceholder: string;
  onChange: (field: keyof RecipientSignerDraft, value: string) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <RecipientSignerField
        id={`${idPrefix}FirstName`}
        label="First name"
        value={recipient.firstName}
        onChange={(value) => onChange("firstName", value)}
        placeholder="First name"
      />
      <RecipientSignerField
        id={`${idPrefix}LastName`}
        label="Last name"
        value={recipient.lastName}
        onChange={(value) => onChange("lastName", value)}
        placeholder="Last name"
      />
      <RecipientSignerField
        id={`${idPrefix}Email`}
        label="Email"
        value={recipient.email}
        onChange={(value) => onChange("email", value)}
        placeholder={emailPlaceholder}
        type="email"
      />
    </div>
  );
}

function RecipientSignerField({
  id,
  label,
  value,
  onChange,
  placeholder,
  type = "text"
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "email";
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12px] font-medium text-[#536170]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="h-[36px] w-full rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] transition-colors placeholder:text-[#94A3B8] focus:border-[#0ABAB5] focus:outline-none focus:ring-2 focus:ring-[#0ABAB5]/20"
        />
      </div>
    </div>
  );
}
