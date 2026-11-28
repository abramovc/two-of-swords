export const APPLICATION_OPERATIONAL_URL_MAX_LENGTH = 2048;
export const APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH = 120;

export type ApplicationOperationalDetails = {
  middeskUrl: string | null;
  hubspotUrl: string | null;
  processor: string | null;
  gateway: string | null;
};

export type ApplicationOperationalDetailsInput = {
  middeskUrl: string;
  hubspotUrl: string;
  processor: string;
  gateway: string;
};

export type ApplicationOperationalDetailsField =
  keyof ApplicationOperationalDetailsInput;

export type ApplicationOperationalDetailsValidationResult =
  | { ok: true; details: ApplicationOperationalDetails }
  | {
      ok: false;
      fieldErrors: Partial<
        Record<ApplicationOperationalDetailsField, string>
      >;
    };

function normalizeOperationalUrl(
  value: unknown,
  label: string
): { value: string | null; error?: string } {
  if (typeof value !== "string") {
    return { value: null, error: `${label} must be text.` };
  }

  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return { value: null };
  }

  let url: URL;

  try {
    url = new URL(trimmedValue);
  } catch {
    return {
      value: null,
      error: `${label} must be an absolute HTTP(S) URL.`
    };
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    !url.hostname
  ) {
    return {
      value: null,
      error: `${label} must be an absolute HTTP(S) URL.`
    };
  }

  if (url.username || url.password) {
    return {
      value: null,
      error: `${label} cannot include embedded credentials.`
    };
  }

  const normalizedValue = url.toString();

  if (normalizedValue.length > APPLICATION_OPERATIONAL_URL_MAX_LENGTH) {
    return {
      value: null,
      error: `${label} must be ${APPLICATION_OPERATIONAL_URL_MAX_LENGTH} characters or fewer.`
    };
  }

  return { value: normalizedValue };
}

export function getSafeApplicationOperationalUrl(
  value: string | null
): string | null {
  if (value === null) {
    return null;
  }

  const normalized = normalizeOperationalUrl(value, "URL");

  return normalized.error ? null : normalized.value;
}

function normalizeOperationalText(
  value: unknown,
  label: string
): { value: string | null; error?: string } {
  if (typeof value !== "string") {
    return { value: null, error: `${label} must be text.` };
  }

  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return { value: null };
  }

  if (trimmedValue.length > APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH) {
    return {
      value: null,
      error: `${label} must be ${APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH} characters or fewer.`
    };
  }

  return { value: trimmedValue };
}

export function normalizeApplicationOperationalDetails(
  input: unknown
): ApplicationOperationalDetailsValidationResult {
  const values =
    typeof input === "object" && input !== null
      ? (input as Partial<Record<ApplicationOperationalDetailsField, unknown>>)
      : {};
  const middeskUrl = normalizeOperationalUrl(values.middeskUrl, "Middesk URL");
  const hubspotUrl = normalizeOperationalUrl(values.hubspotUrl, "HubSpot URL");
  const processor = normalizeOperationalText(values.processor, "Processor");
  const gateway = normalizeOperationalText(values.gateway, "Gateway");
  const fieldErrors: Partial<
    Record<ApplicationOperationalDetailsField, string>
  > = {};

  if (middeskUrl.error) {
    fieldErrors.middeskUrl = middeskUrl.error;
  }

  if (hubspotUrl.error) {
    fieldErrors.hubspotUrl = hubspotUrl.error;
  }

  if (processor.error) {
    fieldErrors.processor = processor.error;
  }

  if (gateway.error) {
    fieldErrors.gateway = gateway.error;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    details: {
      middeskUrl: middeskUrl.value,
      hubspotUrl: hubspotUrl.value,
      processor: processor.value,
      gateway: gateway.value
    }
  };
}
