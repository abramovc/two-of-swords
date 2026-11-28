"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Check,
  Copy,
  FileWarning,
  RefreshCw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
  type LucideIcon
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  captureAssistantEvent,
  getActionKindFromHref,
  getAssistantAnalyticsRouteContext,
  getLatencyBucket,
  getMessageLengthBucket,
  getSafeActionHref,
  type AssistantAnalyticsProperties
} from "@/modules/assistant/client-analytics";
import { useAssistantPageContext } from "@/components/dashboard/assistant-page-context-provider";
import type { AssistantPageContextSnapshot } from "@/modules/assistant/page-context-snapshot";
import {
  ASSISTANT_DRAWER_WIDTH_STORAGE_KEY,
  ASSISTANT_MESSAGES_STORAGE_KEY
} from "@/modules/assistant/session-storage";

type AssistantState =
  | "morning"
  | "suggested"
  | "first-reply"
  | "thread"
  | "action"
  | "blocker"
  | "thinking"
  | "fallback";

const DEFAULT_ASSISTANT_STATE: AssistantState = "morning";

const assistantStateByQueryValue: Record<string, AssistantState> = {
  morning: "morning",
  suggested: "suggested",
  "first-reply": "first-reply",
  thread: "thread",
  action: "action",
  blocker: "blocker",
  thinking: "thinking",
  fallback: "fallback"
};

const fullPrompts = [
  { label: "What applications need attention?", icon: AlertCircle },
  { label: "Show applications blocked by missing pricing.", icon: FileWarning },
  { label: "Help me send a packet.", icon: Send }
];

const iconButtonClassName =
  "flex size-[30px] items-center justify-center rounded-[9px] text-white/60 transition-colors duration-75 hover:bg-white/10 hover:text-white";

const MAX_CLIENT_HISTORY_MESSAGES = 8;
const MAX_STORED_ASSISTANT_MESSAGES = 24;
const MIN_DRAWER_WIDTH = 440;
const MIN_MAIN_WIDTH = 640;

function getAssistantDrawerSplitMetrics(drawerElement: HTMLElement | null) {
  if (typeof window === "undefined") {
    return {
      availableWidth: MIN_DRAWER_WIDTH + MIN_MAIN_WIDTH,
      rightEdge: MIN_DRAWER_WIDTH + MIN_MAIN_WIDTH
    };
  }

  const drawerRect = drawerElement?.getBoundingClientRect();
  const workspaceElement = drawerElement?.previousElementSibling;

  if (drawerRect && workspaceElement instanceof HTMLElement) {
    const workspaceRect = workspaceElement.getBoundingClientRect();

    return {
      availableWidth: drawerRect.width + workspaceRect.width,
      rightEdge: drawerRect.right
    };
  }

  return {
    availableWidth: window.innerWidth,
    rightEdge: window.innerWidth
  };
}

function clampAssistantDrawerWidth(
  width: number,
  drawerElement: HTMLElement | null
) {
  const { availableWidth } = getAssistantDrawerSplitMetrics(drawerElement);
  const maxWidth = Math.max(MIN_DRAWER_WIDTH, availableWidth - MIN_MAIN_WIDTH);

  return Math.round(Math.max(MIN_DRAWER_WIDTH, Math.min(width, maxWidth)));
}

function readStoredAssistantDrawerWidth() {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const parsedWidth = Number(
      window.sessionStorage.getItem(ASSISTANT_DRAWER_WIDTH_STORAGE_KEY)
    );

    return Number.isFinite(parsedWidth) && parsedWidth > 0
      ? parsedWidth
      : null;
  } catch {
    return null;
  }
}

function writeStoredAssistantDrawerWidth(width: number | null) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (width === null) {
      window.sessionStorage.removeItem(ASSISTANT_DRAWER_WIDTH_STORAGE_KEY);
      return;
    }

    window.sessionStorage.setItem(
      ASSISTANT_DRAWER_WIDTH_STORAGE_KEY,
      String(width)
    );
  } catch {
    return;
  }
}

const assistantActionKinds = new Set([
  "navigate",
  "open_record",
  "open_application",
  "open_documents_workspace",
  "open_merchant",
  "open_online_form",
  "suggest_create_application",
  "suggest_create_online_form",
  "suggest_request_documents",
  "suggest_copy_link"
]);

const assistantActionUrlKinds = new Set([
  "internal",
  "public",
  "merchant_facing"
]);

type AssistantActionLink = {
  id: string;
  kind:
    | "navigate"
    | "open_record"
    | "open_application"
    | "open_documents_workspace"
    | "open_merchant"
    | "open_online_form"
    | "suggest_create_application"
    | "suggest_create_online_form"
    | "suggest_request_documents"
    | "suggest_copy_link";
  title: string;
  meta: string;
  cta: string;
  href?: string;
  url?: string;
  urlKind?: "internal" | "public" | "merchant_facing";
  unavailableReason?: string;
  tone?: "teal" | "amber";
};

type AssistantFeedbackValue = "up" | "down";

type AssistantToolTelemetry = {
  name: string;
  ok: boolean;
  latencyMs: number;
  latencyBucket: string;
  failureCategory?: "tool_returned_error" | "tool_threw";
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
  handoffToolCalled?: boolean;
  handoffRequestedKind?: string | null;
  handoffRequestedTarget?: string | null;
  handoffValidationOutcome?:
    | "no_tool_call"
    | "no_handoff_requested"
    | "validated"
    | "rejected";
  handoffValidationReason?: string | null;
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

type AssistantChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: "streaming" | "complete" | "error";
  actions?: AssistantActionLink[];
  feedback?: AssistantFeedbackValue;
  metadata?: AssistantResponseMetadata;
};

type AssistantStreamEvent =
  | { type: "text_delta"; delta: string }
  | { type: "actions"; actions: AssistantActionLink[] }
  | { type: "metadata"; metadata: AssistantResponseMetadata }
  | { type: "done" };

function compactDisplayText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function getVisibleActionText(value: string | undefined, fallback: string) {
  return compactDisplayText(value ?? "") || fallback;
}

function getAssistantActionHref(action: AssistantActionLink) {
  return getSafeActionHref(action.href);
}

function getSingleAssistantActionLink(actions: AssistantActionLink[]) {
  return actions.slice(0, 1);
}

function readDevelopmentPreviewState(): AssistantState {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") {
    return DEFAULT_ASSISTANT_STATE;
  }

  const queryState = new URLSearchParams(window.location.search).get(
    "assistantState"
  );

  return queryState
    ? assistantStateByQueryValue[queryState] ?? DEFAULT_ASSISTANT_STATE
    : DEFAULT_ASSISTANT_STATE;
}

function UserBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-white/[0.12] px-4 py-2.5 text-[13.5px] leading-relaxed text-white ring-1 ring-white/10">
        {children}
      </div>
    </div>
  );
}

function AssistantBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#5EEAD4] ring-1 ring-white/15">
        <Sparkles className="size-[12px]" strokeWidth={2} />
      </span>
      <div className="max-w-[85%] text-[13.5px] leading-relaxed text-white/85">
        {children}
      </div>
    </div>
  );
}

function ActionCard({
  action,
  onClick
}: {
  action: AssistantActionLink;
  onClick?: () => void;
}) {
  const href = getAssistantActionHref(action);
  const title = getVisibleActionText(action.title, "Open");
  const meta = compactDisplayText(action.meta);
  const cta = getVisibleActionText(action.cta, "Open");
  const className =
    "group flex w-full items-center gap-2.5 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-2 text-left backdrop-blur-sm transition-all duration-100 hover:border-white/[0.25] hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5EEAD4]/45";
  const content = (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white/[0.07] text-[#5EEAD4] ring-1 ring-inset ring-white/12">
        <Sparkles className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium leading-tight text-white">
          {title}
        </p>
        {meta ? (
          <p className="mt-0.5 truncate text-[11.5px] leading-tight text-white/55">
            {meta}
          </p>
        ) : null}
      </div>
      <span className="flex shrink-0 items-center gap-0.5 self-center text-[12px] font-medium text-[#5EEAD4] transition-colors group-hover:text-[#99F6E4]">
        {cta}
        <ChevronRight className="size-3.5" strokeWidth={2} />
      </span>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        data-assistant-action-id={action.id}
        className={cn(className, "cursor-pointer")}
        onClick={onClick}
      >
        {content}
      </Link>
    );
  }

  return (
    <div
      role="note"
      data-assistant-action-id={action.id}
      className={cn(className, "cursor-default")}
    >
      {content}
      {action.unavailableReason ? (
        <span className="sr-only">{action.unavailableReason}</span>
      ) : null}
    </div>
  );
}

function buildAssistantCopyText({
  actions,
  assistantAnswer,
  userQuestion
}: {
  actions: AssistantActionLink[] | undefined;
  assistantAnswer: string;
  userQuestion: string | null;
}) {
  const blocks: string[] = [];
  const safeUserQuestion = userQuestion ? userQuestion.trim() : null;
  const safeAssistantAnswer = assistantAnswer.trim();

  if (safeUserQuestion) {
    blocks.push(`User:\n${safeUserQuestion}`);
  }

  if (safeAssistantAnswer) {
    blocks.push(`Assistant:\n${safeAssistantAnswer}`);
  }

  const actionLines =
    actions?.map((action) => {
      const title = getVisibleActionText(action.title, "Open");
      const meta = compactDisplayText(action.meta);
      const cta = getVisibleActionText(action.cta, "Open");
      const segments = [title, meta, cta].filter(Boolean);

      return `* ${segments.join(" — ")}`;
    }) ?? [];

  if (actionLines.length > 0) {
    blocks.push(`Actions:\n${actionLines.join("\n")}`);
  }

  return blocks.join("\n\n");
}

function MessageFeedback({
  copyText,
  feedback,
  messageId,
  onFeedback
}: {
  copyText: string;
  feedback: AssistantFeedbackValue | undefined;
  messageId: string;
  onFeedback: (messageId: string, value: AssistantFeedbackValue) => void;
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimeoutRef = useRef<number | null>(null);
  const iconButtonClassName =
    "flex size-7 items-center justify-center rounded-md text-white/45 transition-colors duration-100 hover:bg-white/10 hover:text-white/80";

  useEffect(() => {
    return () => {
      if (copiedTimeoutRef.current !== null) {
        window.clearTimeout(copiedTimeoutRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      await window.navigator.clipboard.writeText(copyText);
      setCopied(true);

      if (copiedTimeoutRef.current !== null) {
        window.clearTimeout(copiedTimeoutRef.current);
      }

      copiedTimeoutRef.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimeoutRef.current = null;
      }, 1500);
    } catch {
      return;
    }
  }

  return (
    <div className="mt-2.5 flex items-center gap-0.5">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? "Copied" : "Copy response"}
        className={cn(
          iconButtonClassName,
          copied && "text-[#5EEAD4] hover:text-[#5EEAD4]"
        )}
      >
        {copied ? (
          <Check className="size-4" strokeWidth={2.25} />
        ) : (
          <Copy className="size-[15px]" strokeWidth={2} />
        )}
      </button>
      <button
        type="button"
        aria-label="Mark assistant response helpful"
        aria-pressed={feedback === "up"}
        onClick={() => onFeedback(messageId, "up")}
        className={cn(
          iconButtonClassName,
          feedback === "up" && "bg-[#5EEAD4]/15 text-[#5EEAD4]"
        )}
      >
        <ThumbsUp
          className={cn("size-[15px]", feedback === "up" && "fill-current")}
          strokeWidth={2}
        />
      </button>
      <button
        type="button"
        aria-label="Mark assistant response not helpful"
        aria-pressed={feedback === "down"}
        onClick={() => onFeedback(messageId, "down")}
        className={cn(
          iconButtonClassName,
          feedback === "down" && "bg-[#FBBF7A]/15 text-[#FBBF7A]"
        )}
      >
        <ThumbsDown
          className={cn("size-[15px]", feedback === "down" && "fill-current")}
          strokeWidth={2}
        />
      </button>
    </div>
  );
}

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="size-1.5 animate-bounce rounded-full bg-[#5EEAD4]/80"
          style={{
            animationDelay: `${index * 0.15}s`,
            animationDuration: "1s"
          }}
        />
      ))}
    </span>
  );
}

function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#5EEAD4] ring-1 ring-white/15">
        <Sparkles className="size-[12px]" strokeWidth={2} />
      </span>
      <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5 text-[12.5px] text-white/60 ring-1 ring-white/10">
        Thinking
        <ThinkingDots />
      </span>
    </div>
  );
}

function SuggestedList({
  disabled,
  onPromptSelect,
  prompts
}: {
  disabled?: boolean;
  onPromptSelect: (prompt: string) => Promise<void> | void;
  prompts: { label: string; icon: LucideIcon }[];
}) {
  return (
    <div className="flex flex-col gap-2">
      {prompts.map((prompt) => {
        const Icon = prompt.icon;

        return (
          <button
            key={prompt.label}
            type="button"
            disabled={disabled}
            onClick={() => {
              void onPromptSelect(prompt.label);
            }}
            className="group flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 text-left text-[13px] leading-snug text-white/90 backdrop-blur-sm transition-all duration-100 hover:border-white/20 hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[#5EEAD4] ring-1 ring-white/10">
              <Icon className="size-[14px]" strokeWidth={1.75} />
            </span>
            <span className="flex-1">{prompt.label}</span>
            <ArrowUpRight
              className="size-4 shrink-0 text-white/25"
              strokeWidth={2}
            />
          </button>
        );
      })}
    </div>
  );
}

function AssistantBody({
  composer,
  disabled,
  onPromptSelect,
  state
}: {
  composer?: React.ReactNode;
  disabled?: boolean;
  onPromptSelect: (prompt: string) => Promise<void> | void;
  state: AssistantState;
}) {
  switch (state) {
    case "morning":
      return (
        <div className="flex flex-1 flex-col items-center justify-center px-6 pb-10">
          <h3 className="mb-6 text-center text-[22px] font-medium leading-tight tracking-[-0.01em] text-white/75 text-balance">
            What do you want to accomplish today?
          </h3>
          {composer ? <div className="w-full max-w-[440px]">{composer}</div> : null}
        </div>
      );

    case "suggested":
      return (
        <div className="px-6 pt-10">
          <h3 className="mb-7 text-[20px] font-semibold leading-tight tracking-[-0.01em] text-white text-balance">
            How can I help you move applications forward?
          </h3>
          <SuggestedList
            disabled={disabled}
            onPromptSelect={onPromptSelect}
            prompts={fullPrompts}
          />
        </div>
      );

    case "first-reply":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>What applications need attention?</UserBubble>
          <AssistantBubble>
            <p>
              You have <span className="font-semibold text-white">3 applications</span> that need
              attention right now. Two are blocked and one signature expires soon.
            </p>
          </AssistantBubble>
        </div>
      );

    case "thread":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>What applications need attention?</UserBubble>
          <AssistantBubble>
            <p>3 need attention - 2 blocked, 1 signature expiring in 2 days.</p>
          </AssistantBubble>
          <UserBubble>Why is Delta Tire blocked?</UserBubble>
          <AssistantBubble>
            <p>
              Delta Tire Service was returned from underwriting because the{" "}
              <span className="font-semibold text-white">bank statement is missing</span>. Upload
              it or request it from the merchant to resubmit.
            </p>
          </AssistantBubble>
          <UserBubble>Can you request it for me?</UserBubble>
          <AssistantBubble>
            <p>Sure - I can send a document request to the merchant&apos;s email on file.</p>
          </AssistantBubble>
        </div>
      );

    case "action":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>Help me set up pricing for Harbor Point Dental.</UserBubble>
          <AssistantBubble>
            <p>
              Harbor Point Dental doesn&apos;t have a pricing template yet. You can apply one from
              the pricing setup screen.
            </p>
          </AssistantBubble>
        </div>
      );

    case "blocker":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>Why can&apos;t I submit Harbor Point Dental?</UserBubble>
          <AssistantBubble>
            <div className="rounded-xl border border-[#FBBF7A]/25 bg-[#FBBF7A]/[0.08] p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#FBBF7A]">
                <AlertCircle className="size-3.5" strokeWidth={2} />
                Can&apos;t submit yet
              </div>
              <p className="text-[13px] leading-relaxed text-white/85">
                This application can&apos;t be submitted because{" "}
                <span className="font-semibold text-white">pricing is missing</span>. Add a pricing
                template, then the submit button will unlock.
              </p>
            </div>
          </AssistantBubble>
        </div>
      );

    case "thinking":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>Show applications blocked by missing pricing.</UserBubble>
          <ThinkingIndicator />
        </div>
      );

    case "fallback":
      return (
        <div className="flex flex-col gap-4 px-6 pt-8">
          <UserBubble>What will my residual payout be next quarter?</UserBubble>
          <AssistantBubble>
            <div className="rounded-xl border border-white/12 bg-white/[0.05] p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-white/70">
                <RefreshCw className="size-3.5" strokeWidth={2} />
                I can&apos;t answer that yet
              </div>
              <p className="text-[13px] leading-relaxed text-white/75">
                I can&apos;t forecast residual payouts right now. I can help with applications,
                packets, pricing, and what needs attention today.
              </p>
            </div>
          </AssistantBubble>
        </div>
      );
  }
}

function createMessageId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getCurrentAssistantRouteProperties() {
  if (typeof window === "undefined") {
    return {};
  }

  return getAssistantAnalyticsRouteContext(window.location.pathname);
}

function getAssistantPageContextForRequest(
  snapshot: AssistantPageContextSnapshot | null
) {
  if (!snapshot || typeof window === "undefined") {
    return undefined;
  }

  return {
    ...snapshot,
    route: window.location.pathname,
    generatedAt: new Date().toISOString()
  };
}

function getResponseAnalyticsProperties(
  metadata: AssistantResponseMetadata | null | undefined
): AssistantAnalyticsProperties {
  if (!metadata) {
    return {};
  }

  return {
    action_count: metadata.actionCount,
    brain_byte_count: metadata.brainByteCount,
    brain_char_count: metadata.brainCharCount,
    brain_doc_count: metadata.brainDocCount,
    brain_docs: metadata.brainDocs,
    brain_hash: metadata.brainHash,
    brain_loaded: metadata.brainLoaded,
    fallback: metadata.fallback,
    final_model: metadata.finalModel,
    handoff_requested_kind: metadata.handoffRequestedKind,
    handoff_requested_target: metadata.handoffRequestedTarget,
    handoff_tool_called: metadata.handoffToolCalled,
    handoff_validation_outcome: metadata.handoffValidationOutcome,
    handoff_validation_reason: metadata.handoffValidationReason,
    model: metadata.model,
    page_context_action_count: metadata.pageContextActionCount,
    page_context_age_ms: metadata.pageContextAgeMs,
    page_context_document_request_count: metadata.pageContextDocumentRequestCount,
    page_context_hash: metadata.pageContextHash,
    page_context_link_count: metadata.pageContextLinkCount,
    page_context_page_type: metadata.pageContextPageType,
    page_context_received: metadata.pageContextReceived,
    page_context_record_count: metadata.pageContextRecordCount,
    page_context_route: metadata.pageContextRoute,
    page_context_truncated: metadata.pageContextTruncated,
    page_context_version: metadata.pageContextVersion,
    page_context_workspace: metadata.pageContextWorkspace,
    requested_model: metadata.requestedModel,
    response_id: metadata.responseId,
    runtime_notes_byte_count: metadata.runtimeNotesByteCount,
    runtime_notes_char_count: metadata.runtimeNotesCharCount,
    runtime_notes_hash: metadata.runtimeNotesHash,
    tool_failure_count: metadata.toolFailureCount,
    tool_names: metadata.toolNames,
    tools_used: metadata.toolsUsed,
    used_openai: metadata.usedOpenAI
  };
}

function emitToolAnalytics(metadata: AssistantResponseMetadata | null) {
  if (!metadata) {
    return;
  }

  metadata.toolResults.forEach((tool) => {
    const properties = {
      ...getCurrentAssistantRouteProperties(),
      latency_bucket: tool.latencyBucket,
      latency_ms: tool.latencyMs,
      response_id: metadata.responseId,
      response_status: tool.ok ? "ok" : "failed",
      tool_names: [tool.name]
    };

    captureAssistantEvent("assistant_tool_called", properties);

    if (!tool.ok) {
      captureAssistantEvent("assistant_tool_failed", {
        ...properties,
        error_code: tool.failureCategory ?? "tool_failed"
      });
    }
  });
}

function isAssistantActionLink(value: unknown): value is AssistantActionLink {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    !("kind" in value) ||
    !("title" in value) ||
    !("meta" in value) ||
    !("cta" in value) ||
    typeof value.id !== "string" ||
    typeof value.kind !== "string" ||
    !assistantActionKinds.has(value.kind) ||
    typeof value.title !== "string" ||
    typeof value.meta !== "string" ||
    typeof value.cta !== "string"
  ) {
    return false;
  }

  const href = "href" in value ? value.href : undefined;
  const url = "url" in value ? value.url : undefined;
  const urlKind = "urlKind" in value ? value.urlKind : undefined;
  const unavailableReason =
    "unavailableReason" in value ? value.unavailableReason : undefined;
  const tone = "tone" in value ? value.tone : undefined;

  return (
    (href === undefined ||
      (typeof href === "string" && href.startsWith("/") && !href.startsWith("//"))) &&
    (url === undefined || typeof url === "string") &&
    (urlKind === undefined ||
      (typeof urlKind === "string" && assistantActionUrlKinds.has(urlKind))) &&
    (unavailableReason === undefined || typeof unavailableReason === "string") &&
    (tone === undefined || tone === "teal" || tone === "amber")
  );
}

function isAssistantToolTelemetry(value: unknown): value is AssistantToolTelemetry {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "ok" in value &&
    "latencyMs" in value &&
    "latencyBucket" in value &&
    typeof value.name === "string" &&
    typeof value.ok === "boolean" &&
    typeof value.latencyMs === "number" &&
    typeof value.latencyBucket === "string"
  );
}

function isAssistantResponseMetadata(
  value: unknown
): value is AssistantResponseMetadata {
  const metadata = value as Partial<AssistantResponseMetadata>;

  return (
    typeof value === "object" &&
    value !== null &&
    "responseId" in value &&
    "status" in value &&
    "model" in value &&
    "requestedModel" in value &&
    "finalModel" in value &&
    "usedOpenAI" in value &&
    "fallback" in value &&
    "brainLoaded" in value &&
    "brainDocCount" in value &&
    "brainDocs" in value &&
    "brainHash" in value &&
    "runtimeNotesHash" in value &&
    "brainCharCount" in value &&
    "brainByteCount" in value &&
    "runtimeNotesCharCount" in value &&
    "runtimeNotesByteCount" in value &&
    "toolsUsed" in value &&
    "toolNames" in value &&
    "toolFailureCount" in value &&
    "toolResults" in value &&
    "actionCount" in value &&
    "pageContextReceived" in value &&
    "pageContextVersion" in value &&
    "pageContextRoute" in value &&
    "pageContextPageType" in value &&
    "pageContextWorkspace" in value &&
    "pageContextAgeMs" in value &&
    "pageContextHash" in value &&
    "pageContextRecordCount" in value &&
    "pageContextActionCount" in value &&
    "pageContextLinkCount" in value &&
    "pageContextDocumentRequestCount" in value &&
    "pageContextTruncated" in value &&
    typeof value.responseId === "string" &&
    value.status === "success" &&
    typeof value.model === "string" &&
    typeof value.requestedModel === "string" &&
    (typeof value.finalModel === "string" || value.finalModel === null) &&
    typeof value.usedOpenAI === "boolean" &&
    typeof value.fallback === "boolean" &&
    typeof value.brainLoaded === "boolean" &&
    typeof value.brainDocCount === "number" &&
    Array.isArray(value.brainDocs) &&
    value.brainDocs.every((docName) => typeof docName === "string") &&
    typeof value.brainHash === "string" &&
    typeof value.runtimeNotesHash === "string" &&
    typeof value.brainCharCount === "number" &&
    typeof value.brainByteCount === "number" &&
    typeof value.runtimeNotesCharCount === "number" &&
    typeof value.runtimeNotesByteCount === "number" &&
    typeof value.toolsUsed === "boolean" &&
    Array.isArray(value.toolNames) &&
    value.toolNames.every((toolName) => typeof toolName === "string") &&
    typeof value.toolFailureCount === "number" &&
    Array.isArray(value.toolResults) &&
    value.toolResults.every(isAssistantToolTelemetry) &&
    typeof value.actionCount === "number" &&
    typeof value.pageContextReceived === "boolean" &&
    (typeof value.pageContextVersion === "number" ||
      value.pageContextVersion === null) &&
    (typeof value.pageContextRoute === "string" ||
      value.pageContextRoute === null) &&
    (typeof value.pageContextPageType === "string" ||
      value.pageContextPageType === null) &&
    (typeof value.pageContextWorkspace === "string" ||
      value.pageContextWorkspace === null) &&
    (typeof value.pageContextAgeMs === "number" ||
      value.pageContextAgeMs === null) &&
    (typeof value.pageContextHash === "string" ||
      value.pageContextHash === null) &&
    typeof value.pageContextRecordCount === "number" &&
    typeof value.pageContextActionCount === "number" &&
    typeof value.pageContextLinkCount === "number" &&
    typeof value.pageContextDocumentRequestCount === "number" &&
    typeof value.pageContextTruncated === "boolean" &&
    (metadata.handoffToolCalled === undefined ||
      typeof metadata.handoffToolCalled === "boolean") &&
    (metadata.handoffRequestedKind === undefined ||
      typeof metadata.handoffRequestedKind === "string" ||
      metadata.handoffRequestedKind === null) &&
    (metadata.handoffRequestedTarget === undefined ||
      typeof metadata.handoffRequestedTarget === "string" ||
      metadata.handoffRequestedTarget === null) &&
    (metadata.handoffValidationOutcome === undefined ||
      metadata.handoffValidationOutcome === "no_tool_call" ||
      metadata.handoffValidationOutcome === "no_handoff_requested" ||
      metadata.handoffValidationOutcome === "validated" ||
      metadata.handoffValidationOutcome === "rejected") &&
    (metadata.handoffValidationReason === undefined ||
      typeof metadata.handoffValidationReason === "string" ||
      metadata.handoffValidationReason === null)
  );
}

function isAssistantChatMessage(value: unknown): value is AssistantChatMessage {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    !("role" in value) ||
    !("content" in value) ||
    typeof value.id !== "string" ||
    (value.role !== "user" && value.role !== "assistant") ||
    typeof value.content !== "string"
  ) {
    return false;
  }

  const status =
    "status" in value && typeof value.status === "string"
      ? value.status
      : undefined;
  const actions = "actions" in value ? value.actions : undefined;
  const feedback = "feedback" in value ? value.feedback : undefined;
  const metadata = "metadata" in value ? value.metadata : undefined;

  return (
    (status === undefined ||
      status === "streaming" ||
      status === "complete" ||
      status === "error") &&
    (actions === undefined ||
      (Array.isArray(actions) && actions.every(isAssistantActionLink))) &&
    (feedback === undefined || feedback === "up" || feedback === "down") &&
    (metadata === undefined || isAssistantResponseMetadata(metadata))
  );
}

function sanitizeStoredAssistantMessages(
  messages: AssistantChatMessage[]
): AssistantChatMessage[] {
  return messages
    .slice(-MAX_STORED_ASSISTANT_MESSAGES)
    .map((message) => {
      if (message.status === "streaming") {
        return {
          ...message,
          status: message.content.trim()
            ? ("complete" as const)
            : ("error" as const)
        };
      }

      return message;
    })
    .filter(
      (message) =>
        message.role === "user" ||
        message.content.trim().length > 0 ||
        (message.actions?.length ?? 0) > 0
    );
}

function readStoredAssistantMessages(): AssistantChatMessage[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const storedValue = window.sessionStorage.getItem(
      ASSISTANT_MESSAGES_STORAGE_KEY
    );

    if (!storedValue) {
      return [];
    }

    const parsed = JSON.parse(storedValue) as unknown;

    if (!Array.isArray(parsed) || !parsed.every(isAssistantChatMessage)) {
      return [];
    }

    return sanitizeStoredAssistantMessages(parsed);
  } catch {
    return [];
  }
}

function writeStoredAssistantMessages(messages: AssistantChatMessage[]) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const messagesToStore = sanitizeStoredAssistantMessages(messages);

    if (messagesToStore.length === 0) {
      window.sessionStorage.removeItem(ASSISTANT_MESSAGES_STORAGE_KEY);
      return;
    }

    window.sessionStorage.setItem(
      ASSISTANT_MESSAGES_STORAGE_KEY,
      JSON.stringify(messagesToStore)
    );
  } catch {
    return;
  }
}

function parseAssistantStreamEvent(line: string): AssistantStreamEvent | null {
  try {
    const parsed = JSON.parse(line) as unknown;

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "text_delta" &&
      "delta" in parsed &&
      typeof parsed.delta === "string"
    ) {
      return {
        type: "text_delta",
        delta: parsed.delta
      };
    }

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "actions" &&
      "actions" in parsed &&
      Array.isArray(parsed.actions)
    ) {
      return {
        type: "actions",
        actions: getSingleAssistantActionLink(
          parsed.actions.filter(isAssistantActionLink)
        )
      };
    }

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "done"
    ) {
      return { type: "done" };
    }

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "metadata" &&
      "metadata" in parsed &&
      isAssistantResponseMetadata(parsed.metadata)
    ) {
      return {
        type: "metadata",
        metadata: parsed.metadata
      };
    }
  } catch {
    return null;
  }

  return null;
}

function FallbackMessage() {
  return (
    <AssistantBubble>
      <div className="rounded-xl border border-white/12 bg-white/[0.05] p-3.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-white/70">
          <RefreshCw className="size-3.5" strokeWidth={2} />
          I can&apos;t answer that yet
        </div>
        <p className="text-[13px] leading-relaxed text-white/75">
          I couldn&apos;t connect to the assistant. Try again in a moment.
        </p>
      </div>
    </AssistantBubble>
  );
}

function getPreviousUserQuestion(
  messages: AssistantChatMessage[],
  assistantMessageIndex: number
) {
  for (let index = assistantMessageIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === "user") {
      return message.content.trim() || null;
    }
  }

  return null;
}

function ConversationBody({
  onActionClick,
  onFeedback,
  messages,
  showThinking,
  showFallback
}: {
  onActionClick: (
    action: AssistantActionLink,
    metadata: AssistantResponseMetadata | undefined
  ) => void;
  onFeedback: (messageId: string, value: AssistantFeedbackValue) => void;
  messages: AssistantChatMessage[];
  showThinking: boolean;
  showFallback: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 px-6 pt-8">
      {messages.map((message, index) => {
        if (message.role === "user") {
          return (
            <UserBubble key={message.id}>
              <span className="whitespace-pre-wrap">{message.content}</span>
            </UserBubble>
          );
        }

        const copyText = buildAssistantCopyText({
          actions: message.actions,
          assistantAnswer: message.content,
          userQuestion: getPreviousUserQuestion(messages, index)
        });

        return (
          <AssistantBubble key={message.id}>
            {message.content ? (
              <p className="whitespace-pre-wrap">{message.content}</p>
            ) : (
              <ThinkingDots />
            )}
            {message.actions && message.actions.length > 0 ? (
              <div className="mt-3 flex flex-col gap-2">
                {message.actions.map((action) => (
                  <ActionCard
                    key={action.id}
                    action={action}
                    onClick={() => onActionClick(action, message.metadata)}
                  />
                ))}
              </div>
            ) : null}
            {message.status === "complete" ? (
              <MessageFeedback
                copyText={copyText}
                feedback={message.feedback}
                messageId={message.id}
                onFeedback={onFeedback}
              />
            ) : null}
          </AssistantBubble>
        );
      })}
      {showThinking ? <ThinkingIndicator /> : null}
      {showFallback ? <FallbackMessage /> : null}
    </div>
  );
}

function AssistantComposerForm({
  disabled,
  inputRef,
  onInputChange,
  onInputKeyDown,
  onSubmit,
  trimmedInput,
  value
}: {
  disabled: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  onInputChange: (value: string) => void;
  onInputKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  trimmedInput: string;
  value: string;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex items-end gap-2.5 rounded-2xl border border-white/25 bg-white/[0.14] px-4 py-3.5 shadow-[0_4px_24px_-6px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md transition-all duration-150 focus-within:border-[#5EEAD4]/70 focus-within:bg-white/[0.16] hover:border-white/35"
    >
      <textarea
        ref={inputRef}
        value={value}
        aria-label="Message Two of Swords assistant"
        placeholder="Message Two of Swords assistant"
        rows={1}
        disabled={disabled}
        onChange={(event) => onInputChange(event.target.value)}
        onKeyDown={onInputKeyDown}
        className="max-h-28 min-h-[28px] flex-1 resize-none overflow-y-auto bg-transparent text-[14.5px] leading-relaxed text-white placeholder:text-white/55 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
      />
      <button
        type="submit"
        disabled={!trimmedInput || disabled}
        aria-label="Send message to assistant"
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0ABAB5] to-[#087F7A] text-white shadow-[0_2px_10px_-2px_rgba(10,186,181,0.55)] transition-opacity duration-75 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <ArrowUp className="size-[18px]" strokeWidth={2} />
      </button>
    </form>
  );
}

export function DashboardAssistantDrawer({
  onClose
}: {
  onClose: (reason?: "close_button" | "escape") => void;
}) {
  const pageContext = useAssistantPageContext();
  const [state, setState] = useState<AssistantState>(DEFAULT_ASSISTANT_STATE);
  const [inputValue, setInputValue] = useState("");
  const [messages, setMessages] = useState<AssistantChatMessage[]>(
    readStoredAssistantMessages
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [hasStreamError, setHasStreamError] = useState(false);
  const [lastResponseUsedFallbackModel, setLastResponseUsedFallbackModel] =
    useState<boolean | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerWidthRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputTextareaRef = useRef<HTMLTextAreaElement>(null);
  const trimmedInput = inputValue.trim();
  const hasConversation = messages.length > 0 || hasStreamError;

  const clampDrawerWidth = useCallback((width: number) => {
    return clampAssistantDrawerWidth(width, drawerRef.current);
  }, []);

  const setPersistedDrawerWidth = useCallback((width: number | null) => {
    drawerWidthRef.current = width;
    setDrawerWidth(width);
    writeStoredAssistantDrawerWidth(width);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose("escape");
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateDesktopState = () => {
      setIsDesktop(mediaQuery.matches);
    };

    updateDesktopState();
    mediaQuery.addEventListener("change", updateDesktopState);

    return () => {
      mediaQuery.removeEventListener("change", updateDesktopState);
    };
  }, []);

  useLayoutEffect(() => {
    const storedWidth = readStoredAssistantDrawerWidth();

    if (storedWidth === null) {
      return;
    }

    const nextWidth = clampDrawerWidth(storedWidth);

    drawerWidthRef.current = nextWidth;
    setDrawerWidth(nextWidth);

    if (nextWidth !== storedWidth) {
      writeStoredAssistantDrawerWidth(nextWidth);
    }
  }, [clampDrawerWidth]);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }

    function reclampDrawerWidth() {
      const currentWidth = drawerWidthRef.current;

      if (currentWidth === null) {
        return;
      }

      const nextWidth = clampDrawerWidth(currentWidth);

      if (nextWidth !== currentWidth) {
        setPersistedDrawerWidth(nextWidth);
      }
    }

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reclampDrawerWidth);
    const drawerElement = drawerRef.current;
    const workspaceElement = drawerElement?.previousElementSibling;

    if (resizeObserver && workspaceElement instanceof HTMLElement) {
      resizeObserver.observe(workspaceElement);
    }

    window.addEventListener("resize", reclampDrawerWidth);

    return () => {
      window.removeEventListener("resize", reclampDrawerWidth);
      resizeObserver?.disconnect();
    };
  }, [clampDrawerWidth, isDesktop, setPersistedDrawerWidth]);

  useEffect(() => {
    if (!isDragging) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      const { rightEdge } = getAssistantDrawerSplitMetrics(drawerRef.current);
      const nextWidth = clampDrawerWidth(rightEdge - event.clientX);

      drawerWidthRef.current = nextWidth;
      setDrawerWidth(nextWidth);
    }

    function handlePointerUp() {
      setIsDragging(false);
      writeStoredAssistantDrawerWidth(drawerWidthRef.current);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [clampDrawerWidth, isDragging]);

  useEffect(() => {
    setState(readDevelopmentPreviewState());
  }, []);

  useEffect(() => {
    writeStoredAssistantMessages(messages);
  }, [messages]);

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;

    if (!scrollContainer) {
      return;
    }

    scrollContainer.scrollTop = scrollContainer.scrollHeight;
  }, [messages, hasStreamError, isStreaming]);

  useEffect(() => {
    const textarea = inputTextareaRef.current;

    if (!textarea) {
      return;
    }

    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 112)}px`;
  }, [inputValue]);

  async function submitAssistantMessage(content: string) {
    const messageContent = content.trim();

    if (!messageContent || isStreaming) {
      return;
    }

    const userMessage: AssistantChatMessage = {
      id: createMessageId(),
      role: "user",
      content: messageContent,
      status: "complete"
    };
    const assistantMessageId = createMessageId();
    const assistantMessage: AssistantChatMessage = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      status: "streaming"
    };
    const history = messages
      .filter((message) => message.content.trim().length > 0)
      .slice(-MAX_CLIENT_HISTORY_MESSAGES)
      .map((message) => ({
        role: message.role,
        content: message.content
      }));
    const requestStartedAt = performance.now();
    let responseStatusCode: number | undefined;
    let failureCode = "unknown";

    captureAssistantEvent("assistant_message_sent", {
      ...getCurrentAssistantRouteProperties(),
      history_count: history.length,
      message_length_bucket: getMessageLengthBucket(messageContent.length)
    });
    setInputValue("");
    setHasStreamError(false);
    setLastResponseUsedFallbackModel(null);
    setMessages((currentMessages) => [
      ...currentMessages,
      userMessage,
      assistantMessage
    ]);
    setIsStreaming(true);

	    try {
	      const requestPageContext = getAssistantPageContextForRequest(pageContext);
	      const response = await fetch("/api/assistant", {
	        method: "POST",
	        headers: {
	          "Content-Type": "application/json"
	        },
	        body: JSON.stringify({
	          message: messageContent,
	          route: window.location.pathname,
	          messages: history,
	          ...(requestPageContext ? { pageContext: requestPageContext } : {})
	        })
	      });
      responseStatusCode = response.status;

      if (!response.ok || !response.body) {
        failureCode = `http_${response.status}`;
        throw new Error("Assistant request failed.");
      }

      setLastResponseUsedFallbackModel(
        response.headers.get("X-Payline-Assistant-Model-Fallback") === "true"
      );

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let responseMetadata: AssistantResponseMetadata | null = null;
      let streamedContent = "";
      let streamBuffer = "";

      function applyStreamEvent(event: AssistantStreamEvent) {
        if (event.type === "text_delta") {
          streamedContent += event.delta;
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    content: streamedContent,
                    status: "streaming"
                  }
                : message
            )
          );
        }

        if (event.type === "actions") {
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    actions: getSingleAssistantActionLink(event.actions)
                  }
                : message
            )
          );
        }

        if (event.type === "metadata") {
          responseMetadata = event.metadata;
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              message.id === assistantMessageId
                ? {
                    ...message,
                    metadata: event.metadata
                  }
                : message
            )
          );
        }
      }

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        streamBuffer += decoder.decode(value, { stream: true });

        const lines = streamBuffer.split("\n");
        streamBuffer = lines.pop() ?? "";

        lines.forEach((line) => {
          const event = line.trim() ? parseAssistantStreamEvent(line) : null;

          if (event) {
            applyStreamEvent(event);
          }
        });
      }

      streamBuffer += decoder.decode();

      if (streamBuffer.trim()) {
        const event = parseAssistantStreamEvent(streamBuffer);

        if (event) {
          applyStreamEvent(event);
        }
      }

      if (streamedContent.trim().length === 0) {
        failureCode = "empty_response";
        throw new Error("Assistant response was empty.");
      }

      setMessages((currentMessages) =>
        currentMessages.map((message) =>
          message.id === assistantMessageId
            ? {
                ...message,
                content: streamedContent,
                metadata: responseMetadata ?? message.metadata,
                status: "complete"
              }
            : message
        )
      );
      const latencyMs = Math.round(performance.now() - requestStartedAt);

      captureAssistantEvent("assistant_response_received", {
        ...getCurrentAssistantRouteProperties(),
        ...getResponseAnalyticsProperties(responseMetadata),
        latency_bucket: getLatencyBucket(latencyMs),
        latency_ms: latencyMs,
        response_status: "success",
        status_code: responseStatusCode
      });
      emitToolAnalytics(responseMetadata);
    } catch {
      const latencyMs = Math.round(performance.now() - requestStartedAt);

      captureAssistantEvent("assistant_response_failed", {
        ...getCurrentAssistantRouteProperties(),
        error_code: failureCode,
        latency_bucket: getLatencyBucket(latencyMs),
        latency_ms: latencyMs,
        response_status: "failed",
        status_code: responseStatusCode
      });
      captureAssistantEvent("assistant_fallback_shown", {
        ...getCurrentAssistantRouteProperties(),
        error_code: failureCode,
        reason: "assistant_response_failed",
        status_code: responseStatusCode
      });
      setHasStreamError(true);
      setLastResponseUsedFallbackModel(null);
      setMessages((currentMessages) =>
        currentMessages.filter((message) => message.id !== assistantMessageId)
      );
    } finally {
      setIsStreaming(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitAssistantMessage(inputValue);
  }

  function handleActionClick(
    action: AssistantActionLink,
    metadata: AssistantResponseMetadata | undefined
  ) {
    const actionHref = getSafeActionHref(action.href);

    captureAssistantEvent("assistant_action_card_clicked", {
      ...getCurrentAssistantRouteProperties(),
      ...getResponseAnalyticsProperties(metadata),
      action_href: actionHref,
      action_id: action.id,
      action_kind: action.kind ?? getActionKindFromHref(action.href),
      action_tone: action.tone ?? "teal",
      action_url_kind: action.urlKind
    });
  }

  function handleFeedback(
    messageId: string,
    value: AssistantFeedbackValue
  ) {
    const message = messages.find((item) => item.id === messageId);

    if (!message || message.feedback === value) {
      return;
    }

    captureAssistantEvent("assistant_feedback_submitted", {
      ...getCurrentAssistantRouteProperties(),
      ...getResponseAnalyticsProperties(message.metadata),
      feedback_value: value
    });

    setMessages((currentMessages) =>
      currentMessages.map((item) =>
        item.id === messageId ? { ...item, feedback: value } : item
      )
    );
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const assistantComposer = (
    <AssistantComposerForm
      disabled={isStreaming}
      inputRef={inputTextareaRef}
      onInputChange={setInputValue}
      onInputKeyDown={handleInputKeyDown}
      onSubmit={handleSubmit}
      trimmedInput={trimmedInput}
      value={inputValue}
    />
  );
  const shouldShowBottomComposer = hasConversation || state !== "morning";

  return (
    <aside
      ref={drawerRef}
      id="dashboard-assistant-drawer"
      role="dialog"
      aria-labelledby="dashboard-assistant-title"
      aria-describedby="dashboard-assistant-description"
      data-model-fallback={
        lastResponseUsedFallbackModel === null
          ? undefined
          : String(lastResponseUsedFallbackModel)
      }
      className="fixed inset-0 z-[60] flex h-full w-full flex-col overflow-hidden text-white sm:static sm:inset-auto sm:z-auto sm:w-[340px] sm:shrink-0 lg:relative lg:w-[38%] lg:min-w-[440px] lg:max-w-[620px]"
      style={{
        backgroundImage: [
          "radial-gradient(70% 38% at 50% 102%, rgba(13,160,155,0.42) 0%, rgba(13,160,155,0) 58%)",
          "linear-gradient(180deg, #16243C 0%, #0C3E3B 100%)"
        ].join(", "),
        ...(isDesktop && drawerWidth !== null
          ? {
              maxWidth: "none",
              minWidth: MIN_DRAWER_WIDTH,
              width: drawerWidth
            }
          : {})
      }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize assistant panel"
        onPointerDown={(event) => {
          if (!isDesktop) {
            return;
          }

          event.preventDefault();

          const currentWidth = clampDrawerWidth(
            drawerRef.current?.getBoundingClientRect().width ?? MIN_DRAWER_WIDTH
          );

          drawerWidthRef.current = currentWidth;
          setDrawerWidth(currentWidth);
          setIsDragging(true);
        }}
        className="group absolute inset-y-0 left-0 z-30 hidden w-2 cursor-col-resize lg:block"
      >
        <span
          className={cn(
            "absolute inset-y-0 left-0 w-px transition-colors",
            isDragging
              ? "bg-[#5EEAD4]/70"
              : "bg-white/10 group-hover:bg-[#5EEAD4]/50"
          )}
        />
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
          opacity: 0.04
        }}
      />

      <div className="relative flex h-[56px] shrink-0 items-center justify-between px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-[#5EEAD4] ring-1 ring-white/15">
            <Sparkles className="size-[14px]" strokeWidth={2} />
          </div>
          <div className="flex flex-col">
            <span
              id="dashboard-assistant-title"
              className="text-[14px] font-semibold leading-tight tracking-[-0.01em] text-white"
            >
              AI Assistant
            </span>
            <span
              id="dashboard-assistant-description"
              className="text-[11px] leading-tight text-white/55"
            >
              Your Two of Swords copilot
            </span>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Close assistant"
            className={iconButtonClassName}
            onClick={() => onClose("close_button")}
          >
            <X className="size-[15px]" strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className="h-px bg-white/10" />

      <div
        ref={scrollContainerRef}
        className="relative flex flex-1 flex-col overflow-y-auto pb-6"
      >
        {hasConversation ? (
          <ConversationBody
            onActionClick={handleActionClick}
            onFeedback={handleFeedback}
            messages={messages}
            showThinking={false}
            showFallback={hasStreamError}
          />
        ) : (
          <AssistantBody
            composer={assistantComposer}
            disabled={isStreaming}
            onPromptSelect={submitAssistantMessage}
            state={state}
          />
        )}
      </div>

      {shouldShowBottomComposer ? (
        <div className="relative shrink-0 border-t border-white/10 p-4 pb-5">
          {assistantComposer}
        </div>
      ) : null}
    </aside>
  );
}
