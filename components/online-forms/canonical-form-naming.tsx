"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Globe,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  reconcileCanonicalFormNaming,
  saveCanonicalFormNaming,
} from "@/modules/online-forms/form-naming-actions";
import {
  validateFormNames,
  type FormNames,
  type FormNameErrors,
  type FormNamingState,
} from "@/modules/online-forms/form-naming";

// Pinned v0 globals.css font stacks, scoped so adjacent Product typography stays unchanged.
export const namingFont = {
  fontFamily: "'Inter', 'Inter Fallback', system-ui, sans-serif",
};
const namingMono = {
  fontFamily: "'Geist Mono', 'Geist Mono Fallback', monospace",
};

export function useCanonicalFormNaming(initial: FormNamingState) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [values, setValues] = useState<FormNames>(initial);
  const [editing, setEditing] = useState(false);
  const [errors, setErrors] = useState<FormNameErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [justPublished, setJustPublished] = useState(false);
  const busy = useRef(false);
  const editRevision = useRef(initial.revision);
  const initialRevision = initial.revision;
  useEffect(() => {
    setState(initial);
    // Preserve entered values across unrelated UTM/pricing refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRevision]);
  useEffect(() => {
    if (!justPublished) return;
    const timeout = window.setTimeout(() => setJustPublished(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [justPublished]);

  function focus(field: keyof FormNames) {
    requestAnimationFrame(() =>
      document
        .getElementById(
          field === "internalName" ? "of-internal-name" : "of-public-title",
        )
        ?.focus(),
    );
  }
  function change(field: keyof FormNames, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setError(null);
  }
  function edit() {
    if (busy.current) return;
    editRevision.current = state.revision;
    setValues(state);
    setErrors({});
    setError(null);
    setEditing(true);
    document
      .getElementById("of-lead-card")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    focus("internalName");
  }
  function cancel() {
    if (busy.current) return;
    setValues(state);
    setErrors({});
    setError(null);
    setEditing(false);
  }
  async function save() {
    if (busy.current) return;
    const validation = validateFormNames(values);
    setErrors(validation);
    if (Object.keys(validation).length) {
      focus(validation.internalName ? "internalName" : "publicTitle");
      return;
    }
    const input = {
      ...values,
      id: state.id,
      expectedRevision: state.slug ? editRevision.current : state.revision,
      intent: state.slug ? ("edit" as const) : ("first_publish" as const),
    };
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      let result;
      try {
        result = await saveCanonicalFormNaming(input);
      } catch {
        result = await reconcileCanonicalFormNaming(input);
      }
      if (result.state) {
        setState(result.state);
        setValues(result.state);
        setEditing(false);
        setJustPublished(
          input.intent === "first_publish" &&
            result.state.status === "published",
        );
        router.refresh();
      } else {
        setErrors(result.errors ?? {});
        setError(result.error ?? null);
        if (result.errors)
          focus(result.errors.internalName ? "internalName" : "publicTitle");
      }
    } catch {
      setError(
        "We couldn't confirm whether your changes were saved. Reload this form to check its current state before trying again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return {
    state,
    values,
    editing,
    errors,
    error,
    pending,
    justPublished,
    change,
    edit,
    cancel,
    save,
    visible: !state.slug || editing,
  };
}

type EditorProps = {
  values: FormNames;
  errors: FormNameErrors;
  error: string | null;
  pending: boolean;
  editing: boolean;
  publicUrl: string;
  onChange: (field: keyof FormNames, value: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

/** Presentation port of pinned v0 LeadCard/TextField, scoped to naming only. */
export function CanonicalFormNamingEditor(props: EditorProps) {
  const {
    values,
    errors,
    error,
    pending,
    editing,
    publicUrl,
    onChange,
    onSave,
    onCancel,
  } = props;
  return (
    <form
      style={namingFont}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      {editing ? (
        <div className="flex items-start gap-2 rounded-[8px] border border-[#CFEFED] bg-[#F6FEFD] px-3 py-2.5 text-[12px] leading-relaxed text-[#0A4E4B]">
          <ShieldCheck
            className="mt-0.5 size-3.5 shrink-0 text-[#0F766E]"
            strokeWidth={2}
          />
          <span>Your public link will stay the same.</span>
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-[#536170]">
          Name this form to finish setup. When you save and publish, we&apos;ll
          generate the public link and embed code — your UTM defaults below will
          be applied automatically.
        </p>
      )}
      <div className="mt-4 grid grid-cols-1 gap-4">
        {(
          [
            [
              "internalName",
              "of-internal-name",
              "Internal form name",
              "Retail Starter — Spring Campaign",
            ],
            [
              "publicTitle",
              "of-public-title",
              "Public form title",
              "Apply for Merchant Processing",
            ],
          ] as const
        ).map(([field, id, label, placeholder]) => (
          <label key={field} className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[12px] font-medium text-[#536170]">
              {label} <span className="text-[#B42318]">*</span>
            </span>
            <input
              id={id}
              type="text"
              value={values[field]}
              onChange={(event) => onChange(field, event.target.value)}
              placeholder={placeholder}
              disabled={pending}
              autoComplete="off"
              required
              aria-invalid={errors[field] ? true : undefined}
              aria-describedby={errors[field] ? `${id}-error` : undefined}
              data-1p-ignore
              data-lpignore="true"
              data-form-type="other"
              className={cn(
                "w-full rounded-[8px] border bg-white px-3 py-2 text-[13px] outline-none transition-colors focus:ring-2 text-[#172033] placeholder:text-[#B6BECB]",
                errors[field]
                  ? "border-[#E4A0A0] focus:border-[#B42318] focus:ring-[#B42318]/15"
                  : "border-[#E5EAF0] focus:border-[#0F766E] focus:ring-[#0F766E]/15",
                pending && "cursor-not-allowed bg-[#F7F9FB] text-[#A6B0BC]",
              )}
            />
            {errors[field] ? (
              <span
                id={`${id}-error`}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#B42318]"
              >
                <AlertCircle className="size-3" strokeWidth={2} />
                {errors[field]}
              </span>
            ) : null}
          </label>
        ))}
      </div>
      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-[8px] bg-[#FDECEC] px-3.5 py-3"
        >
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-[#B42318]"
            strokeWidth={2}
          />
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-[#B42318]">{error}</p>
            {[
              "We couldn't publish this form.",
              "We couldn't save these changes.",
            ].includes(error) ? (
              <p className="mt-0.5 text-[12px] leading-relaxed text-[#9A3535]">
                Nothing you entered was lost. Check your connection and try
                again.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="mt-4 flex items-center gap-2 border-t border-[#EEF2F6] pt-4 sm:justify-end">
        {editing ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-2 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
          >
            Cancel
          </button>
        ) : null}
        <CanonicalFormNamingButton {...props} />
      </div>
      {editing ? (
        <div className="mt-4 border-t border-[#EEF2F6] pt-4">
          <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
            Current public link
          </p>
          <div className="flex items-center gap-2 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2">
            <Globe
              className="size-3.5 shrink-0 text-[#0B5E59]"
              strokeWidth={1.9}
            />
            <span
              style={namingMono}
              className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#7A8696]"
            >
              {publicUrl}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-[10px] border border-dashed border-[#CFEFED] bg-[#F6FEFD] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#7A8696]">
            <Globe className="size-3.5 text-[#0B5E59]" strokeWidth={1.9} />
            <span style={namingMono} className="font-mono text-[#A6B0BC]">
              {publicUrl}/forms/…
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium bg-[#F1F4F7] text-[#536170]">
              Available after publishing
            </span>
          </div>
        </div>
      )}
    </form>
  );
}

export function CanonicalFormNamingButton({
  values,
  pending,
  editing,
  error,
  onSave,
  full = false,
}: Pick<EditorProps, "values" | "pending" | "editing" | "error" | "onSave"> & {
  full?: boolean;
}) {
  const disabled = pending || Object.keys(validateFormNames(values)).length > 0;
  const Icon = editing ? Check : Rocket;
  return (
    <button
      style={namingFont}
      type="button"
      disabled={disabled}
      onClick={onSave}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[12.5px] font-medium transition-colors",
        disabled
          ? "cursor-not-allowed border border-[#E5EAF0] bg-[#F1F4F7] text-[#A6B0BC]"
          : "bg-[#0F766E] text-white hover:bg-[#0B5E59]",
        full && "w-full py-2.5",
      )}
    >
      {!pending ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {pending
        ? editing
          ? "Saving…"
          : "Publishing…"
        : error && !full
          ? "Try again"
          : editing
            ? "Save changes"
            : "Save & publish"}
    </button>
  );
}

export function FormPublishedPayoff() {
  return (
    <div
      style={namingFont}
      className="flex items-center gap-2 rounded-[8px] border border-[#CFEFED] bg-[#F6FEFD] px-3.5 py-2.5"
    >
      <CheckCircle2
        className="size-4 shrink-0 text-[#0F766E]"
        strokeWidth={2.2}
      />
      <p className="text-[12.5px] text-[#0A4E4B]">
        Form published. The public link is ready to share.
      </p>
    </div>
  );
}
