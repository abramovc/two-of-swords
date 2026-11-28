import "server-only";

import type { ReactElement } from "react";

import {
  getOperationalEmailConfig,
  type OperationalEmailConfigResult,
} from "@/lib/email/config";
import { getResendClient } from "@/lib/email/resend";

export type OperationalEmailType =
  | "application_submitted"
  | "document_request_completed";

export type OperationalEmailViewModel = {
  type: OperationalEmailType;
  merchantName?: string | null;
  applicationId: string;
  reviewUrl: string;
  packageLabel?: string | null;
  sourceLabel?: string | null;
  assigneeName?: string | null;
  eventAt?: string | null;
  timeZoneLabel?: string | null;
};

export type OperationalEmailRow = {
  label: string;
  value: string;
  mono?: boolean;
};

export type OperationalEmailContent = {
  subject: string;
  preheader: string;
  eyebrow: string;
  headline: string;
  merchant: string | null;
  context: string;
  cta: string;
  reviewUrl: string;
  rows: OperationalEmailRow[];
  footerLines: string[];
};

export type OperationalEmailViewModelValidationResult =
  | { ok: true }
  | {
      ok: false;
      invalid: Array<"reviewUrl">;
      missing: Array<"applicationId" | "reviewUrl">;
    };

export type SendOperationalEmailInput = {
  to?: string | string[] | null;
  cc?: string | string[] | null;
  subject: string;
  react?: ReactElement;
  html?: string;
  text: string;
  metadata?: {
    type?: OperationalEmailType;
  };
};

export type SendOperationalEmailResult =
  | {
      status: "sent";
      id: string | null;
    }
  | {
      status: "skipped";
      reason: "missing_config" | "invalid_input";
      invalidConfig?: string[];
      missingConfig?: string[];
    }
  | {
      status: "failed";
      reason: "send_failed";
    };

const PACKAGE_LABELS: Record<string, string> = {
  fiserv: "Full Standard Application",
  "fiserv packet": "Full Standard Application",
  "full standard": "Full Standard Application",
  "full standard application": "Full Standard Application",
  "standard preapplication": "Standard PreApp",
  "standard pre-application": "Standard PreApp",
  "standard preapp": "Standard PreApp",
  "standard pre app": "Standard PreApp",
  "preapplication": "Standard PreApp",
  "pre-application": "Standard PreApp",
  preapp: "Standard PreApp",
  standard: "Standard PreApp",
};

const SOURCE_LABELS: Record<string, string> = {
  "document request": "Document Request",
  "document slug": "Document Request",
  "individual packet": "Individual Packet",
  "online form": "Online Form",
  "public document request": "Document Request",
  reusable: "Online Form",
  "reusable online form": "Online Form",
};

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function optionalText(value: string | null | undefined) {
  const normalized = typeof value === "string" ? normalizeWhitespace(value) : "";

  return normalized || null;
}

function getNormalizedLookupKey(value: string) {
  return normalizeWhitespace(value).toLowerCase();
}

function joinParts(parts: Array<string | null | undefined>, separator = " · ") {
  return parts.filter((part): part is string => Boolean(part)).join(separator);
}

function formatEventAt(viewModel: OperationalEmailViewModel) {
  const eventAt = optionalText(viewModel.eventAt);
  const timeZoneLabel = optionalText(viewModel.timeZoneLabel);

  if (!eventAt) {
    return null;
  }

  if (!timeZoneLabel || eventAt.endsWith(timeZoneLabel)) {
    return eventAt;
  }

  return `${eventAt} ${timeZoneLabel}`;
}

function formatAssignee(value: string | null | undefined) {
  return optionalText(value) ?? "Unassigned";
}

function getMerchantSubjectFallback(viewModel: OperationalEmailViewModel) {
  return optionalText(viewModel.merchantName) ?? optionalText(viewModel.applicationId);
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizePackageLabel(value: string | null | undefined) {
  const normalized = optionalText(value);

  if (!normalized) {
    return null;
  }

  return PACKAGE_LABELS[getNormalizedLookupKey(normalized)] ?? normalized;
}

export function normalizeSourceLabel(value: string | null | undefined) {
  const normalized = optionalText(value);

  if (!normalized) {
    return null;
  }

  return SOURCE_LABELS[getNormalizedLookupKey(normalized)] ?? normalized;
}

export function validateOperationalEmailViewModel(
  viewModel: OperationalEmailViewModel,
): OperationalEmailViewModelValidationResult {
  const applicationId = optionalText(viewModel.applicationId);
  const reviewUrl = optionalText(viewModel.reviewUrl);
  const missing: Array<"applicationId" | "reviewUrl"> = [];
  const invalid: Array<"reviewUrl"> = [];

  if (!applicationId) {
    missing.push("applicationId");
  }

  if (!reviewUrl) {
    missing.push("reviewUrl");
  } else if (!isHttpUrl(reviewUrl)) {
    invalid.push("reviewUrl");
  }

  if (missing.length > 0 || invalid.length > 0) {
    return { ok: false, invalid, missing };
  }

  return { ok: true };
}

export function buildOperationalEmailContent(
  viewModel: OperationalEmailViewModel,
): OperationalEmailContent {
  const applicationId = optionalText(viewModel.applicationId);
  const merchantName = optionalText(viewModel.merchantName);
  const packageLabel = normalizePackageLabel(viewModel.packageLabel);
  const reviewUrl = optionalText(viewModel.reviewUrl) ?? "";
  const sourceLabel = normalizeSourceLabel(viewModel.sourceLabel);
  const assigneeName = formatAssignee(viewModel.assigneeName);
  const eventAt = formatEventAt(viewModel);

  if (viewModel.type === "document_request_completed") {
    const subjectTarget = getMerchantSubjectFallback(viewModel);
    const subject = subjectTarget
      ? `Requested documents submitted - ${subjectTarget}`
      : "Requested documents submitted";
    const preheader =
      joinParts([
        sourceLabel ?? "Document Request",
        eventAt ? `completed ${eventAt}` : null,
      ]) ||
      (eventAt
        ? joinParts([`Requested documents completed ${eventAt}`, assigneeName])
        : "Requested documents have been submitted and are ready to review in Two of Swords.");

    return {
      subject,
      preheader,
      eyebrow: "DOCUMENT REQUEST",
      headline: "Requested documents have been submitted",
      merchant: merchantName,
      context: sourceLabel ?? "Document Request",
      cta: "Review documents",
      reviewUrl,
      rows: [
        merchantName ? { label: "Merchant", value: merchantName } : null,
        sourceLabel ? { label: "Source", value: sourceLabel } : null,
        { label: "Assigned", value: assigneeName },
        eventAt ? { label: "Completed", value: eventAt } : null,
        applicationId ? { label: "Reference", value: applicationId, mono: true } : null,
      ].filter((row): row is OperationalEmailRow => Boolean(row)),
      footerLines: [
        "Internal notification - Two of Swords",
        "You're receiving this because you monitor merchant document requests.",
        "No documents or files are attached; review them securely in Two of Swords.",
      ],
    };
  }

  const subjectTarget = getMerchantSubjectFallback(viewModel);
  const subjectSuffix = subjectTarget
    ? packageLabel
      ? `${subjectTarget} (${packageLabel})`
      : subjectTarget
    : null;
  const subject = subjectSuffix
    ? `New application ready for review - ${subjectSuffix}`
    : "New application ready for review";
  const defaultPreheader = joinParts([
    packageLabel,
    sourceLabel,
    eventAt ? `submitted ${eventAt}` : null,
  ]);
  const preheader =
    defaultPreheader ||
    (eventAt
      ? joinParts([`Submitted ${eventAt}`, `assigned to ${assigneeName}`])
      : "A new merchant application is ready to review in Two of Swords.");

  return {
    subject,
    preheader,
    eyebrow: "NEW APPLICATION",
    headline: "An application is ready for review",
    merchant: merchantName,
    context: joinParts([packageLabel, sourceLabel]) || "Merchant application",
    cta: "Review application",
    reviewUrl,
    rows: [
      merchantName ? { label: "Merchant", value: merchantName } : null,
      packageLabel ? { label: "Package", value: packageLabel } : null,
      sourceLabel ? { label: "Source", value: sourceLabel } : null,
      { label: "Assigned", value: assigneeName },
      eventAt ? { label: "Submitted", value: eventAt } : null,
      applicationId ? { label: "Reference", value: applicationId, mono: true } : null,
    ].filter((row): row is OperationalEmailRow => Boolean(row)),
    footerLines: [
      "Internal notification - Two of Swords",
      "You're receiving this because you monitor new merchant applications.",
    ],
  };
}

function normalizeRecipients(value: string | string[] | null | undefined) {
  const values = Array.isArray(value) ? value : value ? [value] : [];

  return values
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function logOperationalEmailSkipped({
  invalid,
  missing,
  reason,
  type,
}: {
  invalid?: string[];
  missing?: string[];
  reason: string;
  type?: OperationalEmailType;
}) {
  console.warn("Operational email skipped", {
    invalidConfig: invalid,
    missingConfig: missing,
    reason,
    type,
  });
}

function logOperationalEmailFailed(type: OperationalEmailType | undefined, error: unknown) {
  console.error("Operational email send failed", {
    errorName: error instanceof Error ? error.name : typeof error,
    reason: "send_failed",
    type,
  });
}

function toMissingConfigResult(
  result: Extract<OperationalEmailConfigResult, { ok: false }>,
): SendOperationalEmailResult {
  return {
    status: "skipped",
    reason: "missing_config",
    invalidConfig: result.invalid,
    missingConfig: result.missing,
  };
}

export async function sendOperationalEmail({
  cc,
  html,
  metadata,
  react,
  subject,
  text,
  to,
}: SendOperationalEmailInput): Promise<SendOperationalEmailResult> {
  const configResult = getOperationalEmailConfig();

  if (!configResult.ok) {
    logOperationalEmailSkipped({
      invalid: configResult.invalid,
      missing: configResult.missing,
      reason: "missing_config",
      type: metadata?.type,
    });

    return toMissingConfigResult(configResult);
  }

  const recipients = normalizeRecipients(to);
  const finalTo = recipients.length > 0 ? recipients : configResult.config.defaultTo;
  const finalCc = normalizeRecipients(cc);

  if (finalTo.length === 0 || !subject.trim() || !text.trim() || (!react && !html)) {
    logOperationalEmailSkipped({
      reason: "invalid_input",
      type: metadata?.type,
    });

    return {
      status: "skipped",
      reason: "invalid_input",
    };
  }

  try {
    const resend = getResendClient(configResult.config.resendApiKey);
    const result = await resend.emails.send({
      cc: finalCc.length > 0 ? finalCc : undefined,
      from: configResult.config.from,
      html,
      react,
      replyTo: configResult.config.replyTo,
      subject,
      text,
      to: finalTo,
    });

    if (result.error) {
      logOperationalEmailFailed(metadata?.type, result.error);

      return {
        status: "failed",
        reason: "send_failed",
      };
    }

    return {
      status: "sent",
      id: result.data?.id ?? null,
    };
  } catch (error) {
    logOperationalEmailFailed(metadata?.type, error);

    return {
      status: "failed",
      reason: "send_failed",
    };
  }
}
