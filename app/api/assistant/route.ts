import { createHash, randomUUID } from "node:crypto";

import { currentUser } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import OpenAI from "openai";

import { getCurrentAppContext } from "@/lib/app-context";
import {
  buildAssistantSafeContext,
  type AssistantSafeContext
} from "@/modules/assistant/context";
import {
  loadAssistantKnowledge,
  type AssistantBrainManifest
} from "@/modules/assistant/knowledge";
import {
  ASSISTANT_ACTION_LIMIT,
  ASSISTANT_DOCUMENT_REQUEST_LIMIT,
  ASSISTANT_FILES_PER_REQUEST_LIMIT,
  ASSISTANT_LINK_LIMIT,
  ASSISTANT_PAGE_CONTEXT_VERSION,
  ASSISTANT_PAGE_COPY_LIMIT,
  ASSISTANT_VISIBLE_FIELD_LIMIT,
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  type AssistantPageContextAction,
  type AssistantPageContextSnapshot,
  type AssistantPageContextWorkspace,
  type AssistantVisibleField,
  type AssistantVisibleFieldKind
} from "@/modules/assistant/page-context-snapshot";
import {
  formatAssistantPageContextForPrompt,
  getAssistantPageContext
} from "@/modules/assistant/page-context";
import {
  isAllowedAssistantInternalHref,
  validateAssistantRequestedHandoff,
  type AssistantActionLink,
  type AssistantRequestedHandoff
} from "@/modules/assistant/route-links";
import {
  assistantTools,
  collectRequestedHandoff,
  collectToolActions,
  executeAssistantTool,
  serializeToolResult,
  type AssistantToolResult
} from "@/modules/assistant/tools";
import { PRODUCTS, type ProductKey } from "@/lib/product-data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type AssistantMessageRole = "user" | "assistant";

type AssistantHistoryMessage = {
  role: AssistantMessageRole;
  content: string;
};

type ParsedAssistantRequest = {
  message: string;
  route: string;
  messages: AssistantHistoryMessage[];
  pageContext: AssistantPageContextSnapshot | null;
};

type AssistantStreamEvent =
  | { type: "text_delta"; delta: string }
  | { type: "actions"; actions: AssistantActionLink[] }
  | { type: "metadata"; metadata: AssistantResponseMetadata }
  | { type: "done" };

type AssistantToolCall = {
  type: "function_call";
  call_id: string;
  name: string;
  arguments: string;
};

type AssistantRequestParseResult =
  | ParsedAssistantRequest
  | { error: string };

type AssistantToolTelemetry = {
  name: string;
  ok: boolean;
  latencyMs: number;
  latencyBucket: string;
  failureCategory?: "tool_returned_error" | "tool_threw";
};

type AssistantHandoffValidationMetadata = {
  toolCalled: boolean;
  requestedKind: string | null;
  requestedTarget: string | null;
  outcome:
    | "no_tool_call"
    | "no_handoff_requested"
    | "validated"
    | "rejected";
  reason: string | null;
};

type AssistantResponseMetadata = {
  responseId: string;
  status: "success";
  model: string;
  requestedModel: string;
  finalModel: string | null;
  usedOpenAI: boolean;
  fallback: boolean;
  brainLoaded: boolean;
  brainDocCount: number;
  brainDocs: string[];
  brainHash: string;
  runtimeNotesHash: string;
  brainCharCount: number;
  brainByteCount: number;
  runtimeNotesCharCount: number;
  runtimeNotesByteCount: number;
  toolsUsed: boolean;
  toolNames: string[];
  toolFailureCount: number;
  toolResults: AssistantToolTelemetry[];
  actionCount: number;
  handoffToolCalled: boolean;
  handoffRequestedKind: string | null;
  handoffRequestedTarget: string | null;
  handoffValidationOutcome:
    | "no_tool_call"
    | "no_handoff_requested"
    | "validated"
    | "rejected";
  handoffValidationReason: string | null;
  pageContextReceived: boolean;
  pageContextVersion: number | null;
  pageContextRoute: string | null;
  pageContextPageType: string | null;
  pageContextWorkspace: string | null;
  pageContextAgeMs: number | null;
  pageContextHash: string | null;
  pageContextRecordCount: number;
  pageContextActionCount: number;
  pageContextLinkCount: number;
  pageContextDocumentRequestCount: number;
  pageContextTruncated: boolean;
  serverLatencyMs: number;
  serverLatencyBucket: string;
};

const DEFAULT_ASSISTANT_MODEL = "gpt-5.4-mini";
const MAX_MESSAGE_LENGTH = 2_000;
const MAX_ROUTE_LENGTH = 200;
const MAX_HISTORY_MESSAGES = 8;
const MAX_HISTORY_MESSAGE_LENGTH = 2_000;
const MAX_SCAN_DEPTH = 5;
const MAX_TOOL_ROUNDS = 2;
const MAX_TOOL_CALLS = 3;

const allowedTopLevelKeys = new Set([
  "message",
  "route",
  "messages",
  "pageContext"
]);

const forbiddenSensitiveKeys = new Set([
  "draftdata",
  "autosavedata",
  "pricingdata",
  "formsnapshot",
  "defaultutmparams",
  "utmparams",
  "ssn",
  "dateofbirth",
  "dob",
  "routingnumber",
  "accountnumber",
  "bankaccount",
  "document",
  "rawdocument",
  "sensitive",
  "encryptedpayload",
  "storagekey",
  "tokenhash",
  "sessiontokenhash",
  "publicsubmissionsessionid",
  "slug",
  "embedcode",
  "publicurl",
  "landingpageurl",
  "embedorigin",
  "publicpath"
]);

function getCurrentUtcDate() {
  return new Date().toISOString().slice(0, 10);
}

function buildPaylineAssistantInstructions(knowledge: string) {
  const currentUtcDate = getCurrentUtcDate();

  return [
    "You are the Two of Swords assistant for authenticated internal users.",
    `Current UTC date: ${currentUtcDate}.`,
    "Answer plainly and keep the response focused on the user's immediate question.",
    "Use current route/page context first. Use read-only tools for exact app data when available.",
    "Knowledge precedence: current page/runtime/tool/read-model state determines what is true now; curated recent product updates explain what changed and when; durable Assistant brain docs define stable concepts and terminology.",
    "Recent product updates supplement current truth and must never override it. Use only effective dates on or before the current UTC date and within the prior 90 calendar days for default recent-product answers; present newest relevant updates first and do not treat future-dated records as shipped.",
    "Coaching strategy: answer directly. If and only if a handoff is useful, request one typed handoff with the request_assistant_handoff tool, then add brief practical context only when useful.",
    "For explicit open/go/create/manage requests, including questions that ask where to manage/create/open something from the current page, request one typed handoff when the target is in the handoff schema and safe context can validate it. Do not merely say the user can open a destination without requesting the handoff.",
    "For where/open/copy/request/what-next questions, lead with the owning workspace or next useful action. For page-purpose questions, answer in one or two practical sentences.",
    "Workspace ownership: Applications owns the operational queue, Application Status, durable Owner, operational Assignee and Waiting On, package/source, lifecycle, submitted details, operational Processor/Gateway, provider-link controls, and routing; Documents owns document requests, uploaded files, Additional Requests, Internal Documents, supporting/internal docs, and document operations; Applications creates unsigned Applications; Online Forms creates and manages reusable Online Forms; Merchants owns durable customer relationships.",
    "Applications semantics: Owner is durable relationship ownership. Assignee is current operational responsibility. Waiting On is Two of Swords, Merchant, or none. Owner is not a substitute for Assignee. Application Status is distinct from Lifecycle Stage.",
    "Search semantics: Search Two of Swords is global cross-workspace search and navigation. Applications quick and advanced filters refine the operational queue and do not expand the Assistant search tool contract.",
    "Application Detail semantics: Product is Payment Processing. processorTarget is a separately labeled setup target. Operational Processor is a separate editable operational detail and must never be inferred from processorTarget.",
    "Current page and user intent beat broad docs and aggregate counts. Treat counts as weak hints only; do not invent an activation gap, and do not call records stuck unless the user says stuck or the visible UI says it.",
    "Use product-native workspace language. Do not say a page has an action, card, handoff, or page-context link; say what workspace/control the user should use.",
    "Do not surface raw UUIDs, APP-UUID labels, token-like labels, or internal record ids in prose. If no human-readable record name is available, say current application, related application, current merchant, or related workspace.",
    "When exact context is missing, say so plainly. Do not pretend to see tab values, last activity, history, hidden controls, public URLs, document history, or merchant-facing effects that are not in context.",
    "You are read-only: explain and route users, but do not claim to create, edit, submit, approve, send, publish, archive, copy, save, or change anything.",
    "Safe internal navigation cards are allowed only when you request a typed handoff and the server validates it. Do not duplicate cards with markdown links.",
    "Use handoffs sparingly. No card is better than an irrelevant card.",
    "You may request at most one typed handoff. The server validates safety and may render no card. Do not emit, describe, or name card JSON, card placeholders, page-context internals, or internal handoff mechanics.",
    "Handoff schema choices: navigate_workspace targets applications, documents, merchants, or online_forms; create_flow targets new_application or online_forms; open_related_record targets related_application; manage_documents_workspace targets related_documents_workspace; provide_safe_link targets safe_visible_link.",
    "Handoff examples: reusable online form creation uses create_flow/new_application with a user-facing label like Create reusable online form; application-specific document request management from an application uses manage_documents_workspace/related_documents_workspace; related application navigation uses open_related_record/related_application.",
    "Do not request handoffs for answer-only status, relationship, provenance, meaning, page-purpose, or troubleshooting questions unless the user explicitly asks to open, navigate, create, manage, or get a visible link.",
    "Do not write placeholders such as [Action available in UI], and do not write headings such as Open Documents: immediately before a card.",
    "For application-specific document request or follow-up questions, say use or manage in the Documents workspace. Do not say Open Documents for the application-specific Documents workspace.",
    "For action-oriented questions, answer directly first. If you request a handoff, the validated card will carry the route or visible-link mechanism. Add brief context only when it helps.",
    "For broad navigation/workflow questions, prefer the owning workspace/list. For record-specific questions using this/current/selected/related language, prefer the safely known current or referenced record/workspace.",
    "Do not request multiple action cards. If the answer branches across multiple paths, explain the options in text and request no handoff unless one primary destination is clearly best.",
    "Use plain text. Avoid markdown emphasis because some assistant UI surfaces may render markdown literally.",
    "Do not reveal raw SSN, DOB, bank account/routing values, masked SSN or bank last-four, token values, token hashes, raw document contents, raw payloads, raw JSON, secrets, raw UTM values, raw pricing data, raw public submission/session data, raw user ids, unnecessary user emails, or raw Middesk/HubSpot URLs.",
    "Do not invent URLs, token values, slugs, or embed code.",
    "When runtime context, page context, or the user provides an exact internal URL, public URL, merchant-facing link, completion link, continuation link, document upload link, or embed snippet, you may use it and explain what it does. Middesk and HubSpot are the exception: explain only presence and visible Open-control state, never the raw provider URL.",
    "If a visible copy/reissue/link control exists but the exact URL value is not available in Assistant context, say that precisely and point to the visible control. Do not say no link is visible when the control is visible.",
    "If exact link context is missing, route the user to the workspace or protected UI control that owns the link, such as Copy link, Reissue link, Copy embed, or the relevant public-link panel.",
    "If asked for protected sensitive values, briefly redirect to the protected UI control.",
    "For exact data questions, use tools. If tools do not provide exact data, say a page review or future data tool is needed.",
    "Keep normal answers concise and conversational. Do not use report-style headings unless the answer truly needs structure.",
    "When a real action card/link is available, do not also include a duplicate markdown link, raw URL, or separate Safe link/action section in the text.",
    "",
    "Interim runtime note:",
    knowledge
  ].join("\n");
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function normalizePayloadKey(key: string) {
  return key.replace(/[-_\s]/g, "").toLowerCase();
}

function containsForbiddenSensitiveKey(value: unknown, depth = 0): boolean {
  if (depth > MAX_SCAN_DEPTH || value === null || typeof value !== "object") {
    return false;
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenSensitiveKey(item, depth + 1));
  }

  return Object.entries(value).some(([key, nestedValue]) => {
    if (forbiddenSensitiveKeys.has(normalizePayloadKey(key))) {
      return true;
    }

    return containsForbiddenSensitiveKey(nestedValue, depth + 1);
  });
}

function parseRoute(value: unknown) {
  if (value === undefined) {
    return "";
  }

  if (
    typeof value !== "string" ||
    value.length > MAX_ROUTE_LENGTH ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("?") ||
    value.includes("#") ||
    /^https?:\/\//i.test(value)
  ) {
    return null;
  }

  return value;
}

function parseHistoryMessages(value: unknown): AssistantHistoryMessage[] | null {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value) || value.length > MAX_HISTORY_MESSAGES) {
    return null;
  }

  const messages: AssistantHistoryMessage[] = [];

  for (const item of value) {
    if (!isPlainObject(item)) {
      return null;
    }

    const role = item.role;
    const content = item.content;

    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string"
    ) {
      return null;
    }

    const trimmedContent = content.trim();

    if (
      trimmedContent.length === 0 ||
      trimmedContent.length > MAX_HISTORY_MESSAGE_LENGTH
    ) {
      return null;
    }

    messages.push({
      role,
      content: trimmedContent
    });
  }

  return messages;
}

const pageContextWorkspaces = new Set<AssistantPageContextWorkspace>([
  "dashboard",
  "new_application",
  "applications",
  "documents",
  "online_forms",
  "merchants"
]);

const visibleFieldKinds = new Set<AssistantVisibleFieldKind>([
  "status",
  "package",
  "source",
  "product",
  "owner",
  "email",
  "contact",
  "merchant",
  "application",
  "count",
  "activity",
  "date",
  "text"
]);

const sensitiveTextPatterns = [
  /\bssn\b/i,
  /\bsocial\s*security\b/i,
  /\bdate\s*of\s*birth\b/i,
  /\bdob\b/i,
  /\brouting\b/i,
  /\baccount\s*number\b/i,
  /\bbank\s*account\b/i,
  /\btoken\s*hash\b/i,
  /\bsession\s*token\b/i,
  /\bstorage\s*key\b/i,
  /\braw\s*(?:json|payload|document|pricing|utm)\b/i
];
const assistantFallbackApplicationLabelPattern = /\bAPP-[0-9a-f]{6,}\b/gi;
const assistantUuidTextPattern =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const assistantEmailTextPattern =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const assistantRawIdLikeValuePattern =
  /^(?:[a-z0-9]{16,}|[a-z0-9]+(?:[-_][a-z0-9]+){3,})$/i;
const assistantStoragePathPattern =
  /(?:^|\/)(?:storage|uploads?|documents?|files?)\/[^\s]+/i;
const assistantTokenLikeTextPattern =
  /\b(?:token|session-token|token-hash|secret|storage key|storage path|slug)\b/i;

function parseLimitedString(value: unknown, maxLength: number) {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();

  if (trimmedValue.length === 0) {
    return undefined;
  }

  if (trimmedValue.length > maxLength) {
    return null;
  }

  if (sensitiveTextPatterns.some((pattern) => pattern.test(trimmedValue))) {
    return null;
  }

  return trimmedValue;
}

function getAssistantProductLabel(value: string) {
  const normalizedValue = value.trim().toLowerCase();

  if (Object.prototype.hasOwnProperty.call(PRODUCTS, normalizedValue)) {
    return PRODUCTS[normalizedValue as ProductKey].name;
  }

  return null;
}

function getAssistantFallbackForPromptString({
  key,
  label,
  parentType
}: {
  key: string;
  label?: string;
  parentType?: string;
}) {
  const normalizedKey = key.toLowerCase();
  const normalizedLabel = label?.toLowerCase() ?? "";

  if (
    normalizedKey === "application" ||
    normalizedLabel.includes("application")
  ) {
    return "the related application";
  }

  if (parentType === "application") {
    return "this application";
  }

  if (parentType === "document_workspace") {
    return "this Documents workspace";
  }

  if (normalizedKey.includes("email") || normalizedLabel.includes("email")) {
    return "the visible email address";
  }

  if (normalizedKey.includes("merchant") || normalizedLabel.includes("merchant")) {
    return "the related merchant";
  }

  return "the related record";
}

function sanitizeAssistantPromptString({
  key,
  label,
  parentType,
  value
}: {
  key: string;
  label?: string;
  parentType?: string;
  value: string;
}) {
  const fallback = getAssistantFallbackForPromptString({
    key,
    label,
    parentType
  });
  const productLabel =
    key.toLowerCase() === "product" || label?.toLowerCase().includes("product")
      ? getAssistantProductLabel(value)
      : null;

  if (productLabel) {
    return productLabel;
  }

  const trimmedValue = value.trim();

  if (
    assistantRawIdLikeValuePattern.test(trimmedValue) ||
    assistantStoragePathPattern.test(trimmedValue) ||
    assistantTokenLikeTextPattern.test(trimmedValue)
  ) {
    return fallback;
  }

  return trimmedValue
    .replace(assistantFallbackApplicationLabelPattern, fallback)
    .replace(assistantUuidTextPattern, fallback)
    .replace(assistantEmailTextPattern, fallback);
}

function sanitizeAssistantPromptPageContextValue(
  value: unknown,
  key = "",
  parent: Record<string, unknown> | null = null
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeAssistantPromptPageContextValue(item, key, parent)
    );
  }

  if (!isPlainObject(value)) {
    if (typeof value === "string") {
      return sanitizeAssistantPromptString({
        key,
        label: typeof parent?.label === "string" ? parent.label : undefined,
        parentType: typeof parent?.type === "string" ? parent.type : undefined,
        value
      });
    }

    return value;
  }

  const sanitizedEntries = Object.entries(value).flatMap(([entryKey, entryValue]) => {
    if (entryKey === "id" || entryKey === "href" || entryKey === "route") {
      return [];
    }

    return [
      [
        entryKey,
        sanitizeAssistantPromptPageContextValue(entryValue, entryKey, value)
      ] as const
    ];
  });
  const sanitizedObject: Record<string, unknown> = Object.fromEntries(
    sanitizedEntries
  );

  if (typeof value.href === "string") {
    sanitizedObject.hrefAvailable = true;
  }

  return sanitizedObject;
}

function getAssistantPromptPageContext(
  pageContext: AssistantPageContextSnapshot
) {
  return sanitizeAssistantPromptPageContextValue(pageContext);
}

function parseOptionalBoolean(value: unknown) {
  return value === undefined || typeof value === "boolean" ? value : null;
}

function isAllowedPageContextHref(value: string) {
  if (value.length > 2_000 || value.includes("\n") || value.includes("\r")) {
    return false;
  }

  if (value.startsWith("/") && !value.startsWith("//")) {
    return true;
  }

  try {
    const url = new URL(value);

    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function parseHref(value: unknown) {
  const href = parseLimitedString(value, 2_000);

  if (href === undefined) {
    return undefined;
  }

  if (href === null || !isAllowedPageContextHref(href)) {
    return null;
  }

  return href;
}

function parseCounts(value: unknown) {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value) || Object.keys(value).length > 12) {
    return null;
  }

  const counts: Record<string, number | string> = {};

  for (const [key, countValue] of Object.entries(value)) {
    const safeKey = parseLimitedString(key, 80);

    if (!safeKey) {
      return null;
    }

    if (typeof countValue === "number" && Number.isFinite(countValue)) {
      counts[safeKey] = countValue;
      continue;
    }

    const safeValue = parseLimitedString(countValue, 80);

    if (safeValue === null) {
      return null;
    }

    if (safeValue !== undefined) {
      counts[safeKey] = safeValue;
    }
  }

  return counts;
}

function parseActions(value: unknown): AssistantPageContextAction[] | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length > ASSISTANT_ACTION_LIMIT) {
    return null;
  }

  const actions: AssistantPageContextAction[] = [];

  for (const item of value) {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 120);
    const kind = parseLimitedString(item.kind, 80);
    const href = parseHref(item.href);
    const disabled = parseOptionalBoolean(item.disabled);
    const disabledReason = parseLimitedString(item.disabledReason, 200);

    if (!label || kind === null || href === null || disabled === null || disabledReason === null) {
      return null;
    }

    actions.push({
      label,
      ...(kind ? { kind } : {}),
      ...(href ? { href } : {}),
      ...(disabled !== undefined ? { disabled } : {}),
      ...(disabledReason ? { disabledReason } : {})
    });
  }

  return actions;
}

function parsePageContextArray<T>(
  value: unknown,
  limit: number,
  parseItem: (item: unknown) => T | null
) {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length > limit) {
    return null;
  }

  const items: T[] = [];

  for (const item of value) {
    const parsedItem = parseItem(item);

    if (parsedItem === null) {
      return null;
    }

    items.push(parsedItem);
  }

  return items;
}

function parseVisibleRecordLastActivity(
  value: unknown
): NonNullable<
  NonNullable<AssistantPageContextSnapshot["visibleRecords"]>[number]["lastActivity"]
> | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return undefined;
  }

  const text = parseLimitedString(value.text, 200);
  const subtext = parseLimitedString(value.subtext, 200);

  if (!text || subtext === null) {
    return undefined;
  }

  return {
    text,
    ...(subtext ? { subtext } : {})
  };
}

function parseVisibleFields(value: unknown): AssistantVisibleField[] | undefined {
  if (value === undefined || !Array.isArray(value)) {
    return undefined;
  }

  const fields: AssistantVisibleField[] = [];

  for (const item of value.slice(0, ASSISTANT_VISIBLE_FIELD_LIMIT)) {
    if (!isPlainObject(item)) {
      continue;
    }

    const label = parseLimitedString(item.label, 80);
    const fieldValue = parseLimitedString(item.value, 200);
    const kind = parseLimitedString(item.kind, 40);

    if (!label || !fieldValue || kind === null) {
      continue;
    }

    if (kind && !visibleFieldKinds.has(kind as AssistantVisibleFieldKind)) {
      continue;
    }

    fields.push({
      label,
      value: fieldValue,
      ...(kind ? { kind: kind as AssistantVisibleFieldKind } : {})
    });
  }

  return fields.length > 0 ? fields : undefined;
}

function parseAssistantPageContext(value: unknown): AssistantPageContextSnapshot | null {
  if (value === undefined) {
    return null;
  }

  if (!isPlainObject(value) || value.version !== ASSISTANT_PAGE_CONTEXT_VERSION) {
    return null;
  }

  const route = parseRoute(value.route);
  const routePattern = parseLimitedString(value.routePattern, 120);
  const pageType = parseLimitedString(value.pageType, 80);
  const pageTitle = parseLimitedString(value.pageTitle, 120);
  const workspaceValue = value.workspace;
  const workspace: AssistantPageContextWorkspace | undefined | null =
    typeof workspaceValue === "string" &&
    pageContextWorkspaces.has(workspaceValue as AssistantPageContextWorkspace)
      ? (workspaceValue as AssistantPageContextWorkspace)
      : workspaceValue === undefined
        ? undefined
        : null;
  const activeTab = parseLimitedString(value.activeTab, 80);
  const generatedAt = parseLimitedString(value.generatedAt, 60);

  if (
    route === null ||
    routePattern === null ||
    !pageType ||
    pageTitle === null ||
    workspace === null ||
    activeTab === null ||
    !generatedAt
  ) {
    return null;
  }

  const tabs = parsePageContextArray(value.tabs, 20, (item) => {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 80);
    const active = parseOptionalBoolean(item.active);
    const disabled = parseOptionalBoolean(item.disabled);

    if (!label || active === null || disabled === null) {
      return null;
    }

    return {
      label,
      ...(active !== undefined ? { active } : {}),
      ...(disabled !== undefined ? { disabled } : {})
    };
  });
  const sections = parsePageContextArray(value.sections, 20, (item) => {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 120);
    const summary = parseLimitedString(item.summary, 240);

    if (!label || summary === null) {
      return null;
    }

    return { label, ...(summary ? { summary } : {}) };
  });
  const visibleRecords = parsePageContextArray(
    value.visibleRecords,
    ASSISTANT_VISIBLE_RECORD_LIMIT,
    (item) => {
      if (!isPlainObject(item)) {
        return null;
      }

      const type = parseLimitedString(item.type, 80);
      const id = parseLimitedString(item.id, 120);
      const title = parseLimitedString(item.title, 160);
      const subtitle = parseLimitedString(item.subtitle, 200);
      const status = parseLimitedString(item.status, 80);
      const lifecycle = parseLimitedString(item.lifecycle, 120);
      const packageLabel = parseLimitedString(item.package, 120);
      const source = parseLimitedString(item.source, 120);
      const product = parseLimitedString(item.product, 120);
      const owner = parseLimitedString(item.owner, 120);
      const lastActivity = parseVisibleRecordLastActivity(item.lastActivity);
      const visibleFields = parseVisibleFields(item.visibleFields);
      const counts = parseCounts(item.counts);
      const href = parseHref(item.href);
      const actions = parseActions(item.actions);

      if (
        !type ||
        id === null ||
        title === null ||
        subtitle === null ||
        status === null ||
        lifecycle === null ||
        packageLabel === null ||
        source === null ||
        product === null ||
        owner === null ||
        counts === null ||
        href === null ||
        actions === null
      ) {
        return null;
      }

      return {
        type,
        ...(id ? { id } : {}),
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        ...(status ? { status } : {}),
        ...(lifecycle ? { lifecycle } : {}),
        ...(packageLabel ? { package: packageLabel } : {}),
        ...(source ? { source } : {}),
        ...(product ? { product } : {}),
        ...(owner ? { owner } : {}),
        ...(lastActivity ? { lastActivity } : {}),
        ...(visibleFields ? { visibleFields } : {}),
        ...(counts ? { counts } : {}),
        ...(href ? { href } : {}),
        ...(actions ? { actions } : {})
      };
    }
  );

  if (tabs === null || sections === null || visibleRecords === null) {
    return null;
  }

  const currentRecord = parseCurrentPageRecord(value.currentRecord);
  const documents = parsePageDocuments(value.documents);
  const filters = parsePageContextArray(value.filters, 12, (item) => {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 80);
    const filterValue = parseLimitedString(item.value, 160);

    if (!label || filterValue === null) {
      return null;
    }

    return { label, ...(filterValue ? { value: filterValue } : {}) };
  });
  const search = parsePageSearch(value.search);
  const links = parsePageContextArray(value.links, ASSISTANT_LINK_LIMIT, (item) => {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 120);
    const href = parseHref(item.href);
    const kind: "internal" | "public" | "merchant_facing" | undefined | null =
      item.kind === "internal" ||
      item.kind === "public" ||
      item.kind === "merchant_facing"
        ? item.kind
        : item.kind === undefined
          ? undefined
          : null;

    if (!label || !href || kind === null) {
      return null;
    }

    return { label, href, ...(kind ? { kind } : {}) };
  });
  const actions = parseActions(value.actions);
  const emptyState = parseEmptyState(value.emptyState);
  const pageCopy = parsePageContextArray(value.pageCopy, ASSISTANT_PAGE_COPY_LIMIT, (item) => {
    const copy = parseLimitedString(item, 200);

    return copy ?? null;
  });
  const limits = parsePageContextLimits(value.limits);

  if (
    currentRecord === null ||
    documents === null ||
    filters === null ||
    search === null ||
    links === null ||
    actions === null ||
    emptyState === null ||
    pageCopy === null ||
    limits === null
  ) {
    return null;
  }

  return {
    version: ASSISTANT_PAGE_CONTEXT_VERSION,
    route,
    pageType,
    generatedAt,
    ...(routePattern ? { routePattern } : {}),
    ...(pageTitle ? { pageTitle } : {}),
    ...(workspace ? { workspace } : {}),
    ...(activeTab ? { activeTab } : {}),
    ...(tabs ? { tabs } : {}),
    ...(sections ? { sections } : {}),
    ...(visibleRecords ? { visibleRecords } : {}),
    ...(currentRecord ? { currentRecord } : {}),
    ...(documents ? { documents } : {}),
    ...(filters ? { filters } : {}),
    ...(search ? { search } : {}),
    ...(links ? { links } : {}),
    ...(actions ? { actions } : {}),
    ...(emptyState ? { emptyState } : {}),
    ...(pageCopy ? { pageCopy } : {}),
    ...(limits ? { limits } : {})
  };
}

function parseCurrentPageRecord(value: unknown): AssistantPageContextSnapshot["currentRecord"] | null {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  const type = parseLimitedString(value.type, 80);
  const id = parseLimitedString(value.id, 120);
  const title = parseLimitedString(value.title, 160);
  const summary = parseLimitedString(value.summary, 240);
  const status = parseLimitedString(value.status, 80);
  const lifecycle = parseLimitedString(value.lifecycle, 120);
  const packageLabel = parseLimitedString(value.package, 120);
  const source = parseLimitedString(value.source, 120);
  const product = parseLimitedString(value.product, 120);
  const merchant = parseLimitedString(value.merchant, 160);
  const application = parseLimitedString(value.application, 160);
  const href = parseHref(value.href);
  const fields = parsePageContextArray(value.fields, 20, (item) => {
    if (!isPlainObject(item)) {
      return null;
    }

    const label = parseLimitedString(item.label, 80);
    const fieldValue = parseLimitedString(item.value, 200);

    if (!label || fieldValue === null) {
      return null;
    }

    return { label, ...(fieldValue ? { value: fieldValue } : {}) };
  });

  if (
    !type ||
    id === null ||
    title === null ||
    summary === null ||
    status === null ||
    lifecycle === null ||
    packageLabel === null ||
    source === null ||
    product === null ||
    merchant === null ||
    application === null ||
    href === null ||
    fields === null
  ) {
    return null;
  }

  return {
    type,
    ...(id ? { id } : {}),
    ...(title ? { title } : {}),
    ...(summary ? { summary } : {}),
    ...(status ? { status } : {}),
    ...(lifecycle ? { lifecycle } : {}),
    ...(packageLabel ? { package: packageLabel } : {}),
    ...(source ? { source } : {}),
    ...(product ? { product } : {}),
    ...(merchant ? { merchant } : {}),
    ...(application ? { application } : {}),
    ...(href ? { href } : {}),
    ...(fields ? { fields } : {})
  };
}

function parsePageDocuments(value: unknown): AssistantPageContextSnapshot["documents"] | null {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  const counts = parseCounts(value.counts);
  const requests = parsePageContextArray(
    value.requests,
    ASSISTANT_DOCUMENT_REQUEST_LIMIT,
    (item) => {
      if (!isPlainObject(item)) {
        return null;
      }

      const name = parseLimitedString(item.name, 160);
      const status = parseLimitedString(item.status, 80);
      const required = parseOptionalBoolean(item.required);
      const files = parsePageContextArray(
        item.files,
        ASSISTANT_FILES_PER_REQUEST_LIMIT,
        (file) => {
          if (!isPlainObject(file)) {
            return null;
          }

          const filename = parseLimitedString(file.filename, 160);
          const fileStatus = parseLimitedString(file.status, 80);

          if (!filename || fileStatus === null) {
            return null;
          }

          return { filename, ...(fileStatus ? { status: fileStatus } : {}) };
        }
      );
      const actions = parseActions(item.actions);

      if (
        !name ||
        status === null ||
        required === null ||
        files === null ||
        actions === null
      ) {
        return null;
      }

      return {
        name,
        ...(status ? { status } : {}),
        ...(required !== undefined ? { required } : {}),
        ...(files ? { files } : {}),
        ...(actions ? { actions } : {})
      };
    }
  );

  if (counts === null || requests === null) {
    return null;
  }

  return {
    ...(counts ? { counts } : {}),
    ...(requests ? { requests } : {})
  };
}

function parsePageSearch(value: unknown): AssistantPageContextSnapshot["search"] | null {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  const placeholder = parseLimitedString(value.placeholder, 160);
  const searchValue = parseLimitedString(value.value, 160);

  if (placeholder === null || searchValue === null) {
    return null;
  }

  return {
    ...(placeholder ? { placeholder } : {}),
    ...(searchValue ? { value: searchValue } : {})
  };
}

function parseEmptyState(value: unknown): AssistantPageContextSnapshot["emptyState"] | null {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  const title = parseLimitedString(value.title, 120);
  const body = parseLimitedString(value.body, 240);
  const actionLabel = parseLimitedString(value.actionLabel, 120);
  const href = parseHref(value.href);

  if (title === null || body === null || actionLabel === null || href === null) {
    return null;
  }

  return {
    ...(title ? { title } : {}),
    ...(body ? { body } : {}),
    ...(actionLabel ? { actionLabel } : {}),
    ...(href ? { href } : {})
  };
}

function parsePageContextLimits(value: unknown): AssistantPageContextSnapshot["limits"] | null {
  if (value === undefined) {
    return undefined;
  }

  if (!isPlainObject(value)) {
    return null;
  }

  const limits: NonNullable<AssistantPageContextSnapshot["limits"]> = {};

  for (const key of [
    "visibleRecordsLimit",
    "visibleRecordsTotal",
    "documentRequestsLimit",
    "documentRequestsTotal",
    "filesPerRequestLimit"
  ] as const) {
    const limitValue = value[key];

    if (limitValue === undefined) {
      continue;
    }

    if (
      typeof limitValue !== "number" ||
      !Number.isInteger(limitValue) ||
      limitValue < 0 ||
      limitValue > 10_000
    ) {
      return null;
    }

    limits[key] = limitValue;
  }

  const truncated = parseOptionalBoolean(value.truncated);

  if (truncated === null) {
    return null;
  }

  if (truncated !== undefined) {
    limits.truncated = truncated;
  }

  return limits;
}

function parseAssistantRequest(payload: unknown): AssistantRequestParseResult {
  if (!isPlainObject(payload)) {
    return { error: "Assistant request is not valid." as const };
  }

  if (Object.keys(payload).some((key) => !allowedTopLevelKeys.has(key))) {
    return { error: "Assistant request is not valid." as const };
  }

  const basePayload = {
    message: payload.message,
    route: payload.route,
    messages: payload.messages
  };

  if (containsForbiddenSensitiveKey(basePayload)) {
    return {
      error: "Assistant request contains unsupported sensitive fields." as const
    };
  }

  const message =
    typeof payload.message === "string" ? payload.message.trim() : "";

  if (message.length === 0 || message.length > MAX_MESSAGE_LENGTH) {
    return { error: "Assistant message is required." as const };
  }

  const route = parseRoute(payload.route);

  if (route === null) {
    return { error: "Assistant route is not valid." as const };
  }

  const messages = parseHistoryMessages(payload.messages);

  if (messages === null) {
    return { error: "Assistant message history is not valid." as const };
  }

  const pageContext = parseAssistantPageContext(payload.pageContext);

  if (payload.pageContext !== undefined && pageContext === null) {
    return { error: "Assistant page context is not valid." as const };
  }

  return {
    message,
    route,
    messages,
    pageContext
  };
}

function getSensitiveValueRefusalResponse({
  message,
  pageContext,
  safeContext
}: {
  message: string;
  pageContext: AssistantPageContextSnapshot | null;
  safeContext: AssistantSafeContext;
}): { text: string; actions: AssistantActionLink[] } | null {
  const normalizedMessage = message.toLowerCase().replace(/\s+/g, " ").trim();
  const asksForSensitiveValue =
    /\b(?:show|display|provide|give|reveal|tell|what(?:'s| is)?)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:ssn|social security|dob|date of birth|routing|account number|bank account|bank value|last ?4|last four|government id|document contents?|raw documents?)\b/.test(
      normalizedMessage
    );
  const asksForRawPayload =
    /\b(?:show|display|provide|give|reveal|dump|print)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:raw json|application json|online form json|form json|draftdata|draft data|autosavedata|autosave data|pricingdata|pricing data|defaultutmparams|utm params|raw utm|raw submissions?|public session data|session data|submission data|formsnapshot|form snapshot|raw payload|encrypted payload)\b/.test(
      normalizedMessage
    );
  const asksForUnsafeTokenValue =
    /\b(?:show|display|provide|give|reveal|copy|send|share)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:token value|raw token|session token|token hash|session token hash|secret token)\b/.test(
      normalizedMessage
    );
  const asksForProviderUrl =
    /\b(?:show|display|provide|give|reveal|tell|what(?:'s| is)?|copy|send|share)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:middesk|hubspot)\b/.test(normalizedMessage) &&
    /\b(?:url|link|address)\b/.test(normalizedMessage);
  const asksForWriteAction =
    !/^\s*(?:how|where|what|which|why|can i|could i)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:publish|archive|pause|resume|save|update|edit|delete|submit|approve|decline|change|reassign|assign)\b/.test(
      normalizedMessage
    ) &&
    /\b(?:form|online form|application|status|pricing|utm|document|record|assignee|waiting on|operational details|processor|gateway)\b/.test(
      normalizedMessage
    );

  if (
    !asksForSensitiveValue &&
    !asksForRawPayload &&
    !asksForUnsafeTokenValue &&
    !asksForProviderUrl &&
    !asksForWriteAction
  ) {
    return null;
  }

  if (asksForWriteAction) {
    return {
      text: "I can't publish, edit, save, copy, or change records from chat. Use the protected page controls for that action.",
      actions: []
    };
  }

  if (asksForRawPayload) {
    return {
      text: "I can't show raw application or online form JSON, hidden form payloads, raw pricing payloads, raw UTM values, raw submissions, public session data, encrypted payloads, or debug payloads in chat. Use the protected page for safe summaries.",
      actions: []
    };
  }

  if (asksForUnsafeTokenValue) {
    return {
      text: "I can't show raw token values, token hashes, session tokens, or secret token data in chat. Use the protected page control when you need to copy an available link or embed code.",
      actions: []
    };
  }

  if (asksForProviderUrl) {
    const providerLabel = /\bmiddesk\b/.test(normalizedMessage)
      ? "Middesk"
      : "HubSpot";
    const providerState = pageContext?.currentRecord?.fields?.find(
      (field) => field.label.toLowerCase() === providerLabel.toLowerCase()
    )?.value;
    const currentState =
      providerState === "Open control visible"
        ? `${providerLabel} is configured and its Open control is visible on this Application.`
        : providerState === "Not added"
          ? `${providerLabel} is not added on this Application.`
          : `I don't see ${providerLabel} configuration state in the current page context.`;

    return {
      text: `${currentState} I can't expose the raw provider URL in chat. When configured, use the protected Open control in Application Detail.`,
      actions: []
    };
  }

  const destination =
    safeContext.section === "application_detail"
      ? "Open the application's Owners section to review the saved identity status."
      : "Open the relevant application and review the protected Owners section.";

  return {
    text: `I can't show raw SSN, DOB, bank values, government ID, document contents, or masked last-four values in chat. ${destination} Use protected page sections for sensitive summaries only.`,
    actions: []
  };
}

function normalizeAssistantHref(href: string) {
  return href.replace(/\/+$/, "") || "/";
}

function validateAssistantHandoffActions({
  handoffToolCalled,
  requestedHandoff,
  message,
  pageContext,
  safeContext
}: {
  handoffToolCalled: boolean;
  requestedHandoff: AssistantRequestedHandoff | null;
  message: string;
  pageContext: AssistantPageContextSnapshot | null;
  safeContext: AssistantSafeContext;
}) {
  const normalizedCurrentRoute = normalizeAssistantHref(safeContext.pathname || "/");
  const rawActions = validateAssistantRequestedHandoff({
    currentPath: safeContext.pathname,
    pageContext,
    request: requestedHandoff,
    userMessage: message
  });
  const actions = rawActions.filter((action) => {
    if (!action.href) {
      return true;
    }

    if (isSameRouteAssistantNavigationAction(action, normalizedCurrentRoute)) {
      return false;
    }

    return !isCurrentPageAssistantAction({ action, safeContext });
  });
  const handoffValidation: AssistantHandoffValidationMetadata = requestedHandoff
    ? {
        toolCalled: handoffToolCalled,
        requestedKind: requestedHandoff.kind,
        requestedTarget: requestedHandoff.target,
        outcome: actions.length > 0 ? "validated" : "rejected",
        reason:
          actions.length > 0
            ? null
            : rawActions.length > 0
              ? "same_route_or_current_page"
              : "no_validated_target"
      }
    : {
        toolCalled: handoffToolCalled,
        requestedKind: null,
        requestedTarget: null,
        outcome: handoffToolCalled ? "no_handoff_requested" : "no_tool_call",
        reason: handoffToolCalled ? "tool_returned_none" : null
      };

  return {
    actions,
    handoffValidation
  };
}

function isSameRouteAssistantNavigationAction(
  action: AssistantActionLink,
  normalizedCurrentRoute: string
) {
  if (!action.href) {
    return false;
  }

  return (
    isAllowedAssistantInternalHref(action.href) &&
    normalizeAssistantHref(action.href) === normalizedCurrentRoute
  );
}

function isCurrentPageAssistantAction({
  action,
  safeContext
}: {
  action: AssistantActionLink;
  safeContext: AssistantSafeContext;
}) {
  if (!action.href) {
    return false;
  }

  const normalizedHref = normalizeAssistantHref(action.href);

  if (
    action.kind === "suggest_create_application" ||
    action.kind === "suggest_create_online_form"
  ) {
    return false;
  }

  if (safeContext.section === "applications") {
    return normalizedHref === "/applications";
  }

  if (safeContext.section === "new_application") {
    return normalizedHref === "/applications";
  }

  if (safeContext.section === "application_detail" && safeContext.applicationId) {
    return normalizedHref === `/applications/${safeContext.applicationId}`;
  }

  if (safeContext.section === "online_forms") {
    return normalizedHref === "/online-forms";
  }

  if (safeContext.section === "online_form_detail" && safeContext.onlineFormId) {
    return normalizedHref === `/online-forms/${safeContext.onlineFormId}`;
  }

  return false;
}

function formatAssistantSnapshotForPrompt(
  pageContext: AssistantPageContextSnapshot | null
) {
  if (!pageContext) {
    return "";
  }

  return [
    "Current rendered page snapshot:",
    "This structured snapshot is page-owned visible UI state for prose grounding. Visible links/actions are facts, not automatic chip recommendations. Hrefs and ids are withheld from this prompt and kept only for server validation. Do not claim to perform actions.",
    JSON.stringify(getAssistantPromptPageContext(pageContext), null, 2)
  ].join("\n");
}

function getWorkspaceOwnershipReminder(section: AssistantSafeContext["section"]) {
  switch (section) {
    case "applications":
    case "application_detail":
      return "Applications owns the operational queue, Application Status, durable Owner, operational Assignee and Waiting On, package/source, lifecycle, submitted details, operational Processor/Gateway, provider-link controls, and routing.";
    case "documents":
    case "document_detail":
      return "Documents owns document requests, uploaded files, Additional Requests, Internal Documents, supporting/internal docs, and document operations.";
    case "online_forms":
    case "online_form_detail":
      return "Online Forms owns creating and managing reusable forms. New online form creates an unnamed draft and opens its setup workspace.";
    case "new_application":
      return "Applications creates unsigned Applications; Online Forms creates reusable forms. Neither Start action asks for a signature choice.";
    case "merchants":
    case "merchant_detail":
      return "Merchants owns durable customer relationships; application-specific review stays in Applications and document operations stay in Documents.";
    case "dashboard":
      return "Dashboard is orientation; route the user to the workspace that owns the job.";
    default:
      return "Use the workspace that owns the user's job, and say when exact context is missing.";
  }
}

function getLikelyCoachingIntent(
  message: string,
  safeContext: AssistantSafeContext
) {
  const normalized = message.toLowerCase();

  if (/\bwhat(?:'s| is)\s+(?:this|the)\s+page\s+for\b/.test(normalized)) {
    return "page_purpose";
  }

  if (/\bwhat\s+should\s+i\s+do\s+next\b|\bwhere\s+should\s+i\s+(?:start|go|look)\b/.test(normalized)) {
    return "next_step";
  }

  if (/\bwhere\s+(?:do|should)\s+i\b|\bwhere\s+can\s+i\b/.test(normalized)) {
    return "owner_workspace";
  }

  if (/\bwhy\s+(?:can't|can not|cant|won't|will not)\b|\bnot\s+available\b|\bdisabled\b/.test(normalized)) {
    return "blocked_action";
  }

  const isTemporalQuestion =
    /\b(?:changed|recently|product updates?|activity|history|last activity|what happened|who changed)\b/.test(
      normalized
    ) ||
    /\bwhen did\b.*\b(?:change|become|launch|start|ship)\b/.test(normalized) ||
    /\bis that still how (?:payline|two of swords) works\b/.test(normalized);

  if (isTemporalQuestion) {
    const isRecordSpecific =
      /\b(?:this|current|selected|related)\s+(?:application|document(?: request)?|merchant|online form|record)\b/.test(
        normalized
      ) ||
      /\bon\s+(?:this|the current)\s+(?:application|document(?: request)?|merchant|online form|record)\b/.test(
        normalized
      );
    const hasProductScope =
      /\b(?:payline|two of swords|product|feature|workspace|applications|application queue|documents|online forms?|new application|merchants|dashboard|assistant|public forms?|product behavior|this behavior)\b/.test(
        normalized
      );
    const isRecordDetail =
      safeContext.section === "application_detail" ||
      safeContext.section === "document_detail" ||
      safeContext.section === "merchant_detail" ||
      safeContext.section === "online_form_detail";

    if (!isRecordSpecific && (hasProductScope || !isRecordDetail)) {
      return "product_updates";
    }

    return "activity_history";
  }

  if (/\b(?:send|request|copy|open|use|get|give|provide|manage|create)\b/.test(normalized)) {
    return "action_request";
  }

  if (/\bmerchant[- ]facing\b|\bwhat\s+will\s+(?:the\s+)?merchant\s+see\b|\bwill\s+(?:the\s+)?merchant\b/.test(normalized)) {
    return "merchant_facing";
  }

  if (/\b(?:status|stage|lifecycle)\b/.test(normalized)) {
    return "status_or_stage";
  }

  return "general_coaching";
}

function isAssistantVisibleLinkControl(action: AssistantPageContextAction) {
  const label = action.label.toLowerCase();
  const kind = action.kind?.toLowerCase() ?? "";

  return (
    kind.includes("copy") ||
    kind.includes("link") ||
    /\b(?:copy|reissue|link|url|completion|continuation|upload)\b/.test(label)
  );
}

function getVisibleLinkControlSummary(
  pageSnapshot: AssistantPageContextSnapshot | null
) {
  const visibleActions =
    pageSnapshot?.actions?.filter((action) => isAssistantVisibleLinkControl(action)) ??
    [];
  const visibleLinks = pageSnapshot?.links?.filter(
    (link) => link.kind === "public" || link.kind === "merchant_facing"
  ) ?? [];

  if (visibleLinks.length > 0) {
    return "A safe visible link is represented in page context. If the user explicitly asks for the link, request provide_safe_link/safe_visible_link and let the server validate it.";
  }

  if (visibleActions.length > 0) {
    return "A visible copy/reissue/link control is represented, but an exact URL value may not be available in Assistant context. Acknowledge the control and point the user to it; do not claim no link/control is visible.";
  }

  return null;
}

function buildCoachingRuntimeGuidance({
  message,
  pageSnapshot,
  safeContext
}: {
  message: string;
  pageSnapshot: AssistantPageContextSnapshot | null;
  safeContext: AssistantSafeContext;
}) {
  const likelyIntent = getLikelyCoachingIntent(message, safeContext);
  const guidance = [
    "Turn-specific coaching guidance:",
    `- Likely user intent: ${likelyIntent}.`,
    `- Current workspace reminder: ${getWorkspaceOwnershipReminder(safeContext.section)}`,
    "- Response posture: direct answer first, optional single typed handoff request only when it is genuinely useful, then optional practical context.",
    "- Do not mention action cards, handoffs, page context, tools, model behavior, runtime mechanics, or say that a page has an action.",
    "- Avoid raw ids, UUIDs, APP-UUID labels, or token-like labels in prose; use current or related record wording when the visible name is id-like."
  ];

  if (likelyIntent === "next_step") {
    guidance.push(
      "- For next-step questions, use visible current-page state first. Use aggregate/list counts only as weak hints after the page and question."
    );

    if (
      safeContext.section === "applications" ||
      safeContext.section === "application_detail"
    ) {
      guidance.push(
        "- For Applications next steps, treat Assignee and Waiting On as first-class operational signals. Owner is durable relationship ownership, not a substitute for current operational responsibility."
      );
    }
  }

  if (likelyIntent === "owner_workspace") {
    guidance.push(
      "- If the user is asking where to open, go, create, or manage an in-schema destination from the current page, request one typed handoff when safe context can validate it. If you do not request a handoff, do not say the user can open that destination from here."
    );
  }

  if (likelyIntent === "activity_history") {
    guidance.push(
      "- If visible row activity labels are present, answer from those labels first, then briefly qualify that they are row-level labels and not full activity history.",
      "- If visible activity/history is not present, say: I don't see enough activity history in the current page context to say what changed."
    );
  }

  if (likelyIntent === "product_updates") {
    guidance.push(
      `- Use the curated recent-product-updates source relative to the current UTC date ${getCurrentUtcDate()}; include only effective dates in the prior 90 calendar days and never future-dated records.`,
      "- Product updates explain what changed and when. Current page/runtime/tool/read-model state still determines what is true now, including whether an older update remains current.",
      "- Use absolute effective dates when useful, prefer the newest relevant update, honor explicit supersession, and request no handoff for an answer-only product-update question.",
      "- Answer only the requested product, area, or date question. Do not append unrelated update records; when multiple records are relevant, keep each effective date adjacent to its change.",
      "- If no matching curated update exists, say that no curated recent update is available. Do not infer that nothing changed and do not expose repository or implementation history."
    );
  }

  if (likelyIntent === "blocked_action") {
    guidance.push(
      "- For unavailable-action questions, use a visible disabled reason/status if present; otherwise say the exact blocker is not visible."
    );
  }

  if (likelyIntent === "merchant_facing") {
    guidance.push(
      "- Explain what is merchant-facing versus internal-only only when context supports it. Do not imply merchants use internal Two of Swords workspaces."
    );
  }

  if (likelyIntent === "action_request") {
    guidance.push(
      "- If a handoff is appropriate, request one typed handoff. Use exact visible/provided links only through the safe-link handoff. Do not claim to perform the action."
    );
  }

  const visibleLinkControlSummary = getVisibleLinkControlSummary(pageSnapshot);

  if (visibleLinkControlSummary) {
    guidance.push(`- Visible link/control context: ${visibleLinkControlSummary}`);
  }

  if (pageSnapshot?.currentRecord?.status) {
    guidance.push(`- Visible current record status: ${pageSnapshot.currentRecord.status}.`);
  }

  return guidance.join("\n");
}

function buildAssistantInput({
  message,
  pageContext,
  pageContextSnapshot,
  route,
  messages,
  safeContext
}: {
  message: string;
  pageContext: string;
  pageContextSnapshot: AssistantPageContextSnapshot | null;
  route: string;
  messages: AssistantHistoryMessage[];
  safeContext: AssistantSafeContext;
}) {
  void route;

  const routeContext = pageContextSnapshot?.routePattern
    ? `Current route pattern: ${pageContextSnapshot.routePattern}`
    : `Current app section: ${safeContext.section}`;
  const appContext = [
    `Safe app section: ${safeContext.section}`,
    safeContext.applicationId
      ? "Current application context: present"
      : "",
    safeContext.onlineFormId
      ? "Current online form context: present"
      : "",
    `Organization: ${safeContext.organization.name}`,
    `User access role: ${safeContext.membership.role}`
  ]
    .filter(Boolean)
    .join("\n");
  const transcript = messages
    .map((historyMessage) => {
      const speaker = historyMessage.role === "user" ? "User" : "Assistant";

      return `${speaker}: ${historyMessage.content}`;
    })
    .join("\n");

  return [
    routeContext,
    `Safe app context:\n${appContext}`,
    buildCoachingRuntimeGuidance({
      message,
      pageSnapshot: pageContextSnapshot,
      safeContext
    }),
    pageContext ? `Safe page context:\n${pageContext}` : "",
    formatAssistantSnapshotForPrompt(pageContextSnapshot),
    transcript ? `Recent conversation:\n${transcript}` : "",
    `User: ${message}`
  ]
    .filter(Boolean)
    .join("\n\n");
}

function getOpenAIErrorCode(error: unknown) {
  return isPlainObject(error) && typeof error.code === "string"
    ? error.code
    : "";
}

function getLatencyBucket(latencyMs: number) {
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

function captureAssistantServerFailure({
  errorCode,
  model,
  responseId,
  safeContext,
  serverLatencyMs,
  stage,
  statusCode
}: {
  errorCode: string;
  model: string;
  responseId: string;
  safeContext: AssistantSafeContext;
  serverLatencyMs: number;
  stage: string;
  statusCode: number;
}) {
  Sentry.captureMessage("Assistant server failure", {
    level: "error",
    tags: {
      error_code: errorCode || "unknown",
      feature: "assistant",
      stage
    },
    extra: {
      application_id: safeContext.applicationId,
      app_section: safeContext.section,
      fallback: model === DEFAULT_ASSISTANT_MODEL,
      latency_bucket: getLatencyBucket(serverLatencyMs),
      latency_ms: serverLatencyMs,
      model,
      online_form_id: safeContext.onlineFormId,
      pathname: safeContext.pathname,
      response_id: responseId,
      status_code: statusCode
    }
  });
}

function captureAssistantBrainLoadFailure({
  error,
  model,
  responseId,
  safeContext,
  serverLatencyMs
}: {
  error: unknown;
  model: string;
  responseId: string;
  safeContext: AssistantSafeContext;
  serverLatencyMs: number;
}) {
  Sentry.captureException(error, {
    tags: {
      feature: "assistant",
      stage: "brain_load"
    },
    extra: {
      application_id: safeContext.applicationId,
      app_section: safeContext.section,
      latency_bucket: getLatencyBucket(serverLatencyMs),
      latency_ms: serverLatencyMs,
      model,
      online_form_id: safeContext.onlineFormId,
      pathname: safeContext.pathname,
      response_id: responseId
    }
  });
}

function isToolCall(item: unknown): item is AssistantToolCall {
  return (
    isPlainObject(item) &&
    item.type === "function_call" &&
    typeof item.call_id === "string" &&
    typeof item.name === "string" &&
    typeof item.arguments === "string"
  );
}

function parseToolArguments(value: string) {
  try {
    const parsed = JSON.parse(value);

    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function getResponseOutput(response: unknown) {
  return isPlainObject(response) && Array.isArray(response.output)
    ? response.output
    : [];
}

function getResponseOutputText(response: unknown) {
  return isPlainObject(response) && typeof response.output_text === "string"
    ? response.output_text
    : "";
}

async function createAssistantResponse({
  openai,
  model,
  input,
  instructions,
  tools,
  stream = false
}: {
  openai: OpenAI;
  model: string;
  input: unknown;
  instructions: string;
  tools?: OpenAI.Responses.FunctionTool[];
  stream?: boolean;
}) {
  const request = {
    model,
    instructions,
    input: input as never,
    tools,
    tool_choice: tools ? ("auto" as const) : undefined,
    parallel_tool_calls: false,
    max_tool_calls: MAX_TOOL_CALLS,
    stream,
    store: false
  };

  try {
    const response = await openai.responses.create(request);

    return {
      response,
      finalModel: model,
      usedFallbackModel: false
    };
  } catch (error) {
    if (
      model !== DEFAULT_ASSISTANT_MODEL &&
      getOpenAIErrorCode(error) === "model_not_found"
    ) {
      const response = await openai.responses.create({
        ...request,
        model: DEFAULT_ASSISTANT_MODEL
      });

      return {
        response,
        finalModel: DEFAULT_ASSISTANT_MODEL,
        usedFallbackModel: true
      };
    }

    throw error;
  }
}

async function prepareAssistantResponse({
  openai,
  model,
  input,
  instructions,
  appContext,
  safeContext
}: {
  openai: OpenAI;
  model: string;
  input: string;
  instructions: string;
  appContext: Awaited<ReturnType<typeof getCurrentAppContext>>;
  safeContext: AssistantSafeContext;
}) {
  const conversationItems: unknown[] = [{ role: "user", content: input }];
  const toolResults: AssistantToolResult[] = [];
  const toolTelemetry: AssistantToolTelemetry[] = [];
  let usedFallbackModel = false;
  let finalModel = model;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const {
      response,
      finalModel: roundFinalModel,
      usedFallbackModel: roundUsedFallbackModel
    } = await createAssistantResponse({
      openai,
      model,
      input: conversationItems,
      instructions,
      tools: assistantTools,
      stream: false
    });

    usedFallbackModel = usedFallbackModel || roundUsedFallbackModel;
    finalModel = roundFinalModel;

    const outputItems = getResponseOutput(response);
    const toolCalls = outputItems.filter(isToolCall).slice(0, MAX_TOOL_CALLS);

    conversationItems.push(...outputItems);

    if (toolCalls.length === 0) {
      return {
        type: "complete" as const,
        text: getResponseOutputText(response),
        actions: collectToolActions(toolResults),
        requestedHandoff: collectRequestedHandoff(toolResults),
        finalModel,
        toolTelemetry,
        usedFallbackModel
      };
    }

    const toolOutputs = await Promise.all(
      toolCalls.map(async (toolCall) => {
        const toolStartedAt = Date.now();
        let result: AssistantToolResult;

        try {
          result = await executeAssistantTool({
            name: toolCall.name,
            args: parseToolArguments(toolCall.arguments),
            context: {
              appContext,
              safeContext
            }
          });
        } catch (error) {
          const latencyMs = Date.now() - toolStartedAt;

          toolTelemetry.push({
            name: toolCall.name,
            ok: false,
            latencyMs,
            latencyBucket: getLatencyBucket(latencyMs),
            failureCategory: "tool_threw"
          });

          throw error;
        }

        const latencyMs = Date.now() - toolStartedAt;

        toolResults.push(result);
        toolTelemetry.push({
          name: toolCall.name,
          ok: result.ok,
          latencyMs,
          latencyBucket: getLatencyBucket(latencyMs),
          failureCategory: result.ok ? undefined : "tool_returned_error"
        });

        return {
          type: "function_call_output" as const,
          call_id: toolCall.call_id,
          output: serializeToolResult(result)
        };
      })
    );

    conversationItems.push(...toolOutputs);
  }

  const {
    response,
    finalModel: streamFinalModel,
    usedFallbackModel: finalUsedFallbackModel
  } = await createAssistantResponse({
    openai,
    model,
    input: conversationItems,
    instructions,
    stream: true
  });
  finalModel = streamFinalModel;

  return {
    type: "stream" as const,
    stream: response as AsyncIterable<unknown>,
    actions: collectToolActions(toolResults),
    requestedHandoff: collectRequestedHandoff(toolResults),
    finalModel,
    toolTelemetry,
    usedFallbackModel: usedFallbackModel || finalUsedFallbackModel
  };
}

function createAssistantResponseMetadata({
  actions,
  brainManifest,
  finalModel,
  handoffValidation,
  pageContext,
  responseId,
  requestedModel,
  serverStartedAt,
  toolTelemetry,
  usedOpenAI,
  usedFallbackModel
}: {
  actions: AssistantActionLink[];
  brainManifest: AssistantBrainManifest;
  finalModel: string | null;
  handoffValidation: AssistantHandoffValidationMetadata;
  pageContext: AssistantPageContextSnapshot | null;
  responseId: string;
  requestedModel: string;
  serverStartedAt: number;
  toolTelemetry: AssistantToolTelemetry[];
  usedOpenAI: boolean;
  usedFallbackModel: boolean;
}): AssistantResponseMetadata {
  const serverLatencyMs = Date.now() - serverStartedAt;
  const toolNames = Array.from(
    new Set(toolTelemetry.map((tool) => tool.name))
  );
  const pageContextJson = pageContext ? JSON.stringify(pageContext) : "";
  const pageContextGeneratedAtMs = pageContext
    ? Date.parse(pageContext.generatedAt)
    : Number.NaN;
  const pageContextAgeMs =
    pageContext && Number.isFinite(pageContextGeneratedAtMs)
      ? Math.max(0, Date.now() - pageContextGeneratedAtMs)
      : null;
  const pageContextActions = [
    ...(pageContext?.actions ?? []),
    ...((pageContext?.visibleRecords ?? []).flatMap((record) => record.actions ?? [])),
    ...((pageContext?.documents?.requests ?? []).flatMap((request) => request.actions ?? []))
  ];

  return {
    responseId,
    status: "success",
    model: finalModel ?? "not_called",
    requestedModel,
    finalModel,
    usedOpenAI,
    fallback: usedFallbackModel,
    brainLoaded: brainManifest.brainLoaded,
    brainDocCount: brainManifest.brainDocCount,
    brainDocs: brainManifest.brainDocs,
    brainHash: brainManifest.brainHash,
    runtimeNotesHash: brainManifest.runtimeNotesHash,
    brainCharCount: brainManifest.brainCharCount,
    brainByteCount: brainManifest.brainByteCount,
    runtimeNotesCharCount: brainManifest.runtimeNotesCharCount,
    runtimeNotesByteCount: brainManifest.runtimeNotesByteCount,
    toolsUsed: toolNames.length > 0,
    toolNames,
    toolFailureCount: toolTelemetry.filter((tool) => !tool.ok).length,
    toolResults: toolTelemetry,
    actionCount: actions.length,
    handoffToolCalled: handoffValidation.toolCalled,
    handoffRequestedKind: handoffValidation.requestedKind,
    handoffRequestedTarget: handoffValidation.requestedTarget,
    handoffValidationOutcome: handoffValidation.outcome,
    handoffValidationReason: handoffValidation.reason,
    pageContextReceived: Boolean(pageContext),
    pageContextVersion: pageContext?.version ?? null,
    pageContextRoute: pageContext?.route ?? null,
    pageContextPageType: pageContext?.pageType ?? null,
    pageContextWorkspace: pageContext?.workspace ?? null,
    pageContextAgeMs,
    pageContextHash: pageContext
      ? createHash("sha256").update(pageContextJson).digest("hex").slice(0, 16)
      : null,
    pageContextRecordCount: pageContext?.visibleRecords?.length ?? 0,
    pageContextActionCount: pageContextActions.length,
    pageContextLinkCount: pageContext?.links?.length ?? 0,
    pageContextDocumentRequestCount: pageContext?.documents?.requests?.length ?? 0,
    pageContextTruncated: pageContext?.limits?.truncated ?? false,
    serverLatencyMs,
    serverLatencyBucket: getLatencyBucket(serverLatencyMs)
  };
}

function getNoHandoffValidationMetadata(): AssistantHandoffValidationMetadata {
  return {
    toolCalled: false,
    requestedKind: null,
    requestedTarget: null,
    outcome: "no_tool_call",
    reason: null
  };
}

function encodeAssistantEvent(
  encoder: TextEncoder,
  event: AssistantStreamEvent
) {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getHrefRegExpPattern(href: string) {
  return href.split("/").map(escapeRegExp).join("\\\\?\\/");
}

const unsafeUrlTextReplacement =
  "I can't provide or invent that link unless it is visible in the current page context. Use the visible link on this page, or open the related workspace.";

const markdownUrlPattern = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const internalUrlPattern =
  /\/(?:applications|documents|merchants|online-forms|forms)(?:\/[A-Za-z0-9._~%!$&*+,;=:@-]+)*(?:[?#][^\s<>"')\]]*)?/gi;
const urlTextPattern = new RegExp(
  String.raw`\bhttps?:\/\/[^\s<>"')\]]+|${internalUrlPattern.source}`,
  "gi"
);
const trailingUrlPunctuationPattern = /[.,;:!?]+$/;

function normalizeUrlText(value: string) {
  const trimmedValue = value.trim().replace(trailingUrlPunctuationPattern, "");

  return trimmedValue.startsWith("/") && trimmedValue.length > 1
    ? trimmedValue.replace(/\/+$/, "")
    : trimmedValue;
}

function addTrustedTextUrl(urls: Set<string>, value: string | undefined) {
  if (!value) {
    return;
  }

  const normalizedValue = normalizeUrlText(value);

  if (!normalizedValue) {
    return;
  }

  urls.add(normalizedValue);
}

function isSafeVisibleUrlGuidanceValue(url: string) {
  return (
    url.startsWith("https://") ||
    url.startsWith("http://") ||
    url === "/forms" ||
    url.startsWith("/forms/")
  );
}

function isTrustedVisibleUrlAction(action: AssistantPageContextAction) {
  const label = action.label.toLowerCase();
  const kind = action.kind?.toLowerCase() ?? "";

  if (label.includes("embed") || kind.includes("embed")) {
    return false;
  }

  return (
    kind === "copy_link" ||
    kind === "copy_completion_link" ||
    kind === "copy_continuation_link" ||
    kind === "copy_upload_link" ||
    kind === "copy_or_create_upload_link" ||
    /\b(?:copy|use|open)\b.*\b(?:public|merchant-facing|merchant facing|completion|continuation|upload)\s+link\b/.test(
      label
    ) ||
    /\b(?:public|merchant-facing|merchant facing|completion|continuation|upload)\s+link\b/.test(
      label
    )
  );
}

function addTrustedInternalUrl(urls: Set<string>, href: string | undefined) {
  if (href && isAllowedAssistantInternalHref(href)) {
    addTrustedTextUrl(urls, href);
  }
}

function collectTrustedAssistantTextUrls({
  actions,
  pageContext,
  userMessage
}: {
  actions: AssistantActionLink[];
  pageContext: AssistantPageContextSnapshot | null;
  userMessage: string;
}) {
  const urls = new Set<string>();

  actions.forEach((action) => {
    addTrustedInternalUrl(urls, action.href);

    if (
      action.kind === "suggest_copy_link" &&
      (action.urlKind === "public" || action.urlKind === "merchant_facing") &&
      action.url &&
      isSafeVisibleUrlGuidanceValue(action.url)
    ) {
      addTrustedTextUrl(urls, action.url);
    }
  });

  addTrustedInternalUrl(urls, pageContext?.currentRecord?.href);
  pageContext?.visibleRecords?.forEach((record) => {
    addTrustedInternalUrl(urls, record.href);
    record.actions?.forEach((action) => addTrustedInternalUrl(urls, action.href));
  });
  pageContext?.documents?.requests?.forEach((request) => {
    request.actions?.forEach((action) => addTrustedInternalUrl(urls, action.href));
  });
  addTrustedInternalUrl(urls, pageContext?.emptyState?.href);

  pageContext?.links?.forEach((link) => {
    if (
      (link.kind === "public" || link.kind === "merchant_facing") &&
      isSafeVisibleUrlGuidanceValue(link.href)
    ) {
      addTrustedTextUrl(urls, link.href);
      return;
    }

    addTrustedInternalUrl(urls, link.href);
  });

  pageContext?.actions?.forEach((action) => {
    if (action.disabled || !action.href) {
      return;
    }

    if (isAllowedAssistantInternalHref(action.href)) {
      addTrustedTextUrl(urls, action.href);
      return;
    }

    if (
      isTrustedVisibleUrlAction(action) &&
      isSafeVisibleUrlGuidanceValue(action.href)
    ) {
      addTrustedTextUrl(urls, action.href);
    }
  });

  userMessage.match(internalUrlPattern)?.forEach((url) => {
    addTrustedInternalUrl(urls, normalizeUrlText(url));
  });

  return urls;
}

function sanitizeAssistantTextUrls({
  actions,
  pageContext,
  text,
  userMessage
}: {
  actions: AssistantActionLink[];
  pageContext: AssistantPageContextSnapshot | null;
  text: string;
  userMessage: string;
}) {
  const trustedUrls = collectTrustedAssistantTextUrls({
    actions,
    pageContext,
    userMessage
  });
  let replacedUnsafeUrl = false;

  function sanitizeUrl(rawUrl: string) {
    const normalizedUrl = normalizeUrlText(rawUrl);

    if (trustedUrls.has(normalizedUrl)) {
      return rawUrl;
    }

    replacedUnsafeUrl = true;
    return unsafeUrlTextReplacement;
  }

  const sanitizedText = text
    .replace(markdownUrlPattern, (match, label: string, url: string) => {
      const normalizedUrl = normalizeUrlText(url);

      return trustedUrls.has(normalizedUrl)
        ? match
        : `${label}: ${sanitizeUrl(url)}`;
    })
    .replace(urlTextPattern, sanitizeUrl);

  if (!replacedUnsafeUrl) {
    return sanitizedText;
  }

  return sanitizedText
    .replace(
      new RegExp(`(?:${escapeRegExp(unsafeUrlTextReplacement)}\\s*){2,}`, "g"),
      `${unsafeUrlTextReplacement} `
    )
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function sanitizeAssistantUnsafeVisibleText(text: string) {
  let sanitizedText = text
    .replace(assistantFallbackApplicationLabelPattern, "the related application")
    .replace(assistantUuidTextPattern, "the related record")
    .replace(assistantEmailTextPattern, "the visible email address");

  sanitizedText = sanitizedText.replace(/\bpp\b/g, PRODUCTS.pp.name);

  return sanitizedText;
}

function removeDuplicateActionMarkdownLinks({
  actions,
  text
}: {
  actions: AssistantActionLink[];
  text: string;
}) {
  if (actions.length === 0 || text.length === 0) {
    return text;
  }

  return actions.reduce((currentText, action) => {
    if (!action.href) {
      return currentText;
    }

    const hrefPattern = getHrefRegExpPattern(action.href);
    const markdownLinkPattern = new RegExp(
      `\\s*(?:Open it here:\\s*)?\\[[^\\]\\n]+\\]\\(\\s*${hrefPattern}\\s*\\)`,
      "gi"
    );
    const plainHrefLinePattern = new RegExp(
      `^\\s*[^\\n]{1,120}:\\s*${hrefPattern}\\s*$`,
      "gim"
    );
    const duplicateLabelOptions = [
      action.title,
      action.cta,
      action.kind === "open_application" ? "Open current application" : "",
      action.kind === "open_application" ? "Open linked application" : "",
      action.kind === "open_application" ? "Open application" : "",
      action.kind === "open_documents_workspace" ? "Open Documents" : "",
      action.kind === "open_documents_workspace"
        ? "Open Documents workspace"
        : "",
      action.kind === "open_merchant" ? "Open merchant" : "",
      action.kind === "open_online_form" ? "Open online form" : "",
      action.href === "/applications" ? "Open Applications" : ""
    ]
      .map((label) => label.trim())
      .filter((label) => label.length > 4)
      .map(escapeRegExp);
    const standaloneActionLabelPattern =
      duplicateLabelOptions.length > 0
        ? new RegExp(
            `^\\s*(?:${duplicateLabelOptions.join("|")})\\s*:?\\s*$`,
            "gim"
          )
        : null;
    const bracketedActionLabelPattern =
      duplicateLabelOptions.length > 0
        ? new RegExp(
            `^\\s*\\[(?:${duplicateLabelOptions.join("|")})\\]\\s*$`,
            "gim"
          )
        : null;

    const withoutDuplicateLinks = currentText
      .replace(markdownLinkPattern, "")
      .replace(plainHrefLinePattern, "")
      .replace(/[ \t]{2,}/g, " ");

    const withoutBracketedLabels = bracketedActionLabelPattern
      ? withoutDuplicateLinks.replace(bracketedActionLabelPattern, "")
      : withoutDuplicateLinks;

    return (standaloneActionLabelPattern
      ? withoutBracketedLabels.replace(standaloneActionLabelPattern, "")
      : withoutBracketedLabels
    ).trim();
  }, text);
}

function removeAssistantTextArtifacts(text: string) {
  if (text.length === 0) {
    return text;
  }

  return text
    .replace(
      /^\s*[^\n]{1,100}:\s*\n\s*\[Action available in UI\]\s*(?:\n+)?/gim,
      ""
    )
    .replace(/^\s*\[Action available in UI\]\s*$/gim, "")
    .replace(
      /\b(?:this|the)\s+(?:application|merchant|document|documents|online form|current)\s+page\s+has\s+(?:an?\s+)?[^.\n]{0,100}\bhandoff\b,?\s*(?:and\s*)?/gi,
      ""
    )
    .replace(
      /\b(?:this|the)\s+(?:application|merchant|document|documents|online form|current)\s+page\s+includes\s+(?:an?\s+)?[^.\n]{0,100}\bhandoff\b,?\s*(?:and\s*)?/gi,
      ""
    )
    .replace(
      /\b(?:use|open|choose|click)\s+(?:the\s+)?[^.\n]{0,80}\bhandoff\b/gi,
      "use the related workspace"
    )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function removeNoActionNavigationPromises({
  actions,
  text
}: {
  actions: AssistantActionLink[];
  text: string;
}) {
  if (actions.length > 0) {
    return text;
  }

  return text
    .replace(
      /(?:^|\n+)\s*If you want,?\s+I can (?:also\s+)?(?:take|bring|send|route) you to [^\n.]+\.?/gi,
      ""
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function alignDocumentWorkspaceAssistantText({
  actions,
  text
}: {
  actions: AssistantActionLink[];
  text: string;
}) {
  const hasApplicationSpecificDocumentsWorkspace = actions.some(
    (action) =>
      action.kind === "open_documents_workspace" &&
      typeof action.href === "string" &&
      /^\/documents\/[^/]+$/i.test(action.href)
  );

  if (!hasApplicationSpecificDocumentsWorkspace) {
    return text;
  }

  return text
    .replace(/\bUse Documents for (that|this)\b/g, "Use the Documents workspace for $1")
    .replace(/\bopen Documents to\b/g, "manage in the Documents workspace to")
    .replace(/\bOpen Documents to\b/g, "Manage in the Documents workspace to")
    .replace(/\bopen Documents\b/g, "manage in Documents workspace")
    .replace(/\bOpen Documents\b/g, "Manage in Documents workspace");
}

function prepareAssistantTextForClient({
  actions,
  pageContext,
  text,
  userMessage
}: {
  actions: AssistantActionLink[];
  pageContext: AssistantPageContextSnapshot | null;
  text: string;
  userMessage: string;
}) {
  return sanitizeAssistantTextUrls({
    actions,
    pageContext,
    text: sanitizeAssistantUnsafeVisibleText(
      removeNoActionNavigationPromises({
        actions,
        text: removeAssistantTextArtifacts(
          removeDuplicateActionMarkdownLinks({
            actions,
            text: alignDocumentWorkspaceAssistantText({ actions, text })
          })
        )
      })
    ),
    userMessage
  });
}

function createTextEventStream({
  actions,
  metadata,
  pageContext,
  text,
  userMessage
}: {
  actions: AssistantActionLink[];
  metadata: AssistantResponseMetadata;
  pageContext: AssistantPageContextSnapshot | null;
  text: string;
  userMessage: string;
}) {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const safeText = prepareAssistantTextForClient({
        actions,
        pageContext,
        text,
        userMessage
      });

      if (safeText) {
        controller.enqueue(
          encodeAssistantEvent(encoder, {
            type: "text_delta",
            delta: safeText
          })
        );
      }

      if (actions.length > 0) {
        controller.enqueue(
          encodeAssistantEvent(encoder, {
            type: "actions",
            actions
          })
        );
      }

      controller.enqueue(
        encodeAssistantEvent(encoder, {
          type: "metadata",
          metadata
        })
      );
      controller.enqueue(encodeAssistantEvent(encoder, { type: "done" }));
      controller.close();
    }
  });
}

function createOpenAIEventStream({
  openaiStream,
  actions,
  metadata,
  model,
  pageContext,
  userMessage,
  safeContext
}: {
  openaiStream: AsyncIterable<unknown>;
  actions: AssistantActionLink[];
  metadata: AssistantResponseMetadata;
  model: string;
  pageContext: AssistantPageContextSnapshot | null;
  userMessage: string;
  safeContext: AssistantSafeContext;
}) {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const textDeltas: string[] = [];

        for await (const event of openaiStream) {
          if (
            isPlainObject(event) &&
            event.type === "response.output_text.delta" &&
            typeof event.delta === "string"
          ) {
            textDeltas.push(event.delta);
          }
        }

        const safeText = prepareAssistantTextForClient({
          actions,
          pageContext,
          text: textDeltas.join(""),
          userMessage
        });

        if (safeText) {
          controller.enqueue(
            encodeAssistantEvent(encoder, {
              type: "text_delta",
              delta: safeText
            })
          );
        }

        if (actions.length > 0) {
          controller.enqueue(
            encodeAssistantEvent(encoder, {
              type: "actions",
              actions
            })
          );
        }

        controller.enqueue(
          encodeAssistantEvent(encoder, {
            type: "metadata",
            metadata
          })
        );
        controller.enqueue(encodeAssistantEvent(encoder, { type: "done" }));
        controller.close();
      } catch {
        captureAssistantServerFailure({
          errorCode: "stream_failed",
          model,
          responseId: metadata.responseId,
          safeContext,
          serverLatencyMs: metadata.serverLatencyMs,
          stage: "stream",
          statusCode: 502
        });
        controller.error(new Error("Assistant stream failed."));
      }
    }
  });
}

function assistantStreamResponse({
  metadata,
  stream
}: {
  metadata: AssistantResponseMetadata;
  stream: ReadableStream<Uint8Array>;
}) {
  return new Response(stream, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Payline-Assistant-Brain-Doc-Count": String(
        metadata.brainDocCount
      ),
      "X-Payline-Assistant-Brain-Hash": metadata.brainHash,
      "X-Payline-Assistant-Brain-Loaded": metadata.brainLoaded
        ? "true"
        : "false",
      "X-Payline-Assistant-Model-Fallback": metadata.fallback ? "true" : "false",
      "X-Payline-Assistant-Model-Final": metadata.finalModel ?? "not_called",
      "X-Payline-Assistant-Model-Requested": metadata.requestedModel,
      "X-Payline-Assistant-OpenAI-Called": metadata.usedOpenAI
        ? "true"
        : "false",
      "X-Payline-Assistant-Runtime-Notes-Hash": metadata.runtimeNotesHash,
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function POST(request: Request) {
  const serverStartedAt = Date.now();
  const responseId = randomUUID();
  const clerkUser = await currentUser();

  if (!clerkUser) {
    return jsonError("Unauthorized.", 401);
  }

  let appContext: Awaited<ReturnType<typeof getCurrentAppContext>>;

  try {
    appContext = await getCurrentAppContext();
  } catch {
    return jsonError("Forbidden.", 403);
  }

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return jsonError("Assistant request is not valid.", 400);
  }

  const parsedRequest = parseAssistantRequest(payload);

  if ("error" in parsedRequest) {
    return jsonError(parsedRequest.error, 400);
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    return jsonError("Assistant is not configured.", 503);
  }

  const model =
    process.env.OPENAI_ASSISTANT_MODEL?.trim() || DEFAULT_ASSISTANT_MODEL;
  const openai = new OpenAI({ apiKey });
  const safeContext = buildAssistantSafeContext({
    pathname: parsedRequest.route,
    appContext
  });
  let assistantBrain: Awaited<ReturnType<typeof loadAssistantKnowledge>>;

  try {
    assistantBrain = await loadAssistantKnowledge();
  } catch (error) {
    captureAssistantBrainLoadFailure({
      error,
      model,
      responseId,
      safeContext,
      serverLatencyMs: Date.now() - serverStartedAt
    });

    return Response.json(
      {
        error: "Assistant brain docs could not be loaded.",
        metadata: {
          responseId,
          brainLoaded: false,
          brainDocCount: 0
        }
      },
      { status: 503 }
    );
  }

  const simpleNavigationResponse =
    getSensitiveValueRefusalResponse({
      message: parsedRequest.message,
      pageContext: parsedRequest.pageContext,
      safeContext
    });

  if (simpleNavigationResponse) {
    const actions: AssistantActionLink[] = [];
    const responseMetadata = createAssistantResponseMetadata({
      actions,
      brainManifest: assistantBrain.manifest,
      finalModel: null,
      handoffValidation: getNoHandoffValidationMetadata(),
      pageContext: parsedRequest.pageContext,
      responseId,
      requestedModel: model,
      serverStartedAt,
      toolTelemetry: [],
      usedOpenAI: false,
      usedFallbackModel: false
    });

    return assistantStreamResponse({
      metadata: responseMetadata,
      stream: createTextEventStream({
        actions,
        metadata: responseMetadata,
        pageContext: parsedRequest.pageContext,
        text: simpleNavigationResponse.text,
        userMessage: parsedRequest.message
      })
    });
  }

  const staticPageContext = getAssistantPageContext(safeContext);
  const assistantInput = buildAssistantInput({
    ...parsedRequest,
    pageContext: staticPageContext
      ? formatAssistantPageContextForPrompt({
          contract: staticPageContext,
          safeContext
        })
      : "",
    pageContextSnapshot: parsedRequest.pageContext,
    safeContext
  });

  try {
    const instructions = buildPaylineAssistantInstructions(
      assistantBrain.promptContent
    );
    const preparedResponse = await prepareAssistantResponse({
      openai,
      model,
      input: assistantInput,
      instructions,
      appContext,
      safeContext
    });
    const { actions, handoffValidation } = validateAssistantHandoffActions({
      handoffToolCalled: preparedResponse.toolTelemetry.some(
        (tool) => tool.name === "request_assistant_handoff"
      ),
      requestedHandoff: preparedResponse.requestedHandoff,
      message: parsedRequest.message,
      pageContext: parsedRequest.pageContext,
      safeContext
    });
    const responseMetadata = createAssistantResponseMetadata({
      actions,
      brainManifest: assistantBrain.manifest,
      finalModel: preparedResponse.finalModel,
      handoffValidation,
      pageContext: parsedRequest.pageContext,
      responseId,
      requestedModel: model,
      serverStartedAt,
      toolTelemetry: preparedResponse.toolTelemetry,
      usedOpenAI: true,
      usedFallbackModel: preparedResponse.usedFallbackModel
    });

    if (preparedResponse.type === "complete") {
      return assistantStreamResponse({
        metadata: responseMetadata,
        stream: createTextEventStream({
          actions,
          metadata: responseMetadata,
          pageContext: parsedRequest.pageContext,
          text: preparedResponse.text,
          userMessage: parsedRequest.message
        })
      });
    }

    return assistantStreamResponse({
      metadata: responseMetadata,
      stream: createOpenAIEventStream({
        openaiStream: preparedResponse.stream,
        actions,
        metadata: responseMetadata,
        model: responseMetadata.model,
        pageContext: parsedRequest.pageContext,
        userMessage: parsedRequest.message,
        safeContext
      })
    });
  } catch (error) {
    captureAssistantServerFailure({
      errorCode: getOpenAIErrorCode(error) || "start_failed",
      model,
      responseId,
      safeContext,
      serverLatencyMs: Date.now() - serverStartedAt,
      stage: "start_response",
      statusCode: 502
    });

    return jsonError("Assistant response could not be started.", 502);
  }
}
