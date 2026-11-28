"use client";

// Presentation port: approved application-pricing-equipment.tsx.
// Economics and field identities come exclusively from the pricing contract.
import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FISERV_ADMIN_DEFAULT_FIELDS,
  type FiservSetupData,
} from "@/modules/applications/fiserv-setup";
import {
  FOUR_MODEL_PRICING_REVISION,
  FISERV_V3_PRICING_CONTRACT,
  getFiservCorePricingFields,
  getFiservAdvancedPricingFields,
  getFiservPricingModes,
  getInitialFiservPricingValues,
  getFiservDiscountMethodDefault,
  formatFiservPricingValue,
  normalizeFiservPricingDecimalValue,
  type FiservPricingDraft,
  type FiservPricingMode,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import styles from "./application-level2.module.css";

type PricingMode = FiservPricingMode;
type Unit = "$" | "%";
type DiscountMethod = "monthly" | "daily";
type PricingField = { id: string; label: string; unit: Unit };
const field = (
  f: ReturnType<typeof getFiservCorePricingFields>[number],
): PricingField => ({
  id: f.key,
  label: f.displayLabel ?? f.label,
  unit: f.unit === "currency" ? "$" : "%",
});
const PRICING_MODELS = getFiservPricingModes(FOUR_MODEL_PRICING_REVISION).map(
  (mode) => {
    const fields = getFiservCorePricingFields(
      mode.key,
      FOUR_MODEL_PRICING_REVISION,
    ).map(field);
    const card = mode.key === "surcharge" || mode.key === "cash_discount";
    return {
      id: mode.key,
      label: mode.label,
      description: mode.meta,
      groups: card
        ? [
            { title: "Credit card", fields: fields.slice(0, 3) },
            { title: "Debit card", fields: fields.slice(3) },
          ]
        : [
            { title: "Per transaction", fields: fields.slice(0, 2) },
            {
              title:
                mode.key === "ic_plus"
                  ? "Card brand discount"
                  : "Card brand qualified rate",
              fields: fields.slice(2),
            },
          ],
      defaults: Object.fromEntries([
        ...fields.map((f) => [
          f.id,
          getInitialFiservPricingValues(
            mode.key,
            FISERV_V3_PRICING_CONTRACT,
            FOUR_MODEL_PRICING_REVISION,
          )[f.id],
        ]),
        ["discount_method", getFiservDiscountMethodDefault(mode.key)],
      ]),
      discountMethod: getFiservDiscountMethodDefault(mode.key),
    };
  },
);
const ADVANCED_FIELDS = getFiservAdvancedPricingFields(
  FISERV_V3_PRICING_CONTRACT,
).map(field);
const INTERNAL_SETTINGS = FISERV_ADMIN_DEFAULT_FIELDS.filter(
  (f) => f.key !== "discount",
);
const DISCOUNT_METHOD_OPTIONS: { id: DiscountMethod; label: string }[] = [
  { id: "monthly", label: "Monthly" },
  { id: "daily", label: "Daily" },
];
const YES_NO_OPTIONS: { id: "yes" | "no"; label: string }[] = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
];
const isNonNegativeNumber = (value: string) =>
  !value.trim() ||
  /^\d+(?:\.\d+)?$/.test(normalizeFiservPricingDecimalValue(value));
const formatAmount = (value: string, unit: Unit) =>
  formatFiservPricingValue({
    value,
    unit: unit === "$" ? "currency" : "percent",
  });

const rowGrid = cn(styles.row, styles.two);
const labelText = "text-[13px] text-[#6B7684]";
const valueText = "min-w-0 text-[14px] text-[#25313E]";
const blankText = "min-w-0 text-[14px] text-[#9AA5B1]";
const captionText = "text-[12px] text-[#98A2AE]";
const inputClass =
  "w-full border-0 border-b border-[#D5DDE5] bg-transparent pb-1 text-[13.5px] leading-snug text-[#1A2430] outline-none transition-colors placeholder:text-[#B6C0CA] hover:border-[#B6C0CA] focus:border-[#0F766E] focus:ring-0 disabled:opacity-60";

function SectionHeader({ note }: { note: React.ReactNode }) {
  return (
    <div className="border-b border-[#E9EFF4] pb-3">
      <p className="text-pretty text-[13px] leading-relaxed text-[#6B7684]">
        {note}
      </p>
    </div>
  );
}

function GroupHeading({
  title,
  note,
}: {
  title: string;
  note?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-[#E9EFF4] pb-1.5 pt-5">
      <h3 className="text-[12.5px] font-medium text-[#25313E]">{title}</h3>
      {note ? (
        <p className="text-pretty text-[12.5px] leading-relaxed text-[#6B7684]">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function ViewRow({
  label,
  value,
  caption,
}: {
  label: string;
  value: string;
  caption?: string;
}) {
  return (
    <div className={cn(rowGrid, styles.compact)}>
      <p className={labelText}>{label}</p>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <p className={value ? valueText : blankText}>{value || "—"}</p>
        {caption ? <p className={captionText}>{caption}</p> : null}
      </div>
    </div>
  );
}

/** Quietly names the model default when a value has been changed from it. */
function defaultCaption(
  raw: string,
  fallback: string | undefined,
  unit: Unit,
): string | undefined {
  if (fallback === undefined || !raw.trim() || !isNonNegativeNumber(raw))
    return undefined;
  return Number(raw) === Number(fallback)
    ? undefined
    : `Default ${formatAmount(fallback, unit)}`;
}

function AmountInputRow({
  id,
  field,
  value,
  fallback,
  disabled,
  onChange,
}: {
  id: string;
  field: PricingField;
  value: string;
  fallback?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const invalid = !isNonNegativeNumber(value);
  const caption = defaultCaption(value, fallback, field.unit);
  return (
    <div className={cn(rowGrid, cn(styles.compact, styles.editing))}>
      <label htmlFor={id} className={labelText}>
        {field.label}
      </label>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <div className="flex w-full max-w-[200px] items-baseline gap-1">
            {field.unit === "$" ? (
              <span className="text-[13px] text-[#98A2AE]">$</span>
            ) : null}
            <input
              id={id}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={value}
              disabled={disabled}
              aria-invalid={invalid || undefined}
              aria-describedby={caption ? `${id}-default` : undefined}
              onChange={(e) => onChange(e.target.value)}
              className={cn(
                inputClass,
                invalid && "border-[#B42318] focus:border-[#B42318]",
              )}
            />
            {field.unit === "%" ? (
              <span className="text-[13px] text-[#98A2AE]">%</span>
            ) : null}
          </div>
          {caption ? (
            <p id={`${id}-default`} className={captionText}>
              {caption}
            </p>
          ) : null}
        </div>
        {invalid ? (
          <p className="text-[12px] text-[#B42318]">
            Enter an amount of 0 or more.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const labelId = useId();
  return (
    <div className={cn(rowGrid, cn(styles.compact, styles.editing))}>
      <p id={labelId} className={labelText}>
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="inline-flex w-fit rounded-md border border-[#D5DDE5] p-0.5"
      >
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(o.id)}
              className={cn(
                "min-w-[76px] rounded px-3 py-1 text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-60",
                selected
                  ? "bg-[#F0F7F6] font-medium text-[#0F766E]"
                  : "text-[#6B7684] hover:text-[#25313E]",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ModelSelector({
  mode,
  disabled,
  onChange,
}: {
  mode: PricingMode;
  disabled: boolean;
  onChange: (mode: PricingMode) => void;
}) {
  const labelId = useId();
  return (
    <div className={cn(rowGrid, styles.modelRow)}>
      <p id={labelId} className={cn(labelText, "pt-2")}>
        Pricing model
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={cn(styles.modelSelector, styles.fourModels)}
      >
        {PRICING_MODELS.map((m) => {
          const selected = m.id === mode;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => !selected && onChange(m.id)}
              className={cn(
                "flex min-h-[60px] flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-60",
                selected
                  ? "border-[#0F766E] bg-[#F0F7F6] ring-1 ring-[#0F766E]"
                  : "border-[#D5DDE5] bg-transparent hover:border-[#0F766E] hover:bg-[#F0F7F6]/50",
              )}
            >
              <span className="text-[13.5px] font-medium text-[#16212E]">
                {m.label}
              </span>
              <span className="text-pretty text-[12px] leading-snug text-[#6B7684]">
                {m.description}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ApplicationPricingSection({
  draft,
  committed,
  modelDrafts,
  editing,
  disabled,
  updatedLabel,
  caption = "Application pricing snapshot",
  setup,
  onChange,
  onModeChange,
}: {
  draft: FiservPricingDraft;
  committed: FiservPricingDraft;
  modelDrafts: Partial<Record<PricingMode, FiservPricingDraft>>;
  editing: boolean;
  disabled: boolean;
  updatedLabel?: string | null;
  caption?: string;
  setup: FiservSetupData | null;
  onChange: (key: string, value: string) => void;
  onModeChange: (mode: PricingMode) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedId = useId();
  const mode = draft.pricing;
  const values = draft.values;
  const model = PRICING_MODELS.find((item) => item.id === mode)!;
  const method = values.discount_method as DiscountMethod;
  const methodLabel =
    DISCOUNT_METHOD_OPTIONS.find((o) => o.id === method)?.label ?? "—";
  const pinDebit = values.pin_debit === "yes";
  const acceptEbt = values.accept_ebt === "yes" ? "yes" : "no";
  const editedAdvanced = ADVANCED_FIELDS.filter(
    (f) => values[f.id] !== committed.values[f.id],
  ).length;
  const setCount = ADVANCED_FIELDS.filter(
    (f) => (values[f.id] ?? "").trim() !== "",
  ).length;
  const otherDrafts = editing
    ? PRICING_MODELS.filter((item) => {
        const other = modelDrafts[item.id];
        if (item.id === mode || !other) return false;
        const baseline =
          committed.pricing === item.id ? committed.values : item.defaults;
        return Object.keys(item.defaults).some(
          (key) => other.values[key] !== baseline[key],
        );
      })
    : [];

  return (
    <div>
      <SectionHeader
        note={
          <>
            {caption}
            <span aria-hidden> · </span>
            Last saved {updatedLabel ?? "Not configured"}
          </>
        }
      />

      {editing ? (
        <>
          <ModelSelector
            mode={mode}
            disabled={disabled}
            onChange={onModeChange}
          />
          {otherDrafts.length > 0 ? (
            <p
              role="status"
              className={cn(
                styles.draftNotice,
                "border-b border-[#F1F5F8] py-2.5 text-pretty text-[12.5px] leading-relaxed text-[#6B7684]",
              )}
            >
              Unsaved edits to {otherDrafts.map((m) => m.label).join(" and ")}{" "}
              are kept while you edit. Saving keeps only{" "}
              <span className="font-medium text-[#25313E]">{model.label}</span>.
            </p>
          ) : null}
        </>
      ) : (
        <ViewRow
          label="Pricing model"
          value={`${model.label} · ${model.description}`}
        />
      )}

      <div className="max-w-[600px]">
        {model.groups.map((group) => (
          <section key={`${mode}-${group.title}`} aria-label={group.title}>
            <GroupHeading title={group.title} />
            {group.fields.map((field) => {
              const key = field.id;
              const raw = values[key] ?? "";
              const fallback = model.defaults[field.id];
              return editing ? (
                <AmountInputRow
                  key={key}
                  id={`pricing-${mode}-${field.id}`}
                  field={field}
                  value={raw}
                  fallback={fallback}
                  disabled={disabled}
                  onChange={(v) => onChange(key, v)}
                />
              ) : (
                <ViewRow
                  key={key}
                  label={field.label}
                  value={raw.trim() ? formatAmount(raw, field.unit) : ""}
                  caption={defaultCaption(raw, fallback, field.unit)}
                />
              );
            })}
          </section>
        ))}

        <section aria-label="Billing">
          <GroupHeading title="Billing" />
          {editing ? (
            <SegmentedControl
              label="Discount method"
              options={DISCOUNT_METHOD_OPTIONS}
              value={method}
              disabled={disabled}
              onChange={(v) => onChange("discount_method", v)}
            />
          ) : (
            <ViewRow
              label="Discount method"
              value={methodLabel}
              caption={
                method !== model.discountMethod
                  ? `Default ${DISCOUNT_METHOD_OPTIONS.find((o) => o.id === model.discountMethod)?.label}`
                  : undefined
              }
            />
          )}
        </section>

        <section aria-label="PIN debit and EBT">
          <GroupHeading title="PIN debit & EBT" />
          {editing ? (
            <>
              <div className={cn(rowGrid, cn(styles.compact, styles.editing))}>
                <p id="pricing-pin-debit-label" className={labelText}>
                  PIN debit
                </p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pinDebit}
                  aria-labelledby="pricing-pin-debit-label"
                  disabled={disabled}
                  onClick={() => onChange("pin_debit", pinDebit ? "no" : "yes")}
                  className="group inline-flex w-fit cursor-pointer items-center gap-2.5 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                      pinDebit
                        ? "border-[#0F766E] bg-[#0F766E]"
                        : "border-[#CBD5E1] bg-white",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute left-0.5 size-3.5 rounded-full shadow-sm transition-transform duration-150 motion-reduce:transition-none",
                        pinDebit
                          ? "translate-x-4 bg-white"
                          : "translate-x-0 bg-[#94A3B8]",
                      )}
                    />
                  </span>
                  <span
                    className={cn(
                      "text-[13.5px] transition-colors duration-150",
                      pinDebit
                        ? "font-medium text-[#1F2933]"
                        : "text-[#8A94A0]",
                    )}
                  >
                    {pinDebit ? "Enabled" : "Not enabled"}
                  </span>
                </button>
              </div>
              <SegmentedControl
                label="Accept EBT"
                options={YES_NO_OPTIONS}
                value={acceptEbt}
                disabled={disabled}
                onChange={(v) => onChange("accept_ebt", v)}
              />
              {acceptEbt === "yes" ? (
                <div
                  className={cn(rowGrid, cn(styles.compact, styles.editing))}
                >
                  <label htmlFor="pricing-dns-number" className={labelText}>
                    DNS number
                  </label>
                  <input
                    id="pricing-dns-number"
                    type="text"
                    autoComplete="off"
                    value={values["dns_number"] ?? ""}
                    disabled={disabled}
                    onChange={(e) => onChange("dns_number", e.target.value)}
                    className={cn(inputClass, "max-w-[200px]")}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <>
              <ViewRow
                label="PIN debit"
                value={pinDebit ? "Enabled" : "Not enabled"}
              />
              <ViewRow
                label="Accept EBT"
                value={acceptEbt === "yes" ? "Yes" : "No"}
              />
              {acceptEbt === "yes" ? (
                <ViewRow
                  label="DNS number"
                  value={(values["dns_number"] ?? "").trim()}
                />
              ) : null}
            </>
          )}
        </section>

        <div className="pt-5">
          <button
            type="button"
            aria-expanded={advancedOpen}
            aria-controls={advancedId}
            onClick={() => setAdvancedOpen((o) => !o)}
            className={cn(
              rowGrid,
              styles.compact,
              "group w-full border-t border-t-[#E9EFF4] text-left transition-colors hover:bg-[#F0F7F6]/60 focus:outline-none focus-visible:bg-[#F0F7F6]",
            )}
          >
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#25313E] group-hover:text-[#0F766E]">
              <ChevronRight
                className={cn(
                  "size-3.5 text-[#98A2AE] transition-transform",
                  advancedOpen && "rotate-90",
                )}
                strokeWidth={2}
                aria-hidden
              />
              Advanced pricing
            </span>
            <span className="text-[13px] text-[#6B7684]">
              {editing && editedAdvanced > 0
                ? `${ADVANCED_FIELDS.length} fees · ${editedAdvanced} edited`
                : `${ADVANCED_FIELDS.length} fees · ${setCount} set`}
            </span>
          </button>

          <div
            id={advancedId}
            hidden={!advancedOpen}
            className={styles.advanced}
          >
            {ADVANCED_FIELDS.map((field) => {
              const raw = values[field.id] ?? "";
              return editing ? (
                <AmountInputRow
                  key={field.id}
                  id={`pricing-advanced-${field.id}`}
                  field={field}
                  value={raw}
                  disabled={disabled}
                  onChange={(v) => onChange(field.id, v)}
                />
              ) : (
                <ViewRow
                  key={field.id}
                  label={field.label}
                  value={raw.trim() ? formatAmount(raw, field.unit) : ""}
                />
              );
            })}
          </div>
        </div>

        <ApplicationInternalSettings setup={setup} />
      </div>
    </div>
  );
}

/** Historical pricing uses the same read-only setup reader, without opting into new pricing. */
export function ApplicationInternalSettings({ setup }: { setup: FiservSetupData | null }) {
  if (!setup) return null;
  return <section aria-label="Internal settings">
    <GroupHeading title="Internal settings" note="To request changes to these settings, contact support." />
    {INTERNAL_SETTINGS.map((setting) => <ViewRow key={setting.key} label={setting.label} value={setup.adminDefaults[setting.key]} />)}
  </section>;
}
