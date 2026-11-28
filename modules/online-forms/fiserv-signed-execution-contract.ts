export const FISERV_FULL_STANDARD_SIGNING_ACKNOWLEDGMENT =
  "I am authorized to sign for this business and agree to use the name and initials above as my electronic signature.";

export const FISERV_FULL_STANDARD_DISCLOSURE_VERSION =
  "fiserv_full_standard_authority_esign_v1";
export const FISERV_FULL_STANDARD_CEREMONY_VERSION =
  "fiserv_full_standard_ceremony_v1";
export const FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION =
  "fiserv_full_standard_accepted_execution_v1" as const;
export const FISERV_FULL_STANDARD_SIGNING_TIMEZONE = "UTC";

export const FISERV_SIGNER_NAME_MISMATCH_MESSAGE =
  "Enter your full legal name exactly as shown above.";
export const FISERV_SIGNER_NAME_REQUIRED_MESSAGE =
  "Enter your full legal name.";
export const FISERV_SIGNER_INITIALS_REQUIRED_MESSAGE = "Enter your initials.";

export function normalizeFiservSignerName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

export function normalizeFiservSignerInitials(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function deriveFiservSignerInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part.match(/\p{L}/u)?.[0] ?? "")
    .filter(Boolean)
    .join("")
    .toLocaleUpperCase("en-US");
}

export function isValidFiservSignerInitials(value: string) {
  const normalized = normalizeFiservSignerInitials(value);

  return (
    normalized.length > 0 &&
    normalized.length <= 12 &&
    /^[\p{L}\p{M}.'’\- ]+$/u.test(normalized)
  );
}
