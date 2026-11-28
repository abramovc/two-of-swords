"use client";

import { isPacketCompletionContextKey } from "@/modules/online-forms/public-paths";

import {
  type FormEvent,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";

import { PublicFormField } from "@/components/online-forms/public-form-field";
import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import {
  savePublicSubmissionSessionProcessingProfile,
  type SavePublicSubmissionSessionProcessingProfileState,
} from "@/modules/online-forms/actions";
import {
  getStandardFieldLabel,
  getStandardFieldOptions,
  getStandardPublicFormFieldNamesByValidationGroup,
  getStandardRequiredPublicFormFieldNames,
} from "@/modules/applications/standard-pre-application-field-contract";
import {
  validateStandardPublicField,
  validateStandardPublicSection,
} from "@/modules/applications/standard-pre-application-field-validation";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS,
  FISERV_DELIVERY_TIMEFRAME_OPTIONS,
  FISERV_REFUND_POLICY_OPTIONS,
  getFiservCompositeFieldLabel,
  getFiservFieldLabel,
  getFiservPublicFormFieldNamesByValidationGroup,
  getFiservRequiredPublicFormFieldNames,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  validateFiservPublicField,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";

type ProcessingFormFieldName =
  | "monthlyVolume"
  | "averageTicket"
  | "highestTicket"
  | "cardPresent"
  | "cardNotPresent"
  | "motoKeyed"
  | "productsServices"
  | "refundPolicy"
  | "fulfillmentTiming"
  | "previousProcessor"
  | "reasonForSwitch"
  | "chargebackHistory"
  | "usesTppCardholderData"
  | "cardPresentSwipedInPerson"
  | "keyed"
  | "mailTelephoneOrder"
  | "internetEcommerce"
  | "grossMonthlySalesVolume"
  | "highestTicketAmount"
  | "reasonForLeavingProcessor"
  | "hasRecurringBilling"
  | "averageTransactionToDeliveryTimeframe"
  | "requiresCustomerDeposit"
  | "depositPercentageRequired"
  | "refundPolicyType"
  | "cardAcceptanceMethod"
  | "currentlyProcessesCreditCards"
  | "currentProcessor";

type ProcessingFormValues = Record<ProcessingFormFieldName, string>;

type PublicFormProcessingStepProps = {
  formSlug: string;
  packetPackage: string;
  currentSession: {
    autosaveData: Record<string, unknown>;
  };
  showSavedMessage: boolean;
  onBackToOwners: () => void;
  onSaved: (autosaveData: Record<string, unknown>) => void;
};

const INITIAL_STATE: SavePublicSubmissionSessionProcessingProfileState = {
  formError: null,
  fieldErrors: {},
};

const REQUIRED_FIELDS: ProcessingFormFieldName[] = [
  "monthlyVolume",
  "averageTicket",
  "highestTicket",
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
  "productsServices",
  "refundPolicy",
  "fulfillmentTiming",
  "usesTppCardholderData",
];
const REQUIRED_STANDARD_FIELDS = getStandardRequiredPublicFormFieldNames(
  "processing",
) as ProcessingFormFieldName[];

const AMOUNT_FIELDS: ProcessingFormFieldName[] = [
  "monthlyVolume",
  "averageTicket",
  "highestTicket",
];
const FISERV_AMOUNT_FIELDS = getFiservPublicFormFieldNamesByValidationGroup(
  "processing",
  "amount",
) as ProcessingFormFieldName[];
const PERCENTAGE_FIELDS: ProcessingFormFieldName[] = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
];
const STANDARD_PERCENTAGE_FIELDS =
  getStandardPublicFormFieldNamesByValidationGroup(
    "processing",
    "paymentMix",
  ) as ProcessingFormFieldName[];
const FISERV_PERCENTAGE_FIELDS = getFiservPublicFormFieldNamesByValidationGroup(
  "processing",
  "paymentMix",
) as ProcessingFormFieldName[];
const PAYMENT_MIX_FIELDS: ProcessingFormFieldName[] = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
];
const FISERV_PAYMENT_MIX_FIELDS =
  getFiservPublicFormFieldNamesByValidationGroup(
    "processing",
    "paymentMix",
  ) as ProcessingFormFieldName[];
const PAYMENT_MIX_TOTAL_ERROR = "Payment mix must total 100%.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getProcessingValue(
  processingData: Record<string, unknown>,
  field: ProcessingFormFieldName,
) {
  const value = processingData[field];
  return typeof value === "string" ? value : "";
}

function getInitialValues(
  currentSession: PublicFormProcessingStepProps["currentSession"],
  packetPackage: string,
): ProcessingFormValues {
  const processingData = isRecord(currentSession.autosaveData.processing)
    ? currentSession.autosaveData.processing
    : {};
  const fiservProcessing =
    packetPackage === "fiserv"
      ? getFiservDraftData(currentSession.autosaveData).processing
      : null;

  return {
    monthlyVolume: getProcessingValue(processingData, "monthlyVolume"),
    averageTicket: getProcessingValue(processingData, "averageTicket"),
    highestTicket: getProcessingValue(processingData, "highestTicket"),
    cardPresent: getProcessingValue(processingData, "cardPresent"),
    cardNotPresent: getProcessingValue(processingData, "cardNotPresent"),
    motoKeyed: getProcessingValue(processingData, "motoKeyed"),
    productsServices: getProcessingValue(processingData, "productsServices"),
    refundPolicy: getProcessingValue(processingData, "refundPolicy"),
    fulfillmentTiming: getProcessingValue(processingData, "fulfillmentTiming"),
    previousProcessor: getProcessingValue(processingData, "previousProcessor"),
    reasonForSwitch: getProcessingValue(processingData, "reasonForSwitch"),
    chargebackHistory: getProcessingValue(processingData, "chargebackHistory"),
    usesTppCardholderData: getProcessingValue(
      processingData,
      "usesTppCardholderData",
    ),
    cardPresentSwipedInPerson:
      fiservProcessing?.saleTransactionMethod.cardPresentSwipedInPerson ??
      getProcessingValue(processingData, "cardPresentSwipedInPerson"),
    keyed:
      fiservProcessing?.saleTransactionMethod.keyed ??
      getProcessingValue(processingData, "keyed"),
    mailTelephoneOrder:
      fiservProcessing?.saleTransactionMethod.mailTelephoneOrder ??
      getProcessingValue(processingData, "mailTelephoneOrder"),
    internetEcommerce:
      fiservProcessing?.saleTransactionMethod.internetEcommerce ??
      getProcessingValue(processingData, "internetEcommerce"),
    grossMonthlySalesVolume:
      fiservProcessing?.grossMonthlySalesVolume ??
      getProcessingValue(processingData, "grossMonthlySalesVolume"),
    cardAcceptanceMethod: fiservProcessing?.cardAcceptanceMethod ?? "",
    highestTicketAmount:
      fiservProcessing?.highestTicketAmount ??
      getProcessingValue(processingData, "highestTicketAmount"),
    reasonForLeavingProcessor: getProcessingValue(
      processingData,
      "reasonForLeavingProcessor",
    ),
    hasRecurringBilling: getProcessingValue(processingData, "hasRecurringBilling"),
    averageTransactionToDeliveryTimeframe:
      fiservProcessing?.averageTransactionToDeliveryTimeframe ??
      getProcessingValue(
        processingData,
        "averageTransactionToDeliveryTimeframe",
      ),
    requiresCustomerDeposit: getProcessingValue(
      processingData,
      "requiresCustomerDeposit",
    ),
    depositPercentageRequired: getProcessingValue(
      processingData,
      "depositPercentageRequired",
    ),
    refundPolicyType:
      fiservProcessing?.refundPolicyType ??
      getProcessingValue(processingData, "refundPolicyType"),
    currentlyProcessesCreditCards:
      fiservProcessing?.currentlyProcessesCreditCards === null ||
      fiservProcessing?.currentlyProcessesCreditCards === undefined
        ? ""
        : String(fiservProcessing.currentlyProcessesCreditCards),
    currentProcessor: fiservProcessing?.currentProcessor ?? "",
  };
}

function isNumericishAmount(value: string) {
  const normalizedValue = value.replace(/[$,\s]/g, "");

  return /^\d+(\.\d{1,2})?$/.test(normalizedValue);
}

function isValidPercentage(value: string) {
  if (!/^\d{1,3}$/.test(value)) {
    return false;
  }

  const numericValue = Number(value);

  return numericValue >= 0 && numericValue <= 100;
}

function getPaymentMixPercentValue(value: string) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return 0;
  }

  return Number(trimmedValue);
}

function getClientFieldError(
  field: ProcessingFormFieldName,
  value: string,
  requiredFields: ProcessingFormFieldName[],
  isFiserv: boolean,
  fiservContractVersion: FiservApplicationFieldContractVersion,
  values: ProcessingFormValues,
): string | null {
  const paymentMixFields = isFiserv
    ? FISERV_PAYMENT_MIX_FIELDS
    : PAYMENT_MIX_FIELDS;

  if (paymentMixFields.includes(field) && !value.trim()) {
    return null;
  }

  if (isFiserv) {
    return validateFiservPublicField({
      section: "processing",
      fieldName: field,
      value,
      values,
      contractVersion: fiservContractVersion,
    });
  }

  if (requiredFields === REQUIRED_STANDARD_FIELDS) {
    return validateStandardPublicField({
      section: "processing",
      fieldName: field,
      value,
    });
  }

  if (requiredFields.includes(field) && !value.trim()) {
    return "This field is required.";
  }

  const amountFields = isFiserv ? FISERV_AMOUNT_FIELDS : AMOUNT_FIELDS;
  const percentageFields = isFiserv
    ? FISERV_PERCENTAGE_FIELDS
    : PERCENTAGE_FIELDS;

  if (
    amountFields.includes(field) &&
    value.trim() &&
    !isNumericishAmount(value)
  ) {
    return "Enter a numeric amount.";
  }

  if (
    percentageFields.includes(field) &&
    value.trim() &&
    !isValidPercentage(value)
  ) {
    return "Enter a percentage from 0 to 100.";
  }

  if (
    isFiserv &&
    field === "depositPercentageRequired" &&
    values.requiresCustomerDeposit === "Yes" &&
    (!value.trim() || Number(value) <= 0)
  ) {
    return "Enter a deposit percentage greater than 0 and up to 100.";
  }

  return null;
}

function getPaymentMixTotalError(
  values: ProcessingFormValues,
  isFiserv: boolean,
) {
  const paymentMixFields = isFiserv
    ? FISERV_PAYMENT_MIX_FIELDS
    : PAYMENT_MIX_FIELDS;
  const hasOnlyBlankOrValidPercentages = paymentMixFields.every((field) => {
    const value = values[field].trim();

    return !value || isValidPercentage(value);
  });

  if (!hasOnlyBlankOrValidPercentages) {
    return null;
  }

  const total = paymentMixFields.reduce(
    (currentTotal, field) =>
      currentTotal + getPaymentMixPercentValue(values[field]),
    0,
  );

  return total === 100 ? null : PAYMENT_MIX_TOTAL_ERROR;
}

function getPaymentMixTotalFieldErrors(
  values: ProcessingFormValues,
  isFiserv: boolean,
) {
  const paymentMixTotalError = getPaymentMixTotalError(values, isFiserv);

  if (!paymentMixTotalError) {
    return {};
  }

  const paymentMixFields = isFiserv
    ? FISERV_PAYMENT_MIX_FIELDS
    : PAYMENT_MIX_FIELDS;

  return paymentMixFields.reduce<
    Partial<Record<ProcessingFormFieldName, string>>
  >(
    (currentErrors, field) => ({
      ...currentErrors,
      [field]: paymentMixTotalError,
    }),
    {},
  );
}

function PublicFormSelectField({
  label,
  name,
  value,
  options,
  onChange,
  onBlur,
  required = false,
  helpText,
  error,
}: {
  label: string;
  name: string;
  value: string;
  options: readonly (string | { value: string; label: string })[];
  onChange: (value: string) => void;
  onBlur?: () => void;
  required?: boolean;
  helpText?: string;
  error?: string | null;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={name} className="text-[13px] font-medium text-[#536170]">
        {label}
        {required ? <span className="ml-0.5 text-[#E5484D]">*</span> : null}
      </label>
      <select
        id={name}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className={`h-[44px] w-full rounded-xl border bg-white px-3.5 text-[14px] text-[#172033] transition-all focus:outline-none focus:ring-2 sm:h-[42px] ${
          error
            ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
            : "border-[#DCE3EA] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
        }`}
      >
        <option value="">Select...</option>
        {options.map((option) => (
          <option
            key={typeof option === "string" ? option : option.value}
            value={typeof option === "string" ? option : option.value}
          >
            {typeof option === "string" ? option : option.label}
          </option>
        ))}
      </select>
      {helpText && !error ? (
        <p className="text-[11.5px] text-[#7A8696]">{helpText}</p>
      ) : null}
      {error ? <p className="text-[11.5px] text-[#E5484D]">{error}</p> : null}
    </div>
  );
}

export function PublicFormProcessingStep({
  formSlug,
  packetPackage,
  currentSession,
  showSavedMessage,
  onBackToOwners,
  onSaved,
}: PublicFormProcessingStepProps) {
  const isStandardPreApplication = packetPackage === "pre_application";
  const isFiserv = packetPackage === "fiserv";
  const fiservContractVersion = isFiserv
    ? getFiservApplicationFieldContractVersion(currentSession.autosaveData)
    : "legacy";
  const fieldLabel = (id: string) =>
    getFiservFieldLabel(id, fiservContractVersion === 3 ? 3 : undefined);
  const usesModernFiservProcessing = usesModernFiservProcessingContract(
    fiservContractVersion,
  );
  const requiredFields = isStandardPreApplication
    ? REQUIRED_STANDARD_FIELDS
    : isFiserv
      ? (getFiservRequiredPublicFormFieldNames("processing", {
          contractVersion: fiservContractVersion,
        }) as ProcessingFormFieldName[])
      : REQUIRED_FIELDS;
  const initialValues = useMemo(
    () => getInitialValues(currentSession, packetPackage),
    [currentSession, packetPackage],
  );
  const [state, formAction, isPending] = useActionState(
    savePublicSubmissionSessionProcessingProfile,
    INITIAL_STATE,
  );
  const lastHandledSavedAtRef = useRef<string | null>(null);
  const [values, setValues] = useState<ProcessingFormValues>(initialValues);
  const [touchedFields, setTouchedFields] = useState<
    Partial<Record<ProcessingFormFieldName, boolean>>
  >({});
  const [clientFieldErrors, setClientFieldErrors] = useState<
    Partial<Record<ProcessingFormFieldName, string | null>>
  >({});

  useEffect(() => {
    setValues(initialValues);
  }, [initialValues]);

  useEffect(() => {
    if (!state.saved || !state.savedAt || !state.autosaveData) {
      return;
    }

    if (lastHandledSavedAtRef.current === state.savedAt) {
      return;
    }

    lastHandledSavedAtRef.current = state.savedAt;
    onSaved(state.autosaveData);
  }, [state.autosaveData, state.saved, state.savedAt, onSaved]);

  const mergedFieldErrors = {
    ...clientFieldErrors,
    ...state.fieldErrors,
  };

  const setFieldValue = (field: ProcessingFormFieldName, value: string) => {
    const percentageFields = isFiserv
      ? usesModernFiservProcessing
        ? []
        : FISERV_PERCENTAGE_FIELDS
      : isStandardPreApplication
        ? STANDARD_PERCENTAGE_FIELDS
        : PERCENTAGE_FIELDS;
    const nextValue = percentageFields.includes(field)
      ? value.replace(/\D/g, "")
      : value;
    const nextValues = {
      ...values,
      [field]: nextValue,
      ...(field === "requiresCustomerDeposit" && nextValue === "No"
        ? { depositPercentageRequired: "0" }
        : {}),
      ...(field === "currentlyProcessesCreditCards" && nextValue === "false"
        ? { currentProcessor: "" }
        : {}),
    };

    setValues(nextValues);

    if (touchedFields[field]) {
      setClientFieldErrors((currentErrors) => ({
        ...currentErrors,
        [field]: getClientFieldError(
          field,
          nextValue,
          requiredFields,
          isFiserv,
          fiservContractVersion,
          nextValues,
        ),
      }));
    }
  };

  const handleBlur = (field: ProcessingFormFieldName) => {
    setTouchedFields((currentTouchedFields) => ({
      ...currentTouchedFields,
      [field]: true,
    }));
    setClientFieldErrors((currentErrors) => ({
      ...currentErrors,
      [field]: getClientFieldError(
        field,
        values[field],
        requiredFields,
        isFiserv,
        fiservContractVersion,
        values,
      ),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    const touchedFieldNames = [
      ...requiredFields,
      ...(usesModernFiservProcessing && values.currentlyProcessesCreditCards === "true"
        ? (["currentProcessor"] as ProcessingFormFieldName[])
        : []),
    ];
    const nextTouchedFields = touchedFieldNames.reduce<
      Partial<Record<ProcessingFormFieldName, boolean>>
    >(
      (currentTouchedFields, field) => ({
        ...currentTouchedFields,
        [field]: true,
      }),
      {},
    );
    const nextClientFieldErrors = isFiserv
      ? (validateFiservPublicSection({
          section: "processing",
          values,
          contractVersion: fiservContractVersion,
        }).fieldErrors as Partial<Record<ProcessingFormFieldName, string | null>>)
      : isStandardPreApplication
        ? (validateStandardPublicSection({
            section: "processing",
            values,
          }).fieldErrors as Partial<Record<ProcessingFormFieldName, string | null>>)
        : {
            ...Object.keys(values).reduce<
              Partial<Record<ProcessingFormFieldName, string | null>>
            >((currentErrors, fieldName) => {
              const field = fieldName as ProcessingFormFieldName;

              return {
                ...currentErrors,
                [field]: getClientFieldError(
                  field,
                  values[field],
                  requiredFields,
                  isFiserv,
                  fiservContractVersion,
                  values,
                ),
              };
            }, {}),
            ...getPaymentMixTotalFieldErrors(values, isFiserv),
          };
    const hasErrors = Object.values(nextClientFieldErrors).some(Boolean);

    setTouchedFields(nextTouchedFields);
    setClientFieldErrors(nextClientFieldErrors);

    if (hasErrors) {
      event.preventDefault();
    }
  };

  return (
    <>
      <form
        id="public-form-processing"
        action={formAction}
        onSubmit={handleSubmit}
        noValidate
      >
        <input type="hidden" name="slug" value={formSlug} />
        {isPacketCompletionContextKey(formSlug) ? (
          <input
            type="hidden"
            name="expectedAutosaveData"
            value={JSON.stringify(currentSession.autosaveData)}
          />
        ) : null}

        <div className="p-5 sm:p-6">
          <div className="mb-6">
            <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
              Processing information
            </h2>
            <p className="text-[13px] text-[#536170]">
              Review any information your agent started and complete the
              remaining fields.
            </p>
          </div>

          {showSavedMessage ? (
            <div className="mb-5 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
              <p className="text-[14px] font-semibold text-[#172033]">
                Processing information saved
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
                Your processing profile was saved to this application session.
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

          <div className="mb-6">
            <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
              Volume and ticket size
            </h3>
            {isFiserv ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PublicFormField
                  label={fieldLabel("gross_monthly_sales_volume")}
                  name="grossMonthlySalesVolume"
                  value={values.grossMonthlySalesVolume}
                  onChange={(value) =>
                    setFieldValue("grossMonthlySalesVolume", value)
                  }
                  onBlur={() => handleBlur("grossMonthlySalesVolume")}
                  placeholder="e.g. $540,000"
                  required
                  inputMode="decimal"
                  error={
                    touchedFields.grossMonthlySalesVolume
                      ? mergedFieldErrors.grossMonthlySalesVolume
                      : null
                  }
                />
                {usesModernFiservProcessing ? (
                  <PublicFormField
                    label={fieldLabel("processing_average_ticket")}
                    name="averageTicket"
                    value={values.averageTicket}
                    onChange={(value) => setFieldValue("averageTicket", value)}
                    onBlur={() => handleBlur("averageTicket")}
                    placeholder="e.g. $85"
                    required
                    inputMode="decimal"
                    error={
                      touchedFields.averageTicket
                        ? mergedFieldErrors.averageTicket
                        : null
                    }
                  />
                ) : null}
                <PublicFormField
                  label={fieldLabel("highest_ticket_amount")}
                  name="highestTicketAmount"
                  value={values.highestTicketAmount}
                  onChange={(value) =>
                    setFieldValue("highestTicketAmount", value)
                  }
                  onBlur={() => handleBlur("highestTicketAmount")}
                  placeholder="e.g. $500"
                  required
                  inputMode="decimal"
                  error={
                    touchedFields.highestTicketAmount
                      ? mergedFieldErrors.highestTicketAmount
                      : null
                  }
                />
              </div>
            ) : (
              <div className="space-y-4">
                <PublicFormField
                  label={
                    isStandardPreApplication
                      ? getStandardFieldLabel("processing_monthly_volume")
                      : "Average Monthly Card Volume"
                  }
                  name="monthlyVolume"
                  value={values.monthlyVolume}
                  onChange={(value) => setFieldValue("monthlyVolume", value)}
                  onBlur={() => handleBlur("monthlyVolume")}
                  placeholder="e.g. $45,000"
                  required
                  helpText="Your expected monthly card sales"
                  inputMode="decimal"
                  error={
                    touchedFields.monthlyVolume
                      ? mergedFieldErrors.monthlyVolume
                      : null
                  }
                />

                <div
                  className={`grid grid-cols-1 gap-4 ${
                    isStandardPreApplication ? "" : "sm:grid-cols-2"
                  }`}
                >
                  <PublicFormField
                    label={
                      isStandardPreApplication
                        ? getStandardFieldLabel("processing_average_ticket")
                        : "Average Transaction Amount"
                    }
                    name="averageTicket"
                    value={values.averageTicket}
                    onChange={(value) => setFieldValue("averageTicket", value)}
                    onBlur={() => handleBlur("averageTicket")}
                    placeholder="e.g. $85"
                    required
                    helpText="Typical transaction amount"
                    inputMode="decimal"
                    error={
                      touchedFields.averageTicket
                        ? mergedFieldErrors.averageTicket
                        : null
                    }
                  />
                  {!isStandardPreApplication ? (
                    <PublicFormField
                      label="Highest expected ticket"
                      name="highestTicket"
                      value={values.highestTicket}
                      onChange={(value) =>
                        setFieldValue("highestTicket", value)
                      }
                      onBlur={() => handleBlur("highestTicket")}
                      placeholder="e.g. $500"
                      required
                      helpText="Largest single transaction"
                      inputMode="decimal"
                      error={
                        touchedFields.highestTicket
                          ? mergedFieldErrors.highestTicket
                          : null
                      }
                    />
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div className="mb-6 border-t border-[#EEF2F6] pt-5">
            <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
              {usesModernFiservProcessing ? "Payment acceptance" : "Payment mix"}
            </h3>
            {!usesModernFiservProcessing ? (
              <p className="mb-4 text-[12px] text-[#7A8696]">
                Enter the percentage mix for each channel. The total must equal
                100%.
              </p>
            ) : null}
            {usesModernFiservProcessing ? (
              <PublicFormSelectField
                label={fieldLabel("card_acceptance_method")}
                name="cardAcceptanceMethod"
                value={values.cardAcceptanceMethod}
                options={FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS}
                onChange={(value) =>
                  setFieldValue("cardAcceptanceMethod", value)
                }
                onBlur={() => handleBlur("cardAcceptanceMethod")}
                required
                helpText="Choose the option that best describes how you normally accept payments."
                error={
                  touchedFields.cardAcceptanceMethod
                    ? mergedFieldErrors.cardAcceptanceMethod
                    : null
                }
              />
            ) : isFiserv ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PublicFormField
                  label={getFiservCompositeFieldLabel(
                    "sale_transaction_method",
                    "cardPresentSwipedInPerson",
                  )}
                  name="cardPresentSwipedInPerson"
                  value={values.cardPresentSwipedInPerson}
                  onChange={(value) =>
                    setFieldValue("cardPresentSwipedInPerson", value)
                  }
                  onBlur={() => handleBlur("cardPresentSwipedInPerson")}
                  placeholder="60"
                  required
                  inputMode="numeric"
                  error={
                    touchedFields.cardPresentSwipedInPerson
                      ? mergedFieldErrors.cardPresentSwipedInPerson
                      : null
                  }
                />
                <PublicFormField
                  label={getFiservCompositeFieldLabel(
                    "sale_transaction_method",
                    "keyed",
                  )}
                  name="keyed"
                  value={values.keyed}
                  onChange={(value) => setFieldValue("keyed", value)}
                  onBlur={() => handleBlur("keyed")}
                  placeholder="10"
                  required
                  inputMode="numeric"
                  error={touchedFields.keyed ? mergedFieldErrors.keyed : null}
                />
                <PublicFormField
                  label={getFiservCompositeFieldLabel(
                    "sale_transaction_method",
                    "mailTelephoneOrder",
                  )}
                  name="mailTelephoneOrder"
                  value={values.mailTelephoneOrder}
                  onChange={(value) =>
                    setFieldValue("mailTelephoneOrder", value)
                  }
                  onBlur={() => handleBlur("mailTelephoneOrder")}
                  placeholder="10"
                  required
                  inputMode="numeric"
                  error={
                    touchedFields.mailTelephoneOrder
                      ? mergedFieldErrors.mailTelephoneOrder
                      : null
                  }
                />
                <PublicFormField
                  label={getFiservCompositeFieldLabel(
                    "sale_transaction_method",
                    "internetEcommerce",
                  )}
                  name="internetEcommerce"
                  value={values.internetEcommerce}
                  onChange={(value) =>
                    setFieldValue("internetEcommerce", value)
                  }
                  onBlur={() => handleBlur("internetEcommerce")}
                  placeholder="20"
                  required
                  inputMode="numeric"
                  error={
                    touchedFields.internetEcommerce
                      ? mergedFieldErrors.internetEcommerce
                      : null
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <PublicFormField
                  label={
                    isStandardPreApplication
                      ? getStandardFieldLabel("processing_card_present")
                      : "Card-present"
                  }
                  name="cardPresent"
                  value={values.cardPresent}
                  onChange={(value) => setFieldValue("cardPresent", value)}
                  onBlur={() => handleBlur("cardPresent")}
                  placeholder="70"
                  required
                  helpText="% of in-person transactions"
                  inputMode="numeric"
                  error={
                    touchedFields.cardPresent
                      ? mergedFieldErrors.cardPresent
                      : null
                  }
                />
                <PublicFormField
                  label={
                    isStandardPreApplication
                      ? getStandardFieldLabel("processing_card_not_present")
                      : "E-commerce / online"
                  }
                  name="cardNotPresent"
                  value={values.cardNotPresent}
                  onChange={(value) => setFieldValue("cardNotPresent", value)}
                  onBlur={() => handleBlur("cardNotPresent")}
                  placeholder="30"
                  required
                  helpText="% of online transactions"
                  inputMode="numeric"
                  error={
                    touchedFields.cardNotPresent
                      ? mergedFieldErrors.cardNotPresent
                      : null
                  }
                />
                <PublicFormField
                  label={
                    isStandardPreApplication
                      ? getStandardFieldLabel("processing_moto_keyed")
                      : "MOTO / keyed"
                  }
                  name="motoKeyed"
                  value={values.motoKeyed}
                  onChange={(value) => setFieldValue("motoKeyed", value)}
                  onBlur={() => handleBlur("motoKeyed")}
                  placeholder="0"
                  required
                  helpText="% of mail/phone/keyed transactions"
                  inputMode="numeric"
                  error={
                    touchedFields.motoKeyed ? mergedFieldErrors.motoKeyed : null
                  }
                />
              </div>
            )}
          </div>

          <div className="mb-6 border-t border-[#EEF2F6] pt-5">
            <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
              Business operations
            </h3>
            {isFiserv ? (
              <div className="space-y-4">
                {usesModernFiservProcessing ? (
                  <>
                    <fieldset
                      className="space-y-2"
                      aria-invalid={Boolean(
                        touchedFields.currentlyProcessesCreditCards &&
                          mergedFieldErrors.currentlyProcessesCreditCards,
                      )}
                      aria-describedby={
                        touchedFields.currentlyProcessesCreditCards &&
                        mergedFieldErrors.currentlyProcessesCreditCards
                          ? "currently-processes-credit-cards-error"
                          : undefined
                      }
                    >
                      <legend className="text-[13px] font-medium text-[#536170]">
                        {fieldLabel(
                          "currently_processing_credit_cards",
                        )}
                        <span className="ml-0.5 text-[#E5484D]">*</span>
                      </legend>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { value: "true", label: "Yes" },
                          { value: "false", label: "No" },
                        ].map((option) => {
                          const isSelected =
                            values.currentlyProcessesCreditCards ===
                            option.value;
                          const optionId = `currently-processes-credit-cards-${option.value}`;

                          return (
                            <label
                              key={option.value}
                              htmlFor={optionId}
                              className={`flex h-[42px] cursor-pointer items-center justify-center rounded-xl border px-3 text-[14px] font-medium transition-colors ${
                                isSelected
                                  ? "border-[#0F766E] bg-[#EAF6F4] text-[#0B5E59]"
                                  : "border-[#DCE3EA] bg-white text-[#3B4A5C] hover:bg-[#F5F7F9]"
                              }`}
                            >
                              <input
                                id={optionId}
                                className="sr-only"
                                type="radio"
                                name="currentlyProcessesCreditCards"
                                value={option.value}
                                checked={isSelected}
                                onChange={() =>
                                  setFieldValue(
                                    "currentlyProcessesCreditCards",
                                    option.value,
                                  )
                                }
                                onBlur={() =>
                                  handleBlur("currentlyProcessesCreditCards")
                                }
                                required
                              />
                              {option.label}
                            </label>
                          );
                        })}
                      </div>
                      {touchedFields.currentlyProcessesCreditCards &&
                      mergedFieldErrors.currentlyProcessesCreditCards ? (
                        <p
                          id="currently-processes-credit-cards-error"
                          className="text-[11.5px] text-[#E5484D]"
                          role="alert"
                        >
                          {mergedFieldErrors.currentlyProcessesCreditCards}
                        </p>
                      ) : null}
                    </fieldset>

                    {values.currentlyProcessesCreditCards === "true" ? (
                      <PublicFormField
                        label={fieldLabel("current_processor")}
                        name="currentProcessor"
                        value={values.currentProcessor}
                        onChange={(value) =>
                          setFieldValue("currentProcessor", value)
                        }
                        onBlur={() => handleBlur("currentProcessor")}
                        required
                        error={
                          touchedFields.currentProcessor
                            ? mergedFieldErrors.currentProcessor
                            : null
                        }
                      />
                    ) : null}
                  </>
                ) : null}

                <PublicFormSelectField
                  label={fieldLabel(
                    "transaction_to_delivery_timeframe",
                  )}
                  name="averageTransactionToDeliveryTimeframe"
                  value={values.averageTransactionToDeliveryTimeframe}
                  options={FISERV_DELIVERY_TIMEFRAME_OPTIONS}
                  onChange={(value) =>
                    setFieldValue(
                      "averageTransactionToDeliveryTimeframe",
                      value,
                    )
                  }
                  onBlur={() =>
                    handleBlur("averageTransactionToDeliveryTimeframe")
                  }
                  required
                  error={
                    touchedFields.averageTransactionToDeliveryTimeframe
                      ? mergedFieldErrors.averageTransactionToDeliveryTimeframe
                      : null
                  }
                />

                <PublicFormSelectField
                  label={fieldLabel("refund_policy_type")}
                  name="refundPolicyType"
                  value={values.refundPolicyType}
                  options={FISERV_REFUND_POLICY_OPTIONS}
                  onChange={(value) => setFieldValue("refundPolicyType", value)}
                  onBlur={() => handleBlur("refundPolicyType")}
                  required
                  error={
                    touchedFields.refundPolicyType
                      ? mergedFieldErrors.refundPolicyType
                      : null
                  }
                />
              </div>
            ) : (
              <div className="space-y-4">
                {!isStandardPreApplication ? (
                  <>
                    <PublicFormField
                      label="Products or services sold"
                      name="productsServices"
                      value={values.productsServices}
                      onChange={(value) =>
                        setFieldValue("productsServices", value)
                      }
                      onBlur={() => handleBlur("productsServices")}
                      placeholder="e.g. Specialty coffee, food, retail merchandise"
                      required
                      error={
                        touchedFields.productsServices
                          ? mergedFieldErrors.productsServices
                          : null
                      }
                    />

                    <PublicFormField
                      label="Refund policy"
                      name="refundPolicy"
                      value={values.refundPolicy}
                      onChange={(value) => setFieldValue("refundPolicy", value)}
                      onBlur={() => handleBlur("refundPolicy")}
                      placeholder="e.g. Refunds accepted within 30 days"
                      required
                      error={
                        touchedFields.refundPolicy
                          ? mergedFieldErrors.refundPolicy
                          : null
                      }
                    />
                  </>
                ) : null}

                {isStandardPreApplication ? (
                  <PublicFormSelectField
                    label={getStandardFieldLabel(
                      "processing_fulfillment_timing",
                    )}
                    name="fulfillmentTiming"
                    value={values.fulfillmentTiming}
                    onChange={(value) =>
                      setFieldValue("fulfillmentTiming", value)
                    }
                    onBlur={() => handleBlur("fulfillmentTiming")}
                    options={getStandardFieldOptions(
                      "processing_fulfillment_timing",
                    )}
                    required
                    error={
                      touchedFields.fulfillmentTiming
                        ? mergedFieldErrors.fulfillmentTiming
                        : null
                    }
                  />
                ) : (
                  <>
                    <PublicFormField
                      label="On average, Products / Services are delivered in:"
                      name="fulfillmentTiming"
                      value={values.fulfillmentTiming}
                      onChange={(value) =>
                        setFieldValue("fulfillmentTiming", value)
                      }
                      onBlur={() => handleBlur("fulfillmentTiming")}
                      placeholder="e.g. Same day / in-store"
                      required
                      helpText="When products/services are delivered"
                      error={
                        touchedFields.fulfillmentTiming
                          ? mergedFieldErrors.fulfillmentTiming
                          : null
                      }
                    />

                    <div className="space-y-2">
                      <label className="text-[13px] font-medium text-[#536170]">
                        Do you use any third party provider (TPP) to store,
                        process, or transmit credit cards?
                        <span className="ml-0.5 text-[#E5484D]">*</span>
                      </label>
                      <input
                        type="hidden"
                        name="usesTppCardholderData"
                        value={values.usesTppCardholderData}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        {["Yes", "No"].map((option) => {
                          const isSelected =
                            values.usesTppCardholderData === option;

                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() =>
                                setFieldValue("usesTppCardholderData", option)
                              }
                              onBlur={() =>
                                handleBlur("usesTppCardholderData")
                              }
                              aria-pressed={isSelected}
                              className={`h-[42px] rounded-xl border px-3 text-[14px] font-medium transition-colors ${
                                isSelected
                                  ? "border-[#0F766E] bg-[#EAF6F4] text-[#0B5E59]"
                                  : "border-[#DCE3EA] bg-white text-[#3B4A5C] hover:bg-[#F5F7F9]"
                              }`}
                            >
                              {option}
                            </button>
                          );
                        })}
                      </div>
                      {touchedFields.usesTppCardholderData &&
                      mergedFieldErrors.usesTppCardholderData ? (
                        <p className="text-[11.5px] text-[#E5484D]">
                          {mergedFieldErrors.usesTppCardholderData}
                        </p>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {!isStandardPreApplication && !isFiserv ? (
            <div className="border-t border-[#EEF2F6] pt-5">
              <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                Previous processing
              </h3>
              <p className="mb-4 text-[12px] text-[#7A8696]">
                Optional — if you currently accept card payments
              </p>
              <div className="space-y-4">
                <PublicFormField
                  label="Previous processor"
                  name="previousProcessor"
                  value={values.previousProcessor}
                  onChange={(value) =>
                    setFieldValue("previousProcessor", value)
                  }
                  onBlur={() => handleBlur("previousProcessor")}
                  placeholder="e.g. Square, Stripe, etc."
                  error={
                    touchedFields.previousProcessor
                      ? mergedFieldErrors.previousProcessor
                      : null
                  }
                />

                <PublicFormField
                  label="Reason for switching"
                  name="reasonForSwitch"
                  value={values.reasonForSwitch}
                  onChange={(value) => setFieldValue("reasonForSwitch", value)}
                  onBlur={() => handleBlur("reasonForSwitch")}
                  placeholder="e.g. Better pricing and support"
                  error={
                    touchedFields.reasonForSwitch
                      ? mergedFieldErrors.reasonForSwitch
                      : null
                  }
                />

                <PublicFormField
                  label="Chargeback history"
                  name="chargebackHistory"
                  value={values.chargebackHistory}
                  onChange={(value) =>
                    setFieldValue("chargebackHistory", value)
                  }
                  onBlur={() => handleBlur("chargebackHistory")}
                  placeholder="e.g. None in last 12 months"
                  helpText="Any chargebacks in the past 12 months"
                  error={
                    touchedFields.chargebackHistory
                      ? mergedFieldErrors.chargebackHistory
                      : null
                  }
                />
              </div>
            </div>
          ) : null}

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
              onClick={onBackToOwners}
              className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>
      </form>

      <PublicFormStickyActionBar
        formId="public-form-processing"
        submitLabel="Save and continue"
        pendingLabel="Saving..."
        showBack
        onBack={onBackToOwners}
        isPending={isPending}
      />
    </>
  );
}
