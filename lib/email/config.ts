import "server-only";

type EmailConfigKey =
  | "RESEND_API_KEY"
  | "PAYLINE_EMAIL_FROM"
  | "PAYLINE_EMAIL_REPLY_TO"
  | "PAYLINE_INTERNAL_NOTIFICATION_TO"
  | "APP_BASE_URL";

export type OperationalEmailConfig = {
  appBaseUrl: string;
  defaultTo: string[];
  from: string;
  logoUrl: string | null;
  replyTo: string;
  resendApiKey: string;
};

export type OperationalEmailConfigResult =
  | { ok: true; config: OperationalEmailConfig }
  | {
      ok: false;
      invalid: EmailConfigKey[];
      missing: EmailConfigKey[];
    };

function getEnvValue(key: EmailConfigKey) {
  return process.env[key]?.trim() || null;
}

function parseRecipients(value: string | null) {
  return (
    value
      ?.split(",")
      .map((recipient) => recipient.trim())
      .filter(Boolean) ?? []
  );
}

function normalizeAbsoluteUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }

    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getOperationalEmailConfig(): OperationalEmailConfigResult {
  const resendApiKey = getEnvValue("RESEND_API_KEY");
  const from = getEnvValue("PAYLINE_EMAIL_FROM");
  const replyTo = getEnvValue("PAYLINE_EMAIL_REPLY_TO");
  const defaultTo = parseRecipients(getEnvValue("PAYLINE_INTERNAL_NOTIFICATION_TO"));
  const appBaseUrl = normalizeAbsoluteUrl(getEnvValue("APP_BASE_URL"));
  const logoUrl = normalizeAbsoluteUrl(process.env.PAYLINE_EMAIL_LOGO_URL?.trim() || null);

  const missing: EmailConfigKey[] = [];
  const invalid: EmailConfigKey[] = [];

  if (!resendApiKey) {
    missing.push("RESEND_API_KEY");
  }

  if (!from) {
    missing.push("PAYLINE_EMAIL_FROM");
  }

  if (!replyTo) {
    missing.push("PAYLINE_EMAIL_REPLY_TO");
  }

  if (defaultTo.length === 0) {
    missing.push("PAYLINE_INTERNAL_NOTIFICATION_TO");
  }

  if (!getEnvValue("APP_BASE_URL")) {
    missing.push("APP_BASE_URL");
  } else if (!appBaseUrl) {
    invalid.push("APP_BASE_URL");
  }

  if (missing.length > 0 || invalid.length > 0) {
    return { ok: false, invalid, missing };
  }

  return {
    ok: true,
    config: {
      appBaseUrl: appBaseUrl!,
      defaultTo,
      from: from!,
      logoUrl,
      replyTo: replyTo!,
      resendApiKey: resendApiKey!,
    },
  };
}
