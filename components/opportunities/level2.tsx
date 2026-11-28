"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Loader2,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Level2Navigation,
  sectionEditLink,
} from "@/components/workspace/level2-navigation";
import recordStyles from "@/components/workspace/record-tabs.module.css";
import { OpportunityRecordHeader } from "./record-header";
import { formatCalendarDate } from "@/lib/datetime";
import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
import { MccIndustryCombobox } from "@/components/applications/mcc-industry-combobox";
import { useUnsavedChanges } from "@/components/workspace/use-unsaved-changes";
import {
  currentWorkingField,
  effectiveOpportunityFields,
  workingOpportunityReference,
} from "@/modules/opportunities/working-state";
import { inheritedAddressPairs } from "@/modules/opportunities/address-relationship";
import { immutableOpportunityField } from "@/modules/opportunities/research";
import {
  sectionChanges,
  sectionValues,
  type SectionDraft,
  type SectionSaveAttempt,
} from "@/modules/opportunities/section-save";
import type {
  OpportunityReferenceRow,
  OpportunitySubject,
} from "@/modules/opportunities/reference";
import {
  reviewedKey,
  workspaceSource,
  type OpportunityWorkspaceData,
} from "@/modules/opportunities/workspace-view";
import {
  useOpportunityWorkspace,
  type WorkspaceActions,
} from "./use-workspace";
import { useOpportunityApplicationAction } from "./application-action";
import styles from "./workspace.module.css";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";
import { ReportedBusinessEvidence } from "./reported-evidence";

const subjects = ["Business", "Owners", "Processing"] as const;

const inputClass =
  "w-full max-w-[380px] border-0 border-b border-[#D5DDE5] bg-transparent pb-1 text-[13.5px] leading-snug text-[#1A2430] outline-none transition-colors placeholder:text-[#B6C0CA] hover:border-[#B6C0CA] focus:border-[#0F766E] focus:ring-0 disabled:opacity-60";
const primary =
  "inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0F766E] px-3.5 text-[14px] font-semibold text-white hover:bg-[#0B5E59] focus-visible:outline-[#0F766E] disabled:opacity-60";

export function OpportunityLevel2({
  initial,
  actions,
}: {
  initial: OpportunityWorkspaceData;
  actions: WorkspaceActions;
}) {
  const [blockedSwitch, setBlockedSwitch] = useState(false);
  const [subject, setSubject] = useState<OpportunitySubject>("Business");
  const [noWebsite, setNoWebsite] = useState(false);
  const [draft, setDraft] = useState<SectionDraft | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [locked, setLocked] = useState(false),
    [frozen, setFrozen] = useState(false);
  const { data, setData, unavailable } = useOpportunityWorkspace(
    initial,
    actions.read,
    busy,
  );
  const base = useRef(data),
    attempt = useRef<SectionSaveAttempt | null>(null),
    inFlight = useRef(false);
  const historical = frozen || !!data.application;
  const editable = data.editable && !historical;
  const baseline = sectionValues(base.current.context, base.current.state);
  const dirty =
    !!draft &&
    (noWebsite !==
      (base.current.state.fields.business_website?.decision?.kind ===
        "no_website") ||
      Object.entries(draft).some(
        ([id, value]) => value !== baseline[id as keyof SectionDraft],
      ));
  const uncertain = !!attempt.current?.request;
  const navigationGuard = useUnsavedChanges(dirty || busy || uncertain);
  useEffect(() => {
    try {
      sessionStorage.setItem(reviewedKey(initial.id), "1");
    } catch {
      /* Tab-local UX only. */
    }
  }, [initial.id]);
  const reference = workingOpportunityReference(data.context, data.state);
  const application = useOpportunityApplicationAction({
    initialApplication: data.application,
    create: () => actions.create(data.revision),
    check: actions.check,
    blocked: !!draft || busy || locked || unavailable || !editable,
    navigationBlocked: !!draft || busy || locked || unavailable,
    onLinked: () => {
      setFrozen(true);
    },
    onOpen: (href) => location.assign(href),
  });

  function edit() {
    if (application.pending) return;
    base.current = data;
    setDraft(sectionValues(data.context, data.state));
    setBlockedSwitch(false);
    setNoWebsite(
      data.state.fields.business_website?.decision?.kind === "no_website",
    );
    attempt.current = null;
    setError("");
    setLocked(false);
  }
  function cancel() {
    if (busy || uncertain) return;
    setDraft(null);
    setBlockedSwitch(false);
    attempt.current = null;
    setError("");
    setLocked(false);
  }
  function switchSection(next: OpportunitySubject) {
    if (
      !subjects.includes(next) ||
      ((dirty || busy || uncertain) && next !== subject)
    )
      return;
    setSubject(next);
    if (!dirty) cancel();
  }
  async function save() {
    if (
      !draft ||
      inFlight.current ||
      (!editable && !attempt.current?.request) ||
      locked ||
      unavailable
    )
      return;
    if (!attempt.current) {
      try {
        attempt.current = {
          remaining: sectionChanges(
            base.current.context,
            base.current.state,
            subject,
            draft,
            noWebsite,
          ),
          revision: base.current.revision,
          request: null,
          confirmed: 0,
        };
      } catch (e) {
        setError(e instanceof Error ? e.message : "Check this section.");
        return;
      }
    }
    const batch = attempt.current;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      while (batch.remaining.length) {
        const request = batch.request ?? {
          ...batch.remaining[0],
          expectedRevision: batch.revision,
          operationId: crypto.randomUUID(),
        };
        batch.request = request;
        const result = await actions.save(request).catch(() => ({
          ok: false as const,
          error: "unconfirmed" as const,
          message:
            "Couldn’t confirm this change. Check the same save before continuing.",
        }));
        if (!result.ok) {
          if (result.error !== "unconfirmed") batch.request = null;
          setLocked(result.error === "conflict" || result.error === "denied");
          setError(
            `${batch.confirmed ? `${batch.confirmed} field change(s) saved. Remaining changes are still in this editor. ` : ""}${result.message}`,
          );
          // Invalid input can be corrected after reconciling the confirmed baseline.
          if (result.error === "invalid") attempt.current = null;
          return;
        }
        batch.request = null;
        batch.remaining.shift();
        batch.revision = result.revision;
        batch.confirmed++;
        base.current = {
          ...base.current,
          state: result.state,
          revision: result.revision,
          editable: result.editable,
        };
        setData((current) =>
          result.revision >= current.revision
            ? {
                ...current,
                state: result.state,
                revision: result.revision,
                editable: current.editable && result.editable,
              }
            : current,
        );
        if (!result.editable) {
          setFrozen(true);
          setError(
            "Application created. Confirmed changes are preserved; remaining changes were not saved.",
          );
          return;
        }
      }
      attempt.current = null;
      setDraft(null);
      setError("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const shown = draft ?? sectionValues(data.context, data.state);
  const mirrorFields = effectiveOpportunityFields(data.context, data.state);
  if (
    draft &&
    shown.legal_address_same_as_business !==
      sectionValues(data.context, data.state).legal_address_same_as_business
  )
    mirrorFields.legal_address_same_as_business = {
      value: shown.legal_address_same_as_business === "true",
      origin: { class: "internal", actorName: "" },
      addressSource: "legal",
    };
  const mirrors = inheritedAddressPairs(mirrorFields);
  const row = (field: OpportunityReferenceRow) => {
    const sourceId = mirrors.find(([target]) => target === field.id)?.[1];
    const mirrorSource =
      mirrorFields.legal_address_same_as_business?.addressSource === "legal"
        ? "Same as legal address"
        : "Same as business address";
    const value = sourceId ? (shown[sourceId] ?? "") : (shown[field.id] ?? "");
    const working = currentWorkingField(data.context, data.state, field.id);
    const label =
      field.id === "business_start_date" &&
      value &&
      (!working.decision || working.decision.kind === "undo") &&
      working.current.origin.class === "provider"
        ? "Formation / registration date"
        : field.id === "business_start_date"
          ? "Business start / formation date"
          : field.label;
    const source = sourceId ? mirrorSource : workspaceSource(data, field.id);
    const writable =
      !!draft && editable && !sourceId && !immutableOpportunityField(field.id);
    const definition = getFiservV3FieldDefinition(field.id);
    const options =
      definition.valueType === "boolean"
        ? [
            { value: "true", label: "Yes" },
            { value: "false", label: "No" },
          ]
        : definition.options;
    const id = `field-${field.id}`;
    const change = (value: string) =>
      setDraft((current) =>
        current ? { ...current, [field.id]: value } : current,
      );
    return (
      <div
        key={field.id}
        className={cn(styles.row, writable && styles.editing)}
      >
        <label
          htmlFor={writable ? id : undefined}
          className="text-[13px] text-[#6B7684]"
        >
          {label}
        </label>
        <div className="min-w-0">
          {writable ? (
            field.id === "business_industry" ? (
              <MccIndustryCombobox
                id={id}
                label={field.label}
                value={value}
                onChange={change}
                disabled={busy || locked || uncertain}
                variant="compact"
                emptyChoiceLabel="—"
              />
            ) : options ? (
              <div className="relative w-full max-w-[380px]">
                <select
                  id={id}
                  value={value}
                  disabled={busy || locked || uncertain}
                  onChange={(e) => change(e.target.value)}
                  className={cn(inputClass, "appearance-none pr-6")}
                >
                  <option value="">—</option>
                  {value && !options.some((o) => o.value === value) ? (
                    <option value={value}>{value} · current</option>
                  ) : null}
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-0 top-1 size-3.5 text-[#98A2AE]" />
              </div>
            ) : (
              <>
                <input
                  id={id}
                  value={value}
                  disabled={busy || locked || uncertain}
                  onChange={(e) => {
                    change(e.target.value);
                    if (field.id === "business_website") setNoWebsite(false);
                  }}
                  className={inputClass}
                  inputMode={
                    definition.valueType === "currency" ||
                    definition.valueType === "percent"
                      ? "decimal"
                      : definition.valueType === "email"
                        ? "email"
                        : definition.valueType === "phone"
                          ? "tel"
                          : "text"
                  }
                />
                {field.id === "business_website" ? (
                  <button
                    type="button"
                    className="mt-2 text-[12px] font-medium text-[#0F766E]"
                    disabled={busy || locked || uncertain || noWebsite}
                    onClick={() => {
                      setNoWebsite(true);
                      change("");
                    }}
                  >
                    {noWebsite ? "No website recorded" : "No website"}
                  </button>
                ) : null}
              </>
            )
          ) : (
            <p
              className={cn(
                "break-words text-pretty text-[14px] leading-relaxed",
                value ? "text-[#25313E]" : "text-[#9AA5B1]",
              )}
            >
              {sourceId && draft
                ? value || "—"
                : working.decision?.kind === "no_website"
                  ? "No website"
                  : field.id === "business_start_date" &&
                      /^\d{4}-\d{2}-\d{2}$/.test(field.value)
                    ? formatCalendarDate(field.value, {
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      })
                    : field.value || "—"}
            </p>
          )}
        </div>
        <p
          className={cn(
            cn(
              styles.source,
              "break-words text-[12.5px] leading-snug text-[#98A2AE]",
            ),
            !source && styles.sourceEmpty,
          )}
        >
          {source ? (
            <>
              <span className="sr-only">Source: </span>
              {source}
            </>
          ) : null}
        </p>
      </div>
    );
  };
  const sectionActions = (mobile: boolean) =>
    editable ? (
      <div className="flex shrink-0 items-center gap-4">
        {draft ? (
          <>
            <button
              type="button"
              onClick={cancel}
              disabled={busy || uncertain}
              className="text-[14px] font-medium text-[#6B7684] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || locked || unavailable}
              className={primary}
            >
              {busy ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Saving…
                </>
              ) : uncertain ? (
                "Check save"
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
            onClick={edit}
            disabled={unavailable || application.pending}
            aria-label={`Edit ${subject.toLowerCase()}`}
            className={sectionEditLink}
          >
            <Pencil className="size-3.5" aria-hidden />
            Edit
          </button>
        )}
      </div>
    ) : null;
  return (
    <div className={cn(styles.root, styles.level2)}>
      {navigationGuard}
      <main className="mx-auto w-full max-w-[924px] px-5 pb-16 pt-8 sm:px-8 sm:pb-24 sm:pt-10">
        <OpportunityRecordHeader data={data} current="details" action={application.action}
          editing={!!draft} notice={application.notice} />
        <div className={recordStyles.content}>
        {historical ? (
          <p className="mt-5 text-[13px] leading-relaxed text-[#6B7684]">
            Historical.{" "}
            {data.application ? (
              <>
                Application{" "}
                <span className="font-mono">{data.application.reference}</span>{" "}
                is now the source of truth for these values.
              </>
            ) : (
              "An Application now owns these values. Reload to view its link."
            )}
          </p>
        ) : null}
        {unavailable ? (
          <p role="alert" className="mt-4 text-sm text-[#B4472E]">
            Current authority could not be refreshed. Changes are paused; reload
            to continue.
          </p>
        ) : null}
        <Level2Navigation
          sideNav editing={!!draft}
          record="Opportunity"
          subjects={subjects}
          active={subject}
          dirty={dirty}
          blocked={dirty || busy || uncertain}
          onBlocked={() => setBlockedSwitch(true)}
          onSwitch={switchSection}
          feedback={
            blockedSwitch && (dirty || busy || uncertain)
              ? busy
                ? "Wait for the save to finish before switching sections."
                : uncertain
                  ? "Check save before switching sections."
                  : `Save or cancel your ${subject} changes to switch sections.`
              : ""
          }
          actions={sectionActions}
        >
        {historical && draft ? (
          <div className="mt-4 flex gap-4">
            {uncertain ? (
              <button
                className={primary}
                disabled={busy}
                onClick={() => void save()}
              >
                Check save
              </button>
            ) : (
              <button className={primary} disabled={busy} onClick={cancel}>
                Discard remaining changes
              </button>
            )}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="mt-4 text-[13px] text-[#B4472E]">
            {error}
            {locked ? (
              <a
                href={`/opportunities/${data.id}/details`}
                className="ml-2 underline"
              >
                Reload Opportunity
              </a>
            ) : null}
          </p>
        ) : null}
        {draft && subject === "Business" ? (
          <p className="mt-3 text-[12px] text-[#6B7684]">
            Legal Business Name is fixed when the Opportunity is created.
          </p>
        ) : null}
        {subject === "Owners"
          ? reference.Owners.map((owner) => (
              <div key={owner.key}>
                <div
                  className={cn(
                    styles.owner,
                    "border-b border-[#E9EFF4] pb-2.5 pt-8",
                  )}
                >
                  <p className="text-[14px] font-semibold text-[#16212E]">
                    {[shown.owner_first_name, shown.owner_last_name]
                      .filter(Boolean)
                      .join(" ") || "Unnamed owner"}
                  </p>
                  <p className="text-[13px] text-[#6B7684]">
                    {shown.owner_ownership_pct
                      ? `${shown.owner_ownership_pct}% ownership`
                      : ""}
                  </p>
                </div>
                {owner.rows.map(row)}
              </div>
            ))
          : reference[subject].map(row)}
        {subject !== "Processing" ? (
          <ReportedBusinessEvidence
            key={subject}
            evidence={
              data.reported ??
              reportedEvidence(data.enrichment.evidence, "legacy")
            }
            load={actions.evidence}
            owners={subject === "Owners"}
          />
        ) : null}
        </Level2Navigation>
        </div>
      </main>
    </div>
  );
}
