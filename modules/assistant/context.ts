import "server-only";

import type { AppContext } from "@/lib/visibility";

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

export type AssistantSafeContext = {
  pathname: string;
  section: AssistantAppSection;
  applicationId: string | null;
  onlineFormId: string | null;
  organization: {
    id: string;
    name: string;
  };
  membership: {
    role: string;
    status: string;
  };
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function getAssistantRouteContext(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);

  if (pathname === "/" || pathname === "/dashboard") {
    return {
      section: "dashboard" as const,
      applicationId: null,
      onlineFormId: null
    };
  }

  if (segments[0] === "applications") {
    if (segments[1] === "new") {
      return {
        section: "new_application" as const,
        applicationId: null,
        onlineFormId: null
      };
    }

    return {
      section: segments[1] ? ("application_detail" as const) : ("applications" as const),
      applicationId: parseSafeId(segments[1]),
      onlineFormId: null
    };
  }

  if (segments[0] === "dashboard" && segments[1] === "applications") {
    return {
      section: segments[2] ? ("application_detail" as const) : ("applications" as const),
      applicationId: parseSafeId(segments[2]),
      onlineFormId: null
    };
  }

  if (segments[0] === "online-forms") {
    return {
      section: segments[1] ? ("online_form_detail" as const) : ("online_forms" as const),
      applicationId: null,
      onlineFormId: parseSafeId(segments[1])
    };
  }

  if (segments[0] === "documents") {
    return {
      section: segments[1] ? ("document_detail" as const) : ("documents" as const),
      applicationId: null,
      onlineFormId: null
    };
  }

  if (segments[0] === "merchants") {
    return {
      section: segments[1] ? ("merchant_detail" as const) : ("merchants" as const),
      applicationId: null,
      onlineFormId: null
    };
  }

  if (segments[0] === "dashboard" && segments[1] === "merchants") {
    return {
      section: segments[2] ? ("merchant_detail" as const) : ("merchants" as const),
      applicationId: null,
      onlineFormId: null
    };
  }

  return {
    section: "unknown" as const,
    applicationId: null,
    onlineFormId: null
  };
}

export function buildAssistantSafeContext({
  pathname,
  appContext
}: {
  pathname: string;
  appContext: AppContext;
}): AssistantSafeContext {
  const routeContext = getAssistantRouteContext(pathname);

  return {
    pathname,
    ...routeContext,
    organization: {
      id: appContext.organization.id,
      name: appContext.organization.name
    },
    membership: {
      role: appContext.membership.role,
      status: appContext.membership.status
    }
  };
}
