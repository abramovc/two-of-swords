"use client";
import recordStyles from "@/components/workspace/record-tabs.module.css";
import { ApplicationRecordHeader } from "./application-overview";
import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";

import { useInspectionPresentation } from "@/components/partner-access/inspection-presentation";

import { Inter } from "next/font/google";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Level2Navigation,
  sectionEditButton,
  sectionEditLink,
} from "@/components/workspace/level2-navigation";
import { recordSerif } from "@/components/workspace/record-presentation";
import presentation from "@/components/workspace/level2-presentation.module.css";
import { Level2LinkMenu } from "./level2-link-menu";
import {
  WORKSPACE_NAVIGATION_REQUEST,
  type WorkspaceNavigationRequest,
} from "@/components/workspace/guarded-navigation";
import {
  APPLICATION_SUBJECTS,
  changedLevel2Rows,
  displayLevel2Value,
  visibleLevel2Rows,
  type ApplicationLevel2Data,
  type ApplicationSubject,
  type Level2Row,
  type OrdinarySection,
} from "@/modules/applications/application-level2";
import { saveApplicationLevel2Section } from "@/modules/applications/application-level2-actions";
import {
  FISERV_PRICING_MODES,
  getFiservAdvancedPricingFields,
  getFiservPricingDraftFromData,
  getFiservPricingPayload,
  getInitialFiservPricingValues,
  type FiservPricingMode,
  type FiservPricingField,
  type FiservPricingDraft,
  getFiservCorePricingFields,
  switchFiservPricingDraft,
  validateFiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { FISERV_EQUIPMENT_FIELDS } from "@/modules/applications/fiserv-setup";
import { MccIndustryCombobox } from "./mcc-industry-combobox";
import { SensitiveDataRevealModal } from "./sensitive-data-reveal-modal";
import styles from "./application-level2.module.css";
import { ApplicationPricingSection, ApplicationInternalSettings } from "./application-pricing-section";

const level2Font = Inter({ subsets: ["latin"], display: "swap" });

const inputClass =
  "w-full max-w-[380px] border-0 border-b border-[#D5DDE5] bg-transparent pb-1 text-[13.5px] leading-snug text-[#1A2430] outline-none transition-colors placeholder:text-[#B6C0CA] hover:border-[#B6C0CA] focus:border-[#0F766E] focus:ring-0 disabled:opacity-60";
const primaryButton =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#0F766E] px-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#0B5E59] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-60";
const descriptions: Record<FiservPricingMode, string> = {
  ic_plus: "Interchange + margin",
  surcharge: "Pass fees to customer",
  flat_rate: "One blended rate",
  cash_discount: "Discount for cash",
};

function makeDraft(application: ApplicationLevel2Data) {
  return {
    rows: structuredClone(application.rows),
    pricing: getFiservPricingDraftFromData(
      application.pricingSnapshot?.pricingData,
    ),
    equipment: application.fiservSetup?.equipment,
    pricingDrafts: {} as Partial<Record<FiservPricingMode, FiservPricingDraft>>,
  };
}
type Draft = ReturnType<typeof makeDraft>;

/** Level 2 enters/exits by document navigation so native unload guards history too. */
function useUnsavedChanges(blocked: boolean) {
  const [pendingNavigation, setPendingNavigation] = useState<
    (() => void) | null
  >(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingNavigation && blocked) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pendingNavigation, blocked]);
  useEffect(() => {
    if (!blocked) setPendingNavigation(null);
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "Unsaved changes";
    };
    const leave = (destination: URL) => {
      window.removeEventListener("beforeunload", unload);
      location.assign(destination.href);
    };
    // Overview already enters Level 2 with a plain anchor. Keep every workspace
    // exit a document navigation, even while clean, so Back/Forward cannot later
    // discard a dirty editor through a same-document router history entry.
    const navigate = (event: MouseEvent) => {
      const anchor =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download") ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const destination = new URL(anchor.href);
      if (
        destination.href === location.href ||
        (destination.pathname === location.pathname &&
          destination.search === location.search &&
          destination.hash)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!blocked || window.confirm("Leave without saving your changes?")) {
        leave(destination);
      }
    };
    const requestNavigation = (event: Event) => {
      const request = event as WorkspaceNavigationRequest;
      const destination = new URL(request.detail.destination, location.href);
      if (
        destination.pathname === location.pathname &&
        destination.search === location.search
      )
        return;
      event.preventDefault();
      if (blocked) setPendingNavigation(() => () => leave(destination));
      else leave(destination);
    };
    if (blocked) window.addEventListener("beforeunload", unload);
    window.addEventListener(WORKSPACE_NAVIGATION_REQUEST, requestNavigation);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener(
        WORKSPACE_NAVIGATION_REQUEST,
        requestNavigation,
      );
      document.removeEventListener("click", navigate, true);
    };
  }, [blocked]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="unsaved-title"
      aria-describedby="unsaved-description"
      onCancel={() => setPendingNavigation(null)}
      className={cn(
        styles.navigationDialog,
        "w-[calc(100vw-40px)] max-w-sm rounded-xl border border-[#E4EAF0] bg-white p-6 text-[#25313E] shadow-xl",
      )}
    >
      <h2 id="unsaved-title" className="text-base font-semibold">
        Leave without saving?
      </h2>
      <p id="unsaved-description" className="mt-2 text-sm text-[#6B7684]">
        Your changes to this section have not been saved.
      </p>
      <div className="mt-6 flex justify-end gap-4">
        <button
          type="button"
          autoFocus
          onClick={() => setPendingNavigation(null)}
          className="text-sm font-semibold text-[#0F766E]"
        >
          Keep editing
        </button>
        <button
          type="button"
          onClick={() => {
            setPendingNavigation(null);
            pendingNavigation?.();
          }}
          className={primaryButton}
        >
          Leave without saving
        </button>
      </div>
    </dialog>
  );
}

function FieldRow({
  row,
  editing,
  saving,
  error,
  two = false,
  compact = false,
  onChange,
}: {
  row: Level2Row;
  editing: boolean;
  saving: boolean;
  error?: string;
  two?: boolean;
  compact?: boolean;
  onChange: (value: string) => void;
}) {
  const id = `field-${row.fieldKey}`;
  const editable = editing && !row.readOnly;
  const value = row.value ?? "";
  const options = row.options;
  const addressPrefix = /^(business|legal)_(city|state|zip)$/.exec(
    row.fieldKey ?? "",
  )?.[1];
  return (
    <div
      className={cn(
        styles.row,
        editable && styles.editing,
        two && styles.two,
        compact && styles.compact,
      )}
    >
      <label
        htmlFor={editable ? id : undefined}
        className="text-pretty text-[13px] leading-snug text-[#6B7684]"
      >
        {addressPrefix && (
          <span className="sr-only">
            {addressPrefix === "legal" ? "Legal" : "Business"} address{" "}
          </span>
        )}
        {row.label}
      </label>
      {editable ? (
        <div className="min-w-0">
          {row.fieldKey === "products_services_sold" ? (
            <textarea
              id={id}
              name={row.fieldKey}
              rows={3}
              value={value}
              disabled={saving}
              aria-invalid={Boolean(error)}
              onChange={(event) => onChange(event.target.value)}
              className={cn(inputClass, "resize-none leading-relaxed")}
            />
          ) : row.fieldKey === "business_industry" ? (
            <MccIndustryCombobox
              id={id}
              name={row.fieldKey}
              label=""
              value={value}
              onChange={onChange}
              disabled={saving}
              variant="compact"
              emptyChoiceLabel="—"
              error={error}
            />
          ) : options ? (
            <div className="relative w-full max-w-[380px]">
              <select
                id={id}
                name={row.fieldKey}
                value={value}
                disabled={saving}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => onChange(event.target.value)}
                className={cn(
                  inputClass,
                  "max-w-none appearance-none pr-6",
                  !value && "text-[#98A2AE]",
                )}
              >
                <option value="">—</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {row.optionLabels?.[option] ?? option}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute right-0 top-1 size-3.5 text-[#98A2AE]"
              />
            </div>
          ) : (
            <div
              className={cn(
                "flex w-full items-baseline gap-1",
                two && row.unit ? "max-w-[200px]" : "max-w-[380px]",
              )}
            >
              {row.unit === "currency" && (
                <span aria-hidden className="text-[13px] text-[#98A2AE]">
                  $
                </span>
              )}
              <input
                id={id}
                name={row.fieldKey}
                type={row.type === "password" ? "text" : (row.type ?? "text")}
                inputMode={row.unit ? "decimal" : row.inputMode}
                autoComplete="off"
                value={value}
                disabled={saving}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => onChange(event.target.value)}
                className={inputClass}
              />
              {row.unit === "percent" && (
                <span aria-hidden className="text-[13px] text-[#98A2AE]">
                  %
                </span>
              )}
            </div>
          )}
          {error && (
            <p id={`${id}-error`} className="mt-1 text-[12px] text-[#B42318]">
              {error}
            </p>
          )}
        </div>
      ) : (
        <p
          className={cn(
            styles.value,
            "min-w-0 text-pretty text-[14px] leading-relaxed",
            !value ? "text-[#9AA5B1]" : "text-[#25313E]",
          )}
        >
          {displayLevel2Value(row)}
        </p>
      )}
      {!two && (
        <p
          className={cn(
            cn(styles.source, "text-[12.5px] leading-snug text-[#98A2AE]"),
            !row.source && styles.sourceEmpty,
          )}
        >
          {row.source ? (
            <>
              <span className="sr-only">Source: </span>
              {row.source}
            </>
          ) : null}
        </p>
      )}
    </div>
  );
}

export function ApplicationLevel2({
  application,
  title, record,
}: {
  record?: ApplicationDetailWorkspaceData;
  title?: string;
  application: ApplicationLevel2Data;
}) {
  const inspection = useInspectionPresentation();
  const [saved, setSaved] = useState(application);
  const [active, setActive] = useState<ApplicationSubject>("Business");
  const [draft, setDraft] = useState<Draft | null>(null);
  const source = useRef(application);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [nudge, setNudge] = useState(0);
  const [advanced, setAdvanced] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);
  const dirty =
    draft !== null &&
    JSON.stringify(draft) !== JSON.stringify(makeDraft(source.current));
  const unsavedChangesDialog = useUnsavedChanges(dirty || saving);
  // Never replace a user's draft on refresh. The captured source still detects conflicts.
  useEffect(() => {
    if (!draft && !saving) {
      setSaved(application);
      source.current = application;
    }
  }, [application]); // eslint-disable-line react-hooks/exhaustive-deps
  const locked = Boolean(
    saved.archivedAt ||
    saved.signedInputsLocked ||
    !saved.canEditApplicationAnswers,
  );
  const canEdit = !inspection && !locked && active !== "Bank";
  const shown = draft ?? makeDraft(saved);
  const pricingInvalid = Boolean(draft && active === "Pricing" && draft.pricing.pricingRevision &&
    validateFiservPricingPayload(getFiservPricingPayload(draft.pricing.pricing, draft.pricing.values,
      draft.pricing.pricingContract, draft.pricing.pricingRevision)).error);
  const section = active.toLowerCase() as OrdinarySection | "bank";
  const ordinary = active !== "Pricing" && active !== "Equipment";
  const rows = ordinary ? visibleLevel2Rows(shown.rows[section]) : [];
  const subjects = APPLICATION_SUBJECTS.filter(
    (subject) => subject !== "Bank" || saved.showBankTab,
  )
    .filter((subject) => subject !== "Pricing" || saved.showPricingTab)
    .filter((subject) => subject !== "Equipment" || (saved.isFiserv && !inspection));
  const lockMessage = inspection ? "Inspection only. These are current answers; signed artifacts preserve the accepted version." : saved.signedInputsLocked
    ? "Signed by the merchant. Signed values are read-only here."
    : saved.archivedAt
      ? "Archived. This Application is closed, so its details are a read-only record."
      : !saved.canEditApplicationAnswers
        ? "Historical Application answers are read-only."
        : null;
  const endEdit = () => {
    setDraft(null);
    setError(null);
    setErrors({});
    setNudge(0);
  };
  const switchSection = (subject: ApplicationSubject) => {
    if (subject === active || !subjects.includes(subject)) return;
    if (dirty || saving) {
      setNudge((current) => current + 1);
      return;
    }
    endEdit();
    setActive(subject);
  };
  const startEdit = () => {
    source.current = saved;
    setDraft(makeDraft(saved));
    setError(null);
    setErrors({});
  };
  const changeRow = (key: string | undefined, value: string) =>
    setDraft((current) =>
      current
        ? {
            ...current,
            rows: {
              ...current.rows,
              [section]: current.rows[section].map((row) =>
                row.fieldKey === key && !row.readOnly
                  ? { ...row, value, displayValue: undefined }
                  : row,
              ),
            },
          }
        : current,
    );
  const changePrice = (key: string, value: string) =>
    setDraft((current) =>
      current
        ? {
            ...current,
            pricing: {
              ...current.pricing,
              values: { ...current.pricing.values, [key]: value },
            },
          }
        : current,
    );

  async function save() {
    if (!draft || pending.current || !canEdit || pricingInvalid) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      const result = await saveApplicationLevel2Section({
        applicationId: saved.id,
        subject: active,
        rows: ordinary
          ? changedLevel2Rows(draft.rows[section], source.current.rows[section])
          : undefined,
        expectedAnswers: source.current.currentAnswers,
        expectedSubmissionId: source.current.acceptedSubmissionId,
        expectedSigningAuthority: source.current.signingWriteAuthority,
        pricing:
          active === "Pricing"
            ? getFiservPricingPayload(
                draft.pricing.pricing,
                draft.pricing.values,
                draft.pricing.pricingContract,
                draft.pricing.pricingRevision,
              )
            : undefined,
        expectedPricingData:
          source.current.pricingSnapshot?.pricingData ?? null,
        equipment: draft.equipment,
        expectedSetup: source.current.fiservSetupSource ?? null,
      });
      if (
        result.error ||
        Object.keys(result.fieldErrors).length ||
        !result.data
      ) {
        setError(result.error ?? "Check the highlighted values.");
        setErrors(result.fieldErrors);
        return;
      }
      setSaved(result.data);
      source.current = result.data;
      endEdit();
    } catch {
      setError(
        "We couldn’t confirm the save. Your changes are retained. Reload to check saved values before retrying.",
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  async function copy() {
    if (!saved.completionLink) return;
    try {
      await navigator.clipboard.writeText(saved.completionLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("The application link could not be copied. Try again.");
    }
  }
  const advancedFields = getFiservAdvancedPricingFields(
    shown.pricing.pricingContract,
  );
  const advancedSet = advancedFields.filter((field) =>
    shown.pricing.values[field.key]?.trim(),
  ).length;
  const advancedEdited = advancedFields.filter(
    (field) =>
      shown.pricing.values[field.key] !==
      makeDraft(source.current).pricing.values[field.key],
  ).length;
  const priceRow = (field: FiservPricingField) => (
    <FieldRow
      key={field.key}
      compact
      two
      row={{
        fieldKey: field.key,
        label: field.displayLabel ?? field.label,
        value: shown.pricing.values[field.key] ?? "",
        unit:
          field.unit === "currency" || field.unit === "percent"
            ? field.unit
            : undefined,
        displayValue:
          field.unit === "currency" && shown.pricing.values[field.key]
            ? "$" + Number(shown.pricing.values[field.key]).toFixed(2)
            : undefined,
      }}
      editing={Boolean(draft)}
      saving={saving}
      onChange={(value) => changePrice(field.key, value)}
    />
  );
  const ownerName = shown.rows.owners
    .filter(
      (row) =>
        row.fieldKey === "owner_first_name" ||
        row.fieldKey === "owner_last_name",
    )
    .map((row) => row.value)
    .filter(Boolean)
    .join(" ");
  const share = shown.rows.owners.find(
    (row) => row.fieldKey === "owner_ownership_pct",
  )?.value;

  const sectionActions = (mobile: boolean) =>
    canEdit && (
      <div className="flex shrink-0 items-center gap-4">
        {draft ? (
          <>
            <button
              type="button"
              onClick={endEdit}
              disabled={saving}
              className="text-[14px] font-medium text-[#6B7684] hover:text-[#25313E] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              key={`save-${nudge}`}
              type="button"
              onClick={save}
              disabled={saving || pricingInvalid}
              className={cn(primaryButton, nudge > 0 && styles.nudge)}
            >
              {saving ? (
                <>
                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  Saving…
                </>
              ) : mobile ? (
                "Save"
              ) : (
                "Save changes"
              )}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            aria-label={`Edit ${active.toLowerCase()}`}
            className={record && !inspection ? sectionEditLink : sectionEditButton}
          >
            <Pencil className="size-3.5" aria-hidden />
            {record && !inspection || mobile ? "Edit" : `Edit ${active.toLowerCase()}`}
          </button>
        )}
      </div>
    );
  return (
    <div
      className={cn(styles.root, level2Font.className, "min-h-full bg-white")}
    >
      <div className={cn("mx-auto w-full max-w-[924px] px-5 pb-16 sm:px-8 sm:pb-24", record && !inspection ? "pt-8 sm:pt-10" : "pt-10 sm:pt-14")}>
        {record && !inspection ? <ApplicationRecordHeader application={record} current="details" blocked={!!draft || saving} /> : <>
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-4">
          <a
            href={inspection?.applicationPath(saved.id) ?? `/applications/${saved.id}`}
            className="group inline-flex items-center gap-1.5 text-[14px] font-medium text-[#16212E] transition-colors hover:text-[#0F766E]"
          >
            <ArrowLeft
              aria-hidden
              strokeWidth={2}
              className="size-4 text-[#6B7684] group-hover:text-[#0F766E]"
            />
            Overview
          </a>
          {!inspection && <><button
            type="button"
            disabled={!saved.completionLink}
            onClick={copy}
            className={cn(
              presentation.desktopAction,
              "h-10 items-center gap-2 rounded-md border border-[#D5DDE5] bg-transparent px-4 text-[14px] font-medium text-[#16212E] transition-colors hover:border-[#0F766E] hover:text-[#0F766E] focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:cursor-not-allowed disabled:border-[#E4EAF0] disabled:text-[#98A2AE]",
            )}
          >
            {copied ? (
              <Check aria-hidden className="size-4 text-[#0F766E]" />
            ) : (
              <Copy aria-hidden strokeWidth={1.75} className="size-4" />
            )}
            <span aria-live="polite">
              {!saved.completionLink
                ? "No active application link"
                : copied
                  ? "Link copied"
                  : "Copy application link"}
            </span>
          </button>
          <div className={presentation.mobileAction}>
            <Level2LinkMenu
              available={Boolean(saved.completionLink)}
              copied={copied}
              copy={copy}
            />
          </div></>}
        </div>
        {title ? (
          <div className={presentation.identity}>
            <h1
              style={recordSerif}
              className={cn(
                presentation.title,
                "break-words text-balance leading-tight tracking-[-0.01em] text-[#172033]",
              )}
            >
              {title}
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[#6B7684]">
              {["Application details", saved.statusLabel]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        ) : null}
        </>}
        <div className={record && !inspection ? recordStyles.content : undefined}>
        {lockMessage && (
          <p className="mt-5 text-[13px] leading-relaxed text-[#6B7684]">
            {lockMessage}
          </p>
        )}
        <Level2Navigation
          sideNav={!!record && !inspection} editing={!!draft}
          record="Application"
          subjects={subjects}
          active={active}
          dirty={dirty}
          blocked={dirty || saving}
          onBlocked={() => setNudge((current) => current + 1)}
          onSwitch={switchSection}
          feedback={
            nudge
              ? saving
                ? "Wait for the save to finish before switching sections."
                : `Save or cancel your ${active} changes to switch sections.`
              : ""
          }
          actions={sectionActions}
        >
        {error && (
          <p role="alert" className="mt-4 text-[13px] text-[#B42318]">
            {error}
          </p>
        )}
        {ordinary ? (
          <>
            {active === "Owners" && (
              <div
                className={cn(
                  styles.owner,
                  !saved.showSource && styles.two,
                  "border-b border-[#E9EFF4] pb-2.5 pt-8",
                )}
              >
                <p className="text-[14px] font-semibold text-[#16212E]">
                  {ownerName || "Unnamed owner"}
                </p>
                <p className="text-[13px] text-[#6B7684]">
                  {share ? `${share}% ownership` : ""}
                </p>
              </div>
            )}
            {rows.map((row, index) => (
              <FieldRow
                key={row.fieldKey ?? index}
                row={row}
                two={!saved.showSource}
                editing={Boolean(draft) && canEdit}
                saving={saving}
                error={errors[row.fieldKey ?? row.label]}
                onChange={(value) => changeRow(row.fieldKey, value)}
              />
            ))}
          </>
        ) : active === "Pricing" ? (
          shown.pricing.pricingRevision ? <ApplicationPricingSection
            draft={shown.pricing} committed={makeDraft(source.current).pricing}
            modelDrafts={shown.pricingDrafts} editing={Boolean(draft)} disabled={saving}
            updatedLabel={saved.pricingSnapshot?.updatedLabel} setup={inspection ? null : saved.fiservSetup}
            onChange={changePrice}
            onModeChange={(mode) => setDraft((current) => {
              if (!current || mode === current.pricing.pricing) return current;
              const next = switchFiservPricingDraft(current.pricing, mode, current.pricingDrafts);
              return { ...current, pricing: next.draft, pricingDrafts: next.modelDrafts };
            })}
          /> : <>
            <p className="border-b border-[#E9EFF4] pb-3 text-[13px] leading-relaxed text-[#6B7684]">
              Application pricing snapshot
              {saved.pricingSnapshot?.updatedLabel
                ? ` · Last saved ${saved.pricingSnapshot.updatedLabel}`
                : " · Not configured"}
            </p>
            <div className={cn(styles.row, styles.two, styles.modelRow)}>
              <label
                htmlFor="pricing-mode"
                className="text-[13px] text-[#6B7684]"
              >
                Pricing mode
              </label>
              {draft ? (
                <div
                  role="radiogroup"
                  aria-label="Pricing mode"
                  className={styles.modelSelector}
                >
                  {FISERV_PRICING_MODES.map((mode) => (
                    <button
                      key={mode.key}
                      type="button"
                      role="radio"
                      aria-checked={shown.pricing.pricing === mode.key}
                      disabled={saving}
                      onClick={() =>
                        setDraft((current) =>
                          current && current.pricing.pricing !== mode.key
                            ? {
                                ...current,
                                pricing: {
                                  ...current.pricing,
                                  pricing: mode.key,
                                  values: getInitialFiservPricingValues(
                                    mode.key,
                                    current.pricing.pricingContract,
                                  ),
                                },
                              }
                            : current,
                        )
                      }
                      className={cn(
                        "flex min-h-[60px] flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-60",
                        shown.pricing.pricing === mode.key
                          ? "border-[#0F766E] bg-[#F0F7F6] ring-1 ring-[#0F766E]"
                          : "border-[#D5DDE5] bg-transparent hover:border-[#0F766E]",
                      )}
                    >
                      <span className="text-[13.5px] font-medium text-[#16212E]">
                        {mode.label}
                      </span>
                      <span className="text-pretty text-[12px] leading-snug text-[#6B7684]">
                        {descriptions[mode.key]}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[14px] text-[#25313E]">
                  {saved.pricingSnapshot
                    ? FISERV_PRICING_MODES.find(
                        (mode) => mode.key === shown.pricing.pricing,
                      )?.label +
                      " · " +
                      descriptions[shown.pricing.pricing]
                    : "—"}
                </p>
              )}
            </div>
            {(draft || saved.pricingSnapshot) && (
              <div className={styles.pricingFields}>
                {getFiservCorePricingFields(shown.pricing.pricing).map(
                  priceRow,
                )}
                <button
                  type="button"
                  onClick={() => setAdvanced(!advanced)}
                  aria-expanded={advanced}
                  aria-controls="advanced-pricing"
                  className={cn(
                    styles.row,
                    styles.two,
                    styles.compact,
                    "group mt-5 w-full border-t border-t-[#E9EFF4] text-left transition-colors hover:bg-[#F0F7F6]/60 focus-visible:bg-[#F0F7F6]",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#25313E] group-hover:text-[#0F766E]">
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        "size-3.5 text-[#98A2AE] transition-transform",
                        advanced && "rotate-90",
                      )}
                    />
                    Advanced pricing
                  </span>
                  <span className="text-[13px] text-[#6B7684]">
                    {advancedFields.length} fees ·{" "}
                    {draft && advancedEdited
                      ? advancedEdited + " edited"
                      : advancedSet + " set"}
                  </span>
                </button>
                <div
                  id="advanced-pricing"
                  hidden={!advanced}
                  className={styles.advanced}
                >
                  {advancedFields.map(priceRow)}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="border-b border-[#E9EFF4] pb-3 text-[13px] leading-relaxed text-[#6B7684]">
              <span className="font-medium text-[#0F766E]">Internal only</span>{" "}
              · Used for internal Full Standard setup review. Not shown on
              public forms or merchant review.
            </p>
            {FISERV_EQUIPMENT_FIELDS.map((field) => (
              <FieldRow
                key={field.key}
                compact
                two
                row={{
                  fieldKey: field.key,
                  label: field.label,
                  value:
                    shown.equipment?.[
                      field.key as keyof NonNullable<Draft["equipment"]>
                    ] ?? "",
                }}
                editing={Boolean(draft)}
                saving={saving}
                onChange={(value) =>
                  setDraft((current) =>
                    current?.equipment
                      ? {
                          ...current,
                          equipment: {
                            ...current.equipment,
                            [field.key]: value,
                          },
                        }
                      : current,
                  )
                }
              />
            ))}
          </>
        )}
        {active === "Pricing" && !shown.pricing.pricingRevision && !inspection && <ApplicationInternalSettings setup={saved.fiservSetup} />}
        {(active === "Owners" || active === "Bank") &&
          !inspection && saved.canOfferSensitiveDataReveal && (
            <button
              type="button"
              onClick={() => setReveal(true)}
              className="mt-6 text-[13px] font-medium text-[#0F766E]"
            >
              Reveal sensitive data
            </button>
          )}
        <SensitiveDataRevealModal
          open={reveal}
          applicationId={saved.id}
          onClose={() => setReveal(false)}
          onNoRevealableValues={() => {
            setReveal(false);
            setSaved((current) => ({
              ...current,
              canOfferSensitiveDataReveal: false,
            }));
          }}
        />
        </Level2Navigation>
        {unsavedChangesDialog}
        </div>
      </div>
    </div>
  );
}
