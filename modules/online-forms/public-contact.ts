export type PublicFormContact = {
  contactName: string | null;
  contactEmail: string | null;
};

export const PUBLIC_FORM_HELP_FALLBACK_COPY =
  "Questions about this application? Contact the person who sent you this link.";

export function getPublicFormContact({
  name,
  email,
}: {
  name: string | null | undefined;
  email: string | null | undefined;
}): PublicFormContact | null {
  const contactEmail = email?.trim() || null;

  if (!contactEmail) {
    return null;
  }

  return {
    contactName: name?.trim() || null,
    contactEmail,
  };
}
