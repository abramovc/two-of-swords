"use client";
import { useId, useState, type ReactNode } from "react";
import {
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogCancel,
  dialogPrimaryClass,
  dialogInputClass,
} from "@/components/residuals/pinned/dialog";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  labelClass,
  errorClass,
} from "@/components/partners/pinned/term-controls";
import {
  CATALOG,
  sourceUploadFormats,
  type FileRole,
  type FileFormat,
  type DraftScope,
} from "@/modules/residuals/intake-contracts";
import { useIntakeSave } from "./save-state";
export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-err`} className={errorClass}>
          {error}
        </p>
      )}
    </div>
  );
}
export function DialogButtons({
  onCancel,
  submitLabel = "Save",
  disabled = false,
}: {
  onCancel: () => void;
  submitLabel?: string;
  disabled?: boolean;
}) {
  return (
    <DialogFooter>
      <DialogCancel disabled={disabled} onClick={onCancel}>
        Cancel
      </DialogCancel>
      <button disabled={disabled} type="submit" className={dialogPrimaryClass}>
        {submitLabel}
      </button>
    </DialogFooter>
  );
}
export function AddScopeForm({
  target,
  onClose,
}: {
  target: DraftScope;
  onClose: () => void;
}) {
  const id = useId(),
    save = useIntakeSave(),
    [role, setRole] = useState<FileRole>("revenue"),
    [provider, setProvider] = useState(""),
    [catalog, setCatalog] = useState(""),
    [scope, setScope] = useState(""),
    [format, setFormat] = useState<FileFormat>("xlsx"),
    [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!provider.trim() || !scope.trim()) {
          setError("Enter the origin/provider and report/account scope.");
          return;
        }
        const r = await save.run({
          operation: "addIntakeScope",
          requestId: crypto.randomUUID(),
          ...target,
          catalogId: catalog || null,
          provider: provider.trim(),
          reportScope: scope.trim(),
          role,
          format,
        });
        if (r.ok) onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Add report scope</DialogTitle>
        <DialogDescription>
          Keep distinct reports or account scopes separate. References and
          comparisons add no revenue.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field id={`${id}-role`} label="File role">
          <AppSelect
            id={`${id}-role`}
            value={role}
            onValueChange={(v) => {
              setRole(v as FileRole);
              setProvider("");
              setCatalog("");
            }}
            options={[
              { value: "revenue", label: "Revenue" },
              { value: "reference", label: "Mapping / reference · no revenue" },
              {
                value: "comparison",
                label: "Final report comparison · no revenue",
              },
            ]}
            className={dialogInputClass}
          />
        </Field>
        <Field
          id={`${id}-provider`}
          label={role === "revenue" ? "Provider" : "Origin"}
        >
          {role === "revenue" ? (
            <AppSelect
              id={`${id}-provider`}
              value={catalog}
              placeholder="Choose provider"
              onValueChange={(v) => {
                const c = CATALOG.find((x) => x.id === v)!;
                setCatalog(v);
                setProvider(c.provider);
                setScope(c.scope);
                setFormat(c.formats[0]);
              }}
              options={CATALOG.map((c) => ({ value: c.id, label: c.provider }))}
              className={dialogInputClass}
            />
          ) : (
            <input
              id={`${id}-provider`}
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="For example, MidsByAgent reference"
              maxLength={120}
              className={dialogInputClass}
            />
          )}
        </Field>
        <Field id={`${id}-scope`} label="Report / account scope">
          <input
            id={`${id}-scope`}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            maxLength={200}
            className={dialogInputClass}
          />
        </Field>
        <Field id={`${id}-format`} label="Format">
          <AppSelect
            id={`${id}-format`}
            value={format}
            onValueChange={(v) => setFormat(v as FileFormat)}
            options={(role === "revenue"
              ? sourceUploadFormats({ role, format, mapping: { catalogId: catalog } })
              : ["csv", "xlsx", "xls"]
            ).map((f) => ({ value: f, label: f.toUpperCase() }))}
            className={dialogInputClass}
          />
        </Field>
        {error && (
          <p role="alert" className={errorClass}>
            {error}
          </p>
        )}
        {save.feedback}
      </DialogBody>
      <DialogButtons
        onCancel={onClose}
        disabled={save.busy}
        submitLabel="Add scope"
      />
    </form>
  );
}
