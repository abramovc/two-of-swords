import "server-only";

import type OpenAI from "openai";

import type { AssistantSafeContext } from "@/modules/assistant/context";
import {
  assistantApplicationLifecycleStageCodes,
  getAssistantApplicationSummary,
  searchAssistantApplications,
  type AssistantApplicationSummary,
  type SearchAssistantApplicationsInput
} from "@/modules/assistant/application-read-model";
import {
  assistantOnlineFormStatuses,
  getAssistantOnlineFormSummary,
  searchAssistantOnlineForms,
  type SearchAssistantOnlineFormsInput
} from "@/modules/assistant/online-form-read-model";
import type {
  AssistantActionLink,
  AssistantRequestedHandoff,
  AssistantRequestedHandoffKind,
  AssistantRequestedHandoffTarget
} from "@/modules/assistant/route-links";
import {
  getSafeRouteLink,
  uniqueActionLinks
} from "@/modules/assistant/route-links";
import {
  getDashboardSummary,
  getRecentApplicationsNeedingAttention
} from "@/modules/assistant/dashboard-summary";
import { APPLICATION_STATUS_VALUES } from "@/modules/applications/status";
import { packagePoliciesByRuntimeKey } from "@/modules/package-policy";
import type { AppContext } from "@/lib/visibility";

export type AssistantToolResult = {
  ok: boolean;
  tool: string;
  data: unknown;
  actions?: AssistantActionLink[];
  requestedHandoff?: AssistantRequestedHandoff;
};

type ToolExecutionContext = {
  appContext: AppContext;
  safeContext: AssistantSafeContext;
};

const MAX_TOOL_OUTPUT_CHARS = 6_000;
const uuidPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const requestedHandoffKinds = new Set<AssistantRequestedHandoffKind>([
  "navigate_workspace",
  "create_flow",
  "open_related_record",
  "manage_documents_workspace",
  "provide_safe_link",
  "none"
]);
const requestedHandoffTargets = new Set<AssistantRequestedHandoffTarget>([
  "applications",
  "documents",
  "merchants",
  "online_forms",
  "new_application",
  "related_application",
  "related_documents_workspace",
  "safe_visible_link",
  "none"
]);

export const assistantTools: OpenAI.Responses.FunctionTool[] = [
  {
    type: "function",
    name: "get_dashboard_summary",
    description:
      "Read safe dashboard counts and bounded applications needing attention.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 8 }
      },
      required: ["limit"]
    }
  },
  {
    type: "function",
    name: "get_recent_applications_needing_attention",
    description:
      "Read bounded safe application rows that need attention.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 8 }
      },
      required: ["limit"]
    }
  },
  {
    type: "function",
    name: "search_applications",
    description:
      "Search bounded safe application summaries visible to the authenticated user. Use this for application list/search questions, status/package/processor/date filters, started-but-not-submitted questions, and applications needing attention. Standard applications use packageKey pre_application; Fiserv applications use packageKey fiserv.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: ["string", "null"], maxLength: 100 },
        statuses: {
          type: ["array", "null"],
          items: {
            type: "string",
            enum: [...APPLICATION_STATUS_VALUES]
          },
          maxItems: 12
        },
        packageKeys: {
          type: ["array", "null"],
          items: {
            type: "string",
            enum: Object.keys(packagePoliciesByRuntimeKey)
          },
          maxItems: 4
        },
        processorTargets: {
          type: ["array", "null"],
          items: {
            type: "string",
            maxLength: 50
          },
          maxItems: 4
        },
        lifecycleStages: {
          type: ["array", "null"],
          items: {
            type: "string",
            enum: [...assistantApplicationLifecycleStageCodes]
          },
          maxItems: 6
        },
        needsAttention: { type: ["boolean", "null"] },
        createdOnOrAfter: { type: ["string", "null"] },
        updatedOnOrAfter: { type: ["string", "null"] },
        submittedOnOrAfter: { type: ["string", "null"] },
        limit: { type: ["integer", "null"], minimum: 1, maximum: 8 }
      },
      required: [
        "query",
        "statuses",
        "packageKeys",
        "processorTargets",
        "lifecycleStages",
        "needsAttention",
        "createdOnOrAfter",
        "updatedOnOrAfter",
        "submittedOnOrAfter",
        "limit"
      ]
    }
  },
  {
    type: "function",
    name: "get_application_summary",
    description:
      "Read the canonical safe summary of the current or specified visible application, including Application Status, Lifecycle Stage, Owner, Assignee, Waiting On, responsibility permissions, operational Processor and Gateway, provider-link presence, document counts, internal pricing state, merchant public pricing visibility state, and attention reasons. Provider URLs, user ids, and user emails are not returned.",
    strict: true,
    parameters: applicationIdParameters()
  },
  {
    type: "function",
    name: "get_application_missing_items",
    description:
      "Read safe blockers and missing items for the current or specified application.",
    strict: true,
    parameters: applicationIdParameters()
  },
  {
    type: "function",
    name: "get_application_pricing_summary",
    description:
      "Read whether pricing is configured internally, missing, not required, or unknown for an application, plus the separate merchant public Review pricing visibility summary.",
    strict: true,
    parameters: applicationIdParameters()
  },
  {
    type: "function",
    name: "get_application_document_summary",
    description:
      "Read requested/received/missing document counts and labels for an application without filenames or raw documents.",
    strict: true,
    parameters: applicationIdParameters()
  },
  {
    type: "function",
    name: "get_application_public_session_progress",
    description:
      "Read presence-only public completion progress for an application.",
    strict: true,
    parameters: applicationIdParameters()
  },
  {
    type: "function",
    name: "search_online_forms",
    description:
      "Search bounded safe reusable Online Form summaries visible to the authenticated user. Use this for Online Forms list/search questions, active/published reusable form questions, Fiserv reusable forms with submissions, and started-but-not-submitted reusable form activity. Online Forms are reusable source/config records; Applications are operational merchant work items.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: ["string", "null"], maxLength: 100 },
        statuses: {
          type: ["array", "null"],
          items: {
            type: "string",
            enum: [...assistantOnlineFormStatuses]
          },
          maxItems: 3
        },
        packageKeys: {
          type: ["array", "null"],
          items: {
            type: "string",
            enum: Object.keys(packagePoliciesByRuntimeKey)
          },
          maxItems: 4
        },
        processorTargets: {
          type: ["array", "null"],
          items: {
            type: "string",
            maxLength: 50
          },
          maxItems: 4
        },
        productTypes: {
          type: ["array", "null"],
          items: {
            type: "string",
            maxLength: 50
          },
          maxItems: 4
        },
        hasSubmissions: { type: ["boolean", "null"] },
        hasStartedNotSubmittedActivity: { type: ["boolean", "null"] },
        hasDocumentRequests: { type: ["boolean", "null"] },
        pricingState: {
          type: ["string", "null"],
          description:
            "Optional pricing state filter. Valid values are configured, missing, not_required, unknown, or null."
        },
        createdOnOrAfter: { type: ["string", "null"] },
        updatedOnOrAfter: { type: ["string", "null"] },
        lastSubmissionOnOrAfter: { type: ["string", "null"] },
        limit: { type: ["integer", "null"], minimum: 1, maximum: 8 }
      },
      required: [
        "query",
        "statuses",
        "packageKeys",
        "processorTargets",
        "productTypes",
        "hasSubmissions",
        "hasStartedNotSubmittedActivity",
        "hasDocumentRequests",
        "pricingState",
        "createdOnOrAfter",
        "updatedOnOrAfter",
        "lastSubmissionOnOrAfter",
        "limit"
      ]
    }
  },
  {
    type: "function",
    name: "get_online_forms_summary",
    description:
      "Read safe summary counts for reusable online forms visible to the user.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 8 }
      },
      required: ["limit"]
    }
  },
  {
    type: "function",
    name: "get_online_form_summary",
    description:
      "Read a safe summary of the current or specified online form.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        onlineFormId: { type: ["string", "null"] }
      },
      required: ["onlineFormId"]
    }
  },
  {
    type: "function",
    name: "request_assistant_handoff",
    description:
      "Request one optional UI handoff when the user explicitly asks to open, go to, create, manage, asks where to manage/create/open something from the current page, or asks to get a safely visible link and the target fits this schema. Use create_flow/new_application for reusable online form creation, manage_documents_workspace/related_documents_workspace for application-specific document request management, and open_related_record/related_application for safely visible related applications. Do not call this for answer-only status, relationship, provenance, meaning, page-purpose, or troubleshooting questions.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: {
          type: "string",
          enum: [
            "navigate_workspace",
            "create_flow",
            "open_related_record",
            "manage_documents_workspace",
            "provide_safe_link",
            "none"
          ]
        },
        target: {
          type: "string",
          enum: [
            "applications",
            "documents",
            "merchants",
            "online_forms",
            "new_application",
            "related_application",
            "related_documents_workspace",
            "safe_visible_link",
            "none"
          ]
        },
        reason: { type: "string", maxLength: 240 },
        label: { type: ["string", "null"], maxLength: 80 }
      },
      required: ["kind", "target", "reason", "label"]
    }
  }
];

function applicationIdParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      applicationId: { type: ["string", "null"] }
    },
    required: ["applicationId"]
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getOptionalString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function getOptionalLimit(value: unknown) {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.max(1, Math.min(value, 8))
    : 5;
}

function getOptionalBoolean(value: unknown) {
  return typeof value === "boolean" ? value : null;
}

function getOptionalStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : null;
}

function getRequestedHandoff(
  args: Record<string, unknown>
): AssistantRequestedHandoff {
  const kind =
    typeof args.kind === "string" &&
    requestedHandoffKinds.has(args.kind as AssistantRequestedHandoffKind)
      ? (args.kind as AssistantRequestedHandoffKind)
      : "none";
  const target =
    typeof args.target === "string" &&
    requestedHandoffTargets.has(args.target as AssistantRequestedHandoffTarget)
      ? (args.target as AssistantRequestedHandoffTarget)
      : "none";
  const reason =
    typeof args.reason === "string" ? args.reason.trim().slice(0, 240) : "";
  const label =
    typeof args.label === "string" && args.label.trim().length > 0
      ? args.label.trim().slice(0, 80)
      : null;

  return {
    kind,
    target,
    reason,
    label
  };
}

function getSearchApplicationsInput(
  args: Record<string, unknown>
): SearchAssistantApplicationsInput {
  return {
    query: getOptionalString(args.query),
    statuses: getOptionalStringArray(args.statuses) as
      | SearchAssistantApplicationsInput["statuses"]
      | null,
    packageKeys: getOptionalStringArray(args.packageKeys) as
      | SearchAssistantApplicationsInput["packageKeys"]
      | null,
    processorTargets: getOptionalStringArray(args.processorTargets),
    lifecycleStages: getOptionalStringArray(args.lifecycleStages) as
      | SearchAssistantApplicationsInput["lifecycleStages"]
      | null,
    needsAttention: getOptionalBoolean(args.needsAttention),
    createdOnOrAfter: getOptionalString(args.createdOnOrAfter),
    updatedOnOrAfter: getOptionalString(args.updatedOnOrAfter),
    submittedOnOrAfter: getOptionalString(args.submittedOnOrAfter),
    limit: typeof args.limit === "number" ? args.limit : null
  };
}

function getSearchOnlineFormsInput(
  args: Record<string, unknown>
): SearchAssistantOnlineFormsInput {
  const pricingState = getOptionalString(args.pricingState);

  return {
    query: getOptionalString(args.query),
    statuses: getOptionalStringArray(args.statuses) as
      | SearchAssistantOnlineFormsInput["statuses"]
      | null,
    packageKeys: getOptionalStringArray(args.packageKeys) as
      | SearchAssistantOnlineFormsInput["packageKeys"]
      | null,
    processorTargets: getOptionalStringArray(args.processorTargets),
    productTypes: getOptionalStringArray(args.productTypes),
    hasSubmissions: getOptionalBoolean(args.hasSubmissions),
    hasStartedNotSubmittedActivity: getOptionalBoolean(
      args.hasStartedNotSubmittedActivity
    ),
    hasDocumentRequests: getOptionalBoolean(args.hasDocumentRequests),
    pricingState: pricingState as
      | SearchAssistantOnlineFormsInput["pricingState"]
      | null,
    createdOnOrAfter: getOptionalString(args.createdOnOrAfter),
    updatedOnOrAfter: getOptionalString(args.updatedOnOrAfter),
    lastSubmissionOnOrAfter: getOptionalString(args.lastSubmissionOnOrAfter),
    limit: typeof args.limit === "number" ? args.limit : null
  };
}

function getRequestedApplicationId(
  args: Record<string, unknown>,
  safeContext: AssistantSafeContext
) {
  if (safeContext.section === "application_detail" && safeContext.applicationId) {
    return safeContext.applicationId;
  }

  const requestedApplicationId = getOptionalString(args.applicationId);
  const extractedApplicationId = requestedApplicationId?.match(uuidPattern)?.[0];

  if (extractedApplicationId) {
    return extractedApplicationId;
  }

  return safeContext.applicationId;
}

function getRequestedOnlineFormId(
  args: Record<string, unknown>,
  safeContext: AssistantSafeContext
) {
  if (safeContext.section === "online_form_detail" && safeContext.onlineFormId) {
    return safeContext.onlineFormId;
  }

  const requestedOnlineFormId = getOptionalString(args.onlineFormId);
  const extractedOnlineFormId = requestedOnlineFormId?.match(uuidPattern)?.[0];

  if (extractedOnlineFormId) {
    return extractedOnlineFormId;
  }

  return safeContext.onlineFormId;
}

function toolError(tool: string, message: string): AssistantToolResult {
  return {
    ok: false,
    tool,
    data: { message }
  };
}

function stripAssistantActionData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripAssistantActionData);
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "action" && key !== "actions")
      .map(([key, nestedValue]) => [key, stripAssistantActionData(nestedValue)])
  );
}

export function serializeToolResult(result: AssistantToolResult) {
  return JSON.stringify({
    ok: result.ok,
    tool: result.tool,
    data: stripAssistantActionData(result.data),
    ...(result.requestedHandoff
      ? { requestedHandoff: result.requestedHandoff }
      : {})
  }).slice(0, MAX_TOOL_OUTPUT_CHARS);
}

export function collectToolActions(results: AssistantToolResult[]) {
  void results;

  return [];
}

export function collectRequestedHandoff(results: AssistantToolResult[]) {
  return (
    results.find(
      (result) =>
        result.requestedHandoff &&
        result.requestedHandoff.kind !== "none" &&
        result.requestedHandoff.target !== "none"
    )?.requestedHandoff ?? null
  );
}

function getApplicationSummaryHeader(application: AssistantApplicationSummary) {
  return {
    id: application.id,
    displayName: application.displayName,
    status: application.status,
    statusLabel: application.statusLabel,
    statusSince: application.statusSince,
    lifecycleStage: application.lifecycleStage,
    packageKey: application.packageKey,
    packageLabel: application.packageLabel,
    productType: application.productType,
    processorTarget: application.processorTarget,
    action: application.action
  };
}

function getApplicationBlockers(application: AssistantApplicationSummary) {
  return application.attentionReasons.map((reason) => ({
    label: reason,
    severity:
      reason === "Pricing is missing." ? ("blocker" as const) : ("warning" as const),
    explanation: reason,
    nextStep: "Open the application and review the protected application page.",
    action: application.action
  }));
}

export async function executeAssistantTool({
  name,
  args,
  context
}: {
  name: string;
  args: unknown;
  context: ToolExecutionContext;
}): Promise<AssistantToolResult> {
  const parsedArgs = isRecord(args) ? args : {};

  switch (name) {
    case "request_assistant_handoff": {
      const requestedHandoff = getRequestedHandoff(parsedArgs);

      return {
        ok: true,
        tool: name,
        data: {
          message:
            requestedHandoff.kind === "none"
              ? "No handoff requested."
              : "Handoff request recorded for server validation."
        },
        requestedHandoff
      };
    }
    case "get_dashboard_summary": {
      const summary = await getDashboardSummary({
        appContext: context.appContext,
        limit: getOptionalLimit(parsedArgs.limit)
      });

      return {
        ok: true,
        tool: name,
        data: summary,
        actions: uniqueActionLinks([
          summary.action,
          ...summary.attentionRows.map((row) => row.action)
        ])
      };
    }
    case "get_recent_applications_needing_attention": {
      const result = await getRecentApplicationsNeedingAttention({
        appContext: context.appContext,
        limit: getOptionalLimit(parsedArgs.limit)
      });

      return {
        ok: true,
        tool: name,
        data: result,
        actions: uniqueActionLinks([
          result.action,
          ...result.applications.map((application) => application.action)
        ])
      };
    }
    case "search_applications": {
      const result = await searchAssistantApplications({
        appContext: context.appContext,
        input: getSearchApplicationsInput(parsedArgs)
      });

      return {
        ok: true,
        tool: name,
        data: result,
        actions: uniqueActionLinks(
          result.results.map((application) => application.action)
        )
      };
    }
    case "search_online_forms": {
      const result = await searchAssistantOnlineForms({
        appContext: context.appContext,
        input: getSearchOnlineFormsInput(parsedArgs)
      });

      return {
        ok: true,
        tool: name,
        data: result,
        actions: uniqueActionLinks(
          result.results.map((onlineForm) => onlineForm.action)
        )
      };
    }
    case "get_application_summary": {
      const summary = await getAssistantApplicationSummary({
        applicationId: getRequestedApplicationId(parsedArgs, context.safeContext),
        appContext: context.appContext
      });

      if (!summary) {
        return toolError(name, "No visible application was found for this request.");
      }

      return {
        ok: true,
        tool: name,
        data: summary,
        actions: uniqueActionLinks([summary.action])
      };
    }
    case "get_application_missing_items": {
      const summary = await getAssistantApplicationSummary({
        applicationId: getRequestedApplicationId(parsedArgs, context.safeContext),
        appContext: context.appContext
      });

      if (!summary) {
        return toolError(name, "No visible application was found for this request.");
      }

      const blockers = getApplicationBlockers(summary);

      return {
        ok: true,
        tool: name,
        data: {
          application: getApplicationSummaryHeader(summary),
          blockers,
          documents: summary.documents
        },
        actions: uniqueActionLinks([
          ...blockers.map((blocker) => blocker.action),
          summary.action
        ])
      };
    }
    case "get_application_pricing_summary": {
      const summary = await getAssistantApplicationSummary({
        applicationId: getRequestedApplicationId(parsedArgs, context.safeContext),
        appContext: context.appContext
      });

      if (!summary) {
        return toolError(name, "No visible application was found for this request.");
      }

      return {
        ok: true,
        tool: name,
        data: {
          application: getApplicationSummaryHeader(summary),
          pricing: summary.pricing
        },
        actions: uniqueActionLinks([summary.action])
      };
    }
    case "get_application_document_summary": {
      const summary = await getAssistantApplicationSummary({
        applicationId: getRequestedApplicationId(parsedArgs, context.safeContext),
        appContext: context.appContext
      });

      if (!summary) {
        return toolError(name, "No visible application was found for this request.");
      }

      return {
        ok: true,
        tool: name,
        data: {
          application: getApplicationSummaryHeader(summary),
          documents: summary.documents
        },
        actions: uniqueActionLinks([summary.action])
      };
    }
    case "get_application_public_session_progress": {
      const summary = await getAssistantApplicationSummary({
        applicationId: getRequestedApplicationId(parsedArgs, context.safeContext),
        appContext: context.appContext
      });

      if (!summary) {
        return toolError(name, "No visible application was found for this request.");
      }

      return {
        ok: true,
        tool: name,
        data: {
          application: getApplicationSummaryHeader(summary),
          progress: summary.lifecycleStage
        },
        actions: uniqueActionLinks([summary.action])
      };
    }
    case "get_online_forms_summary": {
      const limit = getOptionalLimit(parsedArgs.limit);
      const result = await searchAssistantOnlineForms({
        appContext: context.appContext,
        input: { limit }
      });
      const action = getSafeRouteLink({ kind: "online_forms" });

      return {
        ok: true,
        tool: name,
        data: {
          ...result,
          totalForms: result.totalMatched,
          forms: result.results,
          action
        },
        actions: uniqueActionLinks([
          action,
          ...result.results.map((onlineForm) => onlineForm.action)
        ])
      };
    }
    case "get_online_form_summary": {
      const onlineFormId = getRequestedOnlineFormId(
        parsedArgs,
        context.safeContext
      );

      if (!onlineFormId) {
        return toolError(name, "No online form id was available for this request.");
      }

      const summary = await getAssistantOnlineFormSummary({
        appContext: context.appContext,
        onlineFormId
      });

      if (!summary) {
        return toolError(name, "No visible online form was found for this request.");
      }

      return {
        ok: true,
        tool: name,
        data: summary,
        actions: uniqueActionLinks([summary.action])
      };
    }
    default:
      return toolError(name, "This assistant tool is not supported.");
  }
}
