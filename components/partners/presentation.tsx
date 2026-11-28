import type { ReactNode } from "react";
import { AccessNotice } from "./pinned/page-shell";
export { pageMain } from "./pinned/page-shell";
export {
  inputClass,
  primaryButton as buttonClass,
  FormPanel as Panel,
} from "./pinned/term-controls";
import { errorClass, labelClass } from "./pinned/term-controls";
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1.5 ${labelClass}`}>
      {label}
      {children}
    </label>
  );
}
export function Notice({
  title,
  body,
  href,
  label,
}: {
  title: string;
  body: string;
  href: string;
  label: string;
}) {
  return (
    <AccessNotice
      eyebrow="Partners"
      title={title}
      body={body}
      href={href}
      cta={label}
    />
  );
}
export function ErrorMessage({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className={errorClass}>
      {error === "unconfirmed"
        ? "The result is not confirmed. Retry the same request to reconcile it; do not start another operation."
        : error === "conflict"
          ? "This record changed or conflicts with an existing record. Reload and review before trying again."
          : error === "denied"
            ? "You no longer have permission for this operation."
            : "Check the supplied values and eligibility."}
    </p>
  ) : null;
}
export const formatRate = (value: string | null) =>
  value === null
    ? "Not set"
    : `${value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")}%`;
export const formatMonth = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
