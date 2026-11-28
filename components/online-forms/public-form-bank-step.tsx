"use client";

import {
  type FormEvent,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Landmark,
  Loader2,
  Shield,
} from "lucide-react";

import { PublicFormField } from "@/components/online-forms/public-form-field";
import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import type { PublicSubmissionBankAccountMaskedSummary } from "@/db/schema";
import {
  savePublicSubmissionSessionBankInfo,
  type SavePublicSubmissionSessionBankInfoState,
} from "@/modules/online-forms/actions";
import {
  FISERV_BANK_ACCOUNT_TYPE_OPTIONS,
  getFiservFieldLabel,
  getFiservRequiredPublicFormFieldNames,
} from "@/modules/applications/fiserv-v2-field-contract";
import { validateFiservPublicField } from "@/modules/applications/fiserv-v2-field-validation";
import {
  getFiservApplicationFieldContractVersion,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";

type BankFormFieldName =
  | "accountHolderName"
  | "bankName"
  | "accountType"
  | "routingNumber"
  | "accountNumber"
  | "confirmAccountNumber";

type BankFormValues = Record<BankFormFieldName, string>;

type PublicFormBankStepProps = {
  formSlug: string;
  packetPackage: string;
  currentSession: {
    autosaveData: Record<string, unknown>;
  };
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  showSavedMessage: boolean;
  onBackToProcessing: () => void;
  onContinue?: () => void;
  onSaved: (bankSummary: PublicSubmissionBankAccountMaskedSummary, signingWriteAuthority?: string) => void;
};

const INITIAL_STATE: SavePublicSubmissionSessionBankInfoState = {
  formError: null,
  fieldErrors: {},
};

const REQUIRED_FIELDS: BankFormFieldName[] = [
  "accountHolderName",
  "bankName",
  "accountType",
  "routingNumber",
  "accountNumber",
  "confirmAccountNumber",
];
const REQUIRED_FISERV_FIELDS = [
  ...getFiservRequiredPublicFormFieldNames("bank"),
  "confirmAccountNumber",
] as BankFormFieldName[];

const EMPTY_VALUES: BankFormValues = {
  accountHolderName: "",
  bankName: "",
  accountType: "checking",
  routingNumber: "",
  accountNumber: "",
  confirmAccountNumber: "",
};

const accountTypeOptions = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
].filter((option) =>
  FISERV_BANK_ACCOUNT_TYPE_OPTIONS.includes(
    option.value as (typeof FISERV_BANK_ACCOUNT_TYPE_OPTIONS)[number],
  ),
);

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function isValidAbaRoutingNumber(routingNumber: string) {
  if (!/^\d{9}$/.test(routingNumber)) {
    return false;
  }

  const digits = routingNumber.split("").map((digit) => Number(digit));
  const checksum =
    3 * (digits[0] + digits[3] + digits[6]) +
    7 * (digits[1] + digits[4] + digits[7]) +
    (digits[2] + digits[5] + digits[8]);

  return checksum % 10 === 0;
}

function getClientFieldError(
  field: BankFormFieldName,
  values: BankFormValues,
  isFiserv: boolean,
  contractVersion: FiservApplicationFieldContractVersion,
): string | null {
  const value = values[field];

  if (isFiserv && field !== "confirmAccountNumber") {
    return validateFiservPublicField({
      section: "bank",
      fieldName: field,
      value,
      values,
      contractVersion,
    });
  }

  if (REQUIRED_FIELDS.includes(field) && !value.trim()) {
    return "This field is required.";
  }

  if (field === "accountType" && value !== "checking" && value !== "savings") {
    return "Choose checking or savings.";
  }

  if (field === "routingNumber") {
    const routingNumber = getDigitsOnly(value);

    if (routingNumber && !isValidAbaRoutingNumber(routingNumber)) {
      return "Enter a valid 9-digit routing number.";
    }
  }

  if (field === "accountNumber") {
    const accountNumber = getDigitsOnly(value);

    if (accountNumber && !/^\d{4,17}$/.test(accountNumber)) {
      return "Enter a 4-17 digit account number.";
    }
  }

  if (field === "confirmAccountNumber") {
    const accountNumber = getDigitsOnly(values.accountNumber);
    const confirmAccountNumber = getDigitsOnly(value);

    if (confirmAccountNumber && accountNumber !== confirmAccountNumber) {
      return "Account numbers do not match.";
    }
  }

  return null;
}

function formatAccountType(accountType: string) {
  return accountType.charAt(0).toUpperCase() + accountType.slice(1);
}

function isFiservPacket(packetPackage: string) {
  return packetPackage === "fiserv";
}

export function PublicFormBankStep({
  formSlug,
  packetPackage,
  currentSession,
  bankSummary,
  showSavedMessage,
  onBackToProcessing,
  onContinue,
  onSaved,
}: PublicFormBankStepProps) {
  const isFiserv = isFiservPacket(packetPackage);
  const fiservContractVersion = isFiserv
    ? getFiservApplicationFieldContractVersion(currentSession.autosaveData)
    : "legacy";
  const visibleBankSummary = bankSummary;
  const requiredFields = isFiserv ? REQUIRED_FISERV_FIELDS : REQUIRED_FIELDS;
  const [isReplacing, setIsReplacing] = useState(false);
  const [state, formAction, isPending] = useActionState(
    savePublicSubmissionSessionBankInfo,
    INITIAL_STATE,
  );
  const lastHandledSavedAtRef = useRef<string | null>(null);
  const [values, setValues] = useState<BankFormValues>(EMPTY_VALUES);
  const [touchedFields, setTouchedFields] = useState<
    Partial<Record<BankFormFieldName, boolean>>
  >({});
  const [clientFieldErrors, setClientFieldErrors] = useState<
    Partial<Record<BankFormFieldName, string | null>>
  >({});
  const mergedFieldErrors = {
    ...clientFieldErrors,
    ...state.fieldErrors,
  };
  const showSummary = visibleBankSummary && !isReplacing;

  useEffect(() => {
    if (!state.saved || !state.savedAt || !state.bankSummary) {
      return;
    }

    if (lastHandledSavedAtRef.current === state.savedAt) {
      return;
    }

    lastHandledSavedAtRef.current = state.savedAt;
    onSaved(state.bankSummary, state.signingWriteAuthority);
  }, [state.bankSummary, state.signingWriteAuthority, state.saved, state.savedAt, onSaved]);

  const setFieldValue = (field: BankFormFieldName, value: string) => {
    const nextValue =
      field === "routingNumber"
        ? getDigitsOnly(value).slice(0, 9)
        : field === "accountNumber" || field === "confirmAccountNumber"
          ? getDigitsOnly(value).slice(0, 17)
          : value;
    const nextValues = {
      ...values,
      [field]: nextValue,
    };

    setValues(nextValues);

	    if (touchedFields[field]) {
	      setClientFieldErrors((currentErrors) => ({
	        ...currentErrors,
	        [field]: getClientFieldError(
            field,
            nextValues,
            isFiserv,
            fiservContractVersion,
          ),
	      }));
	    }

    if (field === "accountNumber" && touchedFields.confirmAccountNumber) {
      setClientFieldErrors((currentErrors) => ({
        ...currentErrors,
	        confirmAccountNumber: getClientFieldError(
	          "confirmAccountNumber",
	          nextValues,
	          isFiserv,
            fiservContractVersion,
	        ),
	      }));
	    }
  };

  const handleBlur = (field: BankFormFieldName) => {
    setTouchedFields((currentTouchedFields) => ({
      ...currentTouchedFields,
      [field]: true,
    }));
	    setClientFieldErrors((currentErrors) => ({
	      ...currentErrors,
	      [field]: getClientFieldError(
          field,
          values,
          isFiserv,
          fiservContractVersion,
        ),
	    }));
	  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    const nextTouchedFields = requiredFields.reduce<
      Partial<Record<BankFormFieldName, boolean>>
    >(
      (currentTouchedFields, field) => ({
        ...currentTouchedFields,
        [field]: true,
      }),
      {},
    );
	    const nextClientFieldErrors = requiredFields.reduce<
	      Partial<Record<BankFormFieldName, string | null>>
	    >(
	      (currentErrors, field) => ({
	        ...currentErrors,
	        [field]: getClientFieldError(
            field,
            values,
            isFiserv,
            fiservContractVersion,
          ),
	      }),
	      {},
	    );
    const hasErrors = Object.values(nextClientFieldErrors).some(Boolean);

    setTouchedFields(nextTouchedFields);
    setClientFieldErrors(nextClientFieldErrors);

    if (hasErrors) {
      event.preventDefault();
    }
  };

  if (showSummary) {
    return (
      <>
        <div className="p-5 sm:p-6">
          <div className="mb-6">
            <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
              Bank account saved
            </h2>
            <p className="text-[13px] text-[#536170]">
              Only a masked summary is shown after bank details are saved.
            </p>
          </div>

          {showSavedMessage ? (
            <div className="mb-5 flex gap-3 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#0F766E]" />
              <div>
                <p className="text-[14px] font-semibold text-[#172033]">
                  Bank information saved
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
                  Your bank details were saved securely to this application
                  session.
                </p>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-5">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-[#0F766E]">
                <Landmark className="size-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <p className="break-words text-[15px] font-semibold text-[#172033] [overflow-wrap:anywhere]">
                  {formatAccountType(visibleBankSummary.accountType)} account
                  ending in {visibleBankSummary.accountLast4}
                </p>
                <p className="mt-1 break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
                  {visibleBankSummary.bankName}
                </p>
                <p className="mt-3 break-words text-[12px] leading-relaxed text-[#0B5E59] [overflow-wrap:anywhere]">
                  Raw account and routing numbers are not displayed after save.
                  To change this account, enter the replacement details from
                  scratch.
                </p>
              </div>
            </div>
          </div>

          {onContinue ? (
            <button
              type="button"
              onClick={() => setIsReplacing(true)}
              className="mt-5 flex h-[44px] items-center justify-center rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9] lg:hidden"
            >
              Replace bank account
            </button>
          ) : null}

          <div className="mt-8 hidden items-center justify-between gap-3 border-t border-[#EEF2F6] pt-6 lg:flex">
            <div className="order-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsReplacing(true)}
                className="flex h-[48px] items-center justify-center gap-2 rounded-xl border border-[#DCE3EA] px-6 text-[15px] font-semibold text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
              >
                Replace bank account
              </button>
              {onContinue ? (
                <button
                  type="button"
                  onClick={onContinue}
                  className="flex h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-6 text-[15px] font-semibold text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] transition-all hover:bg-[#0B5E59]"
                >
                  Continue
                  <ArrowRight className="size-4" strokeWidth={2} />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onBackToProcessing}
              className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>

        <PublicFormStickyActionBar
          formId="public-form-bank-summary"
          submitLabel={onContinue ? "Continue" : "Replace bank account"}
          showBack
          onBack={onBackToProcessing}
          onSubmitClick={onContinue ?? (() => setIsReplacing(true))}
        />
      </>
    );
  }

  return (
    <>
      <form
        id="public-form-bank"
        action={formAction}
        onSubmit={handleSubmit}
        noValidate
      >
        <input type="hidden" name="slug" value={formSlug} />
        <input type="hidden" name="accountType" value={values.accountType} />

        <div className="p-5 sm:p-6">
          <div className="mb-6">
            <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
              Add bank account
            </h2>
            <p className="text-[13px] text-[#536170]">
              This account will be used for deposits and payments.
            </p>
          </div>

          <div className="mb-6 flex items-start gap-3 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
            <Shield
              className="mt-0.5 size-5 shrink-0 text-[#0F766E]"
              strokeWidth={1.5}
            />
            <p className="text-[13px] text-[#0B5E59]">
              Bank details are saved securely. After save, this screen only
              shows a masked summary.
            </p>
          </div>

          {visibleBankSummary && isReplacing ? (
            <div className="mb-5 rounded-xl border border-[#E5EAF0] bg-[#FBFCFD] p-4">
              <p className="text-[13px] font-medium text-[#172033]">
                Replacing saved bank account
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#536170]">
                Existing saved details stay in place unless this replacement
                form is fully valid and saved.
              </p>
            </div>
          ) : null}

          {state.formError ? (
            <div className="mb-5 rounded-xl border border-[#E5484D]/20 bg-[#FFF7F7] p-4">
              <p className="text-[13px] font-medium text-[#172033]">
                {state.formError}
              </p>
            </div>
          ) : null}

          <div className="space-y-5">
            {!isFiserv ? (
              <PublicFormField
                label="Account holder name"
                name="accountHolderName"
                value={values.accountHolderName}
                onChange={(value) => setFieldValue("accountHolderName", value)}
                onBlur={() => handleBlur("accountHolderName")}
                placeholder="As it appears on your bank account"
                required
                error={
                  touchedFields.accountHolderName
                    ? mergedFieldErrors.accountHolderName
                    : null
                }
                autoComplete="name"
              />
            ) : null}

            <PublicFormField
              label={isFiserv ? getFiservFieldLabel("bank_name") : "Bank name"}
              name="bankName"
              value={values.bankName}
              onChange={(value) => setFieldValue("bankName", value)}
              onBlur={() => handleBlur("bankName")}
              placeholder="e.g. Chase, Bank of America"
              required
              error={touchedFields.bankName ? mergedFieldErrors.bankName : null}
              autoComplete="organization"
            />

            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[#536170]">
                {isFiserv
                  ? getFiservFieldLabel("bank_account_type")
                  : "Account type"}{" "}
                <span className="ml-0.5 text-[#E5484D]">*</span>
              </label>
              <div className="flex gap-3">
                {accountTypeOptions.map((option) => {
                  const isSelected = values.accountType === option.value;

                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setFieldValue("accountType", option.value)}
                      className={`h-[44px] flex-1 rounded-xl border text-[14px] font-medium transition-all ${
                        isSelected
                          ? "border-[#0F766E] bg-[#EAF6F4] text-[#0F766E]"
                          : "border-[#DCE3EA] text-[#3B4A5C] hover:border-[#0F766E]/50"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {touchedFields.accountType && mergedFieldErrors.accountType ? (
                <p className="text-[11.5px] text-[#E5484D]">
                  {mergedFieldErrors.accountType}
                </p>
              ) : null}
            </div>

            <PublicFormField
              label={
                isFiserv
                  ? getFiservFieldLabel("bank_routing_number")
                  : "Routing number"
              }
              name="routingNumber"
              value={values.routingNumber}
              onChange={(value) => setFieldValue("routingNumber", value)}
              onBlur={() => handleBlur("routingNumber")}
              placeholder="9 digits"
              required
              helpText="Found on the bottom left of your check"
              error={
                touchedFields.routingNumber
                  ? mergedFieldErrors.routingNumber
                  : null
              }
              inputMode="numeric"
              autoComplete="off"
            />

            <PublicFormField
              label={
                isFiserv
                  ? getFiservFieldLabel("bank_account_number")
                  : "Account number"
              }
              name="accountNumber"
              type="password"
              value={values.accountNumber}
              onChange={(value) => setFieldValue("accountNumber", value)}
              onBlur={() => handleBlur("accountNumber")}
              placeholder="Enter account number"
              required
              error={
                touchedFields.accountNumber
                  ? mergedFieldErrors.accountNumber
                  : null
              }
              inputMode="numeric"
              autoComplete="off"
            />

            <PublicFormField
              label="Confirm account number"
              name="confirmAccountNumber"
              type="password"
              value={values.confirmAccountNumber}
              onChange={(value) => setFieldValue("confirmAccountNumber", value)}
              onBlur={() => handleBlur("confirmAccountNumber")}
              placeholder="Re-enter account number"
              required
              error={
                touchedFields.confirmAccountNumber
                  ? mergedFieldErrors.confirmAccountNumber
                  : null
              }
              inputMode="numeric"
              autoComplete="off"
            />
          </div>

          <div className="mt-8 hidden items-center justify-between border-t border-[#EEF2F6] pt-6 lg:flex">
            <button
              type="submit"
              className={`order-2 flex h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold text-white transition-all ${
                isPending
                  ? "bg-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.20)]"
                  : "bg-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
              }`}
              disabled={isPending}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={2} />
                  Saving...
                </>
              ) : (
                <>
                  Save and continue
                  <ArrowRight className="size-4" strokeWidth={2} />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onBackToProcessing}
              className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>
      </form>

      <PublicFormStickyActionBar
        formId="public-form-bank"
        submitLabel="Save and continue"
        pendingLabel="Saving..."
        showBack
        onBack={onBackToProcessing}
        isPending={isPending}
      />
    </>
  );
}
