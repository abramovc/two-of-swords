import "server-only";

import type {
  AssistantPageContextAction,
  AssistantPageContextSnapshot
} from "@/modules/assistant/page-context-snapshot";

export type AssistantHandoffKind =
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

export type AssistantActionUrlKind =
  | "internal"
  | "public"
  | "merchant_facing";

export type AssistantActionLink = {
  id: string;
  kind: AssistantHandoffKind;
  title: string;
  meta: string;
  cta: string;
  href?: string;
  url?: string;
  urlKind?: AssistantActionUrlKind;
  unavailableReason?: string;
  tone?: "teal" | "amber";
};

export type SafeRouteLinkKind =
  | "application"
  | "applications"
  | "document_workspace"
  | "documents"
  | "merchant"
  | "merchants"
  | "online_form"
  | "online_forms"
  | "new_application"
  | "create_individual_packet"
  | "create_online_form";

export type AssistantRequestedHandoffKind =
  | "navigate_workspace"
  | "create_flow"
  | "open_related_record"
  | "manage_documents_workspace"
  | "provide_safe_link"
  | "none";

export type AssistantRequestedHandoffTarget =
  | "applications"
  | "documents"
  | "merchants"
  | "online_forms"
  | "new_application"
  | "related_application"
  | "related_documents_workspace"
  | "safe_visible_link"
  | "none";

export type AssistantRequestedHandoff = {
  kind: AssistantRequestedHandoffKind;
  target: AssistantRequestedHandoffTarget;
  reason: string;
  label?: string | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rawIdLikePattern =
  /^(?:[a-z0-9]{16,}|[a-z0-9]+(?:[-_][a-z0-9]+){3,})$/i;
const tokenLikePattern =
  /\b(?:token|session|public-session|session-token|token-hash|secret|slug|publicurl|public-url|public path|publicpath)\b/i;
const bracketedSystemTextPattern = /^\[[^\]]+\]$/;
const rawUrlLikePattern = /^(?:https?:\/\/|\/(?:applications|documents|merchants|online-forms|forms)(?:\/|$))/i;
const jsonLikePattern = /^(?:\{[\s\S]*\}|\[[\s\S]*\])$/;
const genericTitlePattern =
  /^(?:open|view|details|view details|open route|open record|current application|related application)$/i;
const genericMetaPattern =
  /^(?:open|view|details|view details|record|application|merchant|online form|documents|document operations|owning payline workspace)$/i;
const emailLikePattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const statusLikeTitlePattern =
  /^(?:not promoted to merchant yet|promoted to merchant|not requested|requested|partially received|uploaded|supporting docs only|draft|published|paused|archived|submitted|in progress|needs review|approved|declined|rejected|complete|completed|incomplete|pending|open|closed)$/i;

export function getApplicationHref(applicationId: string) {
  return `/applications/${encodeURIComponent(applicationId)}`;
}

export function getDocumentWorkspaceHref(applicationId: string) {
  return `/documents/${encodeURIComponent(applicationId)}`;
}

export function getMerchantHref(merchantId: string) {
  return `/merchants/${encodeURIComponent(merchantId)}`;
}

export function getOnlineFormHref(onlineFormId: string) {
  return `/online-forms/${encodeURIComponent(onlineFormId)}`;
}

function toActionId(prefix: string, value: string) {
  return `${prefix}-${value.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")}`;
}

function normalizeHref(href: string) {
  return href.replace(/\/+$/, "") || "/";
}

function compactCopy(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function stripOpenPrefix(value: string) {
  return compactCopy(value).replace(/^open\s+/i, "").trim();
}

function isUnsafeVisibleCopy(value: string | undefined, kind: "title" | "meta") {
  const trimmedValue = value?.trim();

  if (!trimmedValue) {
    return true;
  }

  const titleSubject = stripOpenPrefix(trimmedValue);

  return (
    uuidPattern.test(trimmedValue) ||
    rawIdLikePattern.test(trimmedValue) ||
    tokenLikePattern.test(trimmedValue) ||
    bracketedSystemTextPattern.test(trimmedValue) ||
    rawUrlLikePattern.test(trimmedValue) ||
    jsonLikePattern.test(trimmedValue) ||
    (kind === "title"
      ? genericTitlePattern.test(trimmedValue) ||
        emailLikePattern.test(trimmedValue) ||
        statusLikeTitlePattern.test(titleSubject)
      : genericMetaPattern.test(trimmedValue))
  );
}

function getSafeVisibleCopy(value: string | undefined, kind: "title" | "meta") {
  const trimmedValue = compactCopy(value ?? "");

  return isUnsafeVisibleCopy(trimmedValue, kind) ? null : trimmedValue;
}

function parseInternalHrefSegments(href: string) {
  if (
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.includes("?") ||
    href.includes("#") ||
    /^https?:\/\//i.test(href)
  ) {
    return null;
  }

  return normalizeHref(href).split("/").filter(Boolean);
}

export function isAllowedAssistantInternalHref(href: string) {
  const segments = parseInternalHrefSegments(href);

  if (!segments) {
    return false;
  }

  if (segments[0] === "applications") {
    return (
      segments.length === 1 ||
      (segments.length === 2 &&
        (segments[1] === "new" || uuidPattern.test(segments[1] ?? "")))
    );
  }

  if (segments[0] === "documents") {
    return (
      segments.length === 1 ||
      (segments.length === 2 && uuidPattern.test(segments[1] ?? ""))
    );
  }

  if (segments[0] === "merchants") {
    return (
      segments.length === 1 ||
      (segments.length === 2 && uuidPattern.test(segments[1] ?? ""))
    );
  }

  if (segments[0] === "online-forms") {
    return (
      segments.length === 1 ||
      (segments.length === 2 && uuidPattern.test(segments[1] ?? ""))
    );
  }

  return false;
}

function getKindForInternalHref(href: string): AssistantHandoffKind {
  const segments = parseInternalHrefSegments(href);

  if (!segments || segments.length === 0) {
    return "navigate";
  }

  if (segments[0] === "applications") {
    if (segments[1] === "new") {
      return "suggest_create_application";
    }

    return segments[1] ? "open_application" : "navigate";
  }

  if (segments[0] === "documents") {
    return segments[1] ? "open_documents_workspace" : "navigate";
  }

  if (segments[0] === "merchants") {
    return segments[1] ? "open_merchant" : "navigate";
  }

  if (segments[0] === "online-forms") {
    return segments[1] ? "open_online_form" : "navigate";
  }

  return "navigate";
}

function getActionCopyFallback(
  action: AssistantActionLink
): Pick<AssistantActionLink, "title" | "meta" | "cta"> {
  switch (action.kind) {
    case "open_documents_workspace":
      return {
        title: "Documents workspace",
        meta: "Document · Workspace",
        cta: "Manage"
      };
    case "suggest_request_documents":
      return {
        title: "Documents workspace",
        meta: "Document · Workspace",
        cta: "Manage"
      };
    case "open_application":
      return {
        title: "Open linked application",
        meta: "Review status, package, source, and submitted details.",
        cta: "Open Application"
      };
    case "open_merchant":
      return {
        title: "Open merchant",
        meta: "View the durable merchant record and related workspaces.",
        cta: "Open Merchant"
      };
    case "open_online_form":
      return {
        title: "Open online form",
        meta: "Manage the reusable form, source details, and public link.",
        cta: "Open Form"
      };
    case "suggest_create_online_form":
      return {
        title: "Create reusable online form",
        meta: "Open Online Forms and choose New online form.",
        cta: "Start setup"
      };
    case "suggest_create_application":
      if (action.id === "create-individual-packet") {
        return {
          title: "Start Individual Packet setup",
          meta: "Open Applications and choose New application.",
          cta: "Start setup"
        };
      }

      return {
        title: "Start new application",
        meta: "Create an Application from Applications or a reusable form from Online Forms.",
        cta: "Start setup"
      };
    case "suggest_copy_link":
      return {
        title:
          action.urlKind === "public"
            ? "Use visible public link"
            : action.urlKind === "merchant_facing"
              ? "Use visible merchant-facing link"
              : "Use visible link",
        meta: "Use the exact link shown on this page. I will not invent or regenerate public URLs.",
        cta: "View link guidance"
      };
    case "navigate":
      if (action.href === "/applications") {
        return {
          title: "Open Applications",
          meta: "Review application status, package, source, and lifecycle work.",
          cta: "Open Applications"
        };
      }

      if (action.href === "/documents") {
        return {
          title: "Open Documents",
          meta: "Review document requests, uploads, and internal files.",
          cta: "Open Documents"
        };
      }

      if (action.href === "/merchants") {
        return {
          title: "Open Merchants",
          meta: "Review durable merchant relationships.",
          cta: "Open Merchants"
        };
      }

      if (action.href === "/online-forms") {
        return {
          title: "Open Online Forms",
          meta: "Manage existing reusable online forms.",
          cta: "Open Forms"
        };
      }

      return {
        title: "Open workspace",
        meta: "Open the owning Two of Swords workspace.",
        cta: "Open"
      };
    default:
      return {
        title: "Open workspace",
        meta: "Open the owning Two of Swords workspace.",
        cta: "Open"
      };
  }
}

function getSpecificActionTitle(action: AssistantActionLink, fallbackTitle: string) {
  const safeTitle = getSafeVisibleCopy(action.title, "title");

  if (
    action.kind === "open_documents_workspace" ||
    action.kind === "suggest_request_documents" ||
    action.kind === "open_merchant" ||
    action.kind === "suggest_create_application" ||
    action.kind === "suggest_create_online_form" ||
    action.kind === "suggest_copy_link"
  ) {
    return fallbackTitle;
  }

  if (action.kind === "open_application") {
    const subject = safeTitle ? stripOpenPrefix(safeTitle) : null;

    if (
      subject &&
      !/\b(?:application|current application|related application|linked application)\b/i.test(
        subject
      )
    ) {
      return `Open ${subject} application`;
    }
  }

  if (action.kind === "open_online_form" && safeTitle) {
    const subject = stripOpenPrefix(safeTitle);

    if (subject && !/\bonline form\b/i.test(subject)) {
      return `Open ${subject}`;
    }
  }

  return safeTitle ?? fallbackTitle;
}

function getSpecificActionMeta(action: AssistantActionLink, fallbackMeta: string) {
  const safeMeta = getSafeVisibleCopy(action.meta, "meta");

  if (
    action.kind === "open_documents_workspace" ||
    action.kind === "suggest_request_documents" ||
    action.kind === "open_merchant" ||
    action.kind === "open_online_form" ||
    action.kind === "suggest_create_application" ||
    action.kind === "suggest_create_online_form" ||
    action.kind === "suggest_copy_link"
  ) {
    return fallbackMeta;
  }

  if (safeMeta) {
    return safeMeta;
  }

  if (action.kind === "open_application") {
    return "Application workspace for this merchant.";
  }

  return fallbackMeta;
}

function normalizeActionCopy(action: AssistantActionLink): AssistantActionLink {
  const fallback = getActionCopyFallback(action);

  return {
    ...action,
    title: getSpecificActionTitle(action, fallback.title),
    meta: getSpecificActionMeta(action, fallback.meta),
    cta: fallback.cta
  };
}

export function getSafeRouteLink({
  kind,
  id
}: {
  kind: SafeRouteLinkKind;
  id?: string | null;
}): AssistantActionLink | null {
  switch (kind) {
    case "application":
      return id
        ? normalizeActionCopy({
            id: `application-${id}`,
            kind: "open_application",
            title: "Open application",
            meta: "Review the application detail page",
            cta: "Open",
            href: getApplicationHref(id)
          })
        : null;
    case "applications":
      return normalizeActionCopy({
        id: "applications",
        kind: "navigate",
        title: "Open applications page",
        meta: "Review the applications list",
        cta: "Open",
        href: "/applications"
      });
    case "document_workspace":
      return id
        ? normalizeActionCopy({
            id: `document-workspace-${id}`,
            kind: "open_documents_workspace",
            title: "Manage in Documents workspace",
            meta: "Document · Workspace",
            cta: "Manage",
            href: getDocumentWorkspaceHref(id)
          })
        : null;
    case "documents":
      return normalizeActionCopy({
        id: "documents",
        kind: "navigate",
        title: "Open Documents",
        meta: "Review document operations",
        cta: "Open",
        href: "/documents"
      });
    case "merchant":
      return id
        ? normalizeActionCopy({
            id: `merchant-${id}`,
            kind: "open_merchant",
            title: "Open merchant",
            meta: "Review the merchant relationship",
            cta: "Open",
            href: getMerchantHref(id)
          })
        : null;
    case "merchants":
      return normalizeActionCopy({
        id: "merchants",
        kind: "navigate",
        title: "Open merchants",
        meta: "Review durable merchant relationships",
        cta: "Open",
        href: "/merchants"
      });
    case "online_form":
      return id
        ? normalizeActionCopy({
            id: `online-form-${id}`,
            kind: "open_online_form",
            title: "Open online form",
            meta: "Review the online form setup",
            cta: "Open",
            href: getOnlineFormHref(id)
          })
        : null;
    case "online_forms":
      return normalizeActionCopy({
        id: "online-forms",
        kind: "navigate",
        title: "Open online forms",
        meta: "Review reusable online forms",
        cta: "Open",
        href: "/online-forms"
      });
    case "new_application":
      return normalizeActionCopy({
        id: "new-application",
        kind: "suggest_create_application",
        title: "Create new application",
        meta: "Create an unsigned Application from the Applications workspace",
        cta: "Open",
        href: "/applications"
      });
    case "create_individual_packet":
      return normalizeActionCopy({
        id: "create-individual-packet",
        kind: "suggest_create_application",
        title: "Start Individual Packet setup",
        meta: "Open Applications and choose New application",
        cta: "Open",
        href: "/applications"
      });
    case "create_online_form":
      return normalizeActionCopy({
        id: "create-online-form",
        kind: "suggest_create_online_form",
        title: "Start Reusable Online Form setup",
        meta: "Open Online Forms and choose New online form",
        cta: "Open",
        href: "/online-forms"
      });
  }
}

export function uniqueActionLinks(
  links: Array<AssistantActionLink | null | undefined>,
  limit = 2
) {
  const linksByHref = new Map<string, AssistantActionLink>();

  function getActionKey(link: AssistantActionLink) {
    if (link.href) {
      return normalizeHref(link.href);
    }

    if (link.url) {
      return `${link.kind}:${link.urlKind ?? "unknown"}:${link.url}`;
    }

    return `${link.kind}:${link.id}`;
  }

  function specificityScore(link: AssistantActionLink) {
    const segmentScore = (link.href ? normalizeHref(link.href) : "")
      .split("/")
      .filter(Boolean).length;
    const kindScore =
      link.kind === "open_application" ||
      link.kind === "open_documents_workspace" ||
      link.kind === "open_merchant" ||
      link.kind === "open_online_form"
        ? 80
        : link.kind === "suggest_create_application" ||
            link.kind === "suggest_create_online_form" ||
            link.kind === "suggest_request_documents"
          ? 50
          : link.kind === "suggest_copy_link"
            ? 40
            : 0;
    const labelScore = link.title.length + link.meta.length;
    const toneScore = link.tone === "amber" ? 2 : 0;

    return segmentScore * 100 + kindScore + labelScore + toneScore;
  }

  links.forEach((link) => {
    if (!link) {
      return;
    }

    const normalizedLink = normalizeActionCopy(link);
    const key = getActionKey(normalizedLink);
    const existingLink = linksByHref.get(key);

    if (
      !existingLink ||
      specificityScore(normalizedLink) > specificityScore(existingLink)
    ) {
      linksByHref.set(key, normalizedLink);
    }
  });

  return Array.from(linksByHref.values()).slice(0, limit);
}

function getDefaultTitleForHref(href: string) {
  const kind = getKindForInternalHref(href);

  switch (kind) {
    case "open_application":
      return "Open application";
    case "open_documents_workspace":
      return "Documents workspace";
    case "open_merchant":
      return "Open merchant";
    case "open_online_form":
      return "Open online form";
    case "suggest_create_application":
      return "Open Applications";
    default:
      if (href === "/applications") {
        return "Open Applications";
      }

      if (href === "/documents") {
        return "Open Documents";
      }

      if (href === "/merchants") {
        return "Open Merchants";
      }

      if (href === "/online-forms") {
        return "Open Online Forms";
      }

      return "Open route";
  }
}

function getDefaultMetaForHref(href: string) {
  const kind = getKindForInternalHref(href);

  switch (kind) {
    case "open_application":
      return "Review the application detail page";
    case "open_documents_workspace":
      return "Document · Workspace";
    case "open_merchant":
      return "Review the merchant relationship";
    case "open_online_form":
      return "Manage this reusable online form";
    case "suggest_create_application":
      return "Create Applications from Applications and reusable forms from Online Forms";
    default:
      return "Open the owning Two of Swords workspace";
  }
}

function createInternalActionFromHref({
  href,
  label,
  meta,
  preferredKind
}: {
  href: string;
  label?: string;
  meta?: string;
  preferredKind?: AssistantHandoffKind;
}): AssistantActionLink | null {
  if (!isAllowedAssistantInternalHref(href)) {
    return null;
  }

  const normalizedHref = normalizeHref(href);
  const hrefKind = getKindForInternalHref(normalizedHref);
  const kind =
    hrefKind === "suggest_create_application"
      ? hrefKind
      : (preferredKind ?? hrefKind);

  return normalizeActionCopy({
    id: toActionId(kind, normalizedHref),
    kind,
    title: label?.trim() || getDefaultTitleForHref(normalizedHref),
    meta: meta?.trim() || getDefaultMetaForHref(normalizedHref),
    cta: "Open",
    href: normalizedHref
  });
}

function createVisibleUrlAction({
  label,
  url,
  urlKind
}: {
  label: string;
  url: string;
  urlKind: AssistantActionUrlKind;
}): AssistantActionLink | null {
  if (
    url.length > 2_000 ||
    url.includes("\n") ||
    url.includes("\r") ||
    !isSafeVisibleUrlGuidanceValue(url)
  ) {
    return null;
  }

  return normalizeActionCopy({
    id: toActionId("visible-url", `${label}-${urlKind}`),
    kind: "suggest_copy_link",
    title: label,
    meta:
      urlKind === "public"
        ? "Exact public URL is visible in the current page context"
        : urlKind === "merchant_facing"
          ? "Exact merchant-facing URL is visible in the current page context"
          : "Exact internal URL is visible in the current page context",
    cta: "Use page control",
    url,
    urlKind,
    unavailableReason: "Use the visible Two of Swords copy control; the assistant will not copy it automatically.",
    tone: "amber"
  });
}

function getLinkUrlKind(
  kind: "internal" | "public" | "merchant_facing" | undefined
): AssistantActionUrlKind {
  return kind === "public" || kind === "merchant_facing" ? kind : "internal";
}

function isSafeVisibleUrlGuidanceValue(url: string) {
  return (
    url.startsWith("https://") ||
    url.startsWith("http://") ||
    url === "/forms" ||
    url.startsWith("/forms/")
  );
}

function isVisibleUrlGuidanceAction(action: AssistantPageContextAction) {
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

function getPageActionUrlKind(
  action: AssistantPageContextAction
): AssistantActionUrlKind {
  const label = action.label.toLowerCase();
  const kind = action.kind?.toLowerCase() ?? "";

  return label.includes("public") || kind.includes("public")
    ? "public"
    : "merchant_facing";
}

function isCurrentHref(href: string, currentPath: string) {
  return normalizeHref(href) === normalizeHref(currentPath || "/");
}

function getWorkspaceRouteTarget(
  target: AssistantRequestedHandoffTarget
): SafeRouteLinkKind | null {
  switch (target) {
    case "applications":
      return "applications";
    case "documents":
      return "documents";
    case "merchants":
      return "merchants";
    case "online_forms":
      return "online_forms";
    default:
      return null;
  }
}

function getCreateFlowRouteTarget(
  target: AssistantRequestedHandoffTarget
): SafeRouteLinkKind | null {
  switch (target) {
    case "new_application":
      return "new_application";
    case "online_forms":
      return "create_online_form";
    default:
      return null;
  }
}

function getSafeRequestedLabel(label: string | null | undefined) {
  const safeLabel = getSafeVisibleCopy(label ?? undefined, "title");

  return safeLabel && safeLabel.length <= 80 ? safeLabel : null;
}

function applyRequestedLabel(
  action: AssistantActionLink | null,
  label: string | null | undefined
) {
  const safeLabel = getSafeRequestedLabel(label);

  if (!action || !safeLabel) {
    return action;
  }

  return normalizeActionCopy({
    ...action,
    title: safeLabel
  });
}

function getVisibleInternalHrefCandidates(
  pageContext: AssistantPageContextSnapshot | null
) {
  const candidates: Array<{
    href: string;
    label?: string;
    meta?: string;
    source: "current" | "link" | "action" | "record" | "record_action";
    recordType?: string;
  }> = [];

  if (!pageContext) {
    return candidates;
  }

  if (pageContext.currentRecord?.href) {
    candidates.push({
      href: pageContext.currentRecord.href,
      label: pageContext.currentRecord.title,
      meta: pageContext.currentRecord.summary,
      source: "current",
      recordType: pageContext.currentRecord.type
    });
  }

  pageContext.links?.forEach((link) => {
    if (link.kind === "internal") {
      candidates.push({
        href: link.href,
        label: link.label,
        source: "link"
      });
    }
  });

  pageContext.actions?.forEach((action) => {
    if (!action.disabled && action.href) {
      candidates.push({
        href: action.href,
        label: action.label,
        source: "action"
      });
    }
  });

  pageContext.visibleRecords?.forEach((record) => {
    if (record.href) {
      candidates.push({
        href: record.href,
        label: record.title,
        meta: record.subtitle,
        source: "record",
        recordType: record.type
      });
    }

    record.actions?.forEach((action) => {
      if (!action.disabled && action.href) {
        candidates.push({
          href: action.href,
          label: action.label,
          meta: record.title,
          source: "record_action",
          recordType: record.type
        });
      }
    });
  });

  return candidates.filter((candidate) =>
    isAllowedAssistantInternalHref(candidate.href)
  );
}

function createValidatedInternalAction({
  currentPath,
  href,
  label,
  meta,
  requestedLabel
}: {
  currentPath: string;
  href: string;
  label?: string;
  meta?: string;
  requestedLabel?: string | null;
}) {
  const action = createInternalActionFromHref({
    href,
    label,
    meta
  });

  if (!action?.href || isCurrentHref(action.href, currentPath)) {
    return null;
  }

  return applyRequestedLabel(action, requestedLabel);
}

function findVisibleApplicationAction({
  currentPath,
  pageContext,
  requestedLabel
}: {
  currentPath: string;
  pageContext: AssistantPageContextSnapshot | null;
  requestedLabel?: string | null;
}) {
  const applicationCandidate = getVisibleInternalHrefCandidates(pageContext).find(
    (candidate) => {
      const segments = parseInternalHrefSegments(candidate.href);

      return (
        segments?.[0] === "applications" &&
        Boolean(segments[1]) &&
        segments[1] !== "new"
      );
    }
  );

  return applicationCandidate
    ? createValidatedInternalAction({
        currentPath,
        href: applicationCandidate.href,
        label: applicationCandidate.label,
        meta: applicationCandidate.meta,
        requestedLabel
      })
    : null;
}

function findVisibleDocumentsWorkspaceAction({
  currentPath,
  pageContext,
  requestedLabel
}: {
  currentPath: string;
  pageContext: AssistantPageContextSnapshot | null;
  requestedLabel?: string | null;
}) {
  const documentCandidate = getVisibleInternalHrefCandidates(pageContext).find(
    (candidate) => {
      const segments = parseInternalHrefSegments(candidate.href);

      return segments?.[0] === "documents" && Boolean(segments[1]);
    }
  );

  if (documentCandidate) {
    return createValidatedInternalAction({
      currentPath,
      href: documentCandidate.href,
      label: documentCandidate.label,
      meta: documentCandidate.meta,
      requestedLabel
    });
  }

  const currentRecord = pageContext?.currentRecord;

  if (currentRecord?.type !== "application" || !currentRecord.id) {
    return null;
  }

  return createValidatedInternalAction({
    currentPath,
    href: getDocumentWorkspaceHref(currentRecord.id),
    label: "Documents workspace",
    meta: currentRecord.title,
    requestedLabel
  });
}

function userExplicitlyRequestedVisibleLink(message: string) {
  const normalized = message.toLowerCase().replace(/\s+/g, " ").trim();

  return (
    /\b(?:link|url)\b/.test(normalized) &&
    /\b(?:copy|show|give|get|provide|open|use|send|share)\b/.test(normalized)
  );
}

function getVisibleUrlSearchText(
  request: AssistantRequestedHandoff,
  label: string
) {
  return `${request.label ?? ""} ${request.reason ?? ""} ${label}`
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function scoreVisibleUrlCandidate({
  kind,
  label,
  request
}: {
  kind: AssistantActionUrlKind;
  label: string;
  request: AssistantRequestedHandoff;
}) {
  const searchText = getVisibleUrlSearchText(request, label);
  let score = 0;

  if (kind === "public" && /\bpublic\b/.test(searchText)) {
    score += 40;
  }

  if (kind === "merchant_facing" && /\b(?:merchant-facing|merchant facing|upload|completion|continuation)\b/.test(searchText)) {
    score += 40;
  }

  if (/\bupload\b/.test(label.toLowerCase()) && /\bupload\b/.test(searchText)) {
    score += 30;
  }

  if (
    /\bcompletion\b/.test(label.toLowerCase()) &&
    /\bcompletion\b/.test(searchText)
  ) {
    score += 30;
  }

  if (
    /\bcontinuation\b/.test(label.toLowerCase()) &&
    /\bcontinuation\b/.test(searchText)
  ) {
    score += 30;
  }

  return score;
}

function findVisibleUrlAction({
  pageContext,
  request,
  userMessage
}: {
  pageContext: AssistantPageContextSnapshot | null;
  request: AssistantRequestedHandoff;
  userMessage: string;
}) {
  if (!pageContext || !userExplicitlyRequestedVisibleLink(userMessage)) {
    return null;
  }

  const candidates: Array<{
    label: string;
    url: string;
    urlKind: AssistantActionUrlKind;
    score: number;
  }> = [];

  pageContext.links?.forEach((link) => {
    const urlKind = getLinkUrlKind(link.kind);

    if (
      (urlKind === "public" || urlKind === "merchant_facing") &&
      isSafeVisibleUrlGuidanceValue(link.href)
    ) {
      candidates.push({
        label: link.label,
        url: link.href,
        urlKind,
        score: scoreVisibleUrlCandidate({
          kind: urlKind,
          label: link.label,
          request
        })
      });
    }
  });

  pageContext.actions?.forEach((action) => {
    if (
      action.disabled ||
      !action.href ||
      !isVisibleUrlGuidanceAction(action) ||
      !isSafeVisibleUrlGuidanceValue(action.href)
    ) {
      return;
    }

    const urlKind = getPageActionUrlKind(action);

    candidates.push({
      label: action.label,
      url: action.href,
      urlKind,
      score: scoreVisibleUrlCandidate({
        kind: urlKind,
        label: action.label,
        request
      })
    });
  });

  const candidate = candidates.sort((first, second) => second.score - first.score)[0];

  if (!candidate) {
    return null;
  }

  return applyRequestedLabel(
    createVisibleUrlAction({
      label: candidate.label,
      url: candidate.url,
      urlKind: candidate.urlKind
    }),
    request.label
  );
}

function resolveRequestedHandoffAction({
  currentPath,
  pageContext,
  request,
  userMessage
}: {
  currentPath: string;
  pageContext: AssistantPageContextSnapshot | null;
  request: AssistantRequestedHandoff;
  userMessage: string;
}) {
  if (request.kind === "none" || request.target === "none") {
    return null;
  }

  if (request.kind === "navigate_workspace") {
    const routeTarget = getWorkspaceRouteTarget(request.target);

    return routeTarget
      ? createValidatedInternalAction({
          currentPath,
          href: getSafeRouteLink({ kind: routeTarget })?.href ?? "",
          requestedLabel: request.label
        })
      : null;
  }

  if (request.kind === "create_flow") {
    const routeTarget = getCreateFlowRouteTarget(request.target);

    return routeTarget
      ? createValidatedInternalAction({
          currentPath,
          href: getSafeRouteLink({ kind: routeTarget })?.href ?? "",
          requestedLabel: request.label
        })
      : null;
  }

  if (
    request.kind === "open_related_record" &&
    request.target === "related_application"
  ) {
    return findVisibleApplicationAction({
      currentPath,
      pageContext,
      requestedLabel: request.label
    });
  }

  if (
    request.kind === "manage_documents_workspace" &&
    request.target === "related_documents_workspace"
  ) {
    return findVisibleDocumentsWorkspaceAction({
      currentPath,
      pageContext,
      requestedLabel: request.label
    });
  }

  if (
    request.kind === "provide_safe_link" &&
    request.target === "safe_visible_link"
  ) {
    return findVisibleUrlAction({
      pageContext,
      request,
      userMessage
    });
  }

  return null;
}

export function validateAssistantRequestedHandoff({
  currentPath,
  pageContext,
  request,
  userMessage
}: {
  currentPath: string;
  pageContext: AssistantPageContextSnapshot | null;
  request: AssistantRequestedHandoff | null;
  userMessage: string;
}) {
  if (!request) {
    return [];
  }

  const action = resolveRequestedHandoffAction({
    currentPath,
    pageContext,
    request,
    userMessage
  });

  return uniqueActionLinks([action], 1);
}
