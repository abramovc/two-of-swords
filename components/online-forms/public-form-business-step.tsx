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
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
} from "lucide-react";

import { MccIndustryCombobox } from "@/components/applications/mcc-industry-combobox";
import { PublicFormField } from "@/components/online-forms/public-form-field";
import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import {
  savePublicSubmissionSessionBusinessInfo,
  type SavePublicSubmissionSessionBusinessInfoState,
} from "@/modules/online-forms/actions";
import {
  getStandardFieldLabel,
  getStandardFieldOptions,
  getStandardRequiredPublicFormFieldNames,
} from "@/modules/applications/standard-pre-application-field-contract";
import {
  formatStandardDateInput,
  validateStandardPublicField,
  validateStandardPublicSection,
} from "@/modules/applications/standard-pre-application-field-validation";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  getFiservApplicationFieldContractVersion,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  FISERV_US_STATE_OPTIONS,
  getFiservFieldOptions,
  getFiservFieldLabel,
  getFiservRequiredPublicFormFieldNames,
  type FiservFieldOption,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  validateFiservPublicField,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";

type BusinessFormFieldName =
  | "legalName"
  | "dba"
  | "entityType"
  | "industry"
  | "ein"
  | "taxId"
  | "businessDescription"
  | "businessStartDate"
  | "streetAddress"
  | "city"
  | "state"
  | "zip"
  | "phone"
  | "email"
  | "website"
  | "businessAddressStreet"
  | "businessAddressCity"
  | "businessAddressState"
  | "businessAddressZip"
  | "legalAddressSameAsBusiness"
  | "legalAddressStreet"
  | "legalAddressCity"
  | "legalAddressState"
  | "legalAddressZip"
  | "billingAddressSource"
  | "businessEmail"
  | "companyStructure"
  | "stateFiled"
  | "productsServicesSold"
  | "hasAdditionalOwners25Pct"
  | "advertisingMethods"
  | "employeeCount"
  | "terminalCount";

type BusinessFormValues = Record<BusinessFormFieldName, string>;

type PublicFormBusinessStepProps = {
  formSlug: string;
  packetPackage: string;
  currentSession: {
    email: string | null;
    autosaveData: Record<string, unknown>;
  };
  showSavedMessage: boolean;
  onBack: () => void;
  onSaved: (autosaveData: Record<string, unknown>) => void;
};

const INITIAL_STATE: SavePublicSubmissionSessionBusinessInfoState = {
  formError: null,
  fieldErrors: {},
};

const REQUIRED_FIELDS: BusinessFormFieldName[] = [
  "legalName",
  "entityType",
  "industry",
  "streetAddress",
  "city",
  "state",
  "zip",
  "phone",
  "email",
];
const REQUIRED_STANDARD_FIELDS = getStandardRequiredPublicFormFieldNames(
  "business",
) as BusinessFormFieldName[];
type PublicSelectOption = string | FiservFieldOption;

function getSelectOptionValue(option: PublicSelectOption) {
  return typeof option === "string" ? option : option.value;
}

function getSelectOptionLabel(option: PublicSelectOption) {
  return typeof option === "string" ? option : option.label;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getBusinessValue(
  businessData: Record<string, unknown>,
  field: BusinessFormFieldName,
) {
  const value = businessData[field];
  return typeof value === "string" ? value : "";
}

function getInitialValues(
  currentSession: PublicFormBusinessStepProps["currentSession"],
  packetPackage: string,
): BusinessFormValues {
  const businessData = isRecord(currentSession.autosaveData.business)
    ? currentSession.autosaveData.business
    : {};
  const fiservBusinessData =
    packetPackage === "fiserv"
      ? getFiservDraftData(currentSession.autosaveData).business
      : null;
  const fiservOwnersMeta =
    packetPackage === "fiserv"
      ? getFiservDraftData(currentSession.autosaveData).ownersMeta
      : null;

  return {
    legalName:
      fiservBusinessData?.legalName ??
      getBusinessValue(businessData, "legalName"),
    dba: fiservBusinessData?.dba ?? getBusinessValue(businessData, "dba"),
    entityType:
      fiservBusinessData?.companyStructure ??
      getBusinessValue(businessData, "entityType"),
    industry:
      fiservBusinessData?.industry ??
      getBusinessValue(businessData, "industry"),
    ein: getBusinessValue(businessData, "ein"),
    taxId: fiservBusinessData?.taxId ?? getBusinessValue(businessData, "taxId"),
    businessDescription:
      fiservBusinessData?.productsServicesSold ??
      getBusinessValue(businessData, "businessDescription"),
    businessStartDate:
      fiservBusinessData?.businessStartDate ??
      getBusinessValue(businessData, "businessStartDate"),
    streetAddress:
      fiservBusinessData?.businessAddress.street ??
      getBusinessValue(businessData, "streetAddress"),
    city:
      fiservBusinessData?.businessAddress.city ??
      getBusinessValue(businessData, "city"),
    state:
      fiservBusinessData?.businessAddress.state ??
      getBusinessValue(businessData, "state"),
    zip:
      fiservBusinessData?.businessAddress.zip ??
      getBusinessValue(businessData, "zip"),
    phone: fiservBusinessData?.phone ?? getBusinessValue(businessData, "phone"),
    email:
      getBusinessValue(businessData, "email") || currentSession.email || "",
    website:
      fiservBusinessData?.website ?? getBusinessValue(businessData, "website"),
    businessAddressStreet:
      fiservBusinessData?.businessAddress.street ??
      getBusinessValue(businessData, "businessAddressStreet"),
    businessAddressCity:
      fiservBusinessData?.businessAddress.city ??
      getBusinessValue(businessData, "businessAddressCity"),
    businessAddressState:
      fiservBusinessData?.businessAddress.state ??
      getBusinessValue(businessData, "businessAddressState"),
    businessAddressZip:
      fiservBusinessData?.businessAddress.zip ??
      getBusinessValue(businessData, "businessAddressZip"),
    legalAddressSameAsBusiness: fiservBusinessData?.legalAddressSameAsBusiness
      ? "true"
      : "false",
    legalAddressStreet:
      fiservBusinessData?.legalAddress.street ??
      getBusinessValue(businessData, "legalAddressStreet"),
    legalAddressCity:
      fiservBusinessData?.legalAddress.city ??
      getBusinessValue(businessData, "legalAddressCity"),
    legalAddressState:
      fiservBusinessData?.legalAddress.state ??
      getBusinessValue(businessData, "legalAddressState"),
    legalAddressZip:
      fiservBusinessData?.legalAddress.zip ??
      getBusinessValue(businessData, "legalAddressZip"),
    billingAddressSource:
      fiservBusinessData?.billingAddressSource ??
      getBusinessValue(businessData, "billingAddressSource"),
    businessEmail:
      fiservBusinessData?.email ||
      getBusinessValue(businessData, "businessEmail") ||
      currentSession.email ||
      "",
    companyStructure:
      fiservBusinessData?.companyStructure ??
      getBusinessValue(businessData, "companyStructure"),
    stateFiled:
      fiservBusinessData?.stateFiled ??
      getBusinessValue(businessData, "stateFiled"),
    productsServicesSold:
      fiservBusinessData?.productsServicesSold ??
      getBusinessValue(businessData, "productsServicesSold"),
    hasAdditionalOwners25Pct:
      packetPackage === "fiserv"
        ? fiservOwnersMeta?.hasAdditionalOwners25Pct || "No"
        : getBusinessValue(businessData, "hasAdditionalOwners25Pct"),
    advertisingMethods:
      fiservBusinessData?.advertisingMethods ??
      getBusinessValue(businessData, "advertisingMethods"),
    employeeCount:
      fiservBusinessData?.employeeCount ??
      getBusinessValue(businessData, "employeeCount"),
    terminalCount:
      fiservBusinessData?.terminalCount ??
      getBusinessValue(businessData, "terminalCount"),
  };
}

function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getClientFieldError(
  field: BusinessFormFieldName,
  value: string,
  requiredFields: BusinessFormFieldName[],
  isFiserv: boolean,
  includeLegalAddress: boolean,
  contractVersion: FiservApplicationFieldContractVersion,
): string | null {
  if (isFiserv) {
    return validateFiservPublicField({
      section: "business",
      fieldName: field,
      value,
      includeLegalAddress,
      contractVersion,
    });
  }

  if (requiredFields === REQUIRED_STANDARD_FIELDS) {
    return validateStandardPublicField({
      section: "business",
      fieldName: field,
      value,
    });
  }

  if (requiredFields.includes(field) && !value.trim()) {
    return "This field is required.";
  }

  if (
    (field === "email" || field === "businessEmail") &&
    value.trim() &&
    !validateEmail(value.trim())
  ) {
    return "Please enter a valid email address.";
  }

  return null;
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
  autoComplete,
  readOnly = false,
}: {
  label: string;
  name: string;
  value: string;
  options: readonly PublicSelectOption[];
  onChange: (value: string) => void;
  onBlur?: () => void;
  required?: boolean;
  error?: string | null;
  autoComplete?: string;
  readOnly?: boolean;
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
        autoComplete={autoComplete}
        disabled={readOnly}
        className={`h-[44px] w-full rounded-xl border px-3.5 text-[14px] text-[#172033] transition-all focus:outline-none focus:ring-2 sm:h-[42px] ${
          error
            ? "border-[#E5484D] focus:border-[#E5484D] focus:ring-[#E5484D]/20"
            : "border-[#DCE3EA] focus:border-[#0F766E] focus:ring-[#0F766E]/20"
        } ${readOnly ? "bg-[#F8FAFC] text-[#536170]" : "bg-white"}`}
      >
        <option value="">Select...</option>
        {options.map((option) => (
          <option key={getSelectOptionValue(option)} value={getSelectOptionValue(option)}>
            {getSelectOptionLabel(option)}
          </option>
        ))}
      </select>
      {error ? (
        <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
          <AlertCircle className="size-3" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function PublicFormBusinessStep({
  formSlug,
  packetPackage,
  currentSession,
  showSavedMessage,
  onBack,
  onSaved,
}: PublicFormBusinessStepProps) {
  const isStandardPreApplication = packetPackage === "pre_application";
  const isFiserv = packetPackage === "fiserv";
  const fiservContractVersion = isFiserv
    ? getFiservApplicationFieldContractVersion(currentSession.autosaveData)
    : "legacy";
  const requiredFiservFields = getFiservRequiredPublicFormFieldNames(
    "business",
    {
      includeLegalAddress: false,
      contractVersion: fiservContractVersion,
    },
  ) as BusinessFormFieldName[];
  const fiservLegalAddressFields = getFiservRequiredPublicFormFieldNames(
    "business",
    { contractVersion: fiservContractVersion },
  ).filter(
    (fieldName) =>
      !requiredFiservFields.includes(fieldName as BusinessFormFieldName),
  ) as BusinessFormFieldName[];
  const requiredFields = isStandardPreApplication
    ? REQUIRED_STANDARD_FIELDS
    : isFiserv
      ? requiredFiservFields
      : REQUIRED_FIELDS;
  const initialValues = useMemo(
    () => getInitialValues(currentSession, packetPackage),
    [currentSession, packetPackage],
  );
  const [state, formAction, isPending] = useActionState(
    savePublicSubmissionSessionBusinessInfo,
    INITIAL_STATE,
  );
  const lastHandledSavedAtRef = useRef<string | null>(null);
  const billingAddressGroupRef = useRef<HTMLFieldSetElement | null>(null);
  const [values, setValues] = useState<BusinessFormValues>(initialValues);
  const [touchedFields, setTouchedFields] = useState<
    Partial<Record<BusinessFormFieldName, boolean>>
  >({});
  const [clientFieldErrors, setClientFieldErrors] = useState<
    Partial<Record<BusinessFormFieldName, string | null>>
  >({});
  const [clearedServerFieldErrors, setClearedServerFieldErrors] = useState<
    Partial<Record<BusinessFormFieldName, boolean>>
  >({});
  const legalAddressSameAsBusiness =
    isFiserv && values.legalAddressSameAsBusiness === "true";
  const activeRequiredFields =
    isFiserv && !legalAddressSameAsBusiness
      ? [...requiredFields, ...fiservLegalAddressFields]
      : requiredFields;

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

  useEffect(() => {
    setClearedServerFieldErrors({});
  }, [state]);

  const visibleServerFieldErrors = { ...state.fieldErrors };

  for (const field of Object.keys(clearedServerFieldErrors) as BusinessFormFieldName[]) {
    if (clearedServerFieldErrors[field]) {
      delete visibleServerFieldErrors[field];
    }
  }

  const mergedFieldErrors = {
    ...clientFieldErrors,
    ...visibleServerFieldErrors,
  };

  const syncLegalAddressFromBusiness = (
    valuesToSync: BusinessFormValues,
  ): BusinessFormValues => ({
    ...valuesToSync,
    legalAddressStreet: valuesToSync.businessAddressStreet,
    legalAddressCity: valuesToSync.businessAddressCity,
    legalAddressState: valuesToSync.businessAddressState,
    legalAddressZip: valuesToSync.businessAddressZip,
  });

  const setFieldValue = (field: BusinessFormFieldName, value: string) => {
    if ((isFiserv || isStandardPreApplication) && field === "industry") {
      setClearedServerFieldErrors((currentErrors) => ({
        ...currentErrors,
        industry: true,
      }));
    }

    setValues((currentValues) => ({
      ...(currentValues.legalAddressSameAsBusiness === "true" &&
      field.startsWith("businessAddress")
        ? syncLegalAddressFromBusiness({
            ...currentValues,
            [field]: value,
          })
        : {
            ...currentValues,
            [field]: value,
          }),
    }));

    if (touchedFields[field]) {
      setClientFieldErrors((currentErrors) => ({
        ...currentErrors,
        [field]: getClientFieldError(
          field,
          value,
          activeRequiredFields,
          isFiserv,
          !legalAddressSameAsBusiness,
          fiservContractVersion,
        ),
      }));
    }
  };

  const setLegalAddressSameAsBusiness = (checked: boolean) => {
    setValues((currentValues) => {
      const nextValues = {
        ...currentValues,
        legalAddressSameAsBusiness: checked ? "true" : "false",
      };

      return checked
        ? syncLegalAddressFromBusiness({
            ...nextValues,
            billingAddressSource: "",
          })
        : nextValues;
    });
    setClientFieldErrors((currentErrors) => {
      if (!checked) {
        return currentErrors;
      }

      return {
        ...currentErrors,
        legalAddressStreet: null,
        legalAddressCity: null,
        legalAddressState: null,
        legalAddressZip: null,
        billingAddressSource: null,
      };
    });
  };

  const handleBlur = (field: BusinessFormFieldName) => {
    setTouchedFields((currentTouchedFields) => ({
      ...currentTouchedFields,
      [field]: true,
    }));
    setClientFieldErrors((currentErrors) => ({
      ...currentErrors,
      [field]: getClientFieldError(
        field,
        values[field],
        activeRequiredFields,
        isFiserv,
        !legalAddressSameAsBusiness,
        fiservContractVersion,
      ),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    const fieldsToValidate = isFiserv
      ? activeRequiredFields
      : (Object.keys(values) as BusinessFormFieldName[]);
    const nextTouchedFields = activeRequiredFields.reduce<
      Partial<Record<BusinessFormFieldName, boolean>>
    >(
      (currentTouchedFields, field) => ({
        ...currentTouchedFields,
        [field]: true,
      }),
      {
        email: !isStandardPreApplication,
        billingAddressSource:
          isFiserv &&
          fiservContractVersion === 3 &&
          !legalAddressSameAsBusiness,
      },
    );
    const nextClientFieldErrors = isFiserv
      ? (validateFiservPublicSection({
          section: "business",
          values,
          includeLegalAddress: !legalAddressSameAsBusiness,
          contractVersion: fiservContractVersion,
        }).fieldErrors as Partial<Record<BusinessFormFieldName, string | null>>)
      : isStandardPreApplication
        ? (validateStandardPublicSection({
            section: "business",
            values,
          }).fieldErrors as Partial<Record<BusinessFormFieldName, string | null>>)
        : Object.keys(values).reduce<
            Partial<Record<BusinessFormFieldName, string | null>>
          >((currentErrors, fieldName) => {
            const field = fieldName as BusinessFormFieldName;

            return {
              ...currentErrors,
              [field]: fieldsToValidate.includes(field)
                ? getClientFieldError(
                    field,
                    values[field],
                    activeRequiredFields,
                    isFiserv,
                    !legalAddressSameAsBusiness,
                    fiservContractVersion,
                  )
                : null,
            };
          }, {});
    const hasErrors = Object.values(nextClientFieldErrors).some(Boolean);

    setTouchedFields(nextTouchedFields);
    setClientFieldErrors(nextClientFieldErrors);

    if (hasErrors) {
      event.preventDefault();
      if (nextClientFieldErrors.billingAddressSource) {
        billingAddressGroupRef.current?.focus();
      }
    }
  };

  return (
    <>
      <form
        id="public-form-business"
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
              Confirm your business details
            </h2>
            <p className="text-[13px] text-[#536170]">
              Review any information your agent started and complete the
              remaining fields.
            </p>
          </div>

          {showSavedMessage ? (
            <div className="mb-5 rounded-xl border border-[#CDE5E1] bg-[#EAF6F4] p-4">
              <p className="text-[14px] font-semibold text-[#172033]">
                Business information saved
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#536170]">
                Your business details were saved to this application session.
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
            {isStandardPreApplication ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label={getStandardFieldLabel("business_legal_name")}
                    name="legalName"
                    value={values.legalName}
                    onChange={(value) => setFieldValue("legalName", value)}
                    onBlur={() => handleBlur("legalName")}
                    required
                    error={
                      touchedFields.legalName
                        ? mergedFieldErrors.legalName
                        : null
                    }
                    autoComplete="organization"
                  />
                  <PublicFormField
                    label={getStandardFieldLabel("business_dba")}
                    name="dba"
                    value={values.dba}
                    onChange={(value) => setFieldValue("dba", value)}
                    onBlur={() => handleBlur("dba")}
                    required
                    error={touchedFields.dba ? mergedFieldErrors.dba : null}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label={getStandardFieldLabel("business_tax_id")}
                    name="ein"
                    value={values.ein}
                    onChange={(value) => setFieldValue("ein", value)}
                    onBlur={() => handleBlur("ein")}
                    required
                    error={touchedFields.ein ? mergedFieldErrors.ein : null}
                    inputMode="text"
                    autoComplete="off"
                  />
                  <PublicFormSelectField
                    label={getStandardFieldLabel("business_company_structure")}
                    name="entityType"
                    value={values.entityType}
                    options={getStandardFieldOptions(
                      "business_company_structure",
                    )}
                    onChange={(value) => setFieldValue("entityType", value)}
                    onBlur={() => handleBlur("entityType")}
                    required
                    error={
                      touchedFields.entityType
                        ? mergedFieldErrors.entityType
                        : null
                    }
                  />
                </div>

                <MccIndustryCombobox
                  label={getStandardFieldLabel("business_industry")}
                  name="industry"
                  value={values.industry}
                  onChange={(value) => setFieldValue("industry", value)}
                  onBlur={() => handleBlur("industry")}
                  required
                  placeholder="Search industry or MCC"
                  error={
                    touchedFields.industry ? mergedFieldErrors.industry : null
                  }
                />
              </div>
            ) : (
              <>
                <PublicFormField
                  label={
                    isFiserv
                      ? getFiservFieldLabel("business_legal_name")
                      : "Legal Business Name"
                  }
                  name="legalName"
                  value={values.legalName}
                  onChange={(value) => setFieldValue("legalName", value)}
                  onBlur={() => handleBlur("legalName")}
                  required
                  error={
                    touchedFields.legalName
                      ? mergedFieldErrors.legalName
                      : null
                  }
                  autoComplete="organization"
                />

                <PublicFormField
                  label={
                    isFiserv
                      ? getFiservFieldLabel("business_dba")
                      : "DBA (Doing business as)"
                  }
                  name="dba"
                  value={values.dba}
                  onChange={(value) => setFieldValue("dba", value)}
                  onBlur={() => handleBlur("dba")}
                  required={isFiserv}
                  error={touchedFields.dba ? mergedFieldErrors.dba : null}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {isFiserv ? (
                <>
                  <PublicFormField
                    label={getFiservFieldLabel("business_tax_id")}
                    name="taxId"
                    value={values.taxId}
                    onChange={(value) => setFieldValue("taxId", value)}
                    onBlur={() => handleBlur("taxId")}
                    required
                    error={touchedFields.taxId ? mergedFieldErrors.taxId : null}
                    inputMode="text"
                    autoComplete="off"
                  />
	                  <PublicFormField
	                    label={getFiservFieldLabel("business_start_date")}
	                    name="businessStartDate"
	                    type="date"
	                    value={values.businessStartDate}
	                    onChange={(value) =>
	                      setFieldValue("businessStartDate", value)
                    }
                    onBlur={() => handleBlur("businessStartDate")}
                    required
                    error={
                      touchedFields.businessStartDate
                        ? mergedFieldErrors.businessStartDate
                        : null
                    }
                    placeholder="MM/DD/YYYY"
                  />
                  <div className="sm:col-span-2">
                    <MccIndustryCombobox
                      label={getFiservFieldLabel("business_industry")}
                      name="industry"
                      value={values.industry}
                      onChange={(value) => setFieldValue("industry", value)}
                      onBlur={() => handleBlur("industry")}
                      required
                      error={
                        touchedFields.industry
                          ? mergedFieldErrors.industry
                          : null
                      }
                    />
                  </div>
                </>
              ) : (
                <PublicFormField
                  label="Entity type"
                  name="entityType"
                  value={values.entityType}
                  onChange={(value) => setFieldValue("entityType", value)}
                  onBlur={() => handleBlur("entityType")}
                  required
                  error={
                    touchedFields.entityType
                      ? mergedFieldErrors.entityType
                      : null
                  }
                />
              )}
                  {!isFiserv ? (
                    <PublicFormField
                      label="Industry"
                      name="industry"
                      value={values.industry}
                      onChange={(value) => setFieldValue("industry", value)}
                      onBlur={() => handleBlur("industry")}
                      required
                      error={
                        touchedFields.industry
                          ? mergedFieldErrors.industry
                          : null
                      }
                    />
                  ) : null}
                </div>
              </>
            )}

            <div className="border-t border-[#EEF2F6] pt-5">
              <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                Business profile
              </h3>

              {isStandardPreApplication ? (
                <div className="space-y-4">
                  <PublicFormField
                    label={getStandardFieldLabel("business_description")}
                    name="businessDescription"
                    value={values.businessDescription}
                    onChange={(value) =>
                      setFieldValue("businessDescription", value)
                    }
                    onBlur={() => handleBlur("businessDescription")}
                    required
                    placeholder="e.g. Residential plumbing"
                    error={
                      touchedFields.businessDescription
                        ? mergedFieldErrors.businessDescription
                        : null
                    }
                  />

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <PublicFormField
                      label={getStandardFieldLabel("business_phone")}
                      name="phone"
                      type="tel"
                      value={values.phone}
                      onChange={(value) => setFieldValue("phone", value)}
                      onBlur={() => handleBlur("phone")}
                      required
                      error={
                        touchedFields.phone ? mergedFieldErrors.phone : null
                      }
                      inputMode="tel"
                      autoComplete="tel"
                    />
                    <PublicFormField
                      label={getStandardFieldLabel("business_start_date")}
                      name="businessStartDate"
                      value={values.businessStartDate}
                      onChange={(value) =>
                        setFieldValue(
                          "businessStartDate",
                          formatStandardDateInput(value),
                        )
                      }
                      onBlur={() => handleBlur("businessStartDate")}
                      required
                      error={
                        touchedFields.businessStartDate
                          ? mergedFieldErrors.businessStartDate
                          : null
                      }
                      helpText="Use MM/DD/YYYY."
                      inputMode="numeric"
                      placeholder="MM/DD/YYYY"
                    />
                  </div>

                  <PublicFormField
                    label={getStandardFieldLabel("business_website")}
                    name="website"
                    value={values.website}
                    onChange={(value) => setFieldValue("website", value)}
                    onBlur={() => handleBlur("website")}
                    required
                    error={
                      touchedFields.website ? mergedFieldErrors.website : null
                    }
                    inputMode="url"
                    autoComplete="url"
                  />
                </div>
              ) : isFiserv ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <PublicFormField
                      label={getFiservFieldLabel("business_email")}
                      name="businessEmail"
                      type="email"
                      value={values.businessEmail}
                      onChange={(value) =>
                        setFieldValue("businessEmail", value)
                      }
                      onBlur={() => handleBlur("businessEmail")}
                      required
                      error={
                        touchedFields.businessEmail
                          ? mergedFieldErrors.businessEmail
                          : null
                      }
                      autoComplete="email"
                    />
                    <PublicFormField
                      label={getFiservFieldLabel("business_phone")}
                      name="phone"
                      type="tel"
                      value={values.phone}
                      onChange={(value) => setFieldValue("phone", value)}
                      onBlur={() => handleBlur("phone")}
                      required
                      error={
                        touchedFields.phone ? mergedFieldErrors.phone : null
                      }
                      inputMode="tel"
                      autoComplete="tel"
                    />
                    <PublicFormField
                      label={getFiservFieldLabel("business_website")}
                      name="website"
                      type="url"
                      value={values.website}
                      onChange={(value) => setFieldValue("website", value)}
                      onBlur={() => handleBlur("website")}
                      required
                      error={
                        touchedFields.website ? mergedFieldErrors.website : null
                      }
                      inputMode="url"
                      autoComplete="url"
                    />
                    <PublicFormSelectField
                      label={getFiservFieldLabel("company_structure")}
                      name="companyStructure"
                      value={values.companyStructure}
                      options={getFiservFieldOptions(
                        "company_structure",
                        fiservContractVersion,
                      )}
                      onChange={(value) =>
                        setFieldValue("companyStructure", value)
                      }
                      onBlur={() => handleBlur("companyStructure")}
                      required
                      error={
                        touchedFields.companyStructure
                          ? mergedFieldErrors.companyStructure
                          : null
                      }
                    />
                    <PublicFormSelectField
                      label={getFiservFieldLabel("state_filed")}
                      name="stateFiled"
                      value={values.stateFiled}
                      options={FISERV_US_STATE_OPTIONS}
                      onChange={(value) => setFieldValue("stateFiled", value)}
                      onBlur={() => handleBlur("stateFiled")}
                      required
                      error={
                        touchedFields.stateFiled
                          ? mergedFieldErrors.stateFiled
                          : null
                      }
                    />
                  </div>
                  <PublicFormField
                    label={getFiservFieldLabel("products_services_sold")}
                    name="productsServicesSold"
                    value={values.productsServicesSold}
                    onChange={(value) =>
                      setFieldValue("productsServicesSold", value)
                    }
                    onBlur={() => handleBlur("productsServicesSold")}
                    required
                    error={
                      touchedFields.productsServicesSold
                        ? mergedFieldErrors.productsServicesSold
                        : null
                    }
                  />
                  <div className="space-y-2">
                    <label className="text-[13px] font-medium text-[#536170]">
                      {getFiservFieldLabel("has_additional_owners_25_pct")}
                      <span className="ml-0.5 text-[#E5484D]">*</span>
                    </label>
                    <input
                      type="hidden"
                      name="hasAdditionalOwners25Pct"
                      value={values.hasAdditionalOwners25Pct}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      {["Yes", "No"].map((option) => {
                        const isSelected =
                          values.hasAdditionalOwners25Pct === option;

                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() =>
                              setFieldValue("hasAdditionalOwners25Pct", option)
                            }
                            onBlur={() =>
                              handleBlur("hasAdditionalOwners25Pct")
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
                    {touchedFields.hasAdditionalOwners25Pct &&
                    mergedFieldErrors.hasAdditionalOwners25Pct ? (
                      <p className="text-[11.5px] text-[#E5484D]">
                        {mergedFieldErrors.hasAdditionalOwners25Pct}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label="EIN"
                    name="ein"
                    value={values.ein}
                    onChange={(value) => setFieldValue("ein", value)}
                    onBlur={() => handleBlur("ein")}
                    error={touchedFields.ein ? mergedFieldErrors.ein : null}
                    inputMode="text"
                    autoComplete="off"
                  />
                  <PublicFormField
                    label="Business start date"
                    name="businessStartDate"
                    value={values.businessStartDate}
                    onChange={(value) =>
                      setFieldValue("businessStartDate", value)
                    }
                    onBlur={() => handleBlur("businessStartDate")}
                    error={
                      touchedFields.businessStartDate
                        ? mergedFieldErrors.businessStartDate
                        : null
                    }
                    placeholder="MM/DD/YYYY"
                  />
                </div>
              )}
            </div>

            <div className="border-t border-[#EEF2F6] pt-5">
              <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                Business address
              </h3>

              {isFiserv ? (
                <>
                  <PublicFormField
                    label={getFiservFieldLabel("business_address")}
                    name="businessAddressStreet"
                    value={values.businessAddressStreet}
                    onChange={(value) =>
                      setFieldValue("businessAddressStreet", value)
                    }
                    onBlur={() => handleBlur("businessAddressStreet")}
                    required
                    error={
                      touchedFields.businessAddressStreet
                        ? mergedFieldErrors.businessAddressStreet
                        : null
                    }
                    autoComplete="street-address"
                  />

                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <PublicFormField
                      label={getFiservFieldLabel("business_city")}
                      name="businessAddressCity"
                      value={values.businessAddressCity}
                      onChange={(value) =>
                        setFieldValue("businessAddressCity", value)
                      }
                      onBlur={() => handleBlur("businessAddressCity")}
                      required
                      error={
                        touchedFields.businessAddressCity
                          ? mergedFieldErrors.businessAddressCity
                          : null
                      }
                      autoComplete="address-level2"
                    />
	                    <PublicFormSelectField
	                      label={getFiservFieldLabel("business_state")}
	                      name="businessAddressState"
	                      value={values.businessAddressState}
	                      options={FISERV_US_STATE_OPTIONS}
	                      onChange={(value) =>
	                        setFieldValue("businessAddressState", value)
	                      }
                      onBlur={() => handleBlur("businessAddressState")}
                      required
                      error={
                        touchedFields.businessAddressState
                          ? mergedFieldErrors.businessAddressState
                          : null
                      }
                      autoComplete="address-level1"
                    />
                    <PublicFormField
                      label={getFiservFieldLabel("business_zip")}
                      name="businessAddressZip"
                      value={values.businessAddressZip}
                      onChange={(value) =>
                        setFieldValue("businessAddressZip", value)
                      }
                      onBlur={() => handleBlur("businessAddressZip")}
                      required
                      error={
                        touchedFields.businessAddressZip
                          ? mergedFieldErrors.businessAddressZip
                          : null
                      }
                      inputMode="numeric"
                      autoComplete="postal-code"
                    />
                  </div>
                </>
              ) : (
                <>
                  <PublicFormField
                    label={
                      isStandardPreApplication
                        ? getStandardFieldLabel("business_address")
                        : "Street address"
                    }
                    name="streetAddress"
                    value={values.streetAddress}
                    onChange={(value) => setFieldValue("streetAddress", value)}
                    onBlur={() => handleBlur("streetAddress")}
                    required
                    error={
                      touchedFields.streetAddress
                        ? mergedFieldErrors.streetAddress
                        : null
                    }
                    autoComplete="street-address"
                  />

                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <PublicFormField
                      label={
                        isStandardPreApplication
                          ? getStandardFieldLabel("business_city")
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
                    {isStandardPreApplication ? (
                      <PublicFormSelectField
                        label={getStandardFieldLabel("business_state")}
                        name="state"
                        value={values.state}
                        options={getStandardFieldOptions("business_state")}
                        onChange={(value) => setFieldValue("state", value)}
                        onBlur={() => handleBlur("state")}
                        required
                        error={
                          touchedFields.state ? mergedFieldErrors.state : null
                        }
                        autoComplete="address-level1"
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
                        isStandardPreApplication
                          ? getStandardFieldLabel("business_zip")
                          : "ZIP"
                      }
                      name="zip"
                      value={values.zip}
                      onChange={(value) => setFieldValue("zip", value)}
                      onBlur={() => handleBlur("zip")}
                      required
                      error={touchedFields.zip ? mergedFieldErrors.zip : null}
                      inputMode="numeric"
                      autoComplete="postal-code"
                    />
                  </div>
                </>
              )}
            </div>

            {isFiserv ? (
              <div className="border-t border-[#EEF2F6] pt-5">
                <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                  Legal address
                </h3>

                <label className="mb-4 flex cursor-pointer items-start gap-2 rounded-lg px-1 py-2 text-left">
                  <span className="relative mt-0.5 flex size-4 shrink-0">
                    <input
                      type="checkbox"
                      name="legalAddressSameAsBusiness"
                      value="true"
                      checked={legalAddressSameAsBusiness}
                      onChange={(event) =>
                        setLegalAddressSameAsBusiness(event.target.checked)
                      }
                      className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-[#D0D5DD] bg-white transition-colors checked:border-[#0F766E] checked:bg-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/20 focus-visible:ring-offset-1"
                    />
                    <Check
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 text-white opacity-0 transition-opacity peer-checked:opacity-100"
                      strokeWidth={3}
                    />
                  </span>
                  <span>
                    <span className="block text-[12.5px] font-medium leading-tight text-[#172033]">
                      {getFiservFieldLabel("legal_address_same_as_business")}
                    </span>
                  </span>
                </label>

                <PublicFormField
                  label={getFiservFieldLabel("legal_address")}
                  name="legalAddressStreet"
                  value={values.legalAddressStreet}
                  onChange={(value) =>
                    setFieldValue("legalAddressStreet", value)
                  }
                  onBlur={() => handleBlur("legalAddressStreet")}
                  required={!legalAddressSameAsBusiness}
                  error={
                    touchedFields.legalAddressStreet
                      ? mergedFieldErrors.legalAddressStreet
                      : null
                  }
                  autoComplete="street-address"
                  readOnly={legalAddressSameAsBusiness}
                  helpText={
                    legalAddressSameAsBusiness
                      ? "Using the business address."
                      : undefined
                  }
                />

                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <PublicFormField
                    label={getFiservFieldLabel("legal_city")}
                    name="legalAddressCity"
                    value={values.legalAddressCity}
                    onChange={(value) =>
                      setFieldValue("legalAddressCity", value)
                    }
                    onBlur={() => handleBlur("legalAddressCity")}
                    required={!legalAddressSameAsBusiness}
                    error={
                      touchedFields.legalAddressCity
                        ? mergedFieldErrors.legalAddressCity
                        : null
                    }
                    autoComplete="address-level2"
                    readOnly={legalAddressSameAsBusiness}
                  />
	                    <PublicFormSelectField
	                      label={getFiservFieldLabel("legal_state")}
	                      name="legalAddressState"
	                      value={values.legalAddressState}
	                      options={FISERV_US_STATE_OPTIONS}
	                      onChange={(value) =>
	                        setFieldValue("legalAddressState", value)
	                      }
                    onBlur={() => handleBlur("legalAddressState")}
                    required={!legalAddressSameAsBusiness}
                    error={
                      touchedFields.legalAddressState
                        ? mergedFieldErrors.legalAddressState
                        : null
                    }
                    autoComplete="address-level1"
                    readOnly={legalAddressSameAsBusiness}
                  />
                  <PublicFormField
                    label={getFiservFieldLabel("legal_zip")}
                    name="legalAddressZip"
                    value={values.legalAddressZip}
                    onChange={(value) =>
                      setFieldValue("legalAddressZip", value)
                    }
                    onBlur={() => handleBlur("legalAddressZip")}
                    required={!legalAddressSameAsBusiness}
                    error={
                      touchedFields.legalAddressZip
                        ? mergedFieldErrors.legalAddressZip
                        : null
                    }
                    inputMode="numeric"
                    autoComplete="postal-code"
                    readOnly={legalAddressSameAsBusiness}
                  />
                </div>

                {fiservContractVersion === 3 &&
                !legalAddressSameAsBusiness ? (
                  <fieldset
                    ref={billingAddressGroupRef}
                    tabIndex={-1}
                    className="mt-5 space-y-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/20 focus-visible:ring-offset-2"
                  >
                    <legend className="text-[13px] font-medium text-[#536170]">
                      Which address do you use for billing?
                      <span className="ml-0.5 text-[#E5484D]">*</span>
                    </legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {getFiservFieldOptions(
                        "billing_address_source",
                        fiservContractVersion,
                      ).map((option) => {
                        const isSelected =
                          values.billingAddressSource === option.value;

                        return (
                          <label
                            key={option.value}
                            className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[14px] font-medium transition-colors focus-within:ring-2 focus-within:ring-[#0F766E]/20 focus-within:ring-offset-1 ${
                              isSelected
                                ? "border-[#0F766E] bg-[#EAF6F4] text-[#0B5E59]"
                                : "border-[#DCE3EA] bg-white text-[#3B4A5C] hover:bg-[#F5F7F9]"
                            }`}
                          >
                            <input
                              type="radio"
                              name="billingAddressSource"
                              value={option.value}
                              checked={isSelected}
                              onChange={() =>
                                setFieldValue(
                                  "billingAddressSource",
                                  option.value,
                                )
                              }
                              onBlur={() =>
                                handleBlur("billingAddressSource")
                              }
                              className="size-4 accent-[#0F766E]"
                            />
                            <span>{option.label}</span>
                          </label>
                        );
                      })}
                    </div>
                    {touchedFields.billingAddressSource &&
                    mergedFieldErrors.billingAddressSource ? (
                      <p className="flex items-center gap-1 text-[11.5px] text-[#E5484D]">
                        <AlertCircle className="size-3" />
                        {mergedFieldErrors.billingAddressSource}
                      </p>
                    ) : null}
                  </fieldset>
                ) : null}
              </div>
            ) : null}

            {!isStandardPreApplication && !isFiserv ? (
              <div className="border-t border-[#EEF2F6] pt-5">
                <h3 className="mb-4 text-[13px] font-semibold text-[#172033]">
                  Contact information
                </h3>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <PublicFormField
                    label="Phone"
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
                </div>

                <div className="mt-4">
                  <PublicFormField
                    label="Website"
                    name="website"
                    type="url"
                    value={values.website}
                    onChange={(value) => setFieldValue("website", value)}
                    onBlur={() => handleBlur("website")}
                    error={
                      touchedFields.website ? mergedFieldErrors.website : null
                    }
                    inputMode="url"
                    autoComplete="url"
                  />
                </div>
              </div>
            ) : null}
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
              onClick={onBack}
              className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
            >
              <ArrowLeft className="size-4" strokeWidth={2} />
              Back
            </button>
          </div>
        </div>
      </form>

      <PublicFormStickyActionBar
        formId="public-form-business"
        submitLabel="Save and continue"
        pendingLabel="Saving..."
        showBack
        onBack={onBack}
        isPending={isPending}
      />
    </>
  );
}
