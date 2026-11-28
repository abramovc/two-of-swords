"use client";

import posthog from "posthog-js";

export type WorkflowAnalyticsEventName =
  | "workflow_public_form_started"
  | "workflow_public_email_captured"
  | "workflow_public_step_viewed"
  | "workflow_public_step_saved"
  | "workflow_public_review_viewed"
  | "workflow_public_review_change_clicked"
  | "workflow_public_submit_attempted"
  | "workflow_public_submit_blocked"
  | "workflow_public_submit_succeeded"
  | "workflow_public_packet_link_opened"
  | "workflow_public_document_uploaded"
  | "workflow_application_created"
  | "workflow_application_opened"
  | "workflow_application_edit_started"
  | "workflow_application_save_attempted"
  | "workflow_application_save_blocked"
  | "workflow_application_save_succeeded"
  | "workflow_online_form_created"
  | "workflow_online_form_opened"
  | "workflow_online_form_utm_saved"
  | "workflow_completion_link_copied"
  | "workflow_pricing_saved"
  | "workflow_supporting_document_uploaded"
  | "workflow_status_changed";

export type WorkflowArea =
  | "public_form"
  | "internal_application"
  | "online_form"
  | "document_upload";

export type WorkflowRouteTemplate =
  | "/applications"
  | "/applications/new"
  | "/applications/[id]"
  | "/documents/[id]"
  | "/online-forms"
  | "/online-forms/[id]"
  | "/forms/[slug]"
  | "/forms/packet/[token]"
  | "/forms/continue/[token]"
  | "unknown";

export type WorkflowBlockerCode =
  | "missing_required_field"
  | "validation_failed"
  | "missing_required_document"
  | "pricing_missing"
  | "email_required"
  | "email_invalid"
  | "session_expired"
  | "token_invalid"
  | "auth_required"
  | "network_error"
  | "server_error"
  | "storage_unavailable"
  | "upload_type_invalid"
  | "upload_too_large"
  | "unknown";

type SafeWorkflowAnalyticsValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[];

export type WorkflowAnalyticsProperties = Partial<{
  application_id: string;
  blocker_code: WorkflowBlockerCode;
  changed_field_count: number;
  document_count: number;
  document_kind: string;
  field_count: number;
  form_type: "reusable" | "individual";
  has_utm: boolean;
  latency_bucket: string;
  latency_ms: number;
  mime_category: string;
  online_form_id: string;
  package_key: string;
  packet_type: "reusable" | "individual";
  pricing_mode: string;
  response_status: string;
  route: WorkflowRouteTemplate;
  size_bucket: string;
  source_type: string;
  status: string;
  step_key: string;
  utm_key_count: number;
  workflow_area: WorkflowArea;
}> & {
  [key: string]: SafeWorkflowAnalyticsValue | undefined;
};

const forbiddenPropertyNames = new Set([
  "account",
  "accountnumber",
  "apikey",
  "autosavedata",
  "bank",
  "bankaccount",
  "bankrouting",
  "continuationlink",
  "continuationtoken",
  "dateofbirth",
  "dob",
  "document",
  "documentcontent",
  "documentcontents",
  "draftdata",
  "email",
  "encryptedpayload",
  "error",
  "errormessage",
  "formdata",
  "href",
  "link",
  "message",
  "owneridentity",
  "payload",
  "pricingdata",
  "prompt",
  "publicsessionid",
  "response",
  "routing",
  "routingnumber",
  "secret",
  "session",
  "slug",
  "ssn",
  "stack",
  "token",
  "url",
  "values"
]);

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizePropertyName(name: string) {
  return name.replace(/[-_\s]/g, "").toLowerCase();
}

function sanitizeAnalyticsValue(value: unknown): SafeWorkflowAnalyticsValue | undefined {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return value;
  }

  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value;
  }

  if (Array.isArray(value) && value.every((item) => typeof item === "number")) {
    return value;
  }

  return undefined;
}

function sanitizeAnalyticsProperties(properties: WorkflowAnalyticsProperties) {
  const safeProperties: Record<string, SafeWorkflowAnalyticsValue> = {};

  Object.entries(properties).forEach(([key, value]) => {
    const normalizedKey = normalizePropertyName(key);

    if (forbiddenPropertyNames.has(normalizedKey)) {
      return;
    }

    if (normalizedKey === "route" && typeof value === "string") {
      safeProperties[key] = getWorkflowRouteTemplate(value);
      return;
    }

    if (
      (normalizedKey === "applicationid" || normalizedKey === "onlineformid") &&
      typeof value === "string"
    ) {
      const safeId = parseSafeWorkflowId(value);

      if (safeId) {
        safeProperties[key] = safeId;
      }

      return;
    }

    const safeValue = sanitizeAnalyticsValue(value);

    if (safeValue !== undefined) {
      safeProperties[key] = safeValue;
    }
  });

  return safeProperties;
}

export function parseSafeWorkflowId(id: string | null | undefined) {
  if (!id) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(id);

    return uuidPattern.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function getWorkflowRouteTemplate(pathname: string): WorkflowRouteTemplate {
  const safePathname =
    pathname.startsWith("/") && !pathname.startsWith("//")
      ? pathname.split("?")[0]?.split("#")[0] || "/"
      : "/";
  const segments = safePathname.split("/").filter(Boolean);

  if (segments[0] === "documents" && segments.length === 2) {
    return "/documents/[id]";
  }

  if (segments[0] === "applications") {
    if (segments[1] === "new") {
      return "/applications/new";
    }

    return segments[1] ? "/applications/[id]" : "/applications";
  }

  if (segments[0] === "online-forms") {
    return segments[1] ? "/online-forms/[id]" : "/online-forms";
  }

  if (segments[0] === "forms") {
    if (segments[1] === "packet") {
      return "/forms/packet/[token]";
    }

    if (segments[1] === "continue") {
      return "/forms/continue/[token]";
    }

    return segments[1] ? "/forms/[slug]" : "unknown";
  }

  return "unknown";
}

export function getPublicFormRouteTemplate(contextKey: string): WorkflowRouteTemplate {
  return contextKey.startsWith("packet/")
    ? "/forms/packet/[token]"
    : "/forms/[slug]";
}

export function getSafeWorkflowHref(href: string) {
  if (
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.includes("?") ||
    href.includes("#") ||
    /^https?:\/\//i.test(href)
  ) {
    return null;
  }

  return getWorkflowRouteTemplate(href);
}

export function getLatencyBucket(latencyMs: number) {
  if (latencyMs < 1_000) {
    return "under_1s";
  }

  if (latencyMs < 3_000) {
    return "1s_to_3s";
  }

  if (latencyMs < 8_000) {
    return "3s_to_8s";
  }

  return "over_8s";
}

export function getSizeBucket(sizeBytes: number) {
  if (sizeBytes < 100_000) {
    return "under_100kb";
  }

  if (sizeBytes < 1_000_000) {
    return "100kb_to_1mb";
  }

  if (sizeBytes < 10_000_000) {
    return "1mb_to_10mb";
  }

  return "over_10mb";
}

export function captureWorkflowEvent(
  eventName: WorkflowAnalyticsEventName,
  properties: WorkflowAnalyticsProperties = {}
) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    posthog.capture(eventName, sanitizeAnalyticsProperties(properties));
  } catch {
    return;
  }
}
