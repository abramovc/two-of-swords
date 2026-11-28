import "server-only";

import type {
  AssistantAppSection,
  AssistantSafeContext
} from "@/modules/assistant/context";
import type { SafeRouteLinkKind } from "@/modules/assistant/route-links";

export type AssistantPageType =
  | "dashboard"
  | "applications_list"
  | "new_application"
  | "application_detail"
  | "documents_list"
  | "document_detail"
  | "online_forms_list"
  | "online_form_detail"
  | "merchants_list"
  | "merchant_detail";

export type AssistantProductArea =
  | "workspace"
  | "applications"
  | "documents"
  | "online_forms"
  | "merchants";

export type AssistantEntityType =
  | "application"
  | "document_collection"
  | "reusable_online_form"
  | "merchant";

export type AssistantPageNavigationTarget = {
  kind: SafeRouteLinkKind;
  when: string;
};

export type AssistantPageCapabilityContext = {
  pageType: AssistantPageType;
  routePattern: string;
  productArea: AssistantProductArea;
  entityType?: AssistantEntityType;
  capabilities: string[];
  availableActions: string[];
  unavailableActions: string[];
  terminology: string[];
  assistantGuidance: string[];
  sensitiveDataRules: string[];
  navTargets: AssistantPageNavigationTarget[];
};

const sharedSensitiveDataRules = [
  "never_expose_ssn_dob_bank_values_or_government_id",
  "never_expose_raw_documents_or_document_contents",
  "never_expose_raw_draftdata_or_autosavedata",
  "never_expose_raw_user_ids_or_unnecessary_user_emails",
  "never_expose_raw_middesk_or_hubspot_urls",
  "never_invent_urls_tokens_slugs_or_embed_code",
  "use_exact_links_only_when_runtime_page_tool_or_user_context_provides_them",
  "never_expose_raw_tool_payloads_or_secrets"
];

const pageCapabilityContexts = {
  dashboard: {
    pageType: "dashboard",
    routePattern: "/",
    productArea: "workspace",
    capabilities: [
      "pipeline_overview",
      "attention_queue_overview",
      "recent_application_movement",
      "navigation_to_applications",
      "direct_unsigned_application_creation"
    ],
    availableActions: [
      "open_applications_list",
      "create_unsigned_application_from_visible_start_control",
      "open_dashboard_metric_related_applications"
    ],
    unavailableActions: [
      "same_page_record_inspection",
      "today_only_exact_metrics_unless_tool_provides_them",
      "merchant_profile_management",
      "assistant_side_creation_or_status_changes"
    ],
    terminology: [
      "Dashboard is a workspace overview",
      "Application Status is the internal workflow dropdown",
      "Lifecycle Stage is merchant or public completion progress"
    ],
    assistantGuidance: [
      "Use route context and existing dashboard/application tools for exact supported metrics.",
      "For reusable online form creation, point to Online Forms and its New online form action.",
      "The Dashboard first-run and restart actions create an unsigned Application directly. Do not claim it exposes full record details."
    ],
    sensitiveDataRules: sharedSensitiveDataRules,
    navTargets: [
      {
        kind: "applications",
        when: "the user needs to review the application queue or attention items"
      },
      {
        kind: "new_application",
        when: "the user wants to start an application"
      }
    ]
  },
  applications: {
    pageType: "applications_list",
    routePattern: "/applications",
    productArea: "applications",
    entityType: "application",
    capabilities: [
      "applications_operational_queue",
      "quick_and_advanced_queue_filters",
      "application_status_column",
      "waiting_on_column",
      "assignee_column",
      "package_and_source_column",
      "document_count_and_status_indicators",
      "open_application_detail",
      "inline_copy_completion_or_continuation_link_when_visible"
    ],
    availableActions: [
      "refine_operational_queue_with_quick_or_advanced_filters",
      "filter_by_status_assignee_owner_waiting_on_package_source_or_documents",
      "open_application_row_or_card",
      "create_unsigned_application",
      "use_status_dropdown_in_product_ui",
      "copy_public_completion_link_from_product_ui_when_available"
    ],
    unavailableActions: [
      "assistant_side_status_change",
      "assistant_side_link_copy",
      "assistant_side_archive",
      "broad_arbitrary_application_search",
      "raw_application_data_inspection"
    ],
    terminology: [
      "Application Status is the internal workflow dropdown",
      "Owner is the durable relationship owner",
      "Assignee is current operational responsibility and is not interchangeable with Owner",
      "Waiting On identifies whether Two of Swords, the Merchant, or no one needs to act",
      "Application list is merchant-specific packet and submission queue",
      "Lifecycle Stage belongs to public or merchant completion progress, not the list status label",
      "Search Two of Swords is global cross-workspace search and navigation; Applications filters refine the current operational queue"
    ],
    assistantGuidance: [
      "For status questions, answer in Application Status terms and avoid routing to Online Forms unless the user asks about reusable forms.",
      "Use the page-owned filtered snapshot and active safe filter labels to explain what the user is currently viewing.",
      "For cross-workspace lookup, point to Search Two of Swords. For queue refinement, explain the Applications quick and advanced filters. Do not claim the assistant applied either.",
      "Copy Link remains an inline high-frequency row action when available; do not place it in the overflow menu.",
      "Use existing read-only tools for supported exact app summaries or counts.",
      "New application creates an unsigned Application directly. Create online form creates an unnamed reusable form directly; naming and setup happen in its workspace. Neither Start offers signature selection."
    ],
    sensitiveDataRules: sharedSensitiveDataRules,
    navTargets: [
      {
        kind: "applications",
        when: "the user needs the applications list"
      },
      {
        kind: "application",
        when: "a safe read-only tool returns a visible application id"
      },
      {
        kind: "new_application",
        when: "the user wants to create or start an application"
      }
    ]
  },
  new_application: {
    pageType: "new_application",
    routePattern: "/applications/new",
    productArea: "applications",
    entityType: "application",
    capabilities: ["compatibility_redirect_to_applications"],
    availableActions: ["open_applications", "open_online_forms"],
    unavailableActions: ["assistant_side_create_draft_packet_link_or_form"],
    terminology: ["The legacy launcher redirects to Applications"],
    assistantGuidance: [
      "Applications creates an unsigned Application with New application.",
      "Online Forms creates an unnamed reusable form with New online form.",
      "Neither Start action offers signature or package selection."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "do_not_invent_setup_field_values_or_generated_links_not_in_context"
    ],
    navTargets: [
      {
        kind: "applications",
        when: "the user needs to return to the applications queue"
      },
      {
        kind: "online_forms",
        when: "the user wants to review reusable online forms after creation"
      }
    ]
  },
  application_detail: {
    pageType: "application_detail",
    routePattern: "/applications/[id]",
    productArea: "applications",
    entityType: "application",
    capabilities: [
      "application_status_control",
      "lifecycle_stage_container",
      "application_sections_and_tabs",
      "requested_documents_section",
      "supporting_documents_section",
      "notes_and_activity_sections",
      "durable_owner_context",
      "assignee_and_waiting_on_controls",
      "operational_processor_and_gateway",
      "middesk_and_hubspot_visible_control_presence",
      "internal_pricing_section_when_visible",
      "bank_and_owner_sensitive_summary_areas",
      "copy_completion_or_continuation_link_when_visible"
    ],
    availableActions: [
      "review_application_status",
      "review_lifecycle_stage",
      "review_owner_assignee_and_waiting_on",
      "review_operational_details_in_admin",
      "open_overview_owners_bank_documents_internal_pricing_or_admin_tabs_when_visible",
      "review_requested_and_supporting_documents",
      "review_internal_pricing_section_when_visible",
      "use_product_ui_to_save_upload_download_copy_or_change_status"
    ],
    unavailableActions: [
      "assistant_side_submit",
      "assistant_side_save_edits",
      "assistant_side_upload_or_download_documents",
      "assistant_side_status_change",
      "assistant_side_responsibility_change",
      "assistant_side_operational_details_change",
      "assistant_side_link_copy",
      "assistant_side_sensitive_value_reveal",
      "raw_application_or_session_data_reading"
    ],
    terminology: [
      "Application Status is the internal workflow dropdown",
      "Lifecycle Stage is public or merchant completion progress",
      "Owner is durable relationship ownership; Assignee is current operational responsibility",
      "Waiting On is Two of Swords, Merchant, or none",
      "Operational Processor is separate from processorTarget",
      "Product is Payment Processing; processorTarget remains a separately labeled setup target",
      "Individual packet stages are Link available, Opened, In progress, Submitted",
      "Reusable online form continuation stages are Link available, Progress saved, Submitted"
    ],
    assistantGuidance: [
      "Use the current application id from safe route context when a read-only tool needs the scoped record.",
      "Explain Lifecycle Stage separately from Application Status.",
      "Use server-derived permission facts when explaining whether the current user can reassign, update Waiting On, or edit operational details.",
      "Explain only Middesk and HubSpot presence or visible Open-control state; never expose their raw URLs.",
      "Reference visible sections by capability only; do not invent exact field values.",
      "Pricing sections on Application detail are internal Two of Swords review surfaces. Merchant/public pricing visibility must come from an explicit read-model visibility fact or explicit public-route context, not from internal pricing configuration."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "sensitive_owner_and_bank_information_may_have_presence_only_summaries",
      "middesk_and_hubspot_urls_are_presence_only_in_assistant_context",
      "do_not_expose_pricing_payloads_or_raw_pricing_values",
      "do_not_invent_document_filenames_or_expose_them_without_page_or_tool_context"
    ],
    navTargets: [
      {
        kind: "application",
        when: "the user needs to stay on or return to the current application detail page"
      },
      {
        kind: "applications",
        when: "the user needs the broader applications queue"
      }
    ]
  },
  documents: {
    pageType: "documents_list",
    routePattern: "/documents",
    productArea: "documents",
    entityType: "document_collection",
    capabilities: [
      "document_collections_list",
      "document_status_filters",
      "visible_document_request_chips",
      "open_document_workspace",
      "open_related_application",
      "page_visible_document_actions"
    ],
    availableActions: [
      "search_document_collections_visible_on_page",
      "filter_by_document_status_product_type_source_or_owner",
      "open_document_workspace_row_or_card",
      "open_related_application_link",
      "use_visible_document_controls_when_enabled"
    ],
    unavailableActions: [
      "assistant_side_document_request_creation",
      "assistant_side_upload_or_download_documents",
      "assistant_side_link_copy",
      "hidden_document_request_lookup",
      "raw_document_contents_or_storage_paths"
    ],
    terminology: [
      "Documents is the first-class workspace for document collection work",
      "Document rows are application-backed document workspaces",
      "Visible request names and safe filenames may be used when page context provides them"
    ],
    assistantGuidance: [
      "Use rich page context for visible document rows, request names, statuses, and disabled actions.",
      "If document details are not in page context, route to the relevant document workspace instead of inventing request state.",
      "Do not claim to upload, download, copy, reissue, or request documents from chat."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "safe_display_filenames_may_be_used_when_page_context_provides_them",
      "do_not_expose_raw_document_contents_private_storage_paths_or_hidden_payloads"
    ],
    navTargets: [
      {
        kind: "applications",
        when: "the user needs the related application behind document collection"
      }
    ]
  },
  document_detail: {
    pageType: "document_detail",
    routePattern: "/documents/[id]",
    productArea: "documents",
    entityType: "document_collection",
    capabilities: [
      "document_workspace",
      "active_document_tab",
      "merchant_request_link_controls_when_visible",
      "additional_request_rows",
      "internal_supporting_documents",
      "safe_display_filenames",
      "download_controls_when_visible",
      "open_related_application_or_merchant"
    ],
    availableActions: [
      "review_visible_request_names_statuses_and_files",
      "switch_document_workspace_tabs",
      "use_product_ui_to_upload_copy_reissue_download_or_edit_when_visible",
      "open_related_application_or_merchant_links"
    ],
    unavailableActions: [
      "assistant_side_document_upload",
      "assistant_side_link_reissue_or_copy",
      "assistant_side_download",
      "hidden_document_read_model_queries",
      "raw_document_contents_or_private_storage_paths"
    ],
    terminology: [
      "Document workspace is application-backed",
      "Additional Requests are document requests sent after or alongside application collection",
      "Internal Documents are supporting files uploaded by internal users"
    ],
    assistantGuidance: [
      "Use the active tab, visible request rows, safe filenames, and visible disabled reasons from rich page context.",
      "If exact upload link context is present in page context, explain what the link does; otherwise route to Copy upload link or Reissue link controls.",
      "Do not infer non-visible document request state before the Documents read model exists."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "safe_display_filenames_may_be_used_when_page_context_provides_them",
      "do_not_expose_raw_document_contents_private_storage_paths_or_hidden_payloads"
    ],
    navTargets: [
      {
        kind: "applications",
        when: "the user needs the related application detail page"
      }
    ]
  },
  online_forms: {
    pageType: "online_forms_list",
    routePattern: "/online-forms",
    productArea: "online_forms",
    entityType: "reusable_online_form",
    capabilities: [
      "reusable_online_forms_list",
      "search_and_filter_forms",
      "status_tabs",
      "package_filter",
      "open_online_form_detail",
      "direct_unnamed_online_form_creation",
      "publish_or_copy_link_controls_when_visible"
    ],
    availableActions: [
      "search_forms_visible_on_page",
      "filter_by_status_or_package",
      "open_online_form_row_or_card",
      "create_unnamed_online_form",
      "use_product_ui_to_publish_or_copy_link_when_visible"
    ],
    unavailableActions: [
      "assistant_side_publish",
      "assistant_side_pause_or_resume",
      "assistant_side_public_link_copy",
      "raw_public_slug_or_token_exposure",
      "raw_submission_data_reading",
      "broad_arbitrary_online_form_search"
    ],
    terminology: [
      "Online Forms are reusable public intake sources",
      "Online Forms creates unnamed reusable drafts with New online form",
      "Reusable form completion stages are Link available, Progress saved, Submitted"
    ],
    assistantGuidance: [
      "For hosting or website questions, explain reusable online forms and point to Online Forms when creation is needed.",
      "Do not confuse reusable online forms with individual merchant packets.",
      "Mention publish and copy controls only as product UI affordances."
    ],
    sensitiveDataRules: sharedSensitiveDataRules,
    navTargets: [
      {
        kind: "online_forms",
        when: "the user needs the online forms list"
      },
      {
        kind: "online_form",
        when: "a safe read-only tool returns a visible online form id"
      },
      {
        kind: "create_online_form",
        when: "the user wants to create a reusable online form"
      }
    ]
  },
  online_form_detail: {
    pageType: "online_form_detail",
    routePattern: "/online-forms/[id]",
    productArea: "online_forms",
    entityType: "reusable_online_form",
    capabilities: [
      "public_link_and_embed_controls",
      "utm_defaults_section",
      "requested_documents_configuration",
      "submissions_summary_when_published",
      "form_collection_setup",
      "activity_timeline",
      "record_card",
      "internal_fiserv_pricing_section_when_visible"
    ],
    availableActions: [
      "review_public_link_embed_controls",
      "add_edit_or_remove_utm_defaults_in_product_ui",
      "add_edit_or_remove_requested_documents_in_product_ui",
      "review_submissions_summary",
      "review_form_setup_record_and_activity",
      "save_internal_fiserv_pricing_in_product_ui_when_visible",
      "use_product_ui_to_publish_pause_resume_copy_or_embed_when_visible"
    ],
    unavailableActions: [
      "assistant_side_publish",
      "assistant_side_link_or_embed_copy",
      "assistant_side_save_utm_defaults",
      "assistant_side_save_pricing",
      "assistant_side_save_document_requests",
      "raw_individual_submission_viewing",
      "raw_public_slug_or_token_exposure",
      "raw_pricing_payload_exposure"
    ],
    terminology: [
      "Online form detail is for one reusable online form",
      "UTM defaults apply to copied shared or embedded public links",
      "Fiserv pricing on Online Form detail is an internal Two of Swords management surface",
      "Submissions are managed as applications after intake"
    ],
    assistantGuidance: [
      "Use the current online form id from safe route context when an existing read-only tool needs the scoped form.",
      "For UTM questions, point to the UTM defaults section and make clear the assistant cannot save changes.",
      "For pricing questions, distinguish internal Online Form pricing configuration from merchant/public pricing visibility. Merchant/public visibility must come from an explicit read-model visibility fact or explicit public-route context.",
      "If exact public link or embed context is missing, point users to protected UI controls such as Copy link or Copy embed."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "do_not_invent_public_form_urls_slugs_or_embed_code",
      "do_not_expose_raw_submission_data",
      "do_not_expose_pricing_payloads_or_raw_pricing_values"
    ],
    navTargets: [
      {
        kind: "online_form",
        when: "the user needs to stay on or return to the current online form detail page"
      },
      {
        kind: "online_forms",
        when: "the user needs the broader online forms list"
      },
      {
        kind: "create_online_form",
        when: "the user wants to create another reusable online form"
      }
    ]
  },
  merchants: {
    pageType: "merchants_list",
    routePattern: "/merchants",
    productArea: "merchants",
    entityType: "merchant",
    capabilities: [
      "merchant_records_table",
      "merchant_status_placeholder",
      "contact_column",
      "products_column_placeholder",
      "volume_column_placeholder",
      "visible_search_and_filter_controls",
      "disabled_export_and_add_controls"
    ],
    availableActions: [
      "review_existing_merchant_rows",
      "use_visible_search_and_filter_state_from_page_context",
      "see_that_add_and_export_controls_are_present_but_disabled"
    ],
    unavailableActions: [
      "add_merchant",
      "merchant_export",
      "merchant_detail_navigation",
      "merchant_product_status_or_volume_management",
      "merchant_profile_read_tools"
    ],
    terminology: [
      "Merchants are records created through Application Packet intake",
      "Merchant product access status and volume are deferred placeholders on this page"
    ],
    assistantGuidance: [
      "Use visible search and filter state from rich page context when present.",
      "Explain unavailable merchant controls plainly and do not invent working add, export, or hidden detail behavior.",
      "For new intake, point users to Applications and its New application action rather than Add merchant.",
      "Do not use page context as merchant profile data."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "do_not_expose_raw_merchant_profile_data",
      "do_not_claim_merchant_export_is_available"
    ],
    navTargets: [
      {
        kind: "new_application",
        when: "the user wants to start intake that may later create merchant records"
      },
      {
        kind: "applications",
        when: "the user needs the application intake queue behind merchant creation"
      }
    ]
  },
  merchant_detail: {
    pageType: "merchant_detail",
    routePattern: "/merchants/[id]",
    productArea: "merchants",
    entityType: "merchant",
    capabilities: [
      "merchant_record_detail",
      "merchant_tabs",
      "linked_applications",
      "merchant_contact_summary",
      "coming_later_merchant_surfaces",
      "open_current_application"
    ],
    availableActions: [
      "review_visible_merchant_profile_fields",
      "review_linked_applications",
      "open_current_or_linked_application",
      "start_application_from_product_ui"
    ],
    unavailableActions: [
      "assistant_side_merchant_edit",
      "assistant_side_campaign_add",
      "merchant_native_documents_until_implemented",
      "residuals_or_campaigns_until_modeled",
      "merchant_product_model_management"
    ],
    terminology: [
      "Merchants are durable records created or linked through Application workflow",
      "Merchant detail can show linked application context",
      "Merchant-native Documents, Residuals, Campaigns, and active product modeling may be visible as deferred surfaces"
    ],
    assistantGuidance: [
      "Use visible merchant contact values when page context provides them.",
      "Respect visible coming-later states instead of inventing merchant-native document, residual, campaign, or product capabilities.",
      "For new intake from a merchant, route to Applications or explain the visible direct Start application control."
    ],
    sensitiveDataRules: [
      ...sharedSensitiveDataRules,
      "merchant_email_phone_and_website_may_be_used_when_visibly_provided",
      "do_not_expose_hidden_merchant_profile_payloads"
    ],
    navTargets: [
      {
        kind: "new_application",
        when: "the user wants to start a new application for the merchant"
      },
      {
        kind: "applications",
        when: "the user needs the applications workspace for linked application work"
      }
    ]
  }
} satisfies Record<Exclude<AssistantAppSection, "unknown">, AssistantPageCapabilityContext>;

export function getAssistantPageContext(safeContext: AssistantSafeContext) {
  if (safeContext.section === "unknown") {
    return null;
  }

  return pageCapabilityContexts[safeContext.section];
}

function formatList(values: string[]) {
  return values.join(", ");
}

function formatNavigationTarget(target: AssistantPageNavigationTarget) {
  return `${target.kind} when ${target.when}`;
}

function formatScopedRouteContext(
  context: AssistantPageCapabilityContext,
  safeContext: AssistantSafeContext
) {
  if (context.pageType === "application_detail") {
    return safeContext.applicationId
      ? "Scoped route id: current application id is available from safe route context."
      : "Scoped route id: application detail route, but no safe application id was available.";
  }

  if (context.pageType === "online_form_detail") {
    return safeContext.onlineFormId
      ? "Scoped route id: current online form id is available from safe route context."
      : "Scoped route id: online form detail route, but no safe online form id was available.";
  }

  return "";
}

export function formatAssistantPageContextForPrompt({
  contract,
  safeContext
}: {
  contract: AssistantPageCapabilityContext;
  safeContext: AssistantSafeContext;
}) {
  return [
    `Page type: ${contract.pageType}`,
    `Route pattern: ${contract.routePattern}`,
    `Product area: ${contract.productArea}`,
    contract.entityType ? `Entity type: ${contract.entityType}` : "",
    formatScopedRouteContext(contract, safeContext),
    `Safe capabilities: ${formatList(contract.capabilities)}`,
    `Available product UI actions: ${formatList(contract.availableActions)}`,
    `Unavailable or deferred actions: ${formatList(contract.unavailableActions)}`,
    `Product terminology: ${contract.terminology.join(" ")}`,
    `Assistant guidance: ${contract.assistantGuidance.join(" ")}`,
    `Sensitive data rules: ${formatList(contract.sensitiveDataRules)}`,
    `Safe navigation targets: ${contract.navTargets
      .map(formatNavigationTarget)
      .join("; ")}`,
    "This page capability context is read-only metadata. It does not include raw records, raw form values, public links, tokens, document contents, pricing payloads, or sensitive values.",
    "Visible product UI actions are for explaining the UI only; do not claim to perform them.",
    "Assistant action cards remain navigation-only and must come from the safe route/action allowlist."
  ]
    .filter(Boolean)
    .join("\n");
}
