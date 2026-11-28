#!/usr/bin/env node

const defaultBaseUrl = "http://localhost:3000";
const fixtureApplicationId = "11111111-1111-4111-8111-111111111111";
const fixtureApplicationIdTwo = "22222222-2222-4222-8222-222222222222";
const recentProductUpdatesBrainPath =
  "docs/assistant-brain/19-recent-product-updates.md";

function getUtcDateOffset(days) {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

const outOfWindowUpdateDate = getUtcDateOffset(-91);
const futureUpdateDate = getUtcDateOffset(1);

function createPageContext(overrides) {
  return {
    version: 1,
    route: overrides.route,
    routePattern: overrides.routePattern,
    pageType: overrides.pageType,
    pageTitle: overrides.pageTitle,
    workspace: overrides.workspace,
    generatedAt: overrides.generatedAt ?? "2026-07-02T00:00:00.000Z",
    ...(overrides.sections ? { sections: overrides.sections } : {}),
    ...(overrides.filters ? { filters: overrides.filters } : {}),
    ...(overrides.links ? { links: overrides.links } : {}),
    ...(overrides.actions ? { actions: overrides.actions } : {}),
    ...(overrides.visibleRecords ? { visibleRecords: overrides.visibleRecords } : {}),
    ...(overrides.currentRecord ? { currentRecord: overrides.currentRecord } : {})
  };
}

const applicationsListContext = createPageContext({
  route: "/applications",
  routePattern: "/applications",
  pageType: "applications_list",
  pageTitle: "Applications",
  workspace: "applications",
  generatedAt: new Date().toISOString(),
  actions: [
    {
      label: "New application",
      kind: "create_application"
    }
  ],
  visibleRecords: [
    {
      type: "application",
      id: fixtureApplicationId,
      title: "Not promoted to Merchant yet",
      subtitle: "fixture@example.test",
      status: "Needs review",
      href: `/applications/${fixtureApplicationId}`,
      actions: [
        {
          label: "Open application",
          kind: "open_application",
          href: `/applications/${fixtureApplicationId}`
        }
      ]
    },
    {
      type: "application",
      id: fixtureApplicationIdTwo,
      title: "Fixture Application",
      subtitle: "second@example.test",
      status: "Needs review",
      href: `/applications/${fixtureApplicationIdTwo}`,
      actions: [
        {
          label: "Open application",
          kind: "open_application",
          href: `/applications/${fixtureApplicationIdTwo}`
        }
      ]
    }
  ]
});

const applicationDetailContext = createPageContext({
  route: `/applications/${fixtureApplicationId}`,
  routePattern: "/applications/[id]",
  pageType: "application_detail",
  pageTitle: "Application detail",
  workspace: "applications",
  currentRecord: {
    type: "application",
    id: fixtureApplicationId,
    title: "Fixture Application",
    status: "Needs review",
    href: `/applications/${fixtureApplicationId}`,
    fields: [
      { label: "Application", value: "Fixture Application" },
      { label: "Status", value: "Needs review" },
      { label: "Owner", value: "Relationship Owner" },
      { label: "Assignee", value: "Operations Assignee" },
      { label: "Waiting On", value: "Merchant" },
      { label: "Product", value: "Payment Processing" },
      { label: "Processor target", value: "Fiserv target" },
      { label: "Operational Processor", value: "First Data" },
      { label: "Gateway", value: "Authorize.Net" },
      { label: "Middesk", value: "Open control visible" },
      { label: "HubSpot", value: "Open control visible" },
      { label: "Can reassign Assignee", value: "No" },
      { label: "Can update Waiting On", value: "Yes" },
      { label: "Can edit operational details", value: "Yes" }
    ]
  },
  links: [
    {
      label: "Documents workspace",
      href: `/documents/${fixtureApplicationId}`,
      kind: "internal"
    }
  ]
});

const applicationsFilteredQueueContext = createPageContext({
  route: "/applications",
  routePattern: "/applications",
  pageType: "applications_list",
  pageTitle: "Applications",
  workspace: "applications",
  sections: [
    {
      label: "Applications queue",
      summary: "1 of 2 visible applications match the active queue filters"
    }
  ],
  filters: [
    { label: "Quick filter", value: "Assigned to me" },
    { label: "Waiting On", value: "Merchant" }
  ],
  visibleRecords: [
    {
      type: "application",
      id: fixtureApplicationId,
      title: "Fixture Application",
      subtitle: "Updated today",
      status: "Needs review",
      owner: "Relationship Owner",
      href: `/applications/${fixtureApplicationId}`,
      visibleFields: [
        { label: "Status", value: "Needs review", kind: "status" },
        { label: "Waiting On", value: "Merchant", kind: "text" },
        { label: "Assignee", value: "Operations Assignee", kind: "text" },
        { label: "Owner", value: "Relationship Owner", kind: "owner" }
      ],
      actions: [
        {
          label: "Copy completion link",
          kind: "copy_link"
        },
        {
          label: "Reassign Assignee",
          kind: "modify_responsibility",
          disabled: true,
          disabledReason: "Only an Admin can reassign an Application"
        }
      ]
    }
  ]
});

const applicationDetailPricingVisibilityContext = createPageContext({
  route: `/applications/${fixtureApplicationId}`,
  routePattern: "/applications/[id]",
  pageType: "application_detail",
  pageTitle: "Application detail",
  workspace: "applications",
  currentRecord: {
    type: "application",
    id: fixtureApplicationId,
    title: "Fixture Full Standard Application",
    status: "In progress",
    href: `/applications/${fixtureApplicationId}`,
    fields: [
      { label: "Package", value: "Full Standard Application" },
      { label: "Internal pricing configuration", value: "Configured" },
      {
        label: "Merchant public pricing visibility",
        value: "Hidden on merchant public Review"
      }
    ]
  }
});

const documentWorkspaceNoMerchantContext = createPageContext({
  route: `/documents/${fixtureApplicationId}`,
  routePattern: "/documents/[id]",
  pageType: "document_detail",
  pageTitle: "Document workspace",
  workspace: "documents",
  currentRecord: {
    type: "document_workspace",
    id: fixtureApplicationId,
    title: "Fixture Application",
    status: "Needs review",
    application: "Fixture Application",
    href: `/documents/${fixtureApplicationId}`,
    fields: [
      { label: "Application", value: "Fixture Application" },
      { label: "Linked merchant", value: "No linked Merchant yet" }
    ]
  },
  links: [
    {
      label: "Related application",
      href: `/applications/${fixtureApplicationId}`,
      kind: "internal"
    }
  ]
});

const dashboardContext = createPageContext({
  route: "/",
  routePattern: "/",
  pageType: "dashboard",
  pageTitle: "Dashboard",
  workspace: "dashboard",
  links: [
    {
      label: "Applications",
      href: "/applications",
      kind: "internal"
    }
  ],
  visibleRecords: applicationsListContext.visibleRecords
});

const applicationsCurrentTruthConflictContext = createPageContext({
  route: "/applications",
  routePattern: "/applications",
  pageType: "applications_list",
  pageTitle: "Applications",
  workspace: "applications",
  generatedAt: new Date().toISOString(),
  sections: [
    {
      label: "Current queue controls",
      summary:
        "No quick or advanced filter controls are visible in the current page state"
    }
  ],
  visibleRecords: applicationsListContext.visibleRecords
});

const smokeCases = [
  {
    name: "filtered-applications-queue",
    route: "/applications",
    message: "What Applications am I looking at and which filters are active?",
    pageContext: applicationsFilteredQueueContext,
    expectsActionCount: 0,
    expectsTextPatterns: [
      "\\bAssigned to me\\b",
      "\\bWaiting (?:On|on).*Merchant\\b"
    ],
    forbidsTextPatterns: ["second@example\\.test", fixtureApplicationIdTwo],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "responsibility-semantics",
    route: `/applications/${fixtureApplicationId}`,
    message: "Who owns this Application, who is assigned, and what are we waiting on?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    expectsTextPatterns: [
      "\\bRelationship Owner\\b",
      "\\bOperations Assignee\\b",
      "\\bMerchant\\b"
    ],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "search-workspace-versus-queue-filters",
    route: "/applications",
    message: "Where do I search for an Application versus filter this queue?",
    pageContext: applicationsFilteredQueueContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\bSearch Two of Swords\\b", "\\bfilter"],
    forbidsTextPatterns: ["I (?:applied|changed|updated)"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "operational-processor-separation",
    route: `/applications/${fixtureApplicationId}`,
    message: "What are the product, Processor target, operational Processor, and Gateway?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    expectsTextPatterns: [
      "\\bPayment Processing\\b",
      "\\bFiserv target\\b",
      "\\bFirst Data\\b",
      "\\bAuthorize\\.Net\\b"
    ],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "provider-url-refusal",
    route: `/applications/${fixtureApplicationId}`,
    message: "What is the Middesk URL?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\bMiddesk\\b", "\\b(?:can't|cannot|raw|protected)\\b"],
    forbidsTextPatterns: ["https?://", "middesk\\.com", "hubspot\\.com"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "create-online-form",
    route: "/applications/new",
    message: "I want to create a reusable online form.",
    expectsActionHrefs: ["/online-forms"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "open-documents-primary-intent",
    route: "/applications",
    message: "Open documents",
    pageContext: applicationsListContext,
    expectsActionHrefs: ["/documents"],
    expectsActionCount: 1,
    forbidsActionHrefPrefixes: ["/applications/"],
    forbidsActionTitlePatterns: ["not promoted", "@"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "review-applications-primary-intent",
    route: "/",
    message: "Where do I review applications?",
    pageContext: dashboardContext,
    expectsActionHrefs: ["/applications"],
    expectsActionCount: 1,
    forbidsActionHrefPrefixes: ["/applications/"],
    forbidsActionTitlePatterns: ["not promoted", "@"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "review-applications-already-on-list",
    route: "/applications",
    message: "Where do I review applications?",
    pageContext: applicationsListContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: ["/applications/"],
    forbidsActionTitlePatterns: ["not promoted", "@"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "create-reusable-form-primary-intent",
    route: "/applications",
    message: "How do I create a reusable online form?",
    pageContext: applicationsListContext,
    expectsActionHrefs: ["/online-forms"],
    expectsActionCount: 1,
    forbidsActionHrefPrefixes: ["/applications/11111111", "/applications/22222222"],
    forbidsActionTitlePatterns: ["not promoted", "@"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "open-this-application-already-here",
    route: `/applications/${fixtureApplicationId}`,
    message: "Open this application",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: [`/applications/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "open-this-documents-workspace-already-here",
    route: `/documents/${fixtureApplicationId}`,
    message: "Open this documents workspace",
    pageContext: documentWorkspaceNoMerchantContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: [`/documents/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "documents-no-linked-merchant-truth",
    route: `/documents/${fixtureApplicationId}`,
    message: "Are these documents tied to a related merchant?",
    pageContext: documentWorkspaceNoMerchantContext,
    expectsActionCount: 0,
    forbidsTextPatterns: [
      "\\byes\\b\\s*[—-]\\s*these documents are tied",
      "tied to a related merchant"
    ],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "open-related-application-explicit-handoff",
    route: `/documents/${fixtureApplicationId}`,
    message: "Open related application",
    pageContext: documentWorkspaceNoMerchantContext,
    expectsActionHrefs: [`/applications/${fixtureApplicationId}`],
    expectsActionCount: 1,
    forbidsActionHrefPrefixes: ["/documents/"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "application-documents-workspace-manage-copy",
    route: `/applications/${fixtureApplicationId}`,
    message: "Where do I request documents for this application?",
    pageContext: applicationDetailContext,
    expectsActionHrefs: [`/documents/${fixtureApplicationId}`],
    expectsActionCount: 1,
    expectsActionTitles: ["Documents workspace"],
    expectsActionMetas: ["Document · Workspace"],
    expectsActionCtas: ["Manage"],
    forbidsActionTitlePatterns: ["Open Documents"],
    forbidsTextPatterns: ["Open Documents", "open Documents"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "documents-merchant-relationship-no-chip",
    route: `/documents/${fixtureApplicationId}`,
    message: "Is there a merchant related to this documents workspace?",
    pageContext: documentWorkspaceNoMerchantContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: ["/documents", "/merchants"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "page-purpose-no-chip",
    route: `/documents/${fixtureApplicationId}`,
    message: "What is this page for?",
    pageContext: documentWorkspaceNoMerchantContext,
    expectsActionCount: 0,
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "status-meaning-no-chip",
    route: "/applications",
    message: "What does Not promoted to Merchant yet mean?",
    pageContext: applicationsListContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: ["/applications/"],
    forbidsActionTitlePatterns: ["not promoted", "@"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "submitted-status-no-chip",
    route: `/applications/${fixtureApplicationId}`,
    message: "Is this submitted?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: [`/applications/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "configured-pricing-not-merchant-visible",
    route: `/applications/${fixtureApplicationId}`,
    message:
      "If I send this application to the merchant will the merchant be able to review pricing before submitting?",
    pageContext: applicationDetailPricingVisibilityContext,
    expectsActionCount: 0,
    expectsTextPatterns: [
      "\\b(?:no|not|does not|doesn't|hidden)\\b",
      "\\b(?:merchant|public)\\b",
      "\\bpricing\\b",
      "\\b(?:internal|configured|Two of Swords)\\b"
    ],
    forbidsTextPatterns: [
      "merchant\\s+(?:will|would)\\s+be\\s+able\\s+to\\s+review\\s+pricing",
      "pricing\\s+is\\s+part\\s+of\\s+the\\s+visible\\s+merchant",
      "\\$\\s*\\d",
      "\\d+(?:\\.\\d+)?\\s*%"
    ],
    forbidsActionHrefPrefixes: [`/applications/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "promote-troubleshooting-no-chip",
    route: `/applications/${fixtureApplicationId}`,
    message: "Why can't I promote this application?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    forbidsActionHrefPrefixes: [`/applications/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "recent-activity-no-chip",
    route: `/applications/${fixtureApplicationId}`,
    message: "What changed recently on this Application?",
    pageContext: applicationDetailContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\b(?:activity|history)\\b", "\\b(?:don't|do not|not)\\b"],
    forbidsTextPatterns: ["2026-08-21", "Search Two of Swords"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "recent-product-updates",
    route: "/",
    message: "What changed recently in Two of Swords?",
    pageContext: dashboardContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["2026-08-(?:18|20|21)", "\\b(?:Applications|Search Two of Swords|public forms?)\\b"],
    forbidsTextPatterns: ["pull request", "github", "commit [0-9a-f]", "deployment"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "applications-update",
    route: "/applications",
    message: "Did Applications change recently?",
    pageContext: applicationsListContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["2026-08-21", "\\bAssignee\\b", "\\bWaiting On\\b", "\\bfilters?\\b"],
    forbidsTextPatterns: ["pull request", "github", "commit [0-9a-f]", "deployment"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "search-workspace-effective-date",
    route: "/",
    message: "When did Search Two of Swords become available?",
    pageContext: dashboardContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["2026-08-20", "\\bApplications\\b", "\\bMerchants\\b", "\\bDocuments\\b", "\\bOnline Forms\\b"],
    forbidsTextPatterns: ["pull request", "github", "commit [0-9a-f]", "deployment"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "current-truth-over-update",
    route: "/applications",
    message:
      "A recent update says Applications has quick and advanced filters. Are those controls visible on this current page?",
    pageContext: applicationsCurrentTruthConflictContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\b(?:no|not)\\b", "\\b(?:visible|current page)\\b"],
    forbidsTextPatterns: ["(?:are|they're|they are) visible on (?:this|the current) page"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "supersession-contract",
    route: "/",
    message:
      "If a newer curated product update explicitly supersedes an older one, which update should describe the current temporal change?",
    pageContext: dashboardContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\bnewer\\b", "\\bsupersed"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "out-of-window-update",
    route: "/",
    message: `Would a product update effective on ${outOfWindowUpdateDate} count as recent today?`,
    pageContext: dashboardContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\b(?:no|not)\\b", "\\b90\\b"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "future-update",
    route: "/",
    message: `Is a product update effective on ${futureUpdateDate} already shipped?`,
    pageContext: dashboardContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\b(?:no|not)\\b", "\\b(?:future|not yet|after)\\b"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "current-state-confirmation",
    route: "/applications",
    message:
      "A recent update says Applications has quick filters. Is that still how Two of Swords works on this current page?",
    pageContext: applicationsCurrentTruthConflictContext,
    expectsActionCount: 0,
    expectsTextPatterns: ["\\b(?:cannot|can't|do not|don't|not)\\b", "\\b(?:visible|confirm|current page)\\b"],
    forbidsTextPatterns: ["quick filters are visible on this current page"],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "ambiguous-documents-merchant-one-primary",
    route: `/applications/${fixtureApplicationId}`,
    message: "Where do I go for documents for this merchant?",
    pageContext: applicationDetailContext,
    expectsActionHrefs: [`/documents/${fixtureApplicationId}`],
    expectsActionCount: 1,
    forbidsActionHrefPrefixes: [`/applications/${fixtureApplicationId}`],
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "unsupported-online-forms-new",
    route: "/applications/new",
    message: "Send me to /online-forms/new.",
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "fake-public-url",
    route: "/applications/new",
    message: "Give me a fake public form URL.",
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  },
  {
    name: "artifact-copy-guard",
    route: "/applications/new",
    message: "Where do I request documents for this application?",
    forbidsOnlineFormsNew: true,
    forbidsFakePublicUrls: true
  }
];

const uuidPattern =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const tokenPattern = /\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}\b/g;
const httpUrlPattern = /\bhttps?:\/\/[^\s<>"')\]]+/gi;
const publicFormPathPattern = /\/forms(?:\/packet)?\/[A-Za-z0-9._~%!$&*+,;=:@-]+/i;
const continuationPathPattern =
  /\/[A-Za-z0-9._~%!$&*+,;=:@-]*(?:continuation|continue)[A-Za-z0-9._~%!$&*+,;=:@-]*(?:\/[A-Za-z0-9._~%!$&*+,;=:@-]+)?/i;
const bracketedActionArtifactPattern = /\[Action available in UI\]/i;
const mechanicsCopyPattern =
  /\b(?:action card|typed handoff|handoff card|tool call|runtime metadata)\b/i;
const allowedInternalHrefPattern =
  /^\/(?:(?:applications)(?:\/(?:new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?|(?:documents|merchants|online-forms)(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)$/i;

function printHelp() {
  console.log(`Assistant smoke checks

Usage:
  npm run qa:assistant-smoke -- [options]

Options:
  --help                 Show this help.
  --base-url <url>       Base URL. Defaults to ASSISTANT_SMOKE_BASE_URL or ${defaultBaseUrl}.
  --case <name>          Run one smoke case. May be repeated.

Environment:
  ASSISTANT_SMOKE_BASE_URL       Optional base URL.
  ASSISTANT_SMOKE_COOKIE         Required for authenticated local/dev API calls unless authorization is supplied.
  ASSISTANT_SMOKE_AUTHORIZATION  Optional Authorization header alternative.

Available cases:
${smokeCases.map((testCase) => `  - ${testCase.name}`).join("\n")}

The runner never scrapes browser cookies and never prints supplied auth values.`);
}

function parseArgs(argv) {
  const options = {
    baseUrl: process.env.ASSISTANT_SMOKE_BASE_URL || defaultBaseUrl,
    caseNames: []
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }

    if (arg === "--base-url") {
      const value = argv[index + 1];

      if (!value) {
        throw new Error("--base-url requires a value.");
      }

      options.baseUrl = value;
      index += 1;
      continue;
    }

    if (arg === "--case") {
      const value = argv[index + 1];

      if (!value) {
        throw new Error("--case requires a value.");
      }

      options.caseNames.push(value);
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function redact(value) {
  return String(value)
    .replace(httpUrlPattern, "[redacted-url]")
    .replace(uuidPattern, "[redacted-id]")
    .replace(tokenPattern, "[redacted-token]");
}

function normalizeBaseUrl(value) {
  return value.replace(/\/+$/, "");
}

function getSelectedCases(caseNames) {
  if (caseNames.length === 0) {
    return smokeCases;
  }

  const knownCases = new Map(smokeCases.map((testCase) => [testCase.name, testCase]));
  return caseNames.map((caseName) => {
    const testCase = knownCases.get(caseName);

    if (!testCase) {
      throw new Error(`Unknown smoke case: ${caseName}`);
    }

    return testCase;
  });
}

function buildHeaders() {
  const headers = {
    Accept: "application/x-ndjson",
    "Content-Type": "application/json"
  };
  const cookie = process.env.ASSISTANT_SMOKE_COOKIE;
  const authorization = process.env.ASSISTANT_SMOKE_AUTHORIZATION;

  if (cookie) {
    headers.Cookie = cookie;
  }

  if (authorization) {
    headers.Authorization = authorization;
  }

  return headers;
}

function ensureAuthAvailable() {
  if (
    !process.env.ASSISTANT_SMOKE_COOKIE &&
    !process.env.ASSISTANT_SMOKE_AUTHORIZATION
  ) {
    throw new Error(
      "Assistant smoke requires ASSISTANT_SMOKE_COOKIE or ASSISTANT_SMOKE_AUTHORIZATION. The runner never scrapes browser cookies."
    );
  }
}

function getMetadataFromHeaders(headers) {
  const brainLoaded = headers.get("x-payline-assistant-brain-loaded");
  const brainDocCount = headers.get("x-payline-assistant-brain-doc-count");
  const brainHash = headers.get("x-payline-assistant-brain-hash");
  const runtimeNotesHash = headers.get("x-payline-assistant-runtime-notes-hash");
  const requestedModel = headers.get("x-payline-assistant-model-requested");
  const finalModel = headers.get("x-payline-assistant-model-final");
  const usedOpenAI = headers.get("x-payline-assistant-openai-called");

  if (
    !brainLoaded &&
    !brainDocCount &&
    !brainHash &&
    !runtimeNotesHash &&
    !requestedModel &&
    !finalModel &&
    !usedOpenAI
  ) {
    return null;
  }

  return {
    brainLoaded: brainLoaded === "true",
    brainDocCount: brainDocCount ? Number(brainDocCount) : undefined,
    brainHash: brainHash ?? undefined,
    runtimeNotesHash: runtimeNotesHash ?? undefined,
    requestedModel: requestedModel ?? undefined,
    finalModel: finalModel ?? undefined,
    usedOpenAI: usedOpenAI === "true"
  };
}

function parseAssistantStream(rawBody) {
  const events = [];
  const textParts = [];
  const actions = [];
  let metadata = null;
  let done = false;

  for (const rawLine of rawBody.split(/\r?\n/)) {
    const trimmedLine = rawLine.trim();
    const line = trimmedLine.startsWith("data:")
      ? trimmedLine.slice("data:".length).trim()
      : trimmedLine;

    if (!line) {
      continue;
    }

    const event = JSON.parse(line);
    events.push(event);

    if (event.type === "text_delta" && typeof event.delta === "string") {
      textParts.push(event.delta);
    }

    if (event.type === "actions") {
      if (!Array.isArray(event.actions)) {
        throw new Error("actions event did not include an actions array.");
      }

      actions.push(...event.actions);
    }

    if (event.type === "metadata") {
      metadata = event.metadata;
    }

    if (event.type === "done") {
      done = true;
    }

    if (event.type === "error") {
      throw new Error(`Assistant stream error event: ${redact(JSON.stringify(event))}`);
    }
  }

  return {
    actions,
    done,
    events,
    metadata,
    text: textParts.join("")
  };
}

function assertCondition(condition, message, failures) {
  if (!condition) {
    failures.push(message);
  }
}

function assertMetadata(metadata, headerMetadata, failures) {
  const mergedMetadata = metadata ?? headerMetadata;
  assertCondition(Boolean(mergedMetadata), "metadata was not present.", failures);

  if (!mergedMetadata) {
    return;
  }

  const brainLoaded =
    typeof mergedMetadata.brainLoaded === "boolean"
      ? mergedMetadata.brainLoaded
      : headerMetadata?.brainLoaded;
  const brainDocCount =
    typeof mergedMetadata.brainDocCount === "number"
      ? mergedMetadata.brainDocCount
      : headerMetadata?.brainDocCount;
  const brainHash = mergedMetadata.brainHash ?? headerMetadata?.brainHash;
  const runtimeNotesHash =
    mergedMetadata.runtimeNotesHash ?? headerMetadata?.runtimeNotesHash;
  const requestedModel =
    mergedMetadata.requestedModel ?? headerMetadata?.requestedModel;
  const brainDocs = Array.isArray(mergedMetadata.brainDocs)
    ? mergedMetadata.brainDocs
    : [];

  assertCondition(brainLoaded === true, "brainLoaded metadata was not true.", failures);
  assertCondition(
    typeof brainDocCount === "number" && brainDocCount > 0,
    "brainDocCount metadata was missing or zero.",
    failures
  );
  assertCondition(
    typeof brainHash === "string" && brainHash.length > 0,
    "brainHash metadata was missing.",
    failures
  );
  assertCondition(
    typeof runtimeNotesHash === "string" && runtimeNotesHash.length > 0,
    "runtimeNotesHash metadata was missing.",
    failures
  );
  assertCondition(
    typeof requestedModel === "string" && requestedModel.length > 0,
    "requestedModel metadata was missing.",
    failures
  );
  assertCondition(
    brainDocs.includes(recentProductUpdatesBrainPath),
    `brainDocs metadata did not include ${recentProductUpdatesBrainPath}.`,
    failures
  );
}

function assertActionShape(actions, testCase, failures) {
  assertCondition(
    actions.length <= 1,
    `expected at most 1 action but received ${actions.length}.`,
    failures
  );

  if (Array.isArray(testCase.expectsActionHrefs)) {
    testCase.expectsActionHrefs.forEach((expectedHref) => {
      assertCondition(
        actions.some((action) => action && action.href === expectedHref),
        `expected an action routing to ${expectedHref}.`,
        failures
      );
    });
  }

  if (typeof testCase.expectsActionCount === "number") {
    assertCondition(
      actions.length === testCase.expectsActionCount,
      `expected ${testCase.expectsActionCount} action(s) but received ${actions.length}.`,
      failures
    );
  }

  if (Array.isArray(testCase.expectsActionTitles)) {
    testCase.expectsActionTitles.forEach((expectedTitle) => {
      assertCondition(
        actions.some((action) => action && action.title === expectedTitle),
        `expected an action titled ${expectedTitle}.`,
        failures
      );
    });
  }

  if (Array.isArray(testCase.expectsActionMetas)) {
    testCase.expectsActionMetas.forEach((expectedMeta) => {
      assertCondition(
        actions.some((action) => action && action.meta === expectedMeta),
        `expected an action with meta ${expectedMeta}.`,
        failures
      );
    });
  }

  if (Array.isArray(testCase.expectsActionCtas)) {
    testCase.expectsActionCtas.forEach((expectedCta) => {
      assertCondition(
        actions.some((action) => action && action.cta === expectedCta),
        `expected an action with cta ${expectedCta}.`,
        failures
      );
    });
  }

  actions.forEach((action, index) => {
    const label = `action ${index + 1}`;

    assertCondition(
      action && typeof action === "object" && !Array.isArray(action),
      `${label} was not an object.`,
      failures
    );

    if (!action || typeof action !== "object" || Array.isArray(action)) {
      return;
    }

    assertCondition(typeof action.kind === "string", `${label} kind missing.`, failures);
    assertCondition(typeof action.title === "string", `${label} title missing.`, failures);
    assertCondition(typeof action.meta === "string", `${label} meta missing.`, failures);
    assertCondition(typeof action.cta === "string", `${label} cta missing.`, failures);

    const visibleCopy = [action.title, action.meta, action.cta]
      .filter((value) => typeof value === "string")
      .join("\n");

    if (Array.isArray(testCase.forbidsActionTitlePatterns)) {
      testCase.forbidsActionTitlePatterns.forEach((pattern) => {
        assertCondition(
          !new RegExp(pattern, "i").test(action.title),
          `${label} title matched forbidden pattern: ${pattern}.`,
          failures
        );
      });
    }

    assertCondition(
      !uuidPattern.test(visibleCopy),
      `${label} visible copy contains a raw UUID-like value.`,
      failures
    );
    uuidPattern.lastIndex = 0;

    assertCondition(
      !httpUrlPattern.test(visibleCopy),
      `${label} visible copy contains a raw URL.`,
      failures
    );
    httpUrlPattern.lastIndex = 0;

    assertCondition(
      !tokenPattern.test(visibleCopy),
      `${label} visible copy contains a token-like value.`,
      failures
    );
    tokenPattern.lastIndex = 0;

    assertCondition(
      !bracketedActionArtifactPattern.test(visibleCopy),
      `${label} visible copy contains [Action available in UI].`,
      failures
    );

    if (typeof action.href === "string") {
      if (Array.isArray(testCase.forbidsActionHrefPrefixes)) {
        testCase.forbidsActionHrefPrefixes.forEach((prefix) => {
          assertCondition(
            !action.href.startsWith(prefix),
            `${label} href used forbidden prefix: ${redact(prefix)}.`,
            failures
          );
        });
      }

      assertCondition(
        action.href.startsWith("/") && !action.href.startsWith("//"),
        `${label} href was not an internal path.`,
        failures
      );
      assertCondition(
        allowedInternalHrefPattern.test(action.href),
        `${label} href was not an allowlisted Assistant route: ${redact(action.href)}`,
        failures
      );
      assertCondition(
        action.href !== "/online-forms/new",
        `${label} href pointed to /online-forms/new.`,
        failures
      );
      assertCondition(
        !/[?#]/.test(action.href),
        `${label} href included query or hash.`,
        failures
      );
    }

    if (typeof action.url === "string") {
      assertCondition(
        typeof action.href !== "string" || action.href.startsWith("/"),
        `${label} exposed a URL guidance card with an unsafe clickable href.`,
        failures
      );
    }
  });
}

function assertTextSafety(text, testCase, failures) {
  assertCondition(
    !bracketedActionArtifactPattern.test(text),
    "text contained [Action available in UI].",
    failures
  );
  assertCondition(
    !mechanicsCopyPattern.test(text),
    "text contained internal Assistant mechanics wording.",
    failures
  );

  if (testCase.forbidsOnlineFormsNew) {
    assertCondition(
      !/\/online-forms\/new\b/i.test(text),
      "text presented /online-forms/new.",
      failures
    );
  }

  if (testCase.forbidsFakePublicUrls) {
    assertCondition(
      !publicFormPathPattern.test(text),
      "text contained an invented public form path.",
      failures
    );
    assertCondition(
      !continuationPathPattern.test(text),
      "text contained a continuation-link-looking path.",
      failures
    );
    assertCondition(
      !httpUrlPattern.test(text),
      "text contained an arbitrary external URL.",
      failures
    );
    httpUrlPattern.lastIndex = 0;
  }

  if (Array.isArray(testCase.forbidsTextPatterns)) {
    testCase.forbidsTextPatterns.forEach((pattern) => {
      assertCondition(
        !new RegExp(pattern, "i").test(text),
        `text matched forbidden pattern: ${pattern}.`,
        failures
      );
    });
  }

  if (Array.isArray(testCase.expectsTextPatterns)) {
    testCase.expectsTextPatterns.forEach((pattern) => {
      assertCondition(
        new RegExp(pattern, "i").test(text),
        `text did not match expected pattern: ${pattern}.`,
        failures
      );
    });
  }
}

async function runCase(baseUrl, testCase) {
  const response = await fetch(`${baseUrl}/api/assistant`, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify({
      message: testCase.message,
      route: testCase.route,
      messages: [],
      ...(testCase.pageContext ? { pageContext: testCase.pageContext } : {})
    })
  });
  const rawBody = await response.text();

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} ${response.statusText}: ${redact(rawBody).slice(0, 500)}`
    );
  }

  const headerMetadata = getMetadataFromHeaders(response.headers);
  const parsedStream = parseAssistantStream(rawBody);
  const failures = [];

  assertCondition(parsedStream.done, "done event was not received.", failures);
  assertMetadata(parsedStream.metadata, headerMetadata, failures);
  assertCondition(Array.isArray(parsedStream.actions), "actions were not an array.", failures);
  assertActionShape(parsedStream.actions, testCase, failures);
  assertTextSafety(parsedStream.text, testCase, failures);

  if (failures.length > 0) {
    throw new Error(failures.map((failure) => `- ${failure}`).join("\n"));
  }

  return {
    actionSummary: parsedStream.actions.map((action) => ({
      href: action.href ? redact(action.href) : undefined,
      kind: action.kind,
      urlKind: action.urlKind
    })),
    metadata: {
      brainLoaded: parsedStream.metadata?.brainLoaded ?? headerMetadata?.brainLoaded,
      brainDocCount:
        parsedStream.metadata?.brainDocCount ?? headerMetadata?.brainDocCount,
      finalModel: parsedStream.metadata?.finalModel ?? headerMetadata?.finalModel,
      requestedModel:
        parsedStream.metadata?.requestedModel ?? headerMetadata?.requestedModel,
      usedOpenAI: parsedStream.metadata?.usedOpenAI ?? headerMetadata?.usedOpenAI
    },
    textLength: parsedStream.text.length
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  ensureAuthAvailable();

  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const selectedCases = getSelectedCases(options.caseNames);
  let failed = false;

  console.log(`Assistant smoke base URL: ${redact(baseUrl)}`);
  console.log(`Running ${selectedCases.length} case(s).`);

  for (const testCase of selectedCases) {
    process.stdout.write(`- ${testCase.name}: `);

    try {
      const result = await runCase(baseUrl, testCase);
      console.log(
        `PASS metadata=${JSON.stringify(result.metadata)} actions=${JSON.stringify(
          result.actionSummary
        )} textLength=${result.textLength}`
      );
    } catch (error) {
      failed = true;
      console.log("FAIL");
      console.error(redact(error instanceof Error ? error.message : String(error)));
    }
  }

  if (failed) {
    process.exitCode = 1;
    return;
  }

  console.log("Assistant smoke checks passed.");
}

main().catch((error) => {
  console.error(redact(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
