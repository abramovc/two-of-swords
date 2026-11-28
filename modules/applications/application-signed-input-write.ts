import { signingWriteAuthoritySql } from "./signing-write-authority";
import "server-only";
import { applicationSubmissionIdSql } from "./submission-occurrence-sql";
import { getFiservDraftData } from "./fiserv-draft";
import { ownerOneRecipientWriteCtes } from "./owner-one-recipient-write";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import type { FiservSetupData } from "@/modules/applications/fiserv-setup";
import type { ValidatedFiservPricing } from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";

export const ACCEPTED_SIGNED_INPUT_LOCK_MESSAGE =
  "Signed Application inputs cannot be edited after signing. Corrections require a replacement Application.";

export type ApplicationSignedInputWriteDb = Pick<
  ReturnType<typeof getDb>,
  "batch" | "execute"
>;

type ApplicationWriteContext = {
  applicationId: string;
  organizationId: string;
  actorUserId: string;
  actorIsAdmin: boolean;
  expectedSigningAuthority?: string;
};

export type ApplicationSignedInputWriteFailureCode =
  | "not_found"
  | "not_fiserv"
  | "accepted_signed_input_lock"
  | "stale_source";

export type ApplicationSignedInputWriteResult =
  | { ok: true; applicationId: string }
  | { ok: false; code: ApplicationSignedInputWriteFailureCode };

type MaterialWriteDecisionRow = {
  id: string;
  packetPackage: string | null;
  accepted: boolean;
  sourceCurrent: boolean;
  updated: boolean;
};

type SetupWriteDecisionRow = {
  id: string;
  packetPackage: string | null;
  updated: boolean;
};

function getAuthorizedApplicationLockSql({
  applicationId,
  organizationId,
  actorUserId,
  actorIsAdmin,
}: ApplicationWriteContext) {
  return sql`
    select application.id
    from applications as application
    where application.id = ${applicationId}
      and application.organization_id = ${organizationId}
      and application.archived_at is null
      and (
        ${actorIsAdmin}
        or application.owner_user_id = ${actorUserId}
        or application.assignee_user_id = ${actorUserId}
      )
    for update of application
  `;
}

function readMaterialWriteResult(
  rows: MaterialWriteDecisionRow[],
): ApplicationSignedInputWriteResult {
  const row = rows[0];

  if (!row) return { ok: false, code: "not_found" };
  if (row.packetPackage !== "fiserv") {
    return { ok: false, code: "not_fiserv" };
  }
  if (row.accepted) {
    return { ok: false, code: "accepted_signed_input_lock" };
  }
  if (!row.sourceCurrent || !row.updated) {
    return { ok: false, code: "stale_source" };
  }

  return { ok: true, applicationId: row.id };
}

/**
 * Internal Fiserv Business/Owner/Processing material-write boundary.
 *
 * The first batch statement obtains Application serialization. The second
 * receives a fresh Read Committed snapshot after that lock, checks durable
 * accepted authority, and only then updates the reviewed source document.
 */
export async function updateFiservApplicationDraftInputsForContext(
  database: ApplicationSignedInputWriteDb,
  input: ApplicationWriteContext & {
    expectedDraftData: Record<string, unknown>;
    expectedSubmissionId?: string | null;
    draftData: Record<string, unknown>;
    syncOwner?: boolean;
    now?: Date;
  },
): Promise<ApplicationSignedInputWriteResult> {
  const owner = getFiservDraftData(input.draftData).owners[0];
  const now = input.now ?? new Date();
  const lockQuery = database.execute(getAuthorizedApplicationLockSql(input));
  const accepted = getAcceptedFiservExecutionExistsSql(input);
  const mutationQuery = database.execute<MaterialWriteDecisionRow>(sql`
    with scoped_application as materialized (
      select
        application.id,
        application.organization_id,
        application.draft_data,
        setup.packet_package,
        ${accepted} as accepted
      from applications as application
      left join application_packet_setups as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      where application.id = ${input.applicationId}
        and application.organization_id = ${input.organizationId}
        and application.archived_at is null
        and (
          ${input.actorIsAdmin}
          or application.owner_user_id = ${input.actorUserId}
          or application.assignee_user_id = ${input.actorUserId}
        )
    ), decision as materialized (
      select
        scoped_application.*,
        ((scoped_application.draft_data -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb or ${signingWriteAuthoritySql(input.applicationId)} = ${input.expectedSigningAuthority ?? null}) and scoped_application.draft_data is not distinct from
          ${JSON.stringify(input.expectedDraftData)}::jsonb
          and (scoped_application.draft_data -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
            or ${applicationSubmissionIdSql(input.applicationId, input.organizationId)}
              is not distinct from ${input.expectedSubmissionId ?? null}::uuid)) as source_current
      from scoped_application
    ), owner_write_target as materialized (
      select id as application_id, organization_id from decision
      where ${input.syncOwner === true} and packet_package = 'fiserv' and accepted is false and source_current is true
    ), ${ownerOneRecipientWriteCtes({ ...owner, signerTitle: owner.title || null }, now)},
    updated_application as (
      update applications as application
         set draft_data = ${JSON.stringify(input.draftData)}::jsonb,
             updated_at = ${now}
        from decision
       where application.id = decision.id
         and application.organization_id = decision.organization_id
         and decision.packet_package = 'fiserv'
         and decision.accepted is false
         and decision.source_current is true
         and (${input.syncOwner !== true} or exists (select 1 from owner_identity_written where application_id = application.id))
      returning application.id
    )
    select
      decision.id,
      decision.packet_package as "packetPackage",
      decision.accepted,
      decision.source_current as "sourceCurrent",
      updated_application.id is not null as updated
    from decision
    left join updated_application on updated_application.id = decision.id
  `);
  const [, result] = await database.batch([lockQuery, mutationQuery]);

  return readMaterialWriteResult(
    result.rows as MaterialWriteDecisionRow[],
  );
}

/**
 * Internal Fiserv pricing authority. Application serialization happens before
 * the pricing upsert so accepted signing and pricing cannot cross in flight.
 */
export async function updateFiservApplicationPricingForContext(
  database: ApplicationSignedInputWriteDb,
  input: ApplicationWriteContext & {
    pricing: ValidatedFiservPricing;
    expectedPricingData?: Record<string, unknown> | null;
    now?: Date;
  },
): Promise<ApplicationSignedInputWriteResult> {
  const now = input.now ?? new Date();
  const lockQuery = database.execute(getAuthorizedApplicationLockSql(input));
  const accepted = getAcceptedFiservExecutionExistsSql(input);
  const mutationQuery = database.execute<MaterialWriteDecisionRow>(sql`
    with decision as materialized (
      select
        application.id,
        application.organization_id,
        setup.packet_package,
        ${accepted} as accepted,
        (application.draft_data -> 'fiservApplicationFieldContractVersion' is distinct from '3'::jsonb
         or (${signingWriteAuthoritySql(input.applicationId)} = ${input.expectedSigningAuthority ?? null} and ${input.expectedPricingData !== undefined} and
           (select pricing_data from application_pricing where application_id = application.id and organization_id = application.organization_id)
           is not distinct from ${input.expectedPricingData == null ? null : JSON.stringify(input.expectedPricingData)}::jsonb)) as source_current
      from applications as application
      left join application_packet_setups as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      where application.id = ${input.applicationId}
        and application.organization_id = ${input.organizationId}
        and application.archived_at is null
        and (
          ${input.actorIsAdmin}
          or application.owner_user_id = ${input.actorUserId}
          or application.assignee_user_id = ${input.actorUserId}
        )
    ), upserted_pricing as (
      insert into application_pricing (
        organization_id,
        application_id,
        pricing_mode,
        selected_pricing_template_key,
        pricing_data,
        modified_from_template,
        created_at,
        updated_at
      )
      select
        decision.organization_id,
        decision.id,
        ${input.pricing.pricingMode},
        ${input.pricing.selectedPricingTemplateKey}::text,
        ${JSON.stringify(input.pricing.pricingData)}::jsonb,
        ${input.pricing.modifiedFromTemplate},
        ${now},
        ${now}
      from decision
      where decision.packet_package = 'fiserv'
        and decision.accepted is false
        and decision.source_current is true
      on conflict (application_id) do update
        set pricing_mode = excluded.pricing_mode,
            selected_pricing_template_key = excluded.selected_pricing_template_key,
            pricing_data = excluded.pricing_data,
            modified_from_template = excluded.modified_from_template,
            updated_at = excluded.updated_at
      returning application_id
    ), updated_application as (
      update applications as application
         set updated_at = ${now}
        from upserted_pricing
       where application.id = upserted_pricing.application_id
         and application.organization_id = ${input.organizationId}
      returning application.id
    )
    select
      decision.id,
      decision.packet_package as "packetPackage",
      decision.accepted,
      decision.source_current as "sourceCurrent",
      updated_application.id is not null as updated
    from decision
    left join updated_application on updated_application.id = decision.id
  `);
  const [, result] = await database.batch([lockQuery, mutationQuery]);

  return readMaterialWriteResult(
    result.rows as MaterialWriteDecisionRow[],
  );
}

/**
 * Fiserv setup/equipment is internal operational data, not canonical signed
 * input. Update only its JSON path and seed the established transaction-local
 * marker in the same statement so the broad draft_data trigger does not
 * invalidate signing authority for this narrowly non-material write.
 */
export async function updateFiservApplicationSetupForContext(
  database: ApplicationSignedInputWriteDb,
  input: ApplicationWriteContext & {
    setup: FiservSetupData;
    expectedSetup?: Record<string, unknown> | null;
    now?: Date;
  },
): Promise<ApplicationSignedInputWriteResult> {
  const now = input.now ?? new Date();
  const lockQuery = database.execute(getAuthorizedApplicationLockSql(input));
  const accepted = getAcceptedFiservExecutionExistsSql(input);
  const mutationQuery = database.execute<SetupWriteDecisionRow>(sql`
    with decision as materialized (
      select
        application.id,
        application.organization_id,
        setup.packet_package,
        (${input.expectedSetup === undefined} or (
          application.draft_data -> 'fiservSetup' is not distinct from ${input.expectedSetup ? JSON.stringify(input.expectedSetup) : null}::jsonb
          and ${signingWriteAuthoritySql(input.applicationId)} = ${input.expectedSigningAuthority ?? null}
          and ${accepted} is false
        )) as source_current
      from applications as application
      left join application_packet_setups as setup
        on setup.application_id = application.id
       and setup.organization_id = application.organization_id
      where application.id = ${input.applicationId}
        and application.organization_id = ${input.organizationId}
        and application.archived_at is null
        and (
          ${input.actorIsAdmin}
          or application.owner_user_id = ${input.actorUserId}
          or application.assignee_user_id = ${input.actorUserId}
        )
    ), non_material_marker as materialized (
      select set_config(
        'tennickels.signing_input_invalidated_applications',
        concat_ws(
          ',',
          nullif(
            current_setting(
              'tennickels.signing_input_invalidated_applications',
              true
            ),
            ''
          ),
          decision.id::text
        ),
        true
      ) as application_marker
      from decision
      where decision.packet_package = 'fiserv' and decision.source_current is true
    ), updated_application as (
      update applications as application
         set draft_data = jsonb_set(
               coalesce(application.draft_data, '{}'::jsonb),
               '{fiservSetup}'::text[],
               ${JSON.stringify(input.setup)}::jsonb,
               true
             ),
             updated_at = ${now}
        from decision, non_material_marker
       where application.id = decision.id
         and application.organization_id = decision.organization_id
         and decision.packet_package = 'fiserv'
         and decision.source_current is true
      returning application.id
    )
    select
      decision.id,
      decision.packet_package as "packetPackage",
      updated_application.id is not null as updated
    from decision
    left join updated_application on updated_application.id = decision.id
  `);
  const [, result] = await database.batch([lockQuery, mutationQuery]);
  const row = (result.rows as SetupWriteDecisionRow[])[0];

  if (!row) return { ok: false, code: "not_found" };
  if (row.packetPackage !== "fiserv") {
    return { ok: false, code: "not_fiserv" };
  }
  if (!row.updated) return { ok: false, code: "stale_source" };

  return { ok: true, applicationId: row.id };
}
