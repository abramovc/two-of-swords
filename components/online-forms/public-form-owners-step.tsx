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
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";

import { PublicFormField } from "@/components/online-forms/public-form-field";
import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import {
  getOwnerIdentityFieldSummary,
  getOwnerIdentityFieldSummaryValue,
  replaceOwnerIdentityFieldSummary,
  type PublicSubmissionOwnerIdentityFieldSummary,
} from "@/components/online-forms/public-owner-identity-summary";
import {
  savePublicSubmissionSessionOwnerIdentityField,
  savePublicSubmissionSessionOwnersInfo,
  type SavePublicSubmissionSessionOwnersInfoState,
} from "@/modules/online-forms/actions";
import {
  getStandardFieldLabel,
  getStandardFieldOptions,
  getStandardRequiredPublicFormFieldNames,
} from "@/modules/applications/standard-pre-application-field-contract";
import {
  validateStandardPublicField,
  validateStandardPublicSection,
} from "@/modules/applications/standard-pre-application-field-validation";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  FISERV_US_STATE_OPTIONS,
  getFiservFieldLabel,
  getFiservRequiredPublicFormFieldNames,
  type FiservFieldOption,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  validateFiservPublicField,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";
import {
  getFiservApplicationFieldContractVersion,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";

type OwnersFormFieldName =
  | "firstName"
  | "lastName"
  | "fullName"
  | "title"
  | "email"
  | "phone"
  | "homeAddress"
  | "city"
  | "state"
  | "zip"
  | "ownershipPct"
  | "dateOfBirth"
  | "country"
  | "ssn"
  | "hasAdditionalOwners25Pct";

type OwnersFormValues = Record<OwnersFormFieldName, string>;
type OwnerIdentityFieldName = "dateOfBirth" | "ssn";
type OwnerIdentityValues = Record<OwnerIdentityFieldName, string>;

type PublicFormOwnersStepProps = {
  formSlug: string;
  packetPackage: string;
  currentSession: {
    email: string | null;
    autosaveData: Record<string, unknown>;
  };
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
  showSavedMessage: boolean;
  onBackToBusiness: () => void;
  onProgressSaved?: (autosaveData: Record<string, unknown>, ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[]) => void;
  onSaved: (
    autosaveData: Record<string, unknown>,
    ownerIdentitySummaries?: PublicSubmissionOwnerIdentityFieldSummary[],
  ) => void;
};

const INITIAL_STATE: SavePublicSubmissionSessionOwnersInfoState = {
  formError: null,
  fieldErrors: {},
};
const FISERV_OWNER_INDEX = 0;
const INITIAL_OWNER_IDENTITY_VALUES: OwnerIdentityValues = {
  dateOfBirth: "",
  ssn: "",
};

const REQUIRED_FIELDS: OwnersFormFieldName[] = [
  "fullName",
  "title",
  "email",
  "phone",
  "homeAddress",
  "city",
  "state",
  "zip",
  "country",
  "dateOfBirth",
  "ownershipPct",
];
const REQUIRED_STANDARD_FIELDS = getStandardRequiredPublicFormFieldNames(
  "owner",
) as OwnersFormFieldName[];
const REQUIRED_FISERV_FIELDS = getFiservRequiredPublicFormFieldNames(
  "owner",
) as OwnersFormFieldName[];
const STANDARD_OWNER_IDENTITY_INDEX = 0;

type PublicSelectOption = string | FiservFieldOption;

function getSelectOptionValue(option: PublicSelectOption) {
  return typeof option === "string" ? option : option.value;
}

function getSelectOptionLabel(option: PublicSelectOption) {
  return typeof option === "string" ? option : option.label;
}

function PublicFormSelectField({
  label,
  name,
  value,
  options,
  onChange,
  onBlur,
  required = false,
  error,
}: {
  label: string;
  name: string;
  value: string;
  options: readonly PublicSelectOption[];
  onChange: (value: string) => void;
  onBlur?: () => void;
  required?: boolean;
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
            key={getSelectOptionValue(option)}
            value={getSelectOptionValue(option)}
          >
            {getSelectOptionLabel(option)}
          </option>
        ))}
      </select>
      {error ? <p className="text-[11.5px] text-[#E5484D]">{error}</p> : null}
    </div>
  );
}

function SensitiveOwnerIdentityField({
  label,
  inputId,
  value,
  onChange,
  onBlur,
  type = "text",
  inputMode,
  autoComplete,
  required = false,
  error,
  summaryValue,
}: {
  label: string;
  inputId: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  type?: "date" | "password" | "text";
  inputMode?: "numeric" | "text";
  autoComplete?: string;
  required?: boolean;
  error?: string | null;
  summaryValue?: string | null;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="text-[13px] font-medium text-[#536170]"
      >
        {label}
        {required ? <span className="ml-0.5 text-[#E5484D]">*</span> : null}
      </label>
      <input
        id={inputId}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        autoComplete={autoComplete}
        className={`h-[44px] w-full rounded-xl border px-3.5 text-[14px] text-[#172033] placeholder:text-[#94A3B8] transition-all focus:outline-none focus:ring-2 sm:h-[42px] ${
          error
            ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
            : "border-[#DCE3EA] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
        } bg-white`}
      />
      {summaryValue ? (
        <p className="flex items-center gap-1 text-[11.5px] text-[#536170]">
          <CheckCircle2 className="size-3 text-[#0A8F88]" strokeWidth={2} />
          {summaryValue}
        </p>
      ) : null}
      {error ? (
        <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
          <AlertCircle className="size-3" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getFirstOwner(autosaveData: Record<string, unknown>) {
  const owners = autosaveData.owners;

  if (Array.isArray(owners) && isRecord(owners[0])) {
    return owners[0];
  }

  return {};
}

function getOwnerValue(
  ownerData: Record<string, unknown>,
  field: OwnersFormFieldName,
) {
  const value = ownerData[field];
  return typeof value === "string" ? value : "";
}

function splitFullName(fullName: string) {
  const [firstName = "", ...lastNameParts] = fullName
    .split(/\s+/)
    .filter(Boolean);

  return {
    firstName,
    lastName: lastNameParts.join(" "),
  };
}

function getInitialValues(
  currentSession: PublicFormOwnersStepProps["currentSession"],
  packetPackage: string,
): OwnersFormValues {
  const ownerData = getFirstOwner(currentSession.autosaveData);
  const fiservDraft =
    packetPackage === "fiserv"
      ? getFiservDraftData(currentSession.autosaveData)
      : null;
  const fiservOwner = fiservDraft?.owners[0];
  const fullName = getOwnerValue(ownerData, "fullName");
  const splitName = splitFullName(fullName);

  return {
    firstName:
      fiservOwner?.firstName ??
      (getOwnerValue(ownerData, "firstName") || splitName.firstName),
    lastName:
      fiservOwner?.lastName ??
      (getOwnerValue(ownerData, "lastName") || splitName.lastName),
    fullName: getOwnerValue(ownerData, "fullName"),
    title: fiservOwner?.title ?? getOwnerValue(ownerData, "title"),
    email:
      fiservOwner?.email ||
      getOwnerValue(ownerData, "email") ||
      currentSession.email ||
      "",
    phone: fiservOwner?.phone ?? getOwnerValue(ownerData, "phone"),
    homeAddress:
      fiservOwner?.homeAddress.street ??
      getOwnerValue(ownerData, "homeAddress"),
    city: fiservOwner?.homeAddress.city ?? getOwnerValue(ownerData, "city"),
    state: fiservOwner?.homeAddress.state ?? getOwnerValue(ownerData, "state"),
    zip: fiservOwner?.homeAddress.zip ?? getOwnerValue(ownerData, "zip"),
    ownershipPct:
      fiservOwner?.ownershipPct ?? getOwnerValue(ownerData, "ownershipPct"),
    dateOfBirth:
      packetPackage === "fiserv" || packetPackage === "pre_application"
        ? ""
        : getOwnerValue(ownerData, "dateOfBirth"),
    country: getOwnerValue(ownerData, "country"),
    ssn: "",
    hasAdditionalOwners25Pct:
      fiservDraft?.ownersMeta.hasAdditionalOwners25Pct ??
      getOwnerValue(ownerData, "hasAdditionalOwners25Pct"),
  };
}

function getStandardOwnerFieldErrors(values: OwnersFormValues) {
  const fieldErrors = validateStandardPublicSection({
    section: "owner",
    values,
  }).fieldErrors as Partial<Record<OwnersFormFieldName, string | null>>;

  delete fieldErrors.dateOfBirth;

  return fieldErrors;
}

function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidOwnershipPercentage(value: string) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) {
    return false;
  }

  const numericValue = Number(value);

  return numericValue >= 0 && numericValue <= 100;
}

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function isValidDateOfBirth(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [yearText, monthText, dayText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getTime() <= Date.now()
  );
}

function getOwnerIdentityClientFieldError({
  field,
  value,
  existingSummary,
}: {
  field: OwnerIdentityFieldName;
  value: string;
  existingSummary: PublicSubmissionOwnerIdentityFieldSummary | null;
}) {
  const trimmedValue = value.trim();

  if (!trimmedValue && existingSummary) {
    return null;
  }

  if (field === "dateOfBirth") {
    if (!trimmedValue || !isValidDateOfBirth(trimmedValue)) {
      return "Enter a valid date of birth.";
    }

    return null;
  }

  if (!/^\d{9}$/.test(getDigitsOnly(trimmedValue))) {
    return "Enter a valid SSN.";
  }

  return null;
}

function getClientFieldError(
  field: OwnersFormFieldName,
  value: string,
  requiredFields: OwnersFormFieldName[],
  isFiserv: boolean,
  contractVersion: FiservApplicationFieldContractVersion,
): string | null {
  if (isFiserv) {
    return validateFiservPublicField({
      section: "owner",
      fieldName: field,
      value,
      contractVersion,
    });
  }

  if (requiredFields === REQUIRED_STANDARD_FIELDS) {
    return validateStandardPublicField({
      section: "owner",
      fieldName: field,
      value,
    });
  }

  if (requiredFields.includes(field) && !value.trim()) {
    return "This field is required.";
  }

  if (field === "email" && value.trim() && !validateEmail(value.trim())) {
    return "Please enter a valid email address.";
  }

  if (
    field === "ownershipPct" &&
    value.trim() &&
    !isValidOwnershipPercentage(value.trim())
  ) {
    return "Enter an ownership percentage from 0 to 100.";
  }

  return null;
}

export function PublicFormOwnersStep({
  formSlug,
  packetPackage,
  currentSession,
  ownerIdentitySummaries,
  showSavedMessage,
  onBackToBusiness,
  onSaved,
  onProgressSaved,
}: PublicFormOwnersStepProps) {
  const isStandardPreApplication = packetPackage === "pre_application";
  const isFiserv = packetPackage === "fiserv";
  const fiservContractVersion = isFiserv
    ? getFiservApplicationFieldContractVersion(currentSession.autosaveData)
    : "legacy";
  const usesOwnerIdentityDateOfBirth = isFiserv;
  const usesOwnerIdentitySsn = isFiserv;
  const usesOwnerIdentityBoundary =
    usesOwnerIdentityDateOfBirth || usesOwnerIdentitySsn;
  const requiredFields = isStandardPreApplication
    ? REQUIRED_STANDARD_FIELDS
    : isFiserv
      ? REQUIRED_FISERV_FIELDS
      : REQUIRED_FIELDS;
  const requiredFormFields = usesOwnerIdentityDateOfBirth
    ? requiredFields.filter((field) => field !== "dateOfBirth")
    : requiredFields;
  const initialValues = useMemo(
    () => getInitialValues(currentSession, packetPackage),
    [currentSession, packetPackage],
  );
  const [state, formAction, isPending] = useActionState(
    savePublicSubmissionSessionOwnersInfo,
    INITIAL_STATE,
  );
  const [ownerIdentitySaveState, setOwnerIdentitySaveState] =
    useState<SavePublicSubmissionSessionOwnersInfoState>(INITIAL_STATE);
  const [isOwnerIdentitySavePending, setIsOwnerIdentitySavePending] =
    useState(false);
  const lastHandledSavedAtRef = useRef<string | null>(null);
  const [values, setValues] = useState<OwnersFormValues>(initialValues);
  const [expectedAnswers, setExpectedAnswers] = useState(currentSession.autosaveData);
  const [ownerIdentityValues, setOwnerIdentityValues] =
    useState<OwnerIdentityValues>(INITIAL_OWNER_IDENTITY_VALUES);
  const [visibleOwnerIdentitySummaries, setVisibleOwnerIdentitySummaries] =
    useState(ownerIdentitySummaries);
  const [touchedFields, setTouchedFields] = useState<
    Partial<Record<OwnersFormFieldName, boolean>>
  >({});
  const [touchedOwnerIdentityFields, setTouchedOwnerIdentityFields] = useState<
    Partial<Record<OwnerIdentityFieldName, boolean>>
  >({});
  const [clientFieldErrors, setClientFieldErrors] = useState<
    Partial<Record<OwnersFormFieldName, string | null>>
  >({});
  const [ownerIdentityFieldErrors, setOwnerIdentityFieldErrors] = useState<
    Partial<Record<OwnerIdentityFieldName, string | null>>
  >({});

  useEffect(() => {
    setValues(initialValues);
    setExpectedAnswers(currentSession.autosaveData);
  }, [initialValues, currentSession.autosaveData]);

  useEffect(() => {
    setVisibleOwnerIdentitySummaries(ownerIdentitySummaries);
  }, [ownerIdentitySummaries]);

  useEffect(() => {
    if (usesOwnerIdentityBoundary) {
      return;
    }

    if (!state.saved || !state.savedAt || !state.autosaveData) {
      return;
    }

    if (lastHandledSavedAtRef.current === state.savedAt) {
      return;
    }

    lastHandledSavedAtRef.current = state.savedAt;
    onSaved(state.autosaveData);
  }, [
    usesOwnerIdentityBoundary,
    state.autosaveData,
    state.saved,
    state.savedAt,
    onSaved,
  ]);

  const activeState = usesOwnerIdentityBoundary ? ownerIdentitySaveState : state;
  const isSaving = isPending || isOwnerIdentitySavePending;
  const dateOfBirthSummary = getOwnerIdentityFieldSummary({
    summaries: visibleOwnerIdentitySummaries,
    ownerIndex: STANDARD_OWNER_IDENTITY_INDEX,
    fieldKey: "date_of_birth",
  });
  const ssnSummary = getOwnerIdentityFieldSummary({
    summaries: visibleOwnerIdentitySummaries,
    ownerIndex: FISERV_OWNER_INDEX,
    fieldKey: "ssn",
  });

  const mergedFieldErrors = {
    ...clientFieldErrors,
    ...activeState.fieldErrors,
  };

  const setFieldValue = (field: OwnersFormFieldName, value: string) => {
    setValues((currentValues) => ({
      ...currentValues,
      [field]: value,
    }));

    if (touchedFields[field]) {
      setClientFieldErrors((currentErrors) => ({
        ...currentErrors,
        [field]: getClientFieldError(
          field,
          value,
          requiredFields,
          isFiserv,
          fiservContractVersion,
        ),
      }));
    }
  };

  const setOwnerIdentityFieldValue = (
    field: OwnerIdentityFieldName,
    value: string,
  ) => {
    const nextValue = field === "ssn" ? getDigitsOnly(value).slice(0, 9) : value;

    setOwnerIdentityValues((currentValues) => ({
      ...currentValues,
      [field]: nextValue,
    }));

    if (touchedOwnerIdentityFields[field]) {
      setOwnerIdentityFieldErrors((currentErrors) => ({
        ...currentErrors,
        [field]: getOwnerIdentityClientFieldError({
          field,
          value: nextValue,
          existingSummary:
            field === "dateOfBirth" ? dateOfBirthSummary : ssnSummary,
        }),
      }));
    }
  };

  const handleBlur = (field: OwnersFormFieldName) => {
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
      ),
    }));
  };

  const handleOwnerIdentityBlur = (field: OwnerIdentityFieldName) => {
    setTouchedOwnerIdentityFields((currentTouchedFields) => ({
      ...currentTouchedFields,
      [field]: true,
    }));
    setOwnerIdentityFieldErrors((currentErrors) => ({
      ...currentErrors,
      [field]: getOwnerIdentityClientFieldError({
        field,
        value: ownerIdentityValues[field],
        existingSummary:
          field === "dateOfBirth" ? dateOfBirthSummary : ssnSummary,
      }),
    }));
  };

  async function submitOwnerStepWithIdentity(form: HTMLFormElement) {
    setIsOwnerIdentitySavePending(true);

    try {
      const ownerInfoState = await savePublicSubmissionSessionOwnersInfo(
        INITIAL_STATE,
        new FormData(form),
      );

      setOwnerIdentitySaveState(ownerInfoState);

      if (!ownerInfoState.saved || !ownerInfoState.autosaveData) {
        return;
      }

      // Ordinary answers committed even if a subsequent protected replacement fails.
      let nextAutosaveData = ownerInfoState.autosaveData;
      setExpectedAnswers(nextAutosaveData);
      let nextOwnerIdentitySummaries = visibleOwnerIdentitySummaries;
      const nextOwnerIdentityValues = { ...ownerIdentityValues };
      const nextOwnerIdentityFieldErrors: Partial<
        Record<OwnerIdentityFieldName, string | null>
      > = {};
      let ownerIdentityFormError: string | null = null;

      if (
        usesOwnerIdentityDateOfBirth &&
        ownerIdentityValues.dateOfBirth.trim()
      ) {
        const dateOfBirthResult =
          await savePublicSubmissionSessionOwnerIdentityField({
            slug: formSlug,
            ownerIndex: STANDARD_OWNER_IDENTITY_INDEX,
            fieldKey: "date_of_birth",
            value: ownerIdentityValues.dateOfBirth,
          });

        if (
          dateOfBirthResult.saved &&
          dateOfBirthResult.ownerIdentitySummary
        ) {
          nextOwnerIdentitySummaries = replaceOwnerIdentityFieldSummary({
            summaries: nextOwnerIdentitySummaries,
            nextSummary: dateOfBirthResult.ownerIdentitySummary,
          });
          nextOwnerIdentityValues.dateOfBirth = "";
          if (dateOfBirthResult.signingWriteAuthority) {
            nextAutosaveData = { ...nextAutosaveData, signingWriteAuthority: dateOfBirthResult.signingWriteAuthority };
            setExpectedAnswers(nextAutosaveData);
          }
        } else {
          nextOwnerIdentityFieldErrors.dateOfBirth =
            dateOfBirthResult.fieldErrors.value ??
            dateOfBirthResult.formError ??
            "Date of birth could not be saved securely.";
          ownerIdentityFormError = dateOfBirthResult.formError;
        }
      }

      if (usesOwnerIdentitySsn && ownerIdentityValues.ssn.trim()) {
        const ssnResult = await savePublicSubmissionSessionOwnerIdentityField({
          slug: formSlug,
          ownerIndex: FISERV_OWNER_INDEX,
          fieldKey: "ssn",
          value: ownerIdentityValues.ssn,
        });

        if (ssnResult.saved && ssnResult.ownerIdentitySummary) {
          nextOwnerIdentitySummaries = replaceOwnerIdentityFieldSummary({
            summaries: nextOwnerIdentitySummaries,
            nextSummary: ssnResult.ownerIdentitySummary,
          });
          nextOwnerIdentityValues.ssn = "";
          if (ssnResult.signingWriteAuthority) {
            nextAutosaveData = { ...nextAutosaveData, signingWriteAuthority: ssnResult.signingWriteAuthority };
            setExpectedAnswers(nextAutosaveData);
          }
        } else {
          nextOwnerIdentityFieldErrors.ssn =
            ssnResult.fieldErrors.value ??
            ssnResult.formError ??
            "SSN could not be saved securely.";
          ownerIdentityFormError = ssnResult.formError;
        }
      }

      const hasOwnerIdentityErrors = Object.values(
        nextOwnerIdentityFieldErrors,
      ).some(Boolean);

      setOwnerIdentityValues(nextOwnerIdentityValues);
      setVisibleOwnerIdentitySummaries(nextOwnerIdentitySummaries);
      setOwnerIdentityFieldErrors(nextOwnerIdentityFieldErrors);

      if (hasOwnerIdentityErrors) {
        onProgressSaved?.(nextAutosaveData, nextOwnerIdentitySummaries);
        setOwnerIdentitySaveState({
          ...ownerInfoState,
          autosaveData: nextAutosaveData,
          saved: false,
          formError: ownerIdentityFormError,
        });
        return;
      }

      onSaved(nextAutosaveData, nextOwnerIdentitySummaries);
    } finally {
      setIsOwnerIdentitySavePending(false);
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (isSaving) {
      event.preventDefault();
      return;
    }

    const nextTouchedFields = requiredFormFields.reduce<
      Partial<Record<OwnersFormFieldName, boolean>>
    >(
      (currentTouchedFields, field) => ({
        ...currentTouchedFields,
        [field]: true,
      }),
      {},
    );
    const nextClientFieldErrors = isFiserv
      ? (validateFiservPublicSection({
          section: "owner",
          values,
          contractVersion: fiservContractVersion,
        }).fieldErrors as Partial<Record<OwnersFormFieldName, string | null>>)
      : isStandardPreApplication
        ? getStandardOwnerFieldErrors(values)
        : Object.keys(values).reduce<
            Partial<Record<OwnersFormFieldName, string | null>>
          >((currentErrors, fieldName) => {
            const field = fieldName as OwnersFormFieldName;

            return {
              ...currentErrors,
              [field]: getClientFieldError(
                field,
                values[field],
                requiredFields,
                isFiserv,
                fiservContractVersion,
              ),
            };
          }, {});
    const nextOwnerIdentityFieldErrors = usesOwnerIdentityBoundary
      ? {
          ...(usesOwnerIdentityDateOfBirth
            ? {
                dateOfBirth: getOwnerIdentityClientFieldError({
                  field: "dateOfBirth",
                  value: ownerIdentityValues.dateOfBirth,
                  existingSummary: dateOfBirthSummary,
                }),
              }
            : {}),
          ...(usesOwnerIdentitySsn
            ? {
                ssn: getOwnerIdentityClientFieldError({
                  field: "ssn",
                  value: ownerIdentityValues.ssn,
                  existingSummary: ssnSummary,
                }),
              }
            : {}),
        }
      : {};
    const hasErrors =
      Object.values(nextClientFieldErrors).some(Boolean) ||
      Object.values(nextOwnerIdentityFieldErrors).some(Boolean);

    setTouchedFields(nextTouchedFields);
    setClientFieldErrors(nextClientFieldErrors);
    setOwnerIdentitySaveState(INITIAL_STATE);

    if (usesOwnerIdentityBoundary) {
      event.preventDefault();
      setTouchedOwnerIdentityFields({
        ...(usesOwnerIdentityDateOfBirth ? { dateOfBirth: true } : {}),
        ...(usesOwnerIdentitySsn ? { ssn: true } : {}),
      });
      setOwnerIdentityFieldErrors(nextOwnerIdentityFieldErrors);

      if (!hasErrors) {
        void submitOwnerStepWithIdentity(event.currentTarget);
      }

      return;
    }

    if (hasErrors) {
      event.preventDefault();
    }
  };

  return (
    <>
      <form
        id="public-form-owners"
        action={formAction}
        onSubmit={handleSubmit}
        noValidate
      >
        <input type="hidden" name="slug" value={formSlug} />
        {isPacketCompletionContextKey(formSlug) ? (
          <input
            type="hidden"
            name="expectedAutosaveData"
            value={JSON.stringify(expectedAnswers)}
          />
        ) : null}

        <div className="p-5 sm:p-6">
          <div className="mb-6">
            <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
              Confirm owner information
            </h2>
            <p className="text-[13px] text-[#536170]">
              Tell us about the owner or principal for this business.
            </p>
          </div>

          {showSavedMessage ? (
            <div className="mb-5 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
              <p className="text-[14px] font-semibold text-[#172033]">
                Owner information saved
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
                Your owner or principal details were saved to this application
                session.
              </p>
            </div>
          ) : null}

          {activeState.formError ? (
            <div className="mb-5 rounded-xl border border-[#E5484D]/20 bg-[#FFF7F7] p-4">
              <p className="text-[13px] font-medium text-[#172033]">
                {activeState.formError}
              </p>
            </div>
          ) : null}

          <div className="space-y-4">
            {isStandardPreApplication || isFiserv ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PublicFormField
                  label={
                    isFiserv
                      ? getFiservFieldLabel("owner_first_name")
                      : isStandardPreApplication
                        ? getStandardFieldLabel("owner_first_name")
                        : "First name"
                  }
                  name="firstName"
                  value={values.firstName}
                  onChange={(value) => setFieldValue("firstName", value)}
                  onBlur={() => handleBlur("firstName")}
                  required
                  error={
                    touchedFields.firstName ? mergedFieldErrors.firstName : null
                  }
                  autoComplete="given-name"
                />
                <PublicFormField
                  label={
                    isFiserv
                      ? getFiservFieldLabel("owner_last_name")
                      : isStandardPreApplication
                        ? getStandardFieldLabel("owner_last_name")
                        : "Last name"
                  }
                  name="lastName"
                  value={values.lastName}
                  onChange={(value) => setFieldValue("lastName", value)}
                  onBlur={() => handleBlur("lastName")}
                  required
                  error={
                    touchedFields.lastName ? mergedFieldErrors.lastName : null
                  }
                  autoComplete="family-name"
                />
              </div>
            ) : (
              <PublicFormField
                label="Full name"
                name="fullName"
                value={values.fullName}
                onChange={(value) => setFieldValue("fullName", value)}
                onBlur={() => handleBlur("fullName")}
                required
                error={
                  touchedFields.fullName ? mergedFieldErrors.fullName : null
                }
                autoComplete="name"
              />
            )}

            {isStandardPreApplication ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label="Email"
                    name="email"
                    type="email"
                    value={values.email}
                    onChange={(value) => setFieldValue("email", value)}
                    onBlur={() => handleBlur("email")}
                    required
                    error={touchedFields.email ? mergedFieldErrors.email : null}
                    autoComplete="email"
                  />
                  <PublicFormField
                    label={getStandardFieldLabel("owner_phone")}
                    name="phone"
                    type="tel"
                    value={values.phone}
                    onChange={(value) => setFieldValue("phone", value)}
                    onBlur={() => handleBlur("phone")}
                    required
                    error={touchedFields.phone ? mergedFieldErrors.phone : null}
                    inputMode="tel"
                    autoComplete="tel"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label="Title"
                    name="title"
                    value={values.title}
                    onChange={(value) => setFieldValue("title", value)}
                    onBlur={() => handleBlur("title")}
                    required
                    error={touchedFields.title ? mergedFieldErrors.title : null}
                    autoComplete="organization-title"
                  />
                  <PublicFormField
                    label={getStandardFieldLabel("owner_ownership_pct")}
                    name="ownershipPct"
                    value={values.ownershipPct}
                    onChange={(value) =>
                      setFieldValue(
                        "ownershipPct",
                        value.replace(/[^\d.]/g, ""),
                      )
                    }
                    onBlur={() => handleBlur("ownershipPct")}
                    required
                    helpText="% ownership for this owner or principal"
                    error={
                      touchedFields.ownershipPct
                        ? mergedFieldErrors.ownershipPct
                        : null
                    }
                    inputMode="decimal"
                  />
                </div>

              </>
            ) : (
              <>
                <PublicFormField
                  label={isFiserv ? getFiservFieldLabel("owner_title") : "Title"}
                  name="title"
                  value={values.title}
                  onChange={(value) => setFieldValue("title", value)}
                  onBlur={() => handleBlur("title")}
                  required
                  error={touchedFields.title ? mergedFieldErrors.title : null}
                  autoComplete="organization-title"
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label={
                      isFiserv ? getFiservFieldLabel("owner_email") : "Email"
                    }
                    name="email"
                    type="email"
                    value={values.email}
                    onChange={(value) => setFieldValue("email", value)}
                    onBlur={() => handleBlur("email")}
                    required
                    error={touchedFields.email ? mergedFieldErrors.email : null}
                    autoComplete="email"
                  />
                  <PublicFormField
                    label={isFiserv ? getFiservFieldLabel("owner_phone") : "Phone"}
                    name="phone"
                    type="tel"
                    value={values.phone}
                    onChange={(value) => setFieldValue("phone", value)}
                    onBlur={() => handleBlur("phone")}
                    required
                    error={touchedFields.phone ? mergedFieldErrors.phone : null}
                    inputMode="tel"
                    autoComplete="tel"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label={
                      isFiserv
                        ? getFiservFieldLabel("owner_ownership_pct")
                        : "Ownership percentage"
                    }
                    name="ownershipPct"
                    value={values.ownershipPct}
                    onChange={(value) =>
                      setFieldValue(
                        "ownershipPct",
                        value.replace(/[^\d.]/g, ""),
                      )
                    }
                    onBlur={() => handleBlur("ownershipPct")}
                    required
                    helpText="% ownership for this owner or principal"
                    error={
                      touchedFields.ownershipPct
                        ? mergedFieldErrors.ownershipPct
                        : null
                    }
                    inputMode="decimal"
                  />
                  {!isFiserv ? (
                    <PublicFormField
                      label="Country"
                      name="country"
                      value={values.country}
                      onChange={(value) => setFieldValue("country", value)}
                      onBlur={() => handleBlur("country")}
                      required
                      error={
                        touchedFields.country ? mergedFieldErrors.country : null
                      }
                      autoComplete="country-name"
                    />
                  ) : null}
                </div>
              </>
            )}

            {isStandardPreApplication || isFiserv ? (
              <div className="border-t border-[#EEF2F6] pt-4">
                <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                  Personal address
                </h3>
                <div className="space-y-4">
                  <PublicFormField
                    label={
                      isFiserv
                        ? getFiservFieldLabel("owner_home_address")
                        : isStandardPreApplication
                          ? getStandardFieldLabel("owner_home_address")
                          : "Home address"
                    }
                    name="homeAddress"
                    value={values.homeAddress}
                    onChange={(value) => setFieldValue("homeAddress", value)}
                    onBlur={() => handleBlur("homeAddress")}
                    required
                    error={
                      touchedFields.homeAddress
                        ? mergedFieldErrors.homeAddress
                        : null
                    }
                    autoComplete="street-address"
                  />
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <PublicFormField
                      label={
                        isFiserv
                          ? getFiservFieldLabel("owner_home_city")
                          : "City"
                      }
                      name="city"
                      value={values.city}
                      onChange={(value) => setFieldValue("city", value)}
                      onBlur={() => handleBlur("city")}
                      required
                      error={touchedFields.city ? mergedFieldErrors.city : null}
                      autoComplete="address-level2"
                    />
                    {isFiserv ? (
                      <PublicFormSelectField
                        label={getFiservFieldLabel("owner_home_state")}
                        name="state"
                        value={values.state}
                        options={FISERV_US_STATE_OPTIONS}
                        onChange={(value) => setFieldValue("state", value)}
                        onBlur={() => handleBlur("state")}
                        required
                        error={
                          touchedFields.state ? mergedFieldErrors.state : null
                        }
                      />
                    ) : isStandardPreApplication ? (
                      <PublicFormSelectField
                        label={getStandardFieldLabel("owner_state")}
                        name="state"
                        value={values.state}
                        options={getStandardFieldOptions("owner_state")}
                        onChange={(value) => setFieldValue("state", value)}
                        onBlur={() => handleBlur("state")}
                        required
                        error={
                          touchedFields.state ? mergedFieldErrors.state : null
                        }
                      />
                    ) : (
                      <PublicFormField
                        label="State"
                        name="state"
                        value={values.state}
                        onChange={(value) => setFieldValue("state", value)}
                        onBlur={() => handleBlur("state")}
                        required
                        error={
                          touchedFields.state ? mergedFieldErrors.state : null
                        }
                        autoComplete="address-level1"
                      />
                    )}
                    <PublicFormField
                      label={
                        isFiserv
                          ? getFiservFieldLabel("owner_home_zip")
                          : isStandardPreApplication
                            ? getStandardFieldLabel("owner_zip")
                            : "Zip"
                      }
                      name="zip"
                      value={values.zip}
                      onChange={(value) => setFieldValue("zip", value)}
                      onBlur={() => handleBlur("zip")}
                      required
                      error={touchedFields.zip ? mergedFieldErrors.zip : null}
                      autoComplete="postal-code"
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {isStandardPreApplication ? (
              <PublicFormField
                label={getStandardFieldLabel("owner_country")}
                name="country"
                value={values.country}
                onChange={(value) => setFieldValue("country", value)}
                onBlur={() => handleBlur("country")}
                required
                error={touchedFields.country ? mergedFieldErrors.country : null}
                autoComplete="country-name"
              />
            ) : null}

            {usesOwnerIdentityBoundary && !isStandardPreApplication ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {usesOwnerIdentityDateOfBirth ? (
                  <SensitiveOwnerIdentityField
                    label={getFiservFieldLabel("owner_date_of_birth")}
                    inputId="ownerIdentityDateOfBirth"
                    type="date"
                    value={ownerIdentityValues.dateOfBirth}
                    onChange={(value) =>
                      setOwnerIdentityFieldValue("dateOfBirth", value)
                    }
                    onBlur={() => handleOwnerIdentityBlur("dateOfBirth")}
                    required
                    error={
                      touchedOwnerIdentityFields.dateOfBirth
                        ? ownerIdentityFieldErrors.dateOfBirth
                        : null
                    }
                    autoComplete="bday"
                    summaryValue={
                      dateOfBirthSummary
                        ? getOwnerIdentityFieldSummaryValue(dateOfBirthSummary)
                        : null
                    }
                  />
                ) : null}
                {usesOwnerIdentitySsn ? (
                  <SensitiveOwnerIdentityField
                    label={getFiservFieldLabel("owner_ssn")}
                    inputId="ownerIdentitySsn"
                    type="password"
                    inputMode="numeric"
                    value={ownerIdentityValues.ssn}
                    onChange={(value) =>
                      setOwnerIdentityFieldValue("ssn", value)
                    }
                    onBlur={() => handleOwnerIdentityBlur("ssn")}
                    required
                    error={
                      touchedOwnerIdentityFields.ssn
                        ? ownerIdentityFieldErrors.ssn
                        : null
                    }
                    autoComplete="off"
                    summaryValue={
                      ssnSummary
                        ? getOwnerIdentityFieldSummaryValue(ssnSummary)
                        : null
                    }
                  />
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="mt-8 hidden items-center justify-between border-t border-[#EEF2F6] pt-6 lg:flex">
            <button
              type="submit"
              className={`order-2 flex h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold text-white transition-all ${
                isSaving
                  ? "bg-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.20)]"
                  : "bg-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
              }`}
              disabled={isSaving}
            >
              {isSaving ? (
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
              onClick={onBackToBusiness}
              className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>
      </form>

      <PublicFormStickyActionBar
        formId="public-form-owners"
        submitLabel="Save and continue"
        pendingLabel="Saving..."
        showBack
        onBack={onBackToBusiness}
        isPending={isSaving}
      />
    </>
  );
}
