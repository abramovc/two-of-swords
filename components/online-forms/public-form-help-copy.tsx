import {
  PUBLIC_FORM_HELP_FALLBACK_COPY,
  type PublicFormContact,
} from "@/modules/online-forms/public-contact";

type PublicFormHelpCopyProps = {
  publicContact?: PublicFormContact | null;
  emailClassName?: string;
};

export function PublicFormHelpCopy({
  publicContact,
  emailClassName = "font-medium text-[#172033]",
}: PublicFormHelpCopyProps) {
  const contactEmail = publicContact?.contactEmail?.trim();
  const contactName = publicContact?.contactName?.trim();

  if (!contactEmail) {
    return <>{PUBLIC_FORM_HELP_FALLBACK_COPY}</>;
  }

  return (
    <>
      If you have any questions about this application, please email{" "}
      {contactName ? `${contactName} at ` : null}
      <a className={emailClassName} href={`mailto:${contactEmail}`}>
        {contactEmail}
      </a>
      .
    </>
  );
}
