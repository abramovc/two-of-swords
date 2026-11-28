export const ASSISTANT_PAGE_CONTEXT_VERSION = 1;
export const ASSISTANT_VISIBLE_RECORD_LIMIT = 10;
export const ASSISTANT_DOCUMENT_REQUEST_LIMIT = 10;
export const ASSISTANT_FILES_PER_REQUEST_LIMIT = 5;
export const ASSISTANT_ACTION_LIMIT = 20;
export const ASSISTANT_LINK_LIMIT = 20;
export const ASSISTANT_PAGE_COPY_LIMIT = 20;
export const ASSISTANT_VISIBLE_FIELD_LIMIT = 10;

export type AssistantPageContextWorkspace =
  | "dashboard"
  | "new_application"
  | "applications"
  | "documents"
  | "online_forms"
  | "merchants";

export type AssistantPageContextAction = {
  label: string;
  kind?: string;
  href?: string;
  disabled?: boolean;
  disabledReason?: string;
};

export type AssistantVisibleFieldKind =
  | "status"
  | "package"
  | "source"
  | "product"
  | "owner"
  | "email"
  | "contact"
  | "merchant"
  | "application"
  | "count"
  | "activity"
  | "date"
  | "text";

export type AssistantVisibleField = {
  label: string;
  value: string;
  kind?: AssistantVisibleFieldKind;
};

export type AssistantPageContextSnapshot = {
  version: typeof ASSISTANT_PAGE_CONTEXT_VERSION;
  route: string;
  routePattern?: string;
  pageType: string;
  pageTitle?: string;
  workspace?: AssistantPageContextWorkspace;
  activeTab?: string;
  tabs?: Array<{
    label: string;
    active?: boolean;
    disabled?: boolean;
  }>;
  sections?: Array<{
    label: string;
    summary?: string;
  }>;
  visibleRecords?: Array<{
    type: string;
    id?: string;
    title?: string;
    subtitle?: string;
    status?: string;
    lifecycle?: string;
    package?: string;
    source?: string;
    product?: string;
    owner?: string;
    lastActivity?: {
      text: string;
      subtext?: string;
    };
    visibleFields?: AssistantVisibleField[];
    counts?: Record<string, number | string>;
    href?: string;
    actions?: AssistantPageContextAction[];
  }>;
  currentRecord?: {
    type: string;
    id?: string;
    title?: string;
    summary?: string;
    status?: string;
    lifecycle?: string;
    package?: string;
    source?: string;
    product?: string;
    merchant?: string;
    application?: string;
    href?: string;
    fields?: Array<{
      label: string;
      value?: string;
    }>;
  };
  documents?: {
    counts?: Record<string, number | string>;
    requests?: Array<{
      name: string;
      status?: string;
      required?: boolean;
      files?: Array<{
        filename: string;
        status?: string;
      }>;
      actions?: AssistantPageContextAction[];
    }>;
  };
  filters?: Array<{
    label: string;
    value?: string;
  }>;
  search?: {
    placeholder?: string;
    value?: string;
  };
  links?: Array<{
    label: string;
    href: string;
    kind?: "internal" | "public" | "merchant_facing";
  }>;
  actions?: AssistantPageContextAction[];
  emptyState?: {
    title?: string;
    body?: string;
    actionLabel?: string;
    href?: string;
  };
  pageCopy?: string[];
  limits?: {
    visibleRecordsLimit?: number;
    visibleRecordsTotal?: number;
    documentRequestsLimit?: number;
    documentRequestsTotal?: number;
    filesPerRequestLimit?: number;
    truncated?: boolean;
  };
  generatedAt: string;
};

export function createAssistantPageContextSnapshot(
  snapshot: Omit<AssistantPageContextSnapshot, "version" | "generatedAt"> &
    Partial<Pick<AssistantPageContextSnapshot, "generatedAt">>
): AssistantPageContextSnapshot {
  return {
    version: ASSISTANT_PAGE_CONTEXT_VERSION,
    generatedAt: snapshot.generatedAt ?? new Date().toISOString(),
    ...snapshot
  };
}

export function capAssistantPageContextItems<T>(items: T[], limit: number) {
  return {
    items: items.slice(0, limit),
    total: items.length,
    truncated: items.length > limit
  };
}
