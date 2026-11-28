import type { ReactNode } from "react";
import { DialogFooter, DialogCancel, dialogPrimaryClass } from "./dialog";
import {
  labelClass,
  errorClass,
} from "@/components/partners/pinned/term-controls";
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
}: {
  onCancel: () => void;
  submitLabel?: string;
}) {
  return (
    <DialogFooter>
      <DialogCancel onClick={onCancel}>Cancel</DialogCancel>
      <button type="submit" className={dialogPrimaryClass}>
        {submitLabel}
      </button>
    </DialogFooter>
  );
}
