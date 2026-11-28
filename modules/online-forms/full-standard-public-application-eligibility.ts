import {
  acquiredSignatureSql,
  priorAcquiredSubmissionSql,
} from "@/modules/applications/signature-acquisition-contract";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { hasApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import {
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import { individualPacketAuthorityPredicate } from "./individual-packet-lineage";
import { isCanonicalPacketCompletion } from "./canonical-completion";

export type FullStandardPublicApplicationWriteDb = Pick<
  ReturnType<typeof getDb>,
  "execute" | "batch"
>;

export type FullStandardPublicApplicationEligibilityTarget = {
  organizationId: string;
  applicationId: string;
  completionLinkId: string;
  publicSubmissionSessionId: string;
  expectedAutosaveData?: Record<string, unknown>;
  expectedApplicationDraftData?: Record<string, unknown>;
  requireApplicationSource?: boolean;
  /** Read access for unsigned acceptance/replay; never use for ordinary writes. */
  submissionRead?: boolean;
  expectedSigningAuthority?: string;
  signingRead?: boolean;
};

export type FullStandardPublicApplicationUnavailableResult = {
  ok: false;
  reason: "unavailable";
};

export const FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE = {
  ok: false,
  reason: "unavailable",
} as const satisfies FullStandardPublicApplicationUnavailableResult;

export class FullStandardPublicApplicationUnavailableError extends Error {
  constructor() {
    super("Full Standard public Application is unavailable.");
    this.name = "FullStandardPublicApplicationUnavailableError";
  }
}

type FullStandardPublicApplicationSessionLike = {
  id: string;
  organizationId: string;
  sourceType: string | null | undefined;
  individualPacketCompletionLinkId: string | null | undefined;
  sourceApplicationId: string | null | undefined;
  setupSnapshot: unknown;
  applicationDraftData?: unknown;
  signingWriteAuthority?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isApplicationDetailFullStandard({
  sourceType,
  setupSnapshot,
}: {
  sourceType: string | null | undefined;
  setupSnapshot: unknown;
}) {
  if (!isRecord(setupSnapshot)) {
    return false;
  }

  const sourceMetadata = setupSnapshot.sourceMetadata;

  return (
    sourceType === "individual_packet" &&
    setupSnapshot.sourceType === "individual_packet" &&
    setupSnapshot.packetPackage === "fiserv" &&
    isRecord(sourceMetadata) &&
    (sourceMetadata.createdFrom === "applications_detail" ||
      (setupSnapshot.applicationAccessContractVersion === 1 &&
        setupSnapshot.fiservApplicationFieldContractVersion === 3)) &&
    sourceMetadata.mode === "individual_packet"
  );
}

export function getFullStandardPublicApplicationEligibilityTarget(
  session: FullStandardPublicApplicationSessionLike,
): FullStandardPublicApplicationEligibilityTarget | null {
  if (
    !isCanonicalPacketCompletion(session) ||
    !isApplicationDetailFullStandard({
      sourceType: session.sourceType,
      setupSnapshot: session.setupSnapshot,
    }) ||
    !session.individualPacketCompletionLinkId ||
    !session.sourceApplicationId
  ) {
    return null;
  }

  return {
    expectedSigningAuthority: session.signingWriteAuthority ?? undefined,
    organizationId: session.organizationId,
    applicationId: session.sourceApplicationId,
    completionLinkId: session.individualPacketCompletionLinkId,
    publicSubmissionSessionId: session.id,
    ...(hasApplicationCurrentAnswers(session.applicationDraftData)
      ? { expectedApplicationDraftData: session.applicationDraftData as Record<string, unknown> }
      : {}),
  };
}

/**
 * Dependency-ordered materialized CTEs make every guarded writer take locks in
 * the same order. Lifecycle and expiry predicates live in the final CTE so
 * they are evaluated after every authoritative row has been locked.
 */
export function getFullStandardPublicApplicationEligibilityCtes(
  target: FullStandardPublicApplicationEligibilityTarget,
  additionalEligibility: SQL = sql`true`,
): SQL {
  return sql`
    locked_application as materialized (
      select
        application.id,
        application.organization_id,
        application.status,
        application.archived_at,
        application.processor_target,
        application.external_reference,
        application.draft_data,
        application.signing_input_revision,
        application.updated_at
      from applications as application
      where application.id = ${target.applicationId}
        and application.organization_id = ${target.organizationId}
      for update of application
    ),
    locked_completion_link as materialized (
      select
        completion_link.id,
        completion_link.organization_id,
        completion_link.application_id,
        completion_link.status,
        completion_link.revoked_at,
        completion_link.token_expires_at,
        completion_link.setup_snapshot,
        completion_link.token_hash,
        completion_link.updated_at
      from individual_packet_completion_links as completion_link
      inner join locked_application as application
        on application.id = completion_link.application_id
       and application.organization_id = completion_link.organization_id
      where completion_link.id = ${target.completionLinkId}
      for update of completion_link
    ),
    locked_public_session as materialized (
      select
        public_session.id,
        public_session.organization_id,
        public_session.individual_packet_completion_link_id,
        public_session.source_type,
        public_session.online_application_form_id,
        public_session.status,
        public_session.revoked_at,
        public_session.token_expires_at,
        public_session.submitted_at,
        public_session.converted_application_id,
        public_session.email,
        public_session.autosave_data,
        public_session.form_snapshot,
        public_session.updated_at
      from public_submission_sessions as public_session
      inner join locked_completion_link as completion_link
        on completion_link.id = public_session.individual_packet_completion_link_id
       and completion_link.organization_id = public_session.organization_id
      where public_session.id = ${target.publicSubmissionSessionId}
      for update of public_session
    ),
    locked_packet_setup as materialized (
      select
        setup.id,
        setup.organization_id,
        setup.application_id,
        setup.packet_package,
        setup.signature_required,
        setup.signature_added_at,
        setup.signature_added_by_user_id,
        setup.primary_signer_recipient_id,
        setup.signer_is_owner,
        setup.configured_owner_count,
        setup.updated_at
      from application_packet_setups as setup
      inner join locked_application as application
        on application.id = setup.application_id
       and application.organization_id = setup.organization_id
      inner join locked_public_session as public_session
        on public_session.organization_id = setup.organization_id
      inner join locked_completion_link as completion_link
        on completion_link.id = public_session.individual_packet_completion_link_id
       and completion_link.application_id = setup.application_id
      where setup.packet_package = 'fiserv'
      for update of setup
    ),
    eligible as materialized (
      select
        application.id as application_id,
        application.organization_id,
        completion_link.id as completion_link_id,
        public_session.id as public_submission_session_id,
        setup.id as packet_setup_id,
        setup.signature_required,
        setup.primary_signer_recipient_id
      from locked_application as application
      inner join locked_completion_link as completion_link
        on completion_link.application_id = application.id
       and completion_link.organization_id = application.organization_id
      inner join locked_public_session as public_session
        on public_session.individual_packet_completion_link_id = completion_link.id
       and public_session.organization_id = application.organization_id
      inner join locked_packet_setup as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      where application.archived_at is null
        and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and ${individualPacketAuthorityPredicate(sql`application.id`, sql`public_session.id`)}
        and ${target.expectedApplicationDraftData !== undefined ? sql`application.draft_data = ${JSON.stringify(target.expectedApplicationDraftData)}::jsonb` : target.expectedAutosaveData === undefined ? sql`true` : sql`public_session.autosave_data = ${JSON.stringify(target.expectedAutosaveData)}::jsonb`}
        and (${target.requireApplicationSource !== true}
          or ${target.expectedApplicationDraftData !== undefined})
        and ${target.submissionRead ? sql`true` : sql`application.status in ('draft', 'in_progress')`}
        and ${target.expectedSigningAuthority !== undefined ? sql`${signingWriteAuthoritySql(target.applicationId)} = ${target.expectedSigningAuthority}` : sql`${target.signingRead === true || target.submissionRead === true}`}
        and ${target.submissionRead ? sql`true` : sql`not exists (select 1 from application_signing_ceremonies accepted where accepted.application_id = application.id and accepted.organization_id = application.organization_id and accepted.is_synthetic_fixture is false and accepted.signing_input_snapshot_id is not null)`}
        and ${additionalEligibility}
        and completion_link.status = 'active'
        and completion_link.revoked_at is null
        and (
          completion_link.token_expires_at is null
          or completion_link.token_expires_at > clock_timestamp()
        )
        and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
        and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
        and completion_link.setup_snapshot ->> 'processorTarget' = 'fiserv'
        and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
        and (completion_link.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
          or completion_link.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb)
        and (not (application.draft_data ? 'documentRequestOwnershipVersion')
          or application.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb)
        and completion_link.setup_snapshot -> 'signatureRequired' in ('true'::jsonb, 'false'::jsonb)
        and exists (
          select 1 from application_pricing as contract_pricing
          where contract_pricing.application_id = application.id
            and contract_pricing.organization_id = application.organization_id
            and contract_pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
        )
        and public_session.source_type = 'individual_packet'
        and ${
          target.submissionRead
            ? sql`setup.signature_required is false
          and completion_link.setup_snapshot -> 'signatureRequired' = 'false'::jsonb
          and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb`
            : sql`((public_session.status in ('email_captured', 'in_progress') and public_session.submitted_at is null) or ${priorAcquiredSubmissionSql()})`
        }
        and public_session.revoked_at is null
        and coalesce(
          public_session.form_snapshot -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        )
        and coalesce(
          public_session.autosave_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        )
        and (
          public_session.token_expires_at is null
          or public_session.token_expires_at > clock_timestamp()
        )
        and setup.packet_package = 'fiserv'
    )
  `;
}

/**
 * Extends the shared public-Application lock order for the signed Review
 * boundary. Callers must still validate package field and document readiness;
 * this CTE proves the persisted cohort, lifecycle, signer, pricing, and
 * protected-record binding used by every freeze claim.
 */
export function getFullStandardSignedReviewFreezeEligibilityCtes(
  target: FullStandardPublicApplicationEligibilityTarget,
): SQL {
  const publicApplicationCtes =
    getFullStandardPublicApplicationEligibilityCtes({ ...target, expectedSigningAuthority: undefined, signingRead: true });

  return sql`
    ${publicApplicationCtes},
    locked_primary_recipient as materialized (
      select
        recipient.id,
        recipient.organization_id,
        recipient.application_id,
        recipient.first_name,
        recipient.last_name,
        recipient.email,
        recipient.signer_title,
        recipient.updated_at
      from application_recipients as recipient
      inner join eligible
        on eligible.primary_signer_recipient_id = recipient.id
       and eligible.application_id = recipient.application_id
       and eligible.organization_id = recipient.organization_id
      for update of recipient
    ),
    locked_pricing as materialized (
      select
        pricing.id,
        pricing.organization_id,
        pricing.application_id,
        pricing.pricing_mode,
        pricing.selected_pricing_template_key,
        pricing.pricing_data,
        pricing.modified_from_template,
        pricing.updated_at
      from application_pricing as pricing
      inner join eligible
        on eligible.application_id = pricing.application_id
       and eligible.organization_id = pricing.organization_id
      for update of pricing
    ),
    locked_bank_account as materialized (
      select
        bank_account.id,
        bank_account.organization_id,
        bank_account.public_submission_session_id,
        bank_account.encrypted_payload,
        bank_account.updated_at
      from public_submission_bank_accounts as bank_account
      inner join eligible
        on eligible.public_submission_session_id = bank_account.public_submission_session_id
       and eligible.organization_id = bank_account.organization_id
      where bank_account.purpose = 'deposits_and_withdrawals'
      for update of bank_account
    ),
    locked_owner_identity as materialized (
      select
        owner_identity.id,
        owner_identity.organization_id,
        owner_identity.public_submission_session_id,
        owner_identity.owner_index,
        owner_identity.field_key,
        owner_identity.encrypted_payload,
        owner_identity.updated_at
      from public_submission_owner_identity_records as owner_identity
      inner join eligible
        on eligible.public_submission_session_id = owner_identity.public_submission_session_id
       and eligible.organization_id = owner_identity.organization_id
      where owner_identity.owner_index = 0
        and owner_identity.field_key in ('date_of_birth', 'ssn')
      for update of owner_identity
    ),
    signed_review_eligible as materialized (
      select
        eligible.application_id,
        eligible.organization_id,
        eligible.completion_link_id,
        eligible.public_submission_session_id,
        eligible.packet_setup_id,
        primary_recipient.id as primary_signer_recipient_id,
        pricing.id as pricing_id
      from eligible
      inner join locked_application as application
        on application.id = eligible.application_id
       and application.organization_id = eligible.organization_id
      inner join locked_completion_link as completion_link
        on completion_link.id = eligible.completion_link_id
      inner join locked_public_session as public_session
        on public_session.id = eligible.public_submission_session_id
      inner join locked_packet_setup as setup
        on setup.id = eligible.packet_setup_id
      inner join locked_primary_recipient as primary_recipient
        on primary_recipient.id = setup.primary_signer_recipient_id
      inner join locked_pricing as pricing
        on pricing.application_id = application.id
       and pricing.organization_id = application.organization_id
      inner join locked_bank_account as bank_account
        on bank_account.public_submission_session_id = public_session.id
      where application.status = 'in_progress'
        and application.processor_target = 'fiserv'
        and ((public_session.status = 'in_progress' and public_session.submitted_at is null and public_session.converted_application_id is null) or ${priorAcquiredSubmissionSql()})
        and setup.signature_required is true
        and setup.signer_is_owner is true
        and setup.configured_owner_count = 1
        and (completion_link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb or ${acquiredSignatureSql()})
        and nullif(trim(primary_recipient.first_name), '') is not null
        and nullif(trim(primary_recipient.last_name), '') is not null
        and nullif(trim(primary_recipient.email), '') is not null
        and nullif(trim(primary_recipient.signer_title), '') is not null
        and pricing.pricing_mode = 'custom'
        and pricing.selected_pricing_template_key is null
        and pricing.modified_from_template is false
        and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
        and (case when ${acquiredSignatureSql()} then public_session.autosave_data -> 'signedReview' else public_session.autosave_data -> 'review' end) ->> 'acknowledged' = 'true'
        and (select count(*) from locked_owner_identity) = 2
        and exists (
          select 1 from locked_owner_identity
          where field_key = 'date_of_birth'
        )
        and exists (
          select 1 from locked_owner_identity
          where field_key = 'ssn'
        )
    )
  `;
}
