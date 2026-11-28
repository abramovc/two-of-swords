"use client";

import posthog from "posthog-js";

export type AssistantAnalyticsEventName =
  | "assistant_opened"
  | "assistant_closed"
  | "assistant_message_sent"
  | "assistant_response_received"
  | "assistant_response_failed"
  | "assistant_action_card_clicked"
  | "assistant_feedback_submitted"
  | "assistant_tool_called"
  | "assistant_tool_failed"
  | "assistant_fallback_shown";

export type AssistantAppSection =
  | "dashboard"
  | "applications"
  | "application_detail"
  | "new_application"
  | "documents"
  | "document_detail"
  | "online_forms"
  | "online_form_detail"
  | "merchants"
  | "merchant_detail"
  | "unknown";

type SafeAssistantAnalyticsValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[];

export type AssistantAnalyticsProperties = Partial<{
  action_id: string;
  action_kind: string;
  action_tone: string;
  action_url_kind: string;
  application_id: string;
  app_section: AssistantAppSection;
  error_code: string;
  fallback: boolean;
  final_model: string | null;
  brain_byte_count: number;
  brain_char_count: number;
  brain_doc_count: number;
  brain_docs: string[];
  brain_hash: string;
	  brain_loaded: boolean;
	  page_context_action_count: number;
	  page_context_age_ms: number | null;
	  page_context_document_request_count: number;
	  page_context_hash: string | null;
	  page_context_link_count: number;
	  page_context_page_type: string | null;
	  page_context_received: boolean;
	  page_context_record_count: number;
	  page_context_route: string | null;
	  page_context_truncated: boolean;
	  page_context_version: number | null;
	  page_context_workspace: string | null;
	  feedback_value: "up" | "down";
  history_count: number;
  latency_bucket: string;
  latency_ms: number;
  message_length_bucket: string;
  model: string;
  online_form_id: string;
  pathname: string;
  reason: string;
  requested_model: string;
  response_id: string;
  response_status: string;
  runtime_notes_byte_count: number;
  runtime_notes_char_count: number;
  runtime_notes_hash: string;
  source: string;
  status_code: number;
  tool_failure_count: number;
  tool_names: string[];
  tools_used: boolean;
  used_openai: boolean;
}> & {
  [key: string]: SafeAssistantAnalyticsValue | undefined;
};

const forbiddenPropertyNames = new Set([
  "prompt",
  "rawprompt",
  "message",
  "response",
  "rawresponse",
  "transcript",
  "toolpayload",
  "toolinput",
  "tooloutput",
  "draftdata",
  "autosavedata",
  "ssn",
  "dob",
  "dateofbirth",
  "routingnumber",
  "accountnumber",
  "bankaccount",
  "document",
  "rawdocument",
  "encryptedpayload",
  "apikey",
  "secret"
]);

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizePropertyName(name: string) {
  return name.replace(/[-_\s]/g, "").toLowerCase();
}

function sanitizeAnalyticsValue(value: unknown): SafeAssistantAnalyticsValue | undefined {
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

function sanitizeAnalyticsProperties(properties: AssistantAnalyticsProperties) {
  const safeProperties: Record<string, SafeAssistantAnalyticsValue> = {};

  Object.entries(properties).forEach(([key, value]) => {
    if (forbiddenPropertyNames.has(normalizePropertyName(key))) {
      return;
    }

    const safeValue = sanitizeAnalyticsValue(value);

    if (safeValue !== undefined) {
      safeProperties[key] = safeValue;
    }
  });

  return safeProperties;
}

function parseSafeId(segment: string | undefined) {
  if (!segment) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(segment);

    return uuidPattern.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function getAssistantAnalyticsRouteContext(pathname: string) {
  const safePathname =
    pathname.startsWith("/") && !pathname.startsWith("//")
      ? pathname.split("?")[0]?.split("#")[0] || "/"
      : "/";
  const segments = safePathname.split("/").filter(Boolean);

  if (safePathname === "/" || safePathname === "/dashboard") {
    return {
      pathname: safePathname,
      app_section: "dashboard" as const
    };
  }

  if (segments[0] === "applications") {
    if (segments[1] === "new") {
      return {
        pathname: safePathname,
        app_section: "new_application" as const
      };
    }

    return {
      pathname: safePathname,
      app_section: segments[1] ? ("application_detail" as const) : ("applications" as const),
      application_id: parseSafeId(segments[1]) ?? undefined
    };
  }

  if (segments[0] === "online-forms") {
    return {
      pathname: safePathname,
      app_section: segments[1] ? ("online_form_detail" as const) : ("online_forms" as const),
      online_form_id: parseSafeId(segments[1]) ?? undefined
    };
  }

  if (segments[0] === "documents") {
    return {
      pathname: safePathname,
      app_section: segments[1] ? ("document_detail" as const) : ("documents" as const)
    };
  }

  if (segments[0] === "merchants") {
    return {
      pathname: safePathname,
      app_section: segments[1] ? ("merchant_detail" as const) : ("merchants" as const)
    };
  }

  return {
    pathname: safePathname,
    app_section: "unknown" as const
  };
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

export function getMessageLengthBucket(length: number) {
  if (length < 50) {
    return "under_50";
  }

  if (length < 250) {
    return "50_to_249";
  }

  if (length < 1_000) {
    return "250_to_999";
  }

  return "1000_plus";
}

export function getSafeActionHref(href: string | undefined) {
  if (
    !href ||
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.includes("?") ||
    href.includes("#") ||
    /^https?:\/\//i.test(href)
  ) {
    return null;
  }

  return href.replace(/\/+$/, "") || "/";
}

export function getActionKindFromHref(href: string | undefined) {
  const safeHref = getSafeActionHref(href);

  if (!safeHref) {
    return "unknown";
  }

  const segments = safeHref.split("/").filter(Boolean);

  if (segments[0] === "applications") {
    return segments[1] === "new"
      ? "new_application"
      : segments[1]
        ? "application"
        : "applications";
  }

  if (segments[0] === "online-forms") {
    return segments[1] ? "online_form" : "online_forms";
  }

  if (segments[0] === "documents") {
    return segments[1] ? "documents_workspace" : "documents";
  }

  if (segments[0] === "merchants") {
    return segments[1] ? "merchant" : "merchants";
  }

  return "internal_route";
}

export function captureAssistantEvent(
  eventName: AssistantAnalyticsEventName,
  properties: AssistantAnalyticsProperties = {}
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
