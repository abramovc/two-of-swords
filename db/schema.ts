import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
};

export const applicationStatus = pgEnum("application_status", [
  "draft",
  "in_progress",
  "submitted",
  "in_review",
  "needs_information",
  "pending",
  "approved",
  "declined",
  "boarded",
  "live",
  "dormant",
  "closed"
]);

export const onlineFormStatus = pgEnum("online_form_status", [
  "draft",
  "published",
  "archived"
]);

export const publicSubmissionSessionStatus = pgEnum(
  "public_submission_session_status",
  [
    "initialized",
    "opened",
    "email_captured",
    "in_progress",
    "submitted",
    "converted",
    "abandoned",
    "archived"
  ]
);

export const documentRequestRequirementLevel = pgEnum(
  "document_request_requirement_level",
  ["requested", "required"]
);

export const documentRequestRowSource = pgEnum("document_request_row_source", [
  "package_default",
  "agent_added",
  "supporting_other"
]);

export const documentRequestRowStatus = pgEnum("document_request_row_status", [
  "active",
  "removed"
]);

export const documentUploadActorType = pgEnum("document_upload_actor_type", [
  "merchant",
  "internal_user",
  "system"
]);

export const publicDocumentUploadLinkStatus = pgEnum(
  "public_document_upload_link_status",
  ["active", "submitted", "revoked"]
);

export const documentRequestRoundStatus = pgEnum(
  "document_request_round_status",
  ["draft", "active", "submitted", "cancelled", "expired"]
);

export const documentRequestRoundItemStatus = pgEnum(
  "document_request_round_item_status",
  ["active", "removed"]
);

export const organizationMembershipRole = pgEnum(
  "organization_membership_role",
  ["admin", "standard"]
);

export const organizationMembershipStatus = pgEnum(
  "organization_membership_status",
  ["invited", "active", "disabled"]
);

export const applicationWaitingOn = pgEnum("application_waiting_on", [
  "payline",
  "merchant"
]);

export const applicationResponsibilityType = pgEnum(
  "application_responsibility_type",
  ["owner", "assignee", "waiting_on"]
);

export const applicationSensitiveDataAccessResult = pgEnum(
  "application_sensitive_data_access_result",
  ["revealed", "partially_revealed", "unavailable"]
);

export const applicationSigningCeremonyStatus = pgEnum(
  "application_signing_ceremony_status",
  [
    "signed_pending_finalization",
    "finalized",
    "finalization_failed",
    "voided",
    "superseded"
  ]
);

export const applicationSigningInputSnapshotStatus = pgEnum(
  "application_signing_input_snapshot_status",
  ["building", "active", "invalidated", "failed"]
);

export const applicationSigningInputProtectedValueKey = pgEnum(
  "application_signing_input_protected_value_key",
  [
    "owner_0_date_of_birth",
    "owner_0_ssn",
    "bank_name",
    "bank_account_type",
    "bank_routing_number",
    "bank_account_number"
  ]
);

export const applicationSignerAuthority = pgEnum(
  "application_signer_authority",
  ["owner", "authorized_officer", "authorized_representative", "other"]
);

export const applicationFinalArtifactStatus = pgEnum(
  "application_final_artifact_status",
  [
    "finalizing",
    "finalized",
    "finalization_failed",
    "voided",
    "superseded"
  ]
);

export const applicationFinalArtifactObjectKind = pgEnum(
  "application_final_artifact_object_kind",
  ["signed_pdf", "esignature_certificate"]
);

export const applicationFinalArtifactObjectStatus = pgEnum(
  "application_final_artifact_object_status",
  ["stored", "upload_failed", "deleted"]
);

export const applicationFinalizationAttemptStatus = pgEnum(
  "application_finalization_attempt_status",
  ["started", "succeeded", "failed"]
);

export type IndividualPacketSetupSnapshot = {
  applicationAccessContractVersion?: 1;
  fiservApplicationFieldContractVersion?: 2 | 3;
  sourceType: "individual_packet";
  sourceLabel: string;
  productType: string;
  packetPackage: string;
  processorTarget?: string | null;
  signatureRequired?: boolean | null;
  assignedAgent?: {
    name?: string | null;
    email?: string | null;
  };
  recipientSigner?: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  };
  pricing?: {
    pricingMode?: string | null;
    selectedPricingTemplateKey?: string | null;
    modifiedFromTemplate?: boolean;
    pricingData?: Record<string, string | null>;
  };
  business?: Record<string, string | null>;
  processing?: Record<string, string | null>;
  sourceMetadata?: {
    createdFrom: "applications_new" | "applications_detail" | "online_form" | "partner_api";
    mode: "individual_packet";
    onlineApplicationFormId?: string;
    formVersion?: number;
    formSlug?: string;
  };
};

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id"),
    email: text("email").notNull(),
    name: text("name"),
    ...timestamps
  },
  (table) => [
    uniqueIndex("users_clerk_user_id_idx").on(table.clerkUserId),
    uniqueIndex("users_email_idx").on(table.email)
  ]
);

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ...timestamps
  },
  (table) => [uniqueIndex("organizations_slug_idx").on(table.slug)]
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: organizationMembershipRole("role").notNull().default("standard"),
    status: organizationMembershipStatus("status").notNull().default("invited"),
    canApproveResiduals: boolean("can_approve_residuals").notNull().default(false),
    bonusEligible: boolean("bonus_eligible").notNull().default(false),
    canRevealSensitiveData: boolean("can_reveal_sensitive_data")
      .notNull()
      .default(false),
    // Future-forward membership milestones, never inferred from current status.
    invitationConfirmedAt: timestamp("invitation_confirmed_at", { withTimezone: true }),
    invitationConfirmedByUserId: uuid("invitation_confirmed_by_user_id"),
    invitationProviderId: text("invitation_provider_id"),
    firstJoinedAt: timestamp("first_joined_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    uniqueIndex("organization_memberships_org_user_idx").on(
      table.organizationId,
      table.userId
    ),
    index("organization_memberships_user_idx").on(table.userId),
    uniqueIndex("organization_memberships_invitation_provider_idx").on(table.invitationProviderId),
    check("organization_memberships_invitation_receipt_check", sql`
      (${table.invitationConfirmedAt} is null and ${table.invitationConfirmedByUserId} is null and ${table.invitationProviderId} is null)
      or (${table.invitationConfirmedAt} is not null and ${table.invitationConfirmedByUserId} is not null
        and ${table.invitationProviderId} is not null and length(btrim(${table.invitationProviderId})) > 0)
    `)
  ]
);

// Partner pilot authority is separate from internal memberships and website intake.
export const partnerEnvironment = pgEnum("partner_environment", ["sandbox", "production"]);
export const partnerCapability = pgEnum("partner_capability", [
  "applications:create", "applications:read", "applications:handoff:reissue",
  "applications:eligible-users:read"
]);
export const partnerBindings = pgTable("partner_bindings", {
  id: uuid("id").defaultRandom().primaryKey(),
  environment: partnerEnvironment("environment").notNull(),
  clerkIssuer: text("clerk_issuer").notNull(),
  clerkOrganizationId: text("clerk_organization_id").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  enabled: boolean("enabled").notNull().default(false),
  productionApprovedAt: timestamp("production_approved_at", { withTimezone: true }),
  productionApprovedByUserId: uuid("production_approved_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  ...timestamps
}, (t) => [
  uniqueIndex("partner_bindings_provider_scope_idx").on(t.environment, t.clerkIssuer, t.clerkOrganizationId),
  uniqueIndex("partner_bindings_tenant_scope_idx").on(t.environment, t.organizationId),
  check("partner_bindings_subject_check", sql`${t.clerkOrganizationId} ~ '^org_[a-zA-Z0-9]+$'`),
  check("partner_bindings_issuer_check", sql`${t.clerkIssuer} ~ '^https://[a-zA-Z0-9.-]+$'`),
  check("partner_bindings_approval_check", sql`(${t.productionApprovedAt} is null) = (${t.productionApprovedByUserId} is null)`)
]);
export const partnerCallers = pgTable("partner_callers", {
  id: uuid("id").defaultRandom().primaryKey(),
  bindingId: uuid("binding_id").notNull().references(() => partnerBindings.id, { onDelete: "restrict" }),
  enabled: boolean("enabled").notNull().default(false),
  capabilities: partnerCapability("capabilities").array().notNull().default(sql`'{}'::partner_capability[]`),
  ...timestamps
});
export const partnerEngineerAdmissions = pgTable("partner_engineer_admissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  bindingId: uuid("binding_id").notNull().references(() => partnerBindings.id, { onDelete: "restrict" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  enabled: boolean("enabled").notNull().default(false),
  ...timestamps
}, (t) => [uniqueIndex("partner_engineer_admissions_scope_idx").on(t.bindingId, t.userId)]);
export const partnerInspectionGrants = pgTable("partner_inspection_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  actorUserId: uuid("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  enabled: boolean("enabled").notNull().default(false),
  ...timestamps
}, (t) => [uniqueIndex("partner_inspection_grants_actor_target_idx").on(t.actorUserId, t.callerId)]);

// Production principals are not Sandbox login users. Never synthesize a Clerk user.
export const partnerPrincipals = pgTable("partner_principals", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceIssuer: text("source_issuer").notNull(),
  sourceUserId: uuid("source_user_id").notNull(),
  sourceClerkUserId: text("source_clerk_user_id").notNull(),
  ...timestamps
}, t => [uniqueIndex("partner_principals_source_idx").on(t.sourceIssuer, t.sourceUserId),
  uniqueIndex("partner_principals_subject_idx").on(t.sourceIssuer, t.sourceClerkUserId)]);
export const partnerPersonalIntegrations = pgTable("partner_personal_integrations", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerPrincipalId: uuid("owner_principal_id").notNull().references(() => partnerPrincipals.id, { onDelete: "restrict" }),
  environment: partnerEnvironment("environment").notNull(),
  clerkIssuer: text("clerk_issuer").notNull(),
  correlationId: uuid("correlation_id").defaultRandom().notNull(),
  state: text("state").notNull().default("reserved"),
  callerId: uuid("caller_id").references(() => partnerCallers.id, { onDelete: "restrict" }),
  ...timestamps
}, t => [uniqueIndex("partner_personal_owner_idx").on(t.ownerPrincipalId, t.environment, t.clerkIssuer),
  uniqueIndex("partner_personal_caller_idx").on(t.callerId),
  check("partner_personal_state_check", sql`${t.state} in ('reserved', 'pending', 'ready')`),
  check("partner_personal_ready_check", sql`(${t.state} = 'ready') = (${t.callerId} is not null)`)]);
export const partnerPersonalGrants = pgTable("partner_personal_grants", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "restrict" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  ...timestamps
}, t => [check("partner_personal_grant_pair", sql`(${t.approvedAt} is null) = (${t.approvedByUserId} is null)`)]);
export const partnerPersonalGrantEvents = pgTable("partner_personal_grant_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
  action: text("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
export const partnerServiceNonces = pgTable("partner_service_nonces", {
  nonce: text("nonce").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull()
});

// Nonsecret issuance/revocation evidence. Provider secrets never enter this ledger.
export const partnerCredentialOperations = pgTable("partner_credential_operations", {
  name: varchar("name", { length: 100 }),
  id: uuid("id").primaryKey(),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
  actorPrincipalId: uuid("actor_principal_id").references(() => partnerPrincipals.id, { onDelete: "restrict" }),
  clerkActorId: text("clerk_actor_id").notNull(),
  environment: partnerEnvironment("environment").notNull(),
  clerkIssuer: text("clerk_issuer").notNull(),
  subject: text("subject").notNull(),
  scopes: partnerCapability("scopes").array().notNull(),
  predecessorKeyId: text("predecessor_key_id"),
  providerKeyId: text("provider_key_id"),
  state: text("state").notNull().default("reserved"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  revokeRequestedAt: timestamp("revoke_requested_at", { withTimezone: true }),
  revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  revokedByPrincipalId: uuid("revoked_by_principal_id").references(() => partnerPrincipals.id, { onDelete: "restrict" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  ...timestamps
}, (t) => [
  check("partner_credential_actor_check", sql`num_nonnulls(${t.actorUserId}, ${t.actorPrincipalId}) = 1`),
  uniqueIndex("partner_credential_provider_key_idx").on(t.clerkIssuer, t.providerKeyId),
  uniqueIndex("partner_credential_unresolved_idx").on(t.callerId).where(sql`${t.deliveredAt} is null and ${t.state} not in ('revoked', 'abandoned')`),
  index("partner_credential_caller_created_idx").on(t.callerId, t.createdAt),
  check("partner_credential_state_check", sql`${t.state} in ('reserved', 'pending', 'abandoned', 'issued', 'delivered', 'revoking', 'revoked')`),
  check("partner_credential_key_check", sql`(${t.state} in ('reserved', 'pending', 'abandoned') and ${t.providerKeyId} is null) or (${t.state} not in ('reserved', 'pending', 'abandoned') and ${t.providerKeyId} is not null)`),
  check("partner_credential_delivery_check", sql`${t.state} <> 'delivered' or ${t.deliveredAt} is not null`),
  check("partner_credential_revoke_check", sql`num_nonnulls(${t.revokedByUserId}, ${t.revokedByPrincipalId}) = case when ${t.revokeRequestedAt} is null then 0 else 1 end
    and (${t.state} not in ('revoking', 'revoked') or ${t.revokeRequestedAt} is not null)
    and (${t.state} <> 'revoked' or ${t.revokedAt} is not null)`)
]);

// Application-specific grants, not credential storage. Clerk verifies keys;
// multiple stable callers may share a Clerk Organization. Disable, never rebind,
// an issued caller identity. A replacement credential retains the same caller.
export const opportunityIntakeCallers = pgTable("opportunity_intake_callers", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  clerkOrganizationId: text("clerk_organization_id").notNull(),
  source: text("source").notNull().default("payline_website"),
  enabled: boolean("enabled").notNull().default(false),
  ...timestamps
}, (table) => [
  uniqueIndex("opportunity_intake_callers_scope_idx").on(table.organizationId, table.id),
  check("opportunity_intake_callers_source_check", sql`${table.source} = 'payline_website'`),
  check("opportunity_intake_callers_subject_check", sql`${table.clerkOrganizationId} ~ '^org_[a-zA-Z0-9]+$'`)
]);

// Opportunity is its own durable pre-Application record and creation receipt.
export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    createdByUserId: uuid("created_by_user_id"),
    createdByIntakeCallerId: uuid("created_by_intake_caller_id"),
    ownerUserId: uuid("owner_user_id"),
    assigneeUserId: uuid("assignee_user_id"),
    source: text("source").notNull().default("internal_manual"),
    startOperationId: uuid("start_operation_id").notNull(),
    // Immutable creation input is also the receipt's payload binding. Later
    // field editing must not reinterpret a retry as a new create or overwrite.
    intake: jsonb("intake").$type<Record<string, string>>().notNull().default({}),
    upstreamAutocomplete: jsonb("upstream_autocomplete").$type<import("@/modules/opportunities/api-intake").UpstreamAutocomplete | null>(),
    internalAutocomplete: jsonb("internal_autocomplete").$type<import("@/modules/opportunities/correlation").BusinessCorrelation | null>(),
    workingState: jsonb("working_state").$type<import("@/modules/opportunities/working-state").OpportunityWorkingState>().notNull().default({ fields: {} }),
    workingRevision: integer("working_revision").notNull().default(0),
    researchSettledAt: timestamp("research_settled_at", { withTimezone: true }),
    status: text("status").notNull().default("new"),
    waitingOn: text("waiting_on").notNull().default("payline"),
    closureReason: text("closure_reason"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    operationalRevision: integer("operational_revision").notNull().default(0),
    linkedApplicationId: uuid("linked_application_id"),
    ...timestamps
  },
  (table) => [
    uniqueIndex("opportunities_start_intent_idx").on(
      table.organizationId, table.createdByUserId, table.startOperationId
    ),
    uniqueIndex("opportunities_machine_intent_idx").on(
      table.organizationId, table.createdByIntakeCallerId, table.startOperationId
    ),
    foreignKey({
      name: "opportunities_intake_caller_scope_fk",
      columns: [table.organizationId, table.createdByIntakeCallerId],
      foreignColumns: [opportunityIntakeCallers.organizationId, opportunityIntakeCallers.id]
    }).onDelete("restrict"),
    check("opportunities_creation_actor_check", sql`
      (${table.createdByUserId} is not null and ${table.createdByIntakeCallerId} is null and ${table.source} = 'internal_manual' and ${table.upstreamAutocomplete} is null)
      or (${table.createdByUserId} is null and ${table.createdByIntakeCallerId} is not null and ${table.source} = 'payline_website'
        and ${table.upstreamAutocomplete} is not null and jsonb_typeof(${table.upstreamAutocomplete}) in ('object', 'null'))
    `),
    uniqueIndex("opportunities_id_organization_idx").on(table.id, table.organizationId),
    index("opportunities_org_owner_idx").on(table.organizationId, table.ownerUserId),
    index("opportunities_org_assignee_idx").on(table.organizationId, table.assigneeUserId),
    index("opportunities_org_archive_activity_idx").on(table.organizationId, table.archivedAt, table.updatedAt.desc()),
    foreignKey({
      name: "opportunities_creator_membership_fk",
      columns: [table.organizationId, table.createdByUserId],
      foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
    }).onDelete("restrict"),
    foreignKey({
      name: "opportunities_owner_membership_fk",
      columns: [table.organizationId, table.ownerUserId],
      foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
    }).onDelete("restrict"),
    foreignKey({
      name: "opportunities_assignee_membership_fk",
      columns: [table.organizationId, table.assigneeUserId],
      foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId]
    }).onDelete("restrict"),
    check("opportunities_intake_object_check", sql`jsonb_typeof(${table.intake}) = 'object'`),
    check("opportunities_internal_autocomplete_check", sql`${table.internalAutocomplete} is null or
      (${table.createdByUserId} is not null and ${table.source} = 'internal_manual'
       and jsonb_typeof(${table.internalAutocomplete}) = 'object'
       and jsonb_typeof(${table.internalAutocomplete}->'candidateReference') = 'string'
       and length(${table.internalAutocomplete}->>'candidateReference') between 1 and 256
       and jsonb_typeof(${table.internalAutocomplete}->'selectedCandidate') = 'object'
       and jsonb_typeof(${table.internalAutocomplete}->'selectedCandidate'->'name') = 'string'
       and length(${table.internalAutocomplete}->'selectedCandidate'->>'name') between 1 and 2000) is true`),
    check("opportunities_working_state_object_check", sql`jsonb_typeof(${table.workingState}) = 'object' and ${table.workingState} ? 'fields' and jsonb_typeof(${table.workingState}->'fields') = 'object'`),
    check("opportunities_working_revision_check", sql`${table.workingRevision} >= 0`),
    check("opportunities_operational_revision_check", sql`${table.operationalRevision} >= 0`),
    uniqueIndex("opportunities_linked_application_idx").on(table.linkedApplicationId),
    foreignKey({
      name: "opportunities_application_scope_fk",
      columns: [table.linkedApplicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    }).onDelete("restrict"),
    check("opportunities_application_link_check", sql`(${table.linkedApplicationId} is not null) = (${table.status} = 'application_created')`),
    check("opportunities_lifecycle_check", sql`
      (${table.status} in ('new', 'researching', 'follow_up')
        and ${table.waitingOn} in ('merchant', 'payline', 'none') and ${table.closureReason} is null)
      or (${table.status} = 'closed' and ${table.waitingOn} = 'none'
        and ${table.closureReason} is not null
        and ${table.closureReason} in ('Low quality', 'Likely fraud', 'Not a fit', 'Duplicate', 'Other'))
      or (${table.status} = 'application_created' and ${table.waitingOn} = 'application' and ${table.closureReason} is null)
    `)
  ]
);

// One logical Business Enrichment execution per Opportunity.
export const opportunityBusinessEnrichments = pgTable("opportunity_business_enrichments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  opportunityId: uuid("opportunity_id").notNull(),
  account: text("account").notNull(),
  environment: text("environment").notNull(),
  input: jsonb("input").$type<import("@/modules/opportunities/enrichment-provider").EnrichmentInput>().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  businessId: uuid("business_id"),
  orderId: uuid("order_id"),
  providerStatus: text("provider_status"),
  outcome: text("outcome").$type<import("@/modules/opportunities/enrichment-view").EnrichmentOutcome>().notNull().default("reserved"),
  diagnostic: text("diagnostic"),
  checkId: uuid("check_id"),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  webhookGeneration: bigint("webhook_generation", { mode: "bigint" }).notNull().default(sql`0`),
  webhookHandledGeneration: bigint("webhook_handled_generation", { mode: "bigint" }).notNull().default(sql`0`),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  evidence: jsonb("evidence").$type<import("@/modules/opportunities/enrichment-view").EnrichmentEvidence>(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  ...timestamps
}, (table) => [
  uniqueIndex("opportunity_be_opportunity_idx").on(table.opportunityId),
  uniqueIndex("opportunity_be_business_idx").on(table.account, table.environment, table.businessId),
  uniqueIndex("opportunity_be_order_idx").on(table.account, table.environment, table.orderId),
  foreignKey({ name: "opportunity_be_scope_fk", columns: [table.opportunityId, table.organizationId],
    foreignColumns: [opportunities.id, opportunities.organizationId] }).onDelete("cascade"),
  check("opportunity_be_target_check", sql`${table.account} = 'payline-data' and ${table.environment} in ('sandbox', 'live')`),
  check("opportunity_be_input_check", sql`jsonb_typeof(${table.input}) = 'object' and
    (${table.input} ?& array['candidateReference', 'name', 'address']) and
    (${table.input} - array['candidateReference', 'name', 'address']) = '{}'::jsonb and
    jsonb_typeof(${table.input}->'candidateReference') = 'string' and
    jsonb_typeof(${table.input}->'name') = 'string' and jsonb_typeof(${table.input}->'address') = 'string'`),
  check("opportunity_be_outcome_check", sql`${table.outcome} in ('reserved','uncertain','pending','completed','partial','no_result','failed','suppressed')`),
  check("opportunity_be_identity_check", sql`(${table.orderId} is null or ${table.businessId} is not null) and
    (${table.businessId} is null or ${table.startedAt} is not null)`),
  check("opportunity_be_publication_check", sql`(${table.evidence} is null) = (${table.publishedAt} is null) and
    (${table.publishedAt} is null or (${table.businessId} is not null and ${table.orderId} is not null and
      ${table.providerStatus} is not distinct from 'completed' and ${table.outcome} in ('completed','partial','no_result') and
      jsonb_typeof(${table.evidence}) = 'object' and octet_length(${table.evidence}::text) <= 262144))`)
]);

// Canonical Business acquisition, reserved with the first native claim.
export const opportunityMiddeskAcquisitions = pgTable("opportunity_middesk_acquisitions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(), opportunityId: uuid("opportunity_id").notNull(),
  enrichmentId: uuid("enrichment_id").notNull().references(() => opportunityBusinessEnrichments.id),
  account: text("account").notNull(), environment: text("environment").notNull(),
  businessId: uuid("business_id"), orderId: uuid("order_id"),
  queryVersion: integer("query_version").notNull().default(1),
  status: text("status").notNull().default("pending"),
  restComplete: boolean("rest_complete").notNull().default(false),
  progress: jsonb("progress").notNull().default(sql`'{}'::jsonb`),
  diagnostic: text("diagnostic"), completedAt: timestamp("completed_at", { withTimezone: true }),
  ...timestamps
}, (t) => [
  foreignKey({ name: "opportunity_middesk_scope_fk", columns: [t.opportunityId, t.organizationId], foreignColumns: [opportunities.id, opportunities.organizationId] }).onDelete("cascade"),
  check("opportunity_middesk_execution_check", sql`${t.enrichmentId} = ${t.id}`),
  check("opportunity_middesk_target_check", sql`${t.account} = 'payline-data' and ${t.environment} in ('sandbox', 'live')`),
  check("opportunity_middesk_state_check", sql`${t.queryVersion} in (1, 2) and ${t.status} in ('pending', 'partial', 'complete') and jsonb_typeof(${t.progress}) = 'object' and (${t.completedAt} is not null) = (${t.status} = 'complete') and (${t.orderId} is null or ${t.businessId} is not null) and (${t.status} <> 'complete' or (${t.restComplete} and ${t.businessId} is not null and ${t.orderId} is not null))`),
  index("opportunity_middesk_recovery_idx").on(t.status, t.opportunityId)
]);

// One immutable returned representation per request/page, not a merged Business.
export const opportunityMiddeskResponses = pgTable("opportunity_middesk_responses", {
  id: uuid("id").primaryKey(),
  acquisitionId: uuid("acquisition_id").notNull().references(() => opportunityMiddeskAcquisitions.id, { onDelete: "cascade" }),
  checkId: uuid("check_id").notNull(),
  surface: text("surface").notNull(), path: text("path").notNull(), method: text("method").notNull(),
  request: jsonb("request").notNull().default(sql`'{}'::jsonb`),
  body: jsonb("body"), httpStatus: integer("http_status"), diagnostic: text("diagnostic"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  byteLength: integer("byte_length").notNull(),
}, (t) => [
  index("opportunity_middesk_response_acquisition_idx").on(t.acquisitionId, t.receivedAt),
  check("opportunity_middesk_response_check", sql`${t.surface} in ('rest','graphql') and ${t.method} in ('GET','POST') and ${t.byteLength} >= 0 and (${t.body} is not null or ${t.diagnostic} is not null)`)
]);

export const merchants = pgTable(
  "merchants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    legalName: text("legal_name"),
    displayName: text("display_name"),
    recordOrigin: text("record_origin").notNull().default("legacy"),
    accountAuthorityVersion: integer("account_authority_version").notNull().default(0),
    legacyAccountId: uuid("legacy_account_id"),
    intakeRiskTier: text("intake_risk_tier"),
    dbaName: text("dba_name"),
    businessPhone: text("business_phone"),
    businessEmail: text("business_email"),
    website: text("website"),
    status: text("status").default("boarding"),
    statusReason: text("status_reason"),
    waitingOn: text("waiting_on").default("payline"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    primaryPartnerId: uuid("primary_partner_id"),
    displayOwnerKind: text("display_owner_kind"),
    displayOwnerUserId: uuid("display_owner_user_id"),
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
    mid: text("mid"),
    operationalRevision: integer("operational_revision").notNull().default(0),
    ...timestamps
  },
  (table) => [
    check("merchants_origin_check", sql`(${table.recordOrigin} = 'legacy' and ${table.legalName} is not null and ${table.status} is not null) or (${table.recordOrigin} = 'minimal' and length(trim(${table.displayName})) > 0 and ${table.displayName} is not null)`),
    check("merchants_intake_risk_check", sql`${table.intakeRiskTier} is null or ${table.intakeRiskTier} in ('low','moderate','high')`),
    check("merchants_authority_check", sql`${table.accountAuthorityVersion} >= 0 and (${table.legacyAccountId} is null or ${table.accountAuthorityVersion} > 0)`),
    check("merchants_unknown_status_check", sql`${table.status} is not null or (${table.statusReason} is null and ${table.waitingOn} is null)`),
    check("merchants_status_reason_check", sql`
      (${table.status} in ('boarding', 'live') and ${table.statusReason} is null)
      or (${table.status} = 'canceled' and ${table.statusReason} is not null and ${table.statusReason} in ('Pricing', 'Support', 'Solutions', 'Not boarded', 'Other'))
      or (${table.status} = 'closed' and ${table.statusReason} is not null and ${table.statusReason} in ('Likely fraud', 'Chargebacks', 'Compliance / risk', 'Processor decision', 'Other'))
    `),
    check("merchants_waiting_on_check", sql`${table.waitingOn} is null or ${table.waitingOn} in ('payline', 'merchant')`),
    check("merchants_mid_check", sql`${table.mid} is null or ${table.mid} ~ '^[0-9]+$'`),
    index("merchants_organization_id_idx").on(table.organizationId),
    foreignKey({
      name: "merchants_primary_partner_scope_fk",
      columns: [table.primaryPartnerId, table.organizationId],
      foreignColumns: [earningsPayees.id, earningsPayees.organizationId],
    }).onDelete("restrict"),
    check("merchants_display_owner_check", sql`coalesce((${table.displayOwnerKind} is null and ${table.displayOwnerUserId} is null) or (${table.displayOwnerKind} = 'partner' and ${table.primaryPartnerId} is not null and ${table.displayOwnerUserId} is null) or (${table.displayOwnerKind} = 'user' and ${table.primaryPartnerId} is null and ${table.displayOwnerUserId} is not null) or (${table.displayOwnerKind} in ('company','unassigned') and ${table.primaryPartnerId} is null and ${table.displayOwnerUserId} is null),false)`),
    foreignKey({ name: "merchants_display_user_scope_fk", columns: [table.organizationId,table.displayOwnerUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
    uniqueIndex("merchants_id_organization_scope_idx").on(
      table.id,
      table.organizationId
    ),
    uniqueIndex("merchants_org_legal_name_idx").on(
      table.organizationId,
      table.legalName
    )
  ]
);

export const merchantOperationalHistory = pgTable("merchant_operational_history", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  merchantId: uuid("merchant_id").notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  field: text("field").notNull(),
  previousValue: text("previous_value"),
  nextValue: text("next_value"),
  previousReason: text("previous_reason"),
  nextReason: text("next_reason"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "merchant_operational_history_scope_fk", columns: [table.merchantId, table.organizationId], foreignColumns: [merchants.id, merchants.organizationId] }).onDelete("cascade"),
  check("merchant_operational_history_field_check", sql`${table.field} in ('status', 'waitingOn', 'assigneeUserId', 'ownerUserId', 'mid')`),
  index("merchant_operational_history_record_idx").on(table.merchantId, table.occurredAt, table.id),
]);

export const merchantProducts = pgTable(
  "merchant_products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id").notNull(),
    productType: text("product_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    index("merchant_products_organization_id_idx").on(table.organizationId),
    uniqueIndex("merchant_products_merchant_product_type_idx").on(
      table.merchantId,
      table.productType
    ),
    uniqueIndex("merchant_products_record_scope_idx").on(table.id, table.organizationId, table.merchantId),
    uniqueIndex("merchant_products_id_organization_scope_idx").on(
      table.id,
      table.organizationId
    ),
    foreignKey({
      name: "merchant_products_merchant_scope_fk",
      columns: [table.merchantId, table.organizationId],
      foreignColumns: [merchants.id, merchants.organizationId]
    })
      .onDelete("cascade")
      .onUpdate("no action"),
    check(
      "merchant_products_product_type_check",
      sql`${table.productType} = 'payment_processing'`
    )
  ]
);

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id").references(() => merchants.id, {
      onDelete: "set null"
    }),
    createdByUserId: uuid("created_by_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    createdByCallerId: uuid("created_by_caller_id").references(() => partnerCallers.id, { onDelete: "restrict" }),
    ownerUserId: uuid("owner_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    assigneeUserId: uuid("assignee_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    waitingOn: applicationWaitingOn("waiting_on"),
    archivedByUserId: uuid("archived_by_user_id").references(() => users.id, {
      onDelete: "restrict"
    }),
    productType: text("product_type").notNull().default("payment_processing"),
    processorTarget: text("processor_target"),
    status: applicationStatus("status").notNull().default("draft"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    externalReference: text("external_reference"),
    draftData: jsonb("draft_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    signingInputRevision: integer("signing_input_revision")
      .notNull()
      .default(0),
    ...timestamps
  },
  (table) => [
    check("applications_creator_check", sql`(${table.createdByUserId} is null) <> (${table.createdByCallerId} is null)`),
    index("applications_caller_idx").on(table.createdByCallerId),
    index("applications_organization_id_idx").on(table.organizationId),
    index("applications_owner_user_id_idx").on(table.ownerUserId),
    index("applications_assignee_user_id_idx").on(table.assigneeUserId),
    index("applications_org_owner_user_id_idx").on(
      table.organizationId,
      table.ownerUserId
    ),
    index("applications_org_assignee_user_id_idx").on(
      table.organizationId,
      table.assigneeUserId
    ),
    index("applications_org_archived_updated_idx").on(
      table.organizationId,
      table.archivedAt,
      table.updatedAt
    ),
    index("applications_merchant_id_idx").on(table.merchantId),
    uniqueIndex("applications_org_external_reference_idx").on(
      table.organizationId,
      table.externalReference
    ),
    uniqueIndex("applications_id_organization_scope_idx").on(
      table.id,
      table.organizationId
    ),
    foreignKey({
      name: "applications_owner_membership_scope_fk",
      columns: [table.organizationId, table.ownerUserId],
      foreignColumns: [
        organizationMemberships.organizationId,
        organizationMemberships.userId
      ]
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    foreignKey({
      name: "applications_assignee_membership_scope_fk",
      columns: [table.organizationId, table.assigneeUserId],
      foreignColumns: [
        organizationMemberships.organizationId,
        organizationMemberships.userId
      ]
    })
      .onDelete("restrict")
      .onUpdate("no action")
  ]
);

export const paymentProcessingEconomicsProfiles = pgTable(
  "payment_processing_economics_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    merchantProductId: uuid("merchant_product_id").notNull(),
    sourceApplicationId: uuid("source_application_id").notNull(),
    rulesVersion: text("rules_version").notNull(),
    processor: text("processor").notNull(),
    otherProcessorName: text("other_processor_name"),
    riskType: text("risk_type").notNull(),
    approvedMonthlyProcessingVolumeCents: bigint(
      "approved_monthly_processing_volume_cents",
      { mode: "bigint" }
    ).notNull(),
    basisPoints: integer("basis_points").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    index("payment_processing_economics_profiles_organization_id_idx").on(
      table.organizationId
    ),
    uniqueIndex("payment_processing_economics_profiles_product_id_idx").on(
      table.merchantProductId
    ),
    uniqueIndex("payment_processing_economics_profiles_source_application_id_idx").on(
      table.sourceApplicationId
    ),
    foreignKey({
      name: "payment_processing_economics_profiles_product_scope_fk",
      columns: [table.merchantProductId, table.organizationId],
      foreignColumns: [merchantProducts.id, merchantProducts.organizationId]
    })
      .onDelete("cascade")
      .onUpdate("no action"),
    foreignKey({
      name: "payment_processing_economics_profiles_source_application_scope_fk",
      columns: [table.sourceApplicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "payment_processing_economics_profiles_rules_version_check",
      sql`${table.rulesVersion} = 'payment_processing_economics_v1'`
    ),
    check(
      "payment_processing_economics_profiles_processor_check",
      sql`${table.processor} in ('nexio', 'maverick', 'nuvei', 'ems', 'cardconnect', 'fiserv', 'other')`
    ),
    check(
      "payment_processing_economics_profiles_other_processor_name_check",
      sql`(
        (${table.processor} = 'other'
          and nullif(btrim(${table.otherProcessorName}), '') is not null)
        or
        (${table.processor} <> 'other'
          and ${table.otherProcessorName} is null)
      )`
    ),
    check(
      "payment_processing_economics_profiles_risk_type_check",
      sql`${table.riskType} in ('low', 'moderate', 'high')`
    ),
    check(
      "payment_processing_economics_profiles_volume_check",
      sql`${table.approvedMonthlyProcessingVolumeCents} > 0`
    ),
    check(
      "payment_processing_economics_profiles_basis_points_check",
      sql`${table.basisPoints} > 0`
    ),
    check(
      "payment_processing_economics_profiles_high_risk_basis_points_check",
      sql`(
        ${table.riskType} <> 'high'
        or ${table.basisPoints} > case ${table.processor}
          when 'nexio' then 6
          when 'maverick' then 30
          when 'nuvei' then 30
          when 'ems' then 20
          when 'cardconnect' then 2
          when 'fiserv' then 2
          when 'other' then 30
        end
      )`
    )
  ]
);

/**
 * Organization-level realized economics for a completed calendar month.
 *
 * MRR and MID count are authoritative facts. GPV is nullable until an
 * authoritative source exists. Average revenue per MID is derived by readers.
 */
export const completedMonthEconomicSnapshots = pgTable(
  "completed_month_economic_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    completedMonth: date("completed_month", { mode: "string" }).notNull(),
    monthlyRecurringRevenueCents: bigint("monthly_recurring_revenue_cents", {
      mode: "bigint"
    }).notNull(),
    midCount: integer("mid_count").notNull(),
    grossProcessingVolumeCents: bigint("gross_processing_volume_cents", {
      mode: "bigint"
    }),
    sourceKind: text("source_kind").notNull(),
    revision: integer("revision").notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex("completed_month_economic_snapshots_org_month_uidx").on(
      table.organizationId,
      table.completedMonth
    ),
    check(
      "completed_month_economic_snapshots_first_day_check",
      sql`extract(day from ${table.completedMonth}) = 1`
    ),
    check(
      "completed_month_economic_snapshots_mrr_nonnegative_check",
      sql`${table.monthlyRecurringRevenueCents} >= 0`
    ),
    check(
      "completed_month_economic_snapshots_mid_count_nonnegative_check",
      sql`${table.midCount} >= 0`
    ),
    check(
      "completed_month_economic_snapshots_gpv_nonnegative_check",
      sql`${table.grossProcessingVolumeCents} is null or ${table.grossProcessingVolumeCents} >= 0`
    ),
    check(
      "completed_month_economic_snapshots_source_kind_check",
      sql`${table.sourceKind} ~ '^[a-z][a-z0-9_]{0,63}$'`
    ),
    check(
      "completed_month_economic_snapshots_revision_positive_check",
      sql`${table.revision} > 0`
    )
  ]
);

/** Manually published compensation and independent MID context, per user/month. */
export const userMonthlyEarningsSnapshots = pgTable(
  "user_monthly_earnings_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    userId: uuid("user_id").notNull(),
    completedMonth: date("completed_month", { mode: "string" }).notNull(),
    totalEarningsCents: bigint("total_earnings_cents", { mode: "bigint" }).notNull(),
    midCount: integer("mid_count").notNull(),
    sourceKind: text("source_kind").notNull(),
    revision: integer("revision").notNull().default(1),
    ...timestamps
  },
  (table) => [
    uniqueIndex("user_monthly_earnings_org_user_month_uidx").on(
      table.organizationId, table.userId, table.completedMonth
    ),
    foreignKey({
      columns: [table.organizationId, table.userId],
      foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId],
      name: "user_monthly_earnings_membership_fk"
    }).onDelete("restrict"),
    check("user_monthly_earnings_first_day_check", sql`extract(day from ${table.completedMonth}) = 1`),
    check("user_monthly_earnings_nonnegative_check", sql`${table.totalEarningsCents} >= 0`),
    check("user_monthly_earnings_mids_nonnegative_check", sql`${table.midCount} >= 0`),
    check("user_monthly_earnings_source_check", sql`${table.sourceKind} ~ '^[a-z][a-z0-9_]{0,63}$'`),
    check("user_monthly_earnings_revision_check", sql`${table.revision} > 0`)
  ]
);

export const applicationOperationalDetails = pgTable(
  "application_operational_details",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").notNull(),
    middeskUrl: text("middesk_url"),
    hubspotUrl: text("hubspot_url"),
    processor: text("processor"),
    gateway: text("gateway"),
    ...timestamps
  },
  (table) => [
    index("application_operational_details_organization_id_idx").on(
      table.organizationId
    ),
    uniqueIndex("application_operational_details_application_id_idx").on(
      table.applicationId
    ),
    foreignKey({
      name: "application_operational_details_application_scope_fk",
      columns: [table.applicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    })
      .onDelete("cascade")
      .onUpdate("no action"),
    check(
      "application_operational_details_nonempty_check",
      sql`(
        ${table.middeskUrl} is not null
        or ${table.hubspotUrl} is not null
        or ${table.processor} is not null
        or ${table.gateway} is not null
      )`
    )
  ]
);

export const applicationResponsibilityHistory = pgTable(
  "application_responsibility_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    responsibilityType: applicationResponsibilityType("responsibility_type").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    previousUserId: uuid("previous_user_id").references(() => users.id, {
      onDelete: "restrict"
    }),
    nextUserId: uuid("next_user_id").references(() => users.id, {
      onDelete: "restrict"
    }),
    previousWaitingOn: applicationWaitingOn("previous_waiting_on"),
    nextWaitingOn: applicationWaitingOn("next_waiting_on"),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    index("application_responsibility_history_organization_id_idx").on(
      table.organizationId
    ),
    index("application_responsibility_history_application_occurred_at_idx").on(
      table.applicationId,
      table.occurredAt
    ),
    foreignKey({
      name: "application_responsibility_history_application_scope_fk",
      columns: [table.applicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    })
      .onDelete("cascade")
      .onUpdate("no action"),
    check(
      "application_responsibility_history_payload_check",
      sql`(
        (${table.responsibilityType} in ('owner', 'assignee')
          and ${table.previousUserId} is not null
          and ${table.nextUserId} is not null
          and ${table.previousWaitingOn} is null
          and ${table.nextWaitingOn} is null)
        or
        (${table.responsibilityType} = 'waiting_on'
          and ${table.previousUserId} is null
          and ${table.nextUserId} is null)
      )`
    )
  ]
);

export const applicationSensitiveDataAccessEvents = pgTable(
  "application_sensitive_data_access_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ownerIdentityReleased: boolean("owner_identity_released").notNull(),
    bankReleased: boolean("bank_released").notNull(),
    authAssurance: text("auth_assurance").notNull(),
    authPolicy: text("auth_policy").notNull(),
    result: applicationSensitiveDataAccessResult("result").notNull()
  },
  (table) => [
    index("application_sensitive_data_access_events_application_occurred_at_idx").on(
      table.applicationId,
      table.occurredAt
    ),
    index("application_sensitive_data_access_events_actor_occurred_at_idx").on(
      table.organizationId,
      table.actorUserId,
      table.occurredAt
    ),
    foreignKey({
      name: "application_sensitive_data_access_events_application_scope_fk",
      columns: [table.applicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    foreignKey({
      name: "application_sensitive_data_access_events_actor_membership_scope_fk",
      columns: [table.organizationId, table.actorUserId],
      foreignColumns: [
        organizationMemberships.organizationId,
        organizationMemberships.userId
      ]
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_sensitive_data_access_events_auth_assurance_check",
      sql`${table.authAssurance} = 'clerk_recent_first_factor'`
    ),
    check(
      "application_sensitive_data_access_events_auth_policy_check",
      sql`${table.authPolicy} = 'clerk_recent_first_factor_lt_10m:v1'`
    ),
    check(
      "application_sensitive_data_access_events_result_release_check",
      sql`(
        (${table.result} = 'unavailable'
          and ${table.ownerIdentityReleased} is false
          and ${table.bankReleased} is false)
        or
        (${table.result} in ('revealed', 'partially_revealed')
          and (${table.ownerIdentityReleased} is true or ${table.bankReleased} is true))
      )`
    )
  ]
);

export const applicationNotes = pgTable(
  "application_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .references(() => applications.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id"),
    merchantId: uuid("merchant_id"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    body: text("body").notNull(),
    ...timestamps
  },
  (table) => [
    foreignKey({
      name: "application_notes_opportunity_scope_fk",
      columns: [table.opportunityId, table.organizationId],
      foreignColumns: [opportunities.id, opportunities.organizationId]
    }).onDelete("restrict"),
    foreignKey({
      name: "application_notes_merchant_scope_fk",
      columns: [table.merchantId, table.organizationId],
      foreignColumns: [merchants.id, merchants.organizationId]
    }).onDelete("restrict"),
    check("application_notes_one_source_check", sql`num_nonnulls(${table.applicationId}, ${table.opportunityId}, ${table.merchantId}) = 1`),
    index("application_notes_merchant_created_idx").on(table.merchantId, table.createdAt, table.id),
    index("application_notes_opportunity_created_idx").on(table.opportunityId, table.createdAt, table.id),
    index("application_notes_organization_id_idx").on(table.organizationId),
    index("application_notes_application_id_idx").on(table.applicationId),
    index("application_notes_application_created_at_idx").on(
      table.applicationId,
      table.createdAt
    )
  ]
);

// A recipient is recorded once per Note; ranges preserve explicit selections,
// including repeated mentions, without deriving identity from display names.
export const noteMentionRecipients = pgTable("note_mention_recipients", {
  noteId: uuid("note_id").notNull().references(() => applicationNotes.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  ranges: jsonb("ranges").$type<{ start: number; end: number }[]>().notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, table => [
  uniqueIndex("note_mention_recipients_note_user_idx").on(table.noteId, table.userId),
  index("note_mention_recipients_user_idx").on(table.userId),
  check("note_mention_recipients_ranges_check", sql`jsonb_typeof(${table.ranges}) = 'array' and jsonb_array_length(${table.ranges}) > 0`),
]);

export const operationalEmailNotifications = pgTable(
  "operational_email_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    documentRequestRoundId: uuid("document_request_round_id").references(
      () => documentRequestRounds.id,
      { onDelete: "cascade" }
    ),
    notificationType: text("notification_type").notNull(),
    status: text("status").notNull().default("pending"),
    providerMessageId: text("provider_message_id"),
    lastReason: text("last_reason"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("operational_email_notifications_organization_id_idx").on(
      table.organizationId
    ),
    index("operational_email_notifications_application_id_idx").on(
      table.applicationId
    ),
    index("operational_email_notifications_document_round_id_idx").on(
      table.documentRequestRoundId
    ),
    uniqueIndex("operational_email_notifications_application_type_idx").on(
      table.applicationId,
      table.notificationType
    ).where(sql`${table.notificationType} = 'application_submitted'`),
    uniqueIndex("operational_email_notifications_document_round_type_idx").on(
      table.documentRequestRoundId,
      table.notificationType
    ).where(sql`${table.notificationType} = 'document_request_completed'`),
    check(
      "operational_email_notifications_type_check",
      sql`${table.notificationType} in ('application_submitted', 'document_request_completed')`
    ),
    check(
      "operational_email_notifications_status_check",
      sql`${table.status} in ('pending', 'sent', 'failed', 'skipped')`
    ),
    check(
      "operational_email_notifications_document_round_scope_check",
      sql`${table.notificationType} <> 'document_request_completed' or ${table.documentRequestRoundId} is not null`
    )
  ]
);

export const applicationPacketSetups = pgTable(
  "application_packet_setups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    packetPackage: text("packet_package").notNull().default("pre_application"),
    assignedAgentUserId: uuid("assigned_agent_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    signatureRequired: boolean("signature_required"),
    signatureAddedAt: timestamp("signature_added_at", { withTimezone: true }),
    signatureAddedByUserId: uuid("signature_added_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    primarySignerRecipientId: uuid("primary_signer_recipient_id"),
    signerIsOwner: boolean("signer_is_owner"),
    configuredOwnerCount: integer("configured_owner_count"),
    ownerOneInitializedAt: timestamp("owner_one_initialized_at", {
      withTimezone: true,
    }),
    ...timestamps
  },
  (table) => [
    check("application_packet_setups_signature_acquisition_check",
      sql`(${table.signatureAddedAt} is null and ${table.signatureAddedByUserId} is null) or (${table.signatureAddedAt} is not null and ${table.signatureAddedByUserId} is not null and ${table.signatureRequired} is true)`),
    index("application_packet_setups_organization_id_idx").on(
      table.organizationId
    ),
    uniqueIndex("application_packet_setups_application_id_idx").on(
      table.applicationId
    ),
    index("application_packet_setups_assigned_agent_user_id_idx").on(
      table.assignedAgentUserId
    ),
    index("application_packet_setups_primary_signer_recipient_id_idx").on(
      table.primarySignerRecipientId,
    ),
    foreignKey({
      name: "application_packet_setups_primary_signer_recipient_scope_fk",
      columns: [
        table.primarySignerRecipientId,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationRecipients.id,
        applicationRecipients.applicationId,
        applicationRecipients.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_packet_setups_configured_owner_count_check",
      sql`${table.configuredOwnerCount} is null or ${table.configuredOwnerCount} in (1, 2, 3)`,
    ),
  ]
);

export const applicationRecipients = pgTable(
  "application_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    signerTitle: text("signer_title"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps
  },
  (table) => [
    index("application_recipients_organization_id_idx").on(
      table.organizationId
    ),
    index("application_recipients_application_id_idx").on(table.applicationId),
    uniqueIndex("application_recipients_application_sort_order_idx").on(
      table.applicationId,
      table.sortOrder
    ),
    uniqueIndex("application_recipients_id_application_organization_idx").on(
      table.id,
      table.applicationId,
      table.organizationId,
    ),
  ]
);

export const applicationPricing = pgTable(
  "application_pricing",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    pricingMode: text("pricing_mode"),
    selectedPricingTemplateKey: text("selected_pricing_template_key"),
    pricingData: jsonb("pricing_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    modifiedFromTemplate: boolean("modified_from_template").notNull().default(false),
    ...timestamps
  },
  (table) => [
    index("application_pricing_organization_id_idx").on(table.organizationId),
    uniqueIndex("application_pricing_application_id_idx").on(table.applicationId)
  ]
);

export const pricingTemplates = pgTable(
  "pricing_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    pricingData: jsonb("pricing_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ...timestamps
  },
  (table) => [
    index("pricing_templates_organization_id_idx").on(table.organizationId),
    uniqueIndex("pricing_templates_org_name_idx").on(
      table.organizationId,
      table.name
    )
  ]
);

export const onlineApplicationForms = pgTable(
  "online_application_forms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    assignedAgentUserId: uuid("assigned_agent_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    name: text("name").notNull(),
    slug: text("slug"),
    publicTitle: text("public_title"),
    internalDescription: text("internal_description"),
    productType: text("product_type").notNull().default("payment_processing"),
    packetPackage: text("packet_package").notNull().default("pre_application"),
    processorTarget: text("processor_target"),
    signatureRequired: boolean("signature_required"),
    pricingMode: text("pricing_mode"),
    selectedPricingTemplateKey: text("selected_pricing_template_key"),
    pricingData: jsonb("pricing_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    modifiedFromTemplate: boolean("modified_from_template")
      .notNull()
      .default(false),
    defaultUtmParams: jsonb("default_utm_params")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: onlineFormStatus("status").notNull().default("draft"),
    version: integer("version").notNull().default(1),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("online_application_forms_organization_id_idx").on(
      table.organizationId
    ),
    index("online_application_forms_assigned_agent_user_id_idx").on(
      table.assignedAgentUserId
    ),
    index("online_application_forms_status_idx").on(table.status),
    uniqueIndex("online_application_forms_slug_idx").on(table.slug),
    check("online_application_forms_published_slug_check",
      sql`${table.status} <> 'published' OR (${table.slug} IS NOT NULL AND length(trim(${table.slug})) > 0)`)
  ]
);

export const individualPacketCompletionLinks = pgTable(
  "individual_packet_completion_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    createdByCallerId: uuid("created_by_caller_id").references(() => partnerCallers.id, { onDelete: "restrict" }),
    assignedAgentUserId: uuid("assigned_agent_user_id")
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    applicationId: uuid("application_id").references(() => applications.id, {
      onDelete: "cascade"
    }),
    tokenHash: text("token_hash").notNull(),
    publicPath: text("public_path"),
    status: text("status").notNull().default("active"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
    setupSnapshot: jsonb("setup_snapshot")
      .$type<IndividualPacketSetupSnapshot>()
      .notNull()
      .default({
        sourceType: "individual_packet",
        sourceLabel: "Individual merchant packet",
        productType: "payment_processing",
        packetPackage: "pre_application",
        sourceMetadata: {
          createdFrom: "applications_new",
          mode: "individual_packet"
        }
      }),
    ...timestamps
  },
  (table) => [
    check("individual_packet_links_creator_check", sql`(${table.createdByUserId} is null) <> (${table.createdByCallerId} is null)`),
    index("individual_packet_completion_links_organization_id_idx").on(
      table.organizationId
    ),
    index("individual_packet_completion_links_assigned_agent_user_id_idx").on(
      table.assignedAgentUserId
    ),
    index("individual_packet_completion_links_application_id_idx").on(
      table.applicationId
    ),
    index("individual_packet_completion_links_status_idx").on(table.status),
    uniqueIndex("individual_packet_completion_links_token_hash_idx").on(
      table.tokenHash
    )
  ]
);

export const publicSubmissionSessions = pgTable(
  "public_submission_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    onlineApplicationFormId: uuid("online_application_form_id").references(
      () => onlineApplicationForms.id,
      { onDelete: "set null" }
    ),
    individualPacketCompletionLinkId: uuid(
      "individual_packet_completion_link_id"
    ).references(() => individualPacketCompletionLinks.id, {
      onDelete: "set null"
    }),
    sourceType: text("source_type").notNull().default("evergreen_online_form"),
    initializedByCallerId: uuid("initialized_by_caller_id").references(() => partnerCallers.id, { onDelete: "restrict" }),
    status: publicSubmissionSessionStatus("status").notNull().default("opened"),
    sessionTokenHash: text("session_token_hash").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    email: text("email"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    utmParams: jsonb("utm_params")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    referrer: text("referrer"),
    landingPageUrl: text("landing_page_url"),
    embedOrigin: text("embed_origin"),
    formVersionSnapshot: integer("form_version_snapshot"),
    formSnapshot: jsonb("form_snapshot")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    autosaveData: jsonb("autosave_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    convertedMerchantId: uuid("converted_merchant_id").references(
      () => merchants.id,
      { onDelete: "set null" }
    ),
    convertedApplicationId: uuid("converted_application_id").references(
      () => applications.id,
      { onDelete: "set null" }
    ),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    check("public_sessions_initialized_state_check", sql`${table.status}::text <> 'initialized' or (${table.initializedByCallerId} is not null and ${table.lastSeenAt} is null and ${table.submittedAt} is null and ${table.convertedAt} is null and ${table.convertedApplicationId} is null and ${table.convertedMerchantId} is null and ${table.email} is null)`),
    index("public_submission_sessions_organization_id_idx").on(
      table.organizationId
    ),
    index("public_submission_sessions_online_application_form_id_idx").on(
      table.onlineApplicationFormId
    ),
    index("public_submission_sessions_individual_packet_completion_link_id_idx").on(
      table.individualPacketCompletionLinkId
    ),
    index("public_submission_sessions_status_idx").on(table.status),
    index("public_submission_sessions_email_idx").on(table.email),
    uniqueIndex("public_submission_sessions_session_token_hash_idx").on(
      table.sessionTokenHash
    ),
    uniqueIndex("public_submission_sessions_converted_application_id_idx").on(
      table.convertedApplicationId
    ),
    index("public_submission_sessions_converted_merchant_id_idx").on(
      table.convertedMerchantId
    )
  ]
);

// Domain-owned observations, not generic Activity or request logging.
export const applicationCountryObservations = pgTable("application_country_observations", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  applicationId: uuid("application_id").notNull(),
  publicSubmissionSessionId: uuid("public_submission_session_id").notNull().references(() => publicSubmissionSessions.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull(),
  action: text("action").notNull(),
  country: varchar("country", { length: 2 }),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  intervalEnd: timestamp("interval_end", { withTimezone: true }),
  provenance: text("provenance").notNull(),
  evidenceId: text("evidence_id"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  foreignKey({ name: "application_country_observations_application_fk", columns: [table.applicationId, table.organizationId], foreignColumns: [applications.id, applications.organizationId] }).onDelete("cascade"),
  uniqueIndex("application_country_observations_source_uidx").on(table.organizationId, table.sourceKey),
  index("application_country_observations_application_idx").on(table.organizationId, table.applicationId, table.occurredAt),
  check("application_country_observations_action_check", sql`${table.action} in ('start', 'save', 'upload', 'submission')`),
  check("application_country_observations_country_check", sql`${table.country} is null or ${table.country} ~ '^[A-Z]{2}$'`),
  check("application_country_observations_provenance_check", sql`${table.provenance} in ('live', 'vercel_history')`),
  check("application_country_observations_time_check", sql`${table.intervalEnd} is null or ${table.intervalEnd} > ${table.occurredAt}`),
]);

export const publicSubmissionContinuationLinks = pgTable(
  "public_submission_continuation_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    publicSubmissionSessionId: uuid("public_submission_session_id")
      .notNull()
      .references(() => publicSubmissionSessions.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    tokenHash: text("token_hash").notNull(),
    status: text("status").notNull().default("active"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("public_submission_continuation_links_organization_id_idx").on(
      table.organizationId
    ),
    index("public_submission_continuation_links_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    index("public_submission_continuation_links_application_id_idx").on(
      table.applicationId
    ),
    index("public_submission_continuation_links_status_idx").on(table.status),
    uniqueIndex("public_submission_continuation_links_token_hash_idx").on(
      table.tokenHash
    )
  ]
);

export const publicDocumentUploadLinks = pgTable(
  "public_document_upload_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    publicSubmissionSessionId: uuid(
      "public_submission_session_id"
    ).references(() => publicSubmissionSessions.id, { onDelete: "cascade" }),
    requestScopeType: text("request_scope_type").notNull(),
    requestScopeId: uuid("request_scope_id").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict"
      }),
    tokenHash: text("token_hash").notNull(),
    publicPath: text("public_path"),
    requestMessage: text("request_message"),
    status: publicDocumentUploadLinkStatus("status").notNull().default("active"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("public_document_upload_links_organization_id_idx").on(
      table.organizationId
    ),
    index("public_document_upload_links_application_id_idx").on(
      table.applicationId
    ),
    index("public_document_upload_links_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    index("public_document_upload_links_request_scope_idx").on(
      table.requestScopeType,
      table.requestScopeId
    ),
    index("public_document_upload_links_created_by_user_id_idx").on(
      table.createdByUserId
    ),
    index("public_document_upload_links_status_idx").on(table.status),
    uniqueIndex("public_document_upload_links_token_hash_idx").on(
      table.tokenHash
    ),
    check(
      "public_document_upload_links_request_scope_type_check",
      sql`${table.requestScopeType} in ('application', 'public_submission_session')`
    ),
    check(
      "public_document_upload_links_public_session_scope_check",
      sql`(${table.requestScopeType} <> 'public_submission_session' and ${table.publicSubmissionSessionId} is null) or (${table.requestScopeType} = 'public_submission_session' and ${table.publicSubmissionSessionId} is not null and ${table.requestScopeId} = ${table.publicSubmissionSessionId})`
    )
  ]
);

export type PublicSubmissionSensitiveEncryptedPayload = {
  algorithm: string;
  iv: string;
  authTag: string;
  ciphertext: string;
};

export type PublicSubmissionBankAccountEncryptedPayload =
  PublicSubmissionSensitiveEncryptedPayload;

export type PublicSubmissionBankAccountMaskedSummary = {
  bankName: string;
  accountType: "checking" | "savings";
  accountLast4: string;
  routingLast4?: string;
  purpose: "deposits_and_withdrawals";
  savedAt: string;
};

export const publicSubmissionBankAccounts = pgTable(
  "public_submission_bank_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    publicSubmissionSessionId: uuid("public_submission_session_id")
      .notNull()
      .references(() => publicSubmissionSessions.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull().default("deposits_and_withdrawals"),
    encryptedPayload: jsonb("encrypted_payload")
      .$type<PublicSubmissionBankAccountEncryptedPayload>()
      .notNull(),
    maskedSummary: jsonb("masked_summary")
      .$type<PublicSubmissionBankAccountMaskedSummary>()
      .notNull(),
    encryptionKeyId: text("encryption_key_id").notNull(),
    encryptionVersion: integer("encryption_version").notNull().default(1),
    ...timestamps
  },
  (table) => [
    index("public_submission_bank_accounts_organization_id_idx").on(
      table.organizationId
    ),
    uniqueIndex("public_submission_bank_accounts_session_purpose_idx").on(
      table.publicSubmissionSessionId,
      table.purpose
    )
  ]
);

export type PublicSubmissionOwnerIdentityFieldKey = "date_of_birth" | "ssn";

export type PublicSubmissionOwnerIdentityEncryptedPayload =
  PublicSubmissionSensitiveEncryptedPayload;

export type PublicSubmissionOwnerIdentityMaskedSummary =
  | {
      fieldKey: "date_of_birth";
      hasValue: true;
      label: "Date of birth saved";
      savedAt: string;
    }
  | {
      fieldKey: "ssn";
      hasValue: true;
      label: "SSN saved";
      ssnLast4: string;
      savedAt: string;
    };

export const publicSubmissionOwnerIdentityRecords = pgTable(
  "public_submission_owner_identity_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    publicSubmissionSessionId: uuid("public_submission_session_id")
      .notNull()
      .references(() => publicSubmissionSessions.id, { onDelete: "cascade" }),
    ownerIndex: integer("owner_index").notNull(),
    fieldKey: text("field_key")
      .$type<PublicSubmissionOwnerIdentityFieldKey>()
      .notNull(),
    encryptedPayload: jsonb("encrypted_payload")
      .$type<PublicSubmissionOwnerIdentityEncryptedPayload>()
      .notNull(),
    maskedSummary: jsonb("masked_summary")
      .$type<PublicSubmissionOwnerIdentityMaskedSummary>()
      .notNull(),
    encryptionKeyId: text("encryption_key_id").notNull(),
    encryptionVersion: integer("encryption_version").notNull().default(1),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => [
    index("public_submission_owner_identity_records_organization_id_idx").on(
      table.organizationId
    ),
    index("public_submission_owner_identity_records_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    uniqueIndex("public_submission_owner_identity_session_owner_field_uidx").on(
      table.publicSubmissionSessionId,
      table.ownerIndex,
      table.fieldKey
    ),
    check(
      "public_submission_owner_identity_records_owner_index_check",
      sql`${table.ownerIndex} >= 0`
    )
  ]
);

export type ApplicationSigningInputSnapshotProvenance = {
  signatureAcquisition?: { addedAt: string; addedByUserId: string; priorSubmissionAt: string | null };
  source: "full_standard_review";
  fiservApplicationFieldContractVersion: 3;
  applicationId: string;
  organizationId: string;
  applicationSigningInputRevision: number;
  completionLinkId: string;
  publicSubmissionSessionId: string;
  packetSetupId: string;
  primarySignerRecipientId: string;
  signingContract: {
    signatureRequired: true;
    signerIsOwner: true;
    configuredOwnerCount: 1;
  };
  pricingId: string | null;
  pricingFingerprint: string;
  template: {
    id: string;
    version: string;
    checksumSha256: string;
    pageCount: number;
    inventoryFingerprint: string;
  };
  mapping: {
    id: string;
    version: string;
    checksumSha256: string;
  };
  signedReview: {
    contractVersion: string;
    resources: Array<{
      resourceId: string;
      displayName: string;
      legalTitle: string | null;
      version: string;
      pageCount: number;
      checksumSha256: string;
    }>;
  };
  capturedAt: string;
};

export const applicationSigningInputSnapshots = pgTable(
  "application_signing_input_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").notNull(),
    revision: integer("revision").notNull(),
    status: applicationSigningInputSnapshotStatus("status").notNull().default("building"),
    buildToken: uuid("build_token").notNull(),
    ordinaryValues: jsonb("ordinary_values").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    provenance: jsonb("provenance").$type<ApplicationSigningInputSnapshotProvenance>().notNull(),
    logicalFingerprint: text("logical_fingerprint"),
    protectedMaterialFingerprint: text("protected_material_fingerprint"),
    signablePdfStorageKey: text("signable_pdf_storage_key"),
    signablePdfChecksumSha256: text("signable_pdf_checksum_sha256"),
    signablePdfSizeBytes: integer("signable_pdf_size_bytes"),
    signablePdfStoredAt: timestamp("signable_pdf_stored_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    invalidationReason: text("invalidation_reason"),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps
  },
  (table) => [
    index("application_signing_input_snapshots_organization_id_idx").on(table.organizationId),
    index("application_signing_input_snapshots_application_id_idx").on(table.applicationId),
    index("application_signing_input_snapshots_status_idx").on(table.status),
    uniqueIndex("application_signing_input_snapshots_id_application_organization_idx").on(
      table.id,
      table.applicationId,
      table.organizationId
    ),
    uniqueIndex("application_signing_input_snapshots_id_revision_scope_idx").on(
      table.id,
      table.revision,
      table.applicationId,
      table.organizationId,
    ),
    uniqueIndex(
      "application_signing_input_snapshots_application_revision_idx",
    ).on(table.applicationId, table.revision),
    uniqueIndex("application_signing_input_snapshots_active_application_idx")
      .on(table.applicationId)
      .where(sql`${table.status} = 'active'`),
    foreignKey({
      name: "application_signing_input_snapshots_application_scope_fk",
      columns: [table.applicationId, table.organizationId],
      foreignColumns: [applications.id, applications.organizationId]
    }).onDelete("cascade").onUpdate("no action")
  ]
);

export type ApplicationSigningInputProtectedValueEncryptedPayload = PublicSubmissionSensitiveEncryptedPayload;

export const applicationSigningInputSnapshotProtectedValues = pgTable(
  "application_signing_input_snapshot_protected_values",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").notNull(),
    snapshotId: uuid("snapshot_id").notNull().references(() => applicationSigningInputSnapshots.id, { onDelete: "cascade" }),
    valueKey: applicationSigningInputProtectedValueKey("value_key").notNull(),
    encryptedPayload: jsonb("encrypted_payload").$type<ApplicationSigningInputProtectedValueEncryptedPayload>().notNull(),
    encryptionKeyId: text("encryption_key_id").notNull(),
    encryptionVersion: integer("encryption_version").notNull(),
    sourceRecordId: uuid("source_record_id").notNull(),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }).notNull(),
    ...timestamps
  },
  (table) => [
    index("application_signing_input_snapshot_protected_values_organization_id_idx").on(table.organizationId),
    index("application_signing_input_snapshot_protected_values_application_id_idx").on(table.applicationId),
    index("application_signing_input_snapshot_protected_values_snapshot_id_idx").on(table.snapshotId),
    uniqueIndex("application_signing_input_snapshot_protected_values_snapshot_key_idx").on(table.snapshotId, table.valueKey),
    foreignKey({
      name: "application_signing_input_snapshot_protected_values_snapshot_scope_fk",
      columns: [table.snapshotId, table.applicationId, table.organizationId],
      foreignColumns: [applicationSigningInputSnapshots.id, applicationSigningInputSnapshots.applicationId, applicationSigningInputSnapshots.organizationId]
    }).onDelete("cascade").onUpdate("no action")
  ]
);

type ApplicationSigningCeremonyEvidenceBase = {
  signatureAppearanceVersion?: string;
  signingMode: "typed";
  signerTypedLegalName: string;
  confirmedInitials: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: "owner" | "authorized_officer" | "authorized_representative" | "other";
  signerAuthorityOtherExplanation?: string | null;
  authorityAffirmed: true;
  esignConsentAccepted: true;
  disclosureVersion: string;
  ceremonyVersion: string;
  completedAt: string;
  timezone: string;
};

export type FullStandardSigningCeremonyEvidence = {
  contractVersion: "fiserv_full_standard_accepted_execution_v1";
  organizationId: string;
  applicationId: string;
  completionLinkId: string;
  publicSubmissionSessionId: string;
  packetSetupId: string;
  primarySignerRecipientId: string;
  applicationReference: string | null;
  businessName: string;
  snapshot: {
    id: string;
    revision: number;
    applicationSigningInputRevision: number;
    signablePdfChecksumSha256: string;
    signablePdfSizeBytes: number;
    logicalFingerprint: string;
    protectedMaterialFingerprint: string;
  };
  template: ApplicationSigningInputSnapshotProvenance["template"];
  mapping: ApplicationSigningInputSnapshotProvenance["mapping"];
  signedReview: ApplicationSigningInputSnapshotProvenance["signedReview"];
  signer: {
    name: string;
    email: string;
    title: string;
    authority: "owner";
  };
};

export type ApplicationSigningCeremonyEvidenceSnapshot =
  | (ApplicationSigningCeremonyEvidenceBase & {
      source: "production";
      fullStandard: FullStandardSigningCeremonyEvidence;
    })
  | (ApplicationSigningCeremonyEvidenceBase & {
      source: "synthetic_fixture";
      fullStandard?: FullStandardSigningCeremonyEvidence;
    });

export const applicationSigningCeremonies = pgTable(
  "application_signing_ceremonies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    applicationRecipientId: uuid("application_recipient_id").references(
      () => applicationRecipients.id,
      { onDelete: "set null" }
    ),
    publicSubmissionSessionId: uuid("public_submission_session_id").references(
      () => publicSubmissionSessions.id,
      { onDelete: "set null" }
    ),
    individualPacketCompletionLinkId: uuid(
      "individual_packet_completion_link_id"
    ).references(() => individualPacketCompletionLinks.id, {
      onDelete: "set null"
    }),
    signingInputSnapshotId: uuid("signing_input_snapshot_id"),
    signingInputSnapshotRevision: integer("signing_input_snapshot_revision"),
    status: applicationSigningCeremonyStatus("status")
      .notNull()
      .default("signed_pending_finalization"),
    signingMode: text("signing_mode").notNull().default("typed"),
    signerTypedLegalName: text("signer_typed_legal_name").notNull(),
    confirmedInitials: text("confirmed_initials").notNull(),
    signerEmail: text("signer_email").notNull(),
    signerTitle: text("signer_title").notNull(),
    signerAuthority: applicationSignerAuthority("signer_authority").notNull(),
    signerAuthorityOtherExplanation: text("signer_authority_other_explanation"),
    authorityAffirmedAt: timestamp("authority_affirmed_at", {
      withTimezone: true
    }).notNull(),
    esignConsentAcceptedAt: timestamp("esign_consent_accepted_at", {
      withTimezone: true
    }).notNull(),
    disclosureVersion: text("disclosure_version").notNull(),
    ceremonyVersion: text("ceremony_version").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    evidenceFingerprint: text("evidence_fingerprint").notNull(),
    evidenceSnapshot: jsonb("evidence_snapshot")
      .$type<ApplicationSigningCeremonyEvidenceSnapshot>()
      .notNull(),
    isSyntheticFixture: boolean("is_synthetic_fixture").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => [
    index("application_signing_ceremonies_organization_id_idx").on(
      table.organizationId
    ),
    index("application_signing_ceremonies_application_id_idx").on(
      table.applicationId
    ),
    index("application_signing_ceremonies_public_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    index("application_signing_ceremonies_completion_link_id_idx").on(
      table.individualPacketCompletionLinkId
    ),
    index("application_signing_ceremonies_status_idx").on(table.status),
    uniqueIndex("application_signing_ceremonies_evidence_fingerprint_idx").on(
      table.evidenceFingerprint
    ),
    uniqueIndex(
      "application_signing_ceremonies_id_application_organization_idx",
    ).on(table.id, table.applicationId, table.organizationId),
    foreignKey({
      name: "application_signing_ceremonies_snapshot_scope_fk",
      columns: [
        table.signingInputSnapshotId,
        table.signingInputSnapshotRevision,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationSigningInputSnapshots.id,
        applicationSigningInputSnapshots.revision,
        applicationSigningInputSnapshots.applicationId,
        applicationSigningInputSnapshots.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_signing_ceremonies_signing_mode_check",
      sql`${table.signingMode} = 'typed'`
    ),
    check(
      "application_signing_ceremonies_other_authority_check",
      sql`${table.signerAuthority} <> 'other' or length(trim(coalesce(${table.signerAuthorityOtherExplanation}, ''))) > 0`,
    ),
    check(
      "application_signing_ceremonies_production_snapshot_lineage_check",
      sql`${table.isSyntheticFixture} is true or (${table.signingInputSnapshotId} is not null and ${table.signingInputSnapshotRevision} is not null)`,
    ),
  ],
);

export type ApplicationFinalArtifactMetadataSnapshot = {
  sourceSnapshot?: {
    id: string;
    revision: number;
    logicalFingerprint: string;
    protectedMaterialFingerprint: string;
    signablePdfChecksumSha256: string;
    signablePdfSizeBytes: number;
  };
  template: {
    id: string;
    version: string;
    checksumSha256: string;
  };
  mapping: {
    id?: string;
    version?: string;
    checksumSha256?: string;
    fingerprint: string;
  };
  acceptedExecutionContractVersion?: string;
  ceremonyVersion: string;
  disclosureVersion: string;
  signatureRendererVersion: string;
  certificateFormatVersion: string;
  signedDateFormatterVersion: string;
  finalCompositionVersion: string;
  signatureAppearanceFingerprint: string;
  signatureFontIdentity?: string;
  applicationDataSnapshotFingerprint: string;
  signerEvidenceFingerprint: string;
  productionGates: {
    cursiveFontApproved: false;
    fiservAcceptanceApproved: false;
    legalDisclosureApproved: false;
    ipUserAgentPostureApproved: false;
  };
};

export const applicationFinalArtifactVersions = pgTable(
  "application_final_artifact_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    signingCeremonyId: uuid("signing_ceremony_id").notNull(),
    artifactVersion: integer("artifact_version").notNull(),
    status: applicationFinalArtifactStatus("status")
      .notNull()
      .default("finalizing"),
    finalizationFingerprint: text("finalization_fingerprint").notNull(),
    templateId: text("template_id").notNull(),
    templateVersion: text("template_version").notNull(),
    templateChecksumSha256: text("template_checksum_sha256").notNull(),
    mappingFingerprint: text("mapping_fingerprint").notNull(),
    disclosureVersion: text("disclosure_version").notNull(),
    ceremonyVersion: text("ceremony_version").notNull(),
    signatureRendererVersion: text("signature_renderer_version").notNull(),
    signatureAppearanceFingerprint: text(
      "signature_appearance_fingerprint"
    ).notNull(),
    applicationDataSnapshotFingerprint: text(
      "application_data_snapshot_fingerprint"
    ).notNull(),
    signerEvidenceFingerprint: text("signer_evidence_fingerprint").notNull(),
    signedPdfChecksumSha256: text("signed_pdf_checksum_sha256"),
    certificateChecksumSha256: text("certificate_checksum_sha256"),
    metadataSnapshot: jsonb("metadata_snapshot")
      .$type<ApplicationFinalArtifactMetadataSnapshot>()
      .notNull(),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    supersedesArtifactVersionId: uuid(
      "supersedes_artifact_version_id"
    ).references((): AnyPgColumn => applicationFinalArtifactVersions.id, {
      onDelete: "restrict"
    }),
    supersededByArtifactVersionId: uuid(
      "superseded_by_artifact_version_id"
    ).references((): AnyPgColumn => applicationFinalArtifactVersions.id, {
      onDelete: "set null"
    }),
    finalizedByUserId: uuid("finalized_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => [
    index("application_final_artifact_versions_organization_id_idx").on(
      table.organizationId
    ),
    index("application_final_artifact_versions_application_id_idx").on(
      table.applicationId
    ),
    index("application_final_artifact_versions_signing_ceremony_id_idx").on(
      table.signingCeremonyId
    ),
    index("application_final_artifact_versions_status_idx").on(table.status),
    uniqueIndex("application_final_artifact_versions_application_version_idx").on(
      table.applicationId,
      table.artifactVersion
    ),
    uniqueIndex("application_final_artifact_versions_fingerprint_idx").on(
      table.finalizationFingerprint,
    ),
    uniqueIndex(
      "application_final_artifact_versions_id_application_organization_idx",
    ).on(table.id, table.applicationId, table.organizationId),
    uniqueIndex(
      "application_final_artifact_versions_authoritative_application_idx",
    )
      .on(table.applicationId)
      .where(sql`${table.status} = 'finalized'`),
    foreignKey({
      name: "application_final_artifact_versions_ceremony_scope_fk",
      columns: [
        table.signingCeremonyId,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationSigningCeremonies.id,
        applicationSigningCeremonies.applicationId,
        applicationSigningCeremonies.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_final_artifact_versions_finalized_payload_check",
      sql`${table.status} <> 'finalized' or (${table.signedPdfChecksumSha256} is not null and ${table.certificateChecksumSha256} is not null and ${table.finalizedAt} is not null)`,
    ),
  ],
);

export const applicationFinalArtifactObjects = pgTable(
  "application_final_artifact_objects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    artifactVersionId: uuid("artifact_version_id").notNull(),
    kind: applicationFinalArtifactObjectKind("kind").notNull(),
    storageProvider: text("storage_provider").notNull().default("vercel_blob"),
    storageKey: text("storage_key").notNull(),
    storageVersion: text("storage_version"),
    mimeType: text("mime_type").notNull(),
    safeFilename: text("safe_filename").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    status: applicationFinalArtifactObjectStatus("status")
      .notNull()
      .default("stored"),
    storedAt: timestamp("stored_at", { withTimezone: true }).notNull(),
    ...timestamps
  },
  (table) => [
    index("application_final_artifact_objects_organization_id_idx").on(
      table.organizationId
    ),
    index("application_final_artifact_objects_application_id_idx").on(
      table.applicationId
    ),
    index("application_final_artifact_objects_version_id_idx").on(
      table.artifactVersionId
    ),
    uniqueIndex("application_final_artifact_objects_storage_key_idx").on(
      table.storageKey,
    ),
    uniqueIndex("application_final_artifact_objects_version_kind_idx").on(
      table.artifactVersionId,
      table.kind,
    ),
    foreignKey({
      name: "application_final_artifact_objects_version_scope_fk",
      columns: [
        table.artifactVersionId,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationFinalArtifactVersions.id,
        applicationFinalArtifactVersions.applicationId,
        applicationFinalArtifactVersions.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
  ],
);

export const applicationCompletedCopyCredentials = pgTable(
  "application_completed_copy_credentials",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    signingCeremonyId: uuid("signing_ceremony_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("application_completed_copy_credentials_organization_id_idx").on(
      table.organizationId,
    ),
    index("application_completed_copy_credentials_application_id_idx").on(
      table.applicationId,
    ),
    index("application_completed_copy_credentials_ceremony_scope_idx").on(
      table.signingCeremonyId,
      table.applicationId,
      table.organizationId,
    ),
    uniqueIndex("application_completed_copy_credentials_token_hash_idx").on(
      table.tokenHash,
    ),
    foreignKey({
      name: "application_completed_copy_credentials_ceremony_scope_fk",
      columns: [
        table.signingCeremonyId,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationSigningCeremonies.id,
        applicationSigningCeremonies.applicationId,
        applicationSigningCeremonies.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_completed_copy_credentials_token_hash_check",
      sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "application_completed_copy_credentials_expiry_check",
      sql`${table.expiresAt} = ${table.createdAt} + interval '30 days'`,
    ),
  ],
);

export const applicationFinalizationAttempts = pgTable(
  "application_finalization_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    artifactVersionId: uuid("artifact_version_id").notNull(),
    attemptNumber: integer("attempt_number").notNull(),
    status: applicationFinalizationAttemptStatus("status")
      .notNull()
      .default("started"),
    finalizationFingerprint: text("finalization_fingerprint").notNull(),
    ownerToken: uuid("owner_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    startedByUserId: uuid("started_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    ...timestamps
  },
  (table) => [
    index("application_finalization_attempts_organization_id_idx").on(
      table.organizationId
    ),
    index("application_finalization_attempts_application_id_idx").on(
      table.applicationId
    ),
    index("application_finalization_attempts_artifact_version_id_idx").on(
      table.artifactVersionId
    ),
    index("application_finalization_attempts_status_idx").on(table.status),
    uniqueIndex("application_finalization_attempts_version_number_idx").on(
      table.artifactVersionId,
      table.attemptNumber,
    ),
    uniqueIndex("application_finalization_attempts_live_owner_idx")
      .on(table.artifactVersionId)
      .where(sql`${table.status} = 'started'`),
    foreignKey({
      name: "application_finalization_attempts_version_scope_fk",
      columns: [
        table.artifactVersionId,
        table.applicationId,
        table.organizationId,
      ],
      foreignColumns: [
        applicationFinalArtifactVersions.id,
        applicationFinalArtifactVersions.applicationId,
        applicationFinalArtifactVersions.organizationId,
      ],
    })
      .onDelete("restrict")
      .onUpdate("no action"),
    check(
      "application_finalization_attempts_live_owner_check",
      sql`${table.status} <> 'started' or (${table.ownerToken} is not null and ${table.leaseExpiresAt} is not null)`,
    ),
  ],
);

export const documentRequestRows = pgTable(
  "document_request_rows",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    scopeType: text("scope_type").notNull(),
    scopeId: uuid("scope_id").notNull(),
    onlineApplicationFormId: uuid("online_application_form_id").references(
      () => onlineApplicationForms.id,
      { onDelete: "cascade" }
    ),
    applicationId: uuid("application_id").references(() => applications.id, {
      onDelete: "cascade"
    }),
    publicSubmissionSessionId: uuid(
      "public_submission_session_id"
    ).references(() => publicSubmissionSessions.id, {
      onDelete: "cascade"
    }),
    requestKey: text("request_key").notNull(),
    label: text("label").notNull(),
    requirementLevel: documentRequestRequirementLevel(
      "requirement_level"
    ).notNull(),
    source: documentRequestRowSource("source").notNull(),
    sourcePackageDocumentKey: text("source_package_document_key"),
    status: documentRequestRowStatus("status").notNull().default("active"),
    displayOrder: integer("display_order").notNull().default(0),
    ...timestamps
  },
  (table) => [
    index("document_request_rows_organization_id_idx").on(table.organizationId),
    index("document_request_rows_online_form_id_idx").on(
      table.onlineApplicationFormId
    ),
    index("document_request_rows_application_id_idx").on(table.applicationId),
    index("document_request_rows_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    index("document_request_rows_scope_idx").on(table.scopeType, table.scopeId),
    uniqueIndex("document_request_rows_scope_request_key_idx").on(
      table.organizationId,
      table.scopeType,
      table.scopeId,
      table.requestKey
    )
  ]
);

export const documentRequestRounds = pgTable(
  "document_request_rounds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    publicDocumentUploadLinkId: uuid("public_document_upload_link_id")
      .notNull()
      .references(() => publicDocumentUploadLinks.id, { onDelete: "cascade" }),
    status: documentRequestRoundStatus("status").notNull().default("active"),
    requestMessageSnapshot: text("request_message_snapshot"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    index("document_request_rounds_organization_id_idx").on(table.organizationId),
    index("document_request_rounds_application_id_idx").on(table.applicationId),
    index("document_request_rounds_link_id_idx").on(
      table.publicDocumentUploadLinkId
    ),
    index("document_request_rounds_status_idx").on(table.status),
    index("document_request_rounds_link_status_idx").on(
      table.publicDocumentUploadLinkId,
      table.status
    )
  ]
);

export const documentRequestRoundItems = pgTable(
  "document_request_round_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    documentRequestRoundId: uuid("document_request_round_id")
      .notNull()
      .references(() => documentRequestRounds.id, { onDelete: "cascade" }),
    documentRequestRowId: uuid("document_request_row_id")
      .notNull()
      .references(() => documentRequestRows.id, { onDelete: "cascade" }),
    status: documentRequestRoundItemStatus("status").notNull().default("active"),
    includedByUserId: uuid("included_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    removedByUserId: uuid("removed_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    displayOrder: integer("display_order").notNull().default(0),
    ...timestamps
  },
  (table) => [
    index("document_request_round_items_organization_id_idx").on(
      table.organizationId
    ),
    index("document_request_round_items_round_id_idx").on(
      table.documentRequestRoundId
    ),
    index("document_request_round_items_row_id_idx").on(
      table.documentRequestRowId
    ),
    index("document_request_round_items_status_idx").on(table.status),
    uniqueIndex("document_request_round_items_round_row_uidx").on(
      table.documentRequestRoundId,
      table.documentRequestRowId
    )
  ]
);

// Upload infrastructure only: pending attempts are not document receipts or Activity.
// Terminal attempts retain their provenance even if the document's scope later moves.
export const documentUploadAttempts = pgTable(
  "document_upload_attempts",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    applicationId: uuid("application_id"),
    merchantId: uuid("merchant_id"),
    publicSubmissionSessionId: uuid("public_submission_session_id"),
    actorKey: text("actor_key").notNull(),
    requestId: uuid("request_id").notNull(),
    documentRequestRowId: uuid("document_request_row_id"),
    supportingRowId: uuid("supporting_row_id"),
    documentType: text("document_type").notNull(),
    safeDisplayFilename: text("safe_display_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    checksumSha256: text("checksum_sha256"),
    storageKey: text("storage_key").notNull(),
    status: text("status").notNull().default("pending"),
    committedDocumentId: uuid("committed_document_id"),
    ...timestamps,
  },
  (table) => [
    foreignKey({ name: "document_upload_attempts_merchant_scope_fk", columns: [table.merchantId, table.organizationId], foreignColumns: [merchants.id, merchants.organizationId] }).onDelete("restrict"),
    index("document_upload_attempts_merchant_idx").on(table.merchantId),
    uniqueIndex("document_upload_attempts_request_uidx").on(
      table.organizationId,
      table.actorKey,
      table.requestId,
    ),
    uniqueIndex("document_upload_attempts_storage_uidx").on(table.storageKey),
    index("document_upload_attempts_supporting_group_idx").on(table.supportingRowId),
    check(
      "document_upload_attempts_outcome_check",
      sql`${table.status} in ('pending', 'committed', 'abandoned') and ((${table.status} = 'committed') = (${table.committedDocumentId} is not null))`,
    ),
    check(
      "document_upload_attempts_scope_check",
      sql`(${table.merchantId} is null and (${table.applicationId} is not null or ${table.publicSubmissionSessionId} is not null)) or (${table.merchantId} is not null and ${table.applicationId} is null and ${table.publicSubmissionSessionId} is null and ${table.documentRequestRowId} is null and ${table.supportingRowId} is null and ${table.actorKey} like 'internal_user:%')`,
    ),
  ],
);

export const publicSubmissionDocuments = pgTable(
  "public_submission_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    publicSubmissionSessionId: uuid("public_submission_session_id").references(
      () => publicSubmissionSessions.id,
      { onDelete: "cascade" }
    ),
    documentRequestRowId: uuid("document_request_row_id").references(
      () => documentRequestRows.id,
      { onDelete: "set null" }
    ),
    documentRequestRoundId: uuid("document_request_round_id").references(
      () => documentRequestRounds.id,
      { onDelete: "set null" }
    ),
    documentRequestRoundItemId: uuid(
      "document_request_round_item_id"
    ).references(() => documentRequestRoundItems.id, {
      onDelete: "set null"
    }),
    applicationId: uuid("application_id").references(() => applications.id, {
      onDelete: "set null"
    }),
    merchantId: uuid("merchant_id"),
    requirementKey: text("requirement_key").notNull(),
    documentType: text("document_type").notNull(),
    safeDisplayFilename: text("safe_display_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageProvider: text("storage_provider").notNull().default("vercel_blob"),
    storageKey: text("storage_key").notNull(),
    storageVersion: text("storage_version"),
    checksumSha256: text("checksum_sha256"),
    status: text("status").notNull().default("uploaded"),
    uploadedByType: documentUploadActorType("uploaded_by_type")
      .notNull()
      .default("merchant"),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    uploadedByPublicSessionId: uuid(
      "uploaded_by_public_session_id"
    ).references(() => publicSubmissionSessions.id, {
      onDelete: "set null"
    }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => [
    foreignKey({ name: "public_submission_documents_merchant_scope_fk", columns: [table.merchantId, table.organizationId], foreignColumns: [merchants.id, merchants.organizationId] }).onDelete("restrict"),
    index("public_submission_documents_merchant_uploaded_idx").on(table.merchantId, table.uploadedAt, table.id),
    index("public_submission_documents_organization_id_idx").on(
      table.organizationId
    ),
    index("public_submission_documents_session_id_idx").on(
      table.publicSubmissionSessionId
    ),
    index("public_submission_documents_request_row_id_idx").on(
      table.documentRequestRowId
    ),
    index("public_submission_documents_request_round_id_idx").on(
      table.documentRequestRoundId
    ),
    index("public_submission_documents_request_round_item_id_idx").on(
      table.documentRequestRoundItemId
    ),
    index("public_submission_documents_application_id_idx").on(
      table.applicationId
    ),
    index("public_submission_documents_uploaded_by_user_id_idx").on(
      table.uploadedByUserId
    ),
    index("public_submission_documents_uploaded_by_public_session_id_idx").on(
      table.uploadedByPublicSessionId
    ),
    index("public_submission_documents_session_requirement_idx").on(
      table.publicSubmissionSessionId,
      table.requirementKey
    ),
    index("public_submission_documents_session_status_idx").on(
      table.publicSubmissionSessionId,
      table.status
    ),
    check(
      "public_submission_documents_parent_scope_check",
      sql`(${table.merchantId} is null and (${table.publicSubmissionSessionId} is not null or ${table.applicationId} is not null)) or (${table.merchantId} is not null and ${table.applicationId} is null and ${table.publicSubmissionSessionId} is null and ${table.documentRequestRowId} is null and ${table.documentRequestRoundId} is null and ${table.documentRequestRoundItemId} is null and ${table.uploadedByType} = 'internal_user' and ${table.uploadedByPublicSessionId} is null)`
    )
  ]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type OrganizationMembership = typeof organizationMemberships.$inferSelect;
export type NewOrganizationMembership =
  typeof organizationMemberships.$inferInsert;
export type Merchant = typeof merchants.$inferSelect;
export type NewMerchant = typeof merchants.$inferInsert;
export type Application = typeof applications.$inferSelect;
export type NewApplication = typeof applications.$inferInsert;
export type ApplicationResponsibilityHistory =
  typeof applicationResponsibilityHistory.$inferSelect;
export type NewApplicationResponsibilityHistory =
  typeof applicationResponsibilityHistory.$inferInsert;
export type ApplicationPacketSetup = typeof applicationPacketSetups.$inferSelect;
export type NewApplicationPacketSetup =
  typeof applicationPacketSetups.$inferInsert;
export type ApplicationRecipient = typeof applicationRecipients.$inferSelect;
export type NewApplicationRecipient = typeof applicationRecipients.$inferInsert;
export type ApplicationPricing = typeof applicationPricing.$inferSelect;
export type NewApplicationPricing = typeof applicationPricing.$inferInsert;
export type PricingTemplate = typeof pricingTemplates.$inferSelect;
export type NewPricingTemplate = typeof pricingTemplates.$inferInsert;
export type OnlineApplicationForm = typeof onlineApplicationForms.$inferSelect;
export type NewOnlineApplicationForm =
  typeof onlineApplicationForms.$inferInsert;
export type IndividualPacketCompletionLink =
  typeof individualPacketCompletionLinks.$inferSelect;
export type NewIndividualPacketCompletionLink =
  typeof individualPacketCompletionLinks.$inferInsert;
export type PublicSubmissionSession =
  typeof publicSubmissionSessions.$inferSelect;
export type NewPublicSubmissionSession =
  typeof publicSubmissionSessions.$inferInsert;
export type PublicSubmissionContinuationLink =
  typeof publicSubmissionContinuationLinks.$inferSelect;
export type NewPublicSubmissionContinuationLink =
  typeof publicSubmissionContinuationLinks.$inferInsert;
export type PublicDocumentUploadLink =
  typeof publicDocumentUploadLinks.$inferSelect;
export type NewPublicDocumentUploadLink =
  typeof publicDocumentUploadLinks.$inferInsert;
export type PublicSubmissionBankAccount =
  typeof publicSubmissionBankAccounts.$inferSelect;
export type NewPublicSubmissionBankAccount =
  typeof publicSubmissionBankAccounts.$inferInsert;
export type PublicSubmissionOwnerIdentityRecord =
  typeof publicSubmissionOwnerIdentityRecords.$inferSelect;
export type NewPublicSubmissionOwnerIdentityRecord =
  typeof publicSubmissionOwnerIdentityRecords.$inferInsert;
export type ApplicationSigningInputSnapshot =
  typeof applicationSigningInputSnapshots.$inferSelect;
export type NewApplicationSigningInputSnapshot =
  typeof applicationSigningInputSnapshots.$inferInsert;
export type ApplicationSigningInputSnapshotProtectedValue =
  typeof applicationSigningInputSnapshotProtectedValues.$inferSelect;
export type NewApplicationSigningInputSnapshotProtectedValue =
  typeof applicationSigningInputSnapshotProtectedValues.$inferInsert;
export type ApplicationSigningCeremony =
  typeof applicationSigningCeremonies.$inferSelect;
export type NewApplicationSigningCeremony =
  typeof applicationSigningCeremonies.$inferInsert;
export type ApplicationFinalArtifactVersion =
  typeof applicationFinalArtifactVersions.$inferSelect;
export type NewApplicationFinalArtifactVersion =
  typeof applicationFinalArtifactVersions.$inferInsert;
export type ApplicationFinalArtifactObject =
  typeof applicationFinalArtifactObjects.$inferSelect;
export type NewApplicationFinalArtifactObject =
  typeof applicationFinalArtifactObjects.$inferInsert;
export type ApplicationFinalizationAttempt =
  typeof applicationFinalizationAttempts.$inferSelect;
export type NewApplicationFinalizationAttempt =
  typeof applicationFinalizationAttempts.$inferInsert;
export type DocumentRequestRow = typeof documentRequestRows.$inferSelect;
export type NewDocumentRequestRow = typeof documentRequestRows.$inferInsert;
export type DocumentRequestRound = typeof documentRequestRounds.$inferSelect;
export type NewDocumentRequestRound = typeof documentRequestRounds.$inferInsert;
export type DocumentRequestRoundItem =
  typeof documentRequestRoundItems.$inferSelect;
export type NewDocumentRequestRoundItem =
  typeof documentRequestRoundItems.$inferInsert;
export type PublicSubmissionDocument =
  typeof publicSubmissionDocuments.$inferSelect;
export type NewPublicSubmissionDocument =
  typeof publicSubmissionDocuments.$inferInsert;

/** Original API intent survives mutable Application state and credential replacement. */
export const partnerApplicationCreateReceipts = pgTable("partner_application_create_receipts", {
  id: uuid("id").defaultRandom().primaryKey(),
  environment: partnerEnvironment("environment").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  requestId: uuid("request_id").notNull(),
  normalizationVersion: integer("normalization_version").notNull(),
  originalIntent: jsonb("original_intent").$type<Record<string, unknown>>().notNull(),
  encryptedPayload: jsonb("encrypted_payload").$type<PublicSubmissionSensitiveEncryptedPayload>().notNull(),
  encryptionKeyId: text("encryption_key_id").notNull(),
  encryptionVersion: integer("encryption_version").notNull(),
  resolvedPricing: jsonb("resolved_pricing").$type<Record<string, unknown>>().notNull(),
  applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "restrict" }),
  initialLinkId: uuid("initial_link_id").notNull().references(() => individualPacketCompletionLinks.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("partner_create_identity_idx").on(t.environment, t.organizationId, t.callerId, t.requestId),
  uniqueIndex("partner_create_application_idx").on(t.applicationId),
  check("partner_create_version_check", sql`${t.normalizationVersion} = 1 and ${t.encryptionVersion} = 1`),
  check("partner_create_json_check", sql`jsonb_typeof(${t.originalIntent}) = 'object' and jsonb_typeof(${t.resolvedPricing}) = 'object' and jsonb_typeof(${t.encryptedPayload}) = 'object'`),
]);

/** Three bounded rows per stable caller; shared across instances and replacement keys. */
export const partnerApiRateCounters = pgTable("partner_api_rate_counters", {
  id: uuid("id").defaultRandom().primaryKey(),
  environment: partnerEnvironment("environment").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  operation: text("operation").notNull(),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull(),
}, t => [
  uniqueIndex("partner_api_rate_scope_idx").on(t.environment, t.organizationId, t.callerId, t.operation),
  check("partner_api_rate_operation_check", sql`${t.operation} in ('create', 'read', 'reissue')`),
  check("partner_api_rate_attempts_check", sql`${t.attempts} between 1 and 121`),
]);

export const partnerApplicationReissueReceipts = pgTable("partner_application_reissue_receipts", {
  id: uuid("id").defaultRandom().primaryKey(),
  environment: partnerEnvironment("environment").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "restrict" }),
  operation: text("operation").notNull(),
  requestId: uuid("request_id").notNull(),
  predecessorLinkId: uuid("predecessor_link_id").notNull().references(() => individualPacketCompletionLinks.id, { onDelete: "restrict" }),
  replacementLinkId: uuid("replacement_link_id").notNull().references(() => individualPacketCompletionLinks.id, { onDelete: "restrict" }),
  sessionId: uuid("session_id").notNull().references(() => publicSubmissionSessions.id, { onDelete: "restrict" }),
  credentialOperationId: uuid("credential_operation_id").notNull().references(() => partnerCredentialOperations.id, { onDelete: "restrict" }),
  providerKeyId: text("provider_key_id").notNull(),
  encryptedPayload: jsonb("encrypted_payload").$type<PublicSubmissionSensitiveEncryptedPayload>().notNull(),
  encryptionKeyId: text("encryption_key_id").notNull(),
  encryptionVersion: integer("encryption_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("partner_reissue_identity_idx").on(t.environment, t.organizationId, t.callerId, t.applicationId, t.operation, t.requestId),
  uniqueIndex("partner_reissue_predecessor_idx").on(t.predecessorLinkId),
  uniqueIndex("partner_reissue_replacement_idx").on(t.replacementLinkId),
  check("partner_reissue_encryption_check", sql`${t.encryptionVersion} = 1 and ${t.encryptionKeyId} = 'public_form_sensitive_data_key_v1' and jsonb_typeof(${t.encryptedPayload}) = 'object' and ${t.encryptedPayload} ->> 'algorithm' = 'aes-256-gcm'`),
  check("partner_reissue_operation_check", sql`${t.operation} = 'handoff_reissue' and ${t.predecessorLinkId} <> ${t.replacementLinkId}`),
]);

// Purpose-specific partner inspection evidence; internal recent-auth reveal stays separate.
export const partnerApplicationAccessEvents = pgTable("partner_application_access_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  environment: partnerEnvironment("environment").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  callerId: uuid("caller_id").notNull().references(() => partnerCallers.id, { onDelete: "restrict" }),
  applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "restrict" }),
  actorKind: text("actor_kind").notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
  actorClerkUserId: text("actor_clerk_user_id"),
  credentialOperationId: uuid("credential_operation_id").references(() => partnerCredentialOperations.id, { onDelete: "restrict" }),
  providerKeyId: text("provider_key_id"),
  accessClass: text("access_class").notNull(),
  artifactVersionId: uuid("artifact_version_id").references(() => applicationFinalArtifactVersions.id, { onDelete: "restrict" }),
  result: text("result").notNull(),
  policy: text("policy").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("partner_access_application_time_idx").on(t.applicationId, t.occurredAt),
  index("partner_access_caller_time_idx").on(t.callerId, t.occurredAt),
  check("partner_access_actor_check", sql`(${t.actorKind} = 'machine' and ${t.actorUserId} is null and ${t.actorClerkUserId} is null and ${t.credentialOperationId} is not null and ${t.providerKeyId} is not null) or (${t.actorKind} in ('partner_user','platform_inspection') and ${t.actorUserId} is not null and ${t.actorClerkUserId} is not null and ${t.credentialOperationId} is null and ${t.providerKeyId} is null)`),
  check("partner_access_class_check", sql`(${t.accessClass} = 'current_answers' and ${t.artifactVersionId} is null) or (${t.accessClass} in ('signed_pdf','esignature_certificate') and ${t.artifactVersionId} is not null)`),
  check("partner_access_result_policy_check", sql`${t.result} in ('released','unavailable') and ${t.policy} = 'partner_application_retrieval:v1'`),
]);

// Residual foundation (the related implementation). No feature routes or live activation.
// Authority keys are relational; JSON is limited to immutable evidence/results.
const residualIdentity = () => ({
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
});
const residualTermValues = () => ({
  mode: text("mode").notNull(),
  basis: text("basis").notNull(),
  rate: numeric("rate"),
  lowRate: numeric("low_rate"),
  moderateRate: numeric("moderate_rate"),
  highRate: numeric("high_rate"),
  monthlyCents: bigint("monthly_cents", { mode: "bigint" }),
});

export const merchantAccounts = pgTable("merchant_accounts", {
  ...residualIdentity(), merchantId: uuid("merchant_id").notNull(), productId: uuid("product_id").notNull(),
  provider: text("provider").notNull(), kind: text("kind").notNull(), namespace: text("namespace").notNull(),
  identifier: text("identifier").notNull(), version: integer("version").notNull().default(1),
  evidence: jsonb("evidence").notNull(), ...timestamps,
}, t => [
  uniqueIndex("merchant_accounts_scope_uidx").on(t.id, t.organizationId),
  uniqueIndex("merchant_accounts_merchant_scope_uidx").on(t.id, t.organizationId, t.merchantId),
  uniqueIndex("merchant_accounts_identity_uidx").on(t.organizationId, t.provider, t.kind, t.namespace, t.identifier),
  foreignKey({ name: "merchant_accounts_product_fk", columns: [t.productId,t.organizationId,t.merchantId], foreignColumns: [merchantProducts.id,merchantProducts.organizationId,merchantProducts.merchantId] }).onDelete("restrict"),
  check("merchant_accounts_values_check", sql`${t.kind} in ('processor','gateway') and length(${t.provider}) > 0 and length(${t.namespace}) > 0 and length(${t.identifier}) > 0 and ${t.version} > 0`),
]);
export const accountCrosswalks = pgTable("account_crosswalks", {
  ...residualIdentity(), accountId: uuid("account_id").notNull(), namespace: text("namespace").notNull(),
  identifier: text("identifier").notNull(), evidence: jsonb("evidence").notNull(), version: integer("version").notNull().default(1), ...timestamps,
}, t => [
  foreignKey({ name: "account_crosswalks_account_fk", columns: [t.accountId,t.organizationId], foreignColumns: [merchantAccounts.id,merchantAccounts.organizationId] }).onDelete("restrict"),
  uniqueIndex("account_crosswalks_identity_uidx").on(t.organizationId,t.accountId,t.namespace,t.identifier),
  check("account_crosswalks_values_check", sql`length(${t.namespace}) > 0 and length(${t.identifier}) > 0 and ${t.version} > 0`),
]);
export const earningsPayees = pgTable("earnings_payees", {
  ...residualIdentity(), kind: text("kind").notNull(), name: text("name").notNull(), email: text("email"), phone: text("phone"), businessName: text("business_name"),
  userId: uuid("user_id"), userLinkEvidence: jsonb("user_link_evidence"), ...timestamps,
}, t => [
  uniqueIndex("earnings_payees_scope_uidx").on(t.id,t.organizationId),
  uniqueIndex("earnings_payees_user_uidx").on(t.organizationId,t.userId),
  foreignKey({ name: "earnings_payees_user_fk", columns: [t.organizationId,t.userId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("earnings_payees_values_check", sql`${t.kind} in ('agent','referral') and length(trim(${t.name})) > 0 and ((${t.userId} is null) = (${t.userLinkEvidence} is null))`),
]);
export const residualTermSchedules = pgTable("residual_term_schedules", {
  ...residualIdentity(), payeeId: uuid("payee_id"), merchantId: uuid("merchant_id"), accountId: uuid("account_id"),
  component: text("component").notNull(), generation: integer("generation").notNull().default(0),
  agreementScheduleId: uuid("agreement_schedule_id"), ...timestamps,
}, t => [
  uniqueIndex("residual_term_schedules_scope_uidx").on(t.id,t.organizationId),
  // NULL scope members are made unique by matching partial indexes.
  uniqueIndex("residual_agreement_scope_uidx").on(t.organizationId,t.payeeId,t.component).where(sql`${t.merchantId} is null`),
  uniqueIndex("residual_business_term_scope_uidx").on(t.organizationId,t.payeeId,t.merchantId,t.component).where(sql`${t.merchantId} is not null and ${t.accountId} is null`),
  uniqueIndex("residual_account_term_scope_uidx").on(t.organizationId,t.payeeId,t.merchantId,t.accountId,t.component).where(sql`${t.accountId} is not null`),
  foreignKey({ name: "residual_schedule_payee_fk", columns: [t.payeeId,t.organizationId], foreignColumns: [earningsPayees.id,earningsPayees.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_schedule_merchant_fk", columns: [t.merchantId,t.organizationId], foreignColumns: [merchants.id,merchants.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_schedule_account_fk", columns: [t.accountId,t.organizationId], foreignColumns: [merchantAccounts.id,merchantAccounts.organizationId] }).onDelete("restrict"),
  uniqueIndex("residual_company_account_scope_uidx").on(t.organizationId,t.accountId).where(sql`${t.component}='company_retention'`),
  check("residual_schedule_scope_check", sql`${t.generation} >= 0 and ((${t.component}='company_retention' and ${t.payeeId} is null and ${t.accountId} is not null and ${t.merchantId} is not null and ${t.agreementScheduleId} is null) or (${t.component} in ('primary','merchant_referral','agent_referral','fixed') and ${t.payeeId} is not null and (${t.accountId} is null or ${t.merchantId} is not null) and (${t.agreementScheduleId} is null or ${t.merchantId} is not null)))`),
]);
export const residualTermVersions = pgTable("residual_term_versions", {
  ...residualIdentity(), scheduleId: uuid("schedule_id").notNull(), effectiveMonth: date("effective_month", { mode: "string" }).notNull(),
  generation: integer("generation").notNull(), sourceRevisionId: uuid("source_revision_id"),
  replacesTermVersionId: uuid("replaces_term_version_id"), ...residualTermValues(),
  actorUserId: uuid("actor_user_id").notNull(), reason: text("reason").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_terms_scope_uidx").on(t.id,t.organizationId,t.scheduleId),
  uniqueIndex("residual_terms_generation_uidx").on(t.scheduleId,t.generation),
  uniqueIndex("residual_terms_predecessor_uidx").on(t.replacesTermVersionId).where(sql`${t.replacesTermVersionId} is not null`),
  foreignKey({ name: "residual_terms_predecessor_fk", columns: [t.replacesTermVersionId,t.organizationId,t.scheduleId], foreignColumns: [t.id,t.organizationId,t.scheduleId] }).onDelete("restrict"),
  foreignKey({ name: "residual_terms_schedule_fk", columns: [t.scheduleId,t.organizationId], foreignColumns: [residualTermSchedules.id,residualTermSchedules.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_terms_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_terms_month_check", sql`extract(day from ${t.effectiveMonth}) = 1 and ${t.generation} > 0 and length(trim(${t.reason})) > 0`),
]);
export const residualReportDefinitions = pgTable("residual_report_definitions", {
  ...residualIdentity(), provider: text("provider").notNull(), reportScope: text("report_scope").notNull(), version: integer("version").notNull(),
  role: text("role").notNull(), format: text("format").notNull(), mapping: jsonb("mapping").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_report_scope_uidx").on(t.id,t.organizationId),
  uniqueIndex("residual_report_version_uidx").on(t.organizationId,t.provider,t.reportScope,t.version),
  check("residual_report_values_check", sql`${t.version} > 0 and ${t.role} in ('revenue','reference','comparison') and ${t.format} in ('csv','xlsx','xls') and length(${t.provider}) > 0 and length(${t.reportScope}) > 0`),
]);
export const residualMonths = pgTable("residual_months", {
  ...residualIdentity(), reportingMonth: date("reporting_month", { mode: "string" }).notNull(), publishedRevisionId: uuid("published_revision_id"),
  ...timestamps,
}, t => [
  uniqueIndex("residual_month_scope_uidx").on(t.id,t.organizationId),
  uniqueIndex("residual_month_date_uidx").on(t.organizationId,t.reportingMonth),
  check("residual_month_first_day", sql`extract(day from ${t.reportingMonth}) = 1`),
]);
export const residualRevisions = pgTable("residual_revisions", {
  ...residualIdentity(), monthId: uuid("month_id").notNull(), revision: integer("revision").notNull(),
  parentApprovedRevisionId: uuid("parent_approved_revision_id"),
  status: text("status").notNull().default("draft"), generation: integer("generation").notNull().default(0),
  calculatedGeneration: integer("calculated_generation"), calculationVersion: text("calculation_version"),
  results: jsonb("results"), packageArtifactId: uuid("package_artifact_id"),
  approvedByUserId: uuid("approved_by_user_id"), approvedAt: timestamp("approved_at", { withTimezone: true }), ...timestamps,
}, t => [
  uniqueIndex("residual_revision_scope_uidx").on(t.id,t.organizationId),
  uniqueIndex("residual_revision_month_scope_uidx").on(t.id,t.organizationId,t.monthId),
  uniqueIndex("residual_revision_number_uidx").on(t.monthId,t.revision),
  uniqueIndex("residual_one_draft_uidx").on(t.monthId).where(sql`${t.status} = 'draft'`),
  foreignKey({ name: "residual_revision_parent_fk", columns: [t.parentApprovedRevisionId,t.organizationId,t.monthId], foreignColumns: [t.id,t.organizationId,t.monthId] }).onDelete("restrict"),
  foreignKey({ name: "residual_revision_month_fk", columns: [t.monthId,t.organizationId], foreignColumns: [residualMonths.id,residualMonths.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_revision_actor_fk", columns: [t.organizationId,t.approvedByUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_revision_state_check", sql`${t.revision} > 0 and ${t.generation} >= 0 and ${t.status} in ('draft','approved') and ((${t.status} = 'approved' and ${t.approvedByUserId} is not null and ${t.approvedAt} is not null and ${t.packageArtifactId} is not null and ${t.results} is not null and ${t.calculatedGeneration} = ${t.generation}) or (${t.status} = 'draft' and ${t.approvedByUserId} is null and ${t.approvedAt} is null))`),
]);
export const residualArtifacts = pgTable("residual_artifacts", {
  ...residualIdentity(), monthId: uuid("month_id"), payeeId: uuid("payee_id"), revisionId: uuid("revision_id"), termVersionId: uuid("term_version_id"), scheduleId: uuid("schedule_id"),
  kind: text("kind").notNull(), inputGeneration: integer("input_generation"), actorUserId: uuid("actor_user_id").notNull(), requestId: uuid("request_id").notNull(),
  status: text("status").notNull().default("pending"), storageKey: text("storage_key").notNull(), checksum: text("checksum").notNull(),
  filename: text("filename").notNull(), mimeType: text("mime_type").notNull(), sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
  manifest: jsonb("manifest"), committedAt: timestamp("committed_at", { withTimezone: true }), cleanupConfirmedAt: timestamp("cleanup_confirmed_at", { withTimezone: true }), ...timestamps,
}, t => [
  uniqueIndex("residual_artifact_scope_uidx").on(t.id,t.organizationId),
  uniqueIndex("residual_artifact_revision_scope_uidx").on(t.id,t.organizationId,t.revisionId),
  uniqueIndex("residual_artifact_request_uidx").on(t.organizationId,t.actorUserId,t.requestId),
  uniqueIndex("residual_artifact_storage_uidx").on(t.storageKey),
  uniqueIndex("residual_original_content_uidx").on(t.monthId,t.checksum).where(sql`${t.kind} = 'original' and ${t.status} <> 'abandoned'`),
  foreignKey({ name: "residual_artifact_month_fk", columns: [t.monthId,t.organizationId], foreignColumns: [residualMonths.id,residualMonths.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_artifact_revision_fk", columns: [t.revisionId,t.organizationId,t.monthId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId,residualRevisions.monthId] }).onDelete("restrict"),
  foreignKey({ name: "residual_artifact_payee_fk", columns: [t.payeeId,t.organizationId], foreignColumns: [earningsPayees.id,earningsPayees.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_artifact_term_fk", columns: [t.termVersionId,t.organizationId,t.scheduleId], foreignColumns: [residualTermVersions.id,residualTermVersions.organizationId,residualTermVersions.scheduleId] }).onDelete("restrict"),
  foreignKey({ name: "residual_artifact_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_artifact_owner_check", sql`(${t.kind} = 'original' and ${t.monthId} is not null and ${t.payeeId} is null and ${t.revisionId} is null and ${t.termVersionId} is null and ${t.scheduleId} is null) or (${t.kind} = 'package' and ${t.monthId} is not null and ${t.revisionId} is not null and ${t.payeeId} is null and ${t.termVersionId} is null and ${t.scheduleId} is null) or (${t.kind} = 'agreement' and ${t.payeeId} is not null and ${t.monthId} is null and ${t.revisionId} is null and ((${t.termVersionId} is null) = (${t.scheduleId} is null)))`),
  check("residual_artifact_state_check", sql`${t.status} in ('pending','committed','abandoned') and ((${t.status} = 'committed') = (${t.committedAt} is not null)) and (${t.cleanupConfirmedAt} is null or ${t.status} = 'abandoned') and ${t.checksum} ~ '^[a-f0-9]{64}$' and ${t.sizeBytes} > 0`),
]);
export const residualRevisionSources = pgTable("residual_revision_sources", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), definitionId: uuid("definition_id").notNull(),
  reportScope: text("report_scope").notNull(), selected: boolean("selected").notNull().default(true), artifactId: uuid("artifact_id"), replacesSourceId: uuid("replaces_source_id"),
  disposition: text("disposition").notNull().default("awaiting"), reason: text("reason"), ...timestamps,
}, t => [
  uniqueIndex("residual_source_scope_uidx").on(t.id,t.organizationId,t.revisionId),
  uniqueIndex("residual_source_entry_uidx").on(t.revisionId,t.definitionId,t.reportScope).where(sql`${t.selected}`),
  foreignKey({ name: "residual_source_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_source_definition_fk", columns: [t.definitionId,t.organizationId], foreignColumns: [residualReportDefinitions.id,residualReportDefinitions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_source_artifact_fk", columns: [t.artifactId,t.organizationId], foreignColumns: [residualArtifacts.id,residualArtifacts.organizationId] }).onDelete("restrict"),
  check("residual_source_state_check", sql`${t.disposition} in ('awaiting','attention','ready','excluded') and (${t.disposition} <> 'ready' or ${t.artifactId} is not null) and (${t.disposition} <> 'excluded' or length(trim(${t.reason})) > 0 and ${t.reason} is not null)`),
]);
export const residualContributions = pgTable("residual_contributions", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), sourceId: uuid("source_id").notNull(),
  coordinate: text("coordinate").notNull(), adapterVersion: text("adapter_version").notNull(),
  accountId: uuid("account_id"), merchantId: uuid("merchant_id"), rawIdentifiers: jsonb("raw_identifiers").notNull(),
  sourcePeriod: jsonb("source_period"), rawAmount: text("raw_amount"), amount: numeric("amount"),
  sourcePayoutRaw: text("source_payout_raw"),
  sourcePayoutAmount: numeric("source_payout_amount"),
  sourcePayoutCoordinate: text("source_payout_coordinate"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_contribution_scope_uidx").on(t.id,t.organizationId,t.revisionId),
  uniqueIndex("residual_contribution_line_uidx").on(t.sourceId,t.adapterVersion,t.coordinate),
  foreignKey({ name: "residual_contribution_source_fk", columns: [t.sourceId,t.organizationId,t.revisionId], foreignColumns: [residualRevisionSources.id,residualRevisionSources.organizationId,residualRevisionSources.revisionId] }).onDelete("restrict"),
  foreignKey({ name: "residual_contribution_account_fk", columns: [t.accountId,t.organizationId], foreignColumns: [merchantAccounts.id,merchantAccounts.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_contribution_merchant_fk", columns: [t.merchantId,t.organizationId], foreignColumns: [merchants.id,merchants.organizationId] }).onDelete("restrict"),
  check("residual_contribution_values_check", sql`(${t.accountId} is null or ${t.merchantId} is not null) and (${t.amount} is null or ${t.amount}::text not in ('NaN','Infinity','-Infinity'))`),
  check("residual_source_payout_values_check", sql`case when ${t.sourcePayoutRaw} is null then ${t.sourcePayoutAmount} is null and ${t.sourcePayoutCoordinate} is null else coalesce(${t.rawIdentifiers}->>'family' = 'cardconnect',false) and ${t.sourcePayoutCoordinate} is not null and ${t.sourcePayoutCoordinate} ~ '^Sheet0!N[0-9]+$' and (case when ${t.sourcePayoutRaw} = '' then ${t.sourcePayoutAmount} is null when ${t.sourcePayoutRaw} ~ '^-?[0-9]{1,80}([.][0-9]{1,40})?([eE][+-]?[0-9]{1,3})?$' then ${t.sourcePayoutAmount} is not null and ${t.sourcePayoutAmount} = ${t.sourcePayoutRaw}::numeric else false end) end`),
]);
/** A cancellation removes the named effective boundary from future selection;
 * immutable superseded versions at that boundary do not become active again. */
export const residualTermCancellations = pgTable("residual_term_cancellations", {
  ...residualIdentity(), scheduleId: uuid("schedule_id").notNull(), termVersionId: uuid("term_version_id").notNull(),
  generation: integer("generation").notNull(), actorUserId: uuid("actor_user_id").notNull(),
  reason: text("reason").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_cancellation_term_uidx").on(t.termVersionId),
  uniqueIndex("residual_cancellation_generation_uidx").on(t.scheduleId,t.generation),
  foreignKey({ name: "residual_cancellation_term_fk", columns: [t.termVersionId,t.organizationId,t.scheduleId], foreignColumns: [residualTermVersions.id,residualTermVersions.organizationId,residualTermVersions.scheduleId] }).onDelete("restrict"),
  foreignKey({ name: "residual_cancellation_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_cancellation_values_check", sql`${t.generation} > 0 and length(trim(${t.reason})) > 0`),
]);

export const residualDecisions = pgTable("residual_decisions", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), contributionId: uuid("contribution_id"), sourceId: uuid("source_id"),
  kind: text("kind").notNull(), reason: text("reason").notNull(), evidence: jsonb("evidence").notNull(),
  actorUserId: uuid("actor_user_id").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  foreignKey({ name: "residual_decision_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_decision_line_fk", columns: [t.contributionId,t.organizationId,t.revisionId], foreignColumns: [residualContributions.id,residualContributions.organizationId,residualContributions.revisionId] }).onDelete("restrict"),
  foreignKey({ name: "residual_decision_source_fk", columns: [t.sourceId,t.organizationId,t.revisionId], foreignColumns: [residualRevisionSources.id,residualRevisionSources.organizationId,residualRevisionSources.revisionId] }).onDelete("restrict"),
  foreignKey({ name: "residual_decision_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_decision_values_check", sql`${t.kind} in ('amount','allocation','no_residual','exclude') and length(trim(${t.reason})) > 0`),
]);
export const residualTermBaselines = pgTable("residual_term_baselines", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), scheduleId: uuid("schedule_id").notNull(),
  generation: integer("generation").notNull(), termVersionId: uuid("term_version_id"),
}, t => [
  uniqueIndex("residual_baseline_scope_uidx").on(t.revisionId,t.scheduleId),
  foreignKey({ name: "residual_baseline_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_baseline_schedule_fk", columns: [t.scheduleId,t.organizationId], foreignColumns: [residualTermSchedules.id,residualTermSchedules.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_baseline_term_fk", columns: [t.termVersionId,t.organizationId,t.scheduleId], foreignColumns: [residualTermVersions.id,residualTermVersions.organizationId,residualTermVersions.scheduleId] }).onDelete("restrict"),
  check("residual_baseline_generation_check", sql`${t.generation} >= 0`),
]);
export const residualAllocationChanges = pgTable("residual_allocation_changes", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), scheduleId: uuid("schedule_id").notNull(),
  replacesTermVersionId: uuid("replaces_term_version_id"),
  intent: text("intent").notNull(), effectiveMonth: date("effective_month", { mode: "string" }).notNull(),
  ...residualTermValues(), reason: text("reason").notNull(), actorUserId: uuid("actor_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_allocation_scope_uidx").on(t.revisionId,t.scheduleId),
  foreignKey({ name: "residual_allocation_predecessor_fk", columns: [t.replacesTermVersionId,t.organizationId,t.scheduleId], foreignColumns: [residualTermVersions.id,residualTermVersions.organizationId,residualTermVersions.scheduleId] }).onDelete("restrict"),
  foreignKey({ name: "residual_allocation_baseline_fk", columns: [t.revisionId,t.scheduleId], foreignColumns: [residualTermBaselines.revisionId,residualTermBaselines.scheduleId] }).onDelete("restrict"),
  foreignKey({ name: "residual_allocation_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_allocation_schedule_fk", columns: [t.scheduleId,t.organizationId], foreignColumns: [residualTermSchedules.id,residualTermSchedules.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_allocation_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_allocation_values_check", sql`${t.intent} in ('month_only','recurring') and extract(day from ${t.effectiveMonth}) = 1 and length(trim(${t.reason})) > 0`),
]);
export const residualAdjustments = pgTable("residual_adjustments", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), payeeId: uuid("payee_id").notNull(), merchantId: uuid("merchant_id").notNull(),
  cents: bigint("cents", { mode: "bigint" }).notNull(), reason: text("reason").notNull(), actorUserId: uuid("actor_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  foreignKey({ name: "residual_adjustment_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_adjustment_payee_fk", columns: [t.payeeId,t.organizationId], foreignColumns: [earningsPayees.id,earningsPayees.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_adjustment_merchant_fk", columns: [t.merchantId,t.organizationId], foreignColumns: [merchants.id,merchants.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_adjustment_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_adjustment_reason_check", sql`length(trim(${t.reason})) > 0`),
]);
export const residualRecipientResults = pgTable("residual_recipient_results", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), payeeId: uuid("payee_id").notNull(),
  preciseAmount: numeric("precise_amount"), roundedCents: bigint("rounded_cents", { mode: "bigint" }), availability: text("availability").notNull(),
  detail: jsonb("detail").notNull(),
}, t => [
  uniqueIndex("residual_recipient_result_uidx").on(t.revisionId,t.payeeId),
  foreignKey({ name: "residual_result_revision_fk", columns: [t.revisionId,t.organizationId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId] }).onDelete("restrict"),
  foreignKey({ name: "residual_result_payee_fk", columns: [t.payeeId,t.organizationId], foreignColumns: [earningsPayees.id,earningsPayees.organizationId] }).onDelete("restrict"),
  check("residual_result_values_check", sql`${t.availability} in ('known','partial','unavailable','excluded') and ((${t.preciseAmount} is null and ${t.roundedCents} is null and ${t.availability} in ('unavailable','excluded')) or (${t.preciseAmount} is not null and ${t.preciseAmount}::text not in ('NaN','Infinity','-Infinity') and ${t.roundedCents} is not null and ${t.roundedCents} = round(${t.preciseAmount} * 100) and ${t.availability} in ('known','partial')))`),
]);
export const residualHistorySupersessions = pgTable("residual_history_supersessions", {
  ...residualIdentity(), revisionId: uuid("revision_id").notNull(), monthId: uuid("month_id").notNull(),
  userId: uuid("user_id"), companySnapshotId: uuid("company_snapshot_id").references(() => completedMonthEconomicSnapshots.id, { onDelete: "restrict" }),
  userSnapshotId: uuid("user_snapshot_id").references(() => userMonthlyEarningsSnapshots.id, { onDelete: "restrict" }), snapshotRevision: integer("snapshot_revision"),
}, t => [
  uniqueIndex("residual_company_supersession_uidx").on(t.monthId).where(sql`${t.userId} is null`),
  uniqueIndex("residual_user_supersession_uidx").on(t.monthId,t.userId).where(sql`${t.userId} is not null`),
  foreignKey({ name: "residual_supersession_revision_fk", columns: [t.revisionId,t.organizationId,t.monthId], foreignColumns: [residualRevisions.id,residualRevisions.organizationId,residualRevisions.monthId] }).onDelete("restrict"),
  foreignKey({ name: "residual_supersession_user_fk", columns: [t.organizationId,t.userId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("residual_supersession_values_check", sql`(${t.userId} is null and ${t.userSnapshotId} is null or ${t.userId} is not null and ${t.companySnapshotId} is null) and ((${t.companySnapshotId} is null and ${t.userSnapshotId} is null and ${t.snapshotRevision} is null) or ((${t.companySnapshotId} is not null or ${t.userSnapshotId} is not null) and ${t.snapshotRevision} > 0))`),
]);
export const userBonusRevisions = pgTable("user_bonus_revisions", {
  ...residualIdentity(), userId: uuid("user_id").notNull(), bonusMonth: date("bonus_month", { mode: "string" }).notNull(),
  revision: integer("revision").notNull(), cents: bigint("cents", { mode: "bigint" }).notNull(), actorUserId: uuid("actor_user_id").notNull(),
  requestId: uuid("request_id").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("user_bonus_revision_uidx").on(t.organizationId,t.userId,t.bonusMonth,t.revision),
  uniqueIndex("user_bonus_request_uidx").on(t.organizationId,t.actorUserId,t.requestId),
  foreignKey({ name: "user_bonus_subject_fk", columns: [t.organizationId,t.userId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  foreignKey({ name: "user_bonus_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
  check("user_bonus_values_check", sql`extract(day from ${t.bonusMonth}) = 1 and ${t.revision} > 0`),
]);
export const residualMutationReceipts = pgTable("residual_mutation_receipts", {
  ...residualIdentity(), actorUserId: uuid("actor_user_id").notNull(), requestId: uuid("request_id").notNull(),
  operation: text("operation").notNull(), input: jsonb("input").notNull(), result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("residual_mutation_request_uidx").on(t.organizationId,t.actorUserId,t.requestId),
  foreignKey({ name: "residual_receipt_actor_fk", columns: [t.organizationId,t.actorUserId], foreignColumns: [organizationMemberships.organizationId,organizationMemberships.userId] }).onDelete("restrict"),
]);
