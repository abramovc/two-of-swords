import "server-only";

import {
  Pool,
  type PoolClient,
  type QueryResultRow
} from "@neondatabase/serverless";

import {
  type ApplicationPromotionEconomicsInput,
  type ApplicationPromotionFieldErrors,
  isApplicationPromotionStatus
} from "@/modules/applications/application-promotion";
import { getSafeMerchantPromotionProfile } from "@/modules/applications/application-promotion-profile";
import {
  PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
  calculatePaymentProcessingEconomics
} from "@/modules/merchants/payment-processing-economics-v1";

type QueryResult<Row extends QueryResultRow> = {
  rows: Row[];
  rowCount: number | null;
};

export type ApplicationPromotionDatabase = {
  query<Row extends QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<Row>>;
};

export type ApplicationPromotionWriteInput =
  ApplicationPromotionEconomicsInput & {
    applicationId: string;
    organizationId: string;
    actorUserId: string;
    actorIsAdmin: boolean;
    now?: Date;
  };

export type ApplicationPromotionWriteFailureCode =
  | "not_authorized"
  | "not_found"
  | "ineligible_status"
  | "missing_identity"
  | "invalid_economics"
  | "already_linked_conflict"
  | "existing_merchant_selection_not_supported"
  | "merchant_exists"
  | "product_conflict"
  | "profile_conflict"
  | "write_conflict"
  | "write_failed";

export type ApplicationPromotionWriteResult =
  | {
      ok: true;
      status: "created" | "already_linked";
      merchantId: string;
    }
  | {
      ok: false;
      code: ApplicationPromotionWriteFailureCode;
      fieldErrors?: ApplicationPromotionFieldErrors;
    };

type ApplicationPromotionTransactionOutcome = {
  commit: boolean;
  result: ApplicationPromotionWriteResult;
};

type MembershipRow = QueryResultRow & { id: string };

type ApplicationRow = QueryResultRow & {
  id: string;
  status: string;
  merchantId: string | null;
  draftData: Record<string, unknown>;
  autosaveData: Record<string, unknown> | null;
};

type IdRow = QueryResultRow & { id: string };

function asPromotionDatabase(client: PoolClient): ApplicationPromotionDatabase {
  return {
    query: async <Row extends QueryResultRow>(
      text: string,
      values?: unknown[]
    ) => client.query<Row>(text, values)
  };
}

function databaseConstraint(error: unknown) {
  let current = error;

  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return null;
    }

    const constraint = "constraint" in current ? current.constraint : null;
    const code = "code" in current ? current.code : null;

    if (typeof code === "string") {
      return {
        constraint: typeof constraint === "string" ? constraint : null,
        code
      };
    }

    current = "cause" in current ? current.cause : null;
  }

  return null;
}

function mapDatabaseFailure(error: unknown): ApplicationPromotionWriteFailureCode {
  const failure = databaseConstraint(error);

  if (failure?.code !== "23505") {
    return "write_failed";
  }

  switch (failure.constraint) {
    case "merchants_org_legal_name_idx":
      return "merchant_exists";
    case "merchant_products_merchant_product_type_idx":
      return "product_conflict";
    case "payment_processing_economics_profiles_product_id_idx":
    case "payment_processing_economics_profiles_source_application_id_idx":
      return "profile_conflict";
    default:
      return "write_failed";
  }
}

async function getCompleteLinkedMerchant(
  database: ApplicationPromotionDatabase,
  {
    merchantId,
    applicationId,
    organizationId
  }: {
    merchantId: string;
    applicationId: string;
    organizationId: string;
  }
) {
  const linked = await database.query<IdRow>(
    `select merchant.id
       from merchants as merchant
       join merchant_products as product
         on product.merchant_id = merchant.id
        and product.organization_id = merchant.organization_id
        and product.product_type = 'payment_processing'
       join payment_processing_economics_profiles as profile
         on profile.merchant_product_id = product.id
        and profile.organization_id = product.organization_id
        and profile.source_application_id = $2
        and profile.rules_version = 'payment_processing_economics_v1'
      where merchant.id = $1
        and merchant.organization_id = $3
      limit 1`,
    [merchantId, applicationId, organizationId]
  );

  return linked.rows[0]?.id ?? null;
}

export async function executeApplicationPromotionOperation({
  database,
  input
}: {
  database: ApplicationPromotionDatabase;
  input: ApplicationPromotionWriteInput;
}): Promise<ApplicationPromotionTransactionOutcome> {
  const membership = await database.query<MembershipRow>(
    `select membership.id
       from organization_memberships as membership
      where membership.organization_id = $1
        and membership.user_id = $2
        and membership.role = 'admin'
        and membership.status = 'active'
      for update of membership`,
    [input.organizationId, input.actorUserId]
  );

  if (!input.actorIsAdmin || !membership.rows[0]) {
    return {
      commit: false,
      result: { ok: false, code: "not_authorized" }
    };
  }

  const applicationResult = await database.query<ApplicationRow>(
    `select
       application.id,
       application.status,
       application.merchant_id as "merchantId",
       application.draft_data as "draftData",
       (
         select session.autosave_data
           from public_submission_sessions as session
           left join individual_packet_completion_links as completion_link
             on completion_link.id = session.individual_packet_completion_link_id
            and completion_link.organization_id = session.organization_id
          where session.organization_id = application.organization_id
            and (
              session.converted_application_id = application.id
              or completion_link.application_id = application.id
            )
          order by
            case when session.converted_application_id = application.id then 0 else 1 end,
            case when session.status = 'submitted' then 0 else 1 end,
            session.created_at desc
          limit 1
       ) as "autosaveData"
      from applications as application
      where application.id = $1
        and application.organization_id = $2
        and application.archived_at is null
      for update of application`,
    [input.applicationId, input.organizationId]
  );
  const application = applicationResult.rows[0];

  if (!application) {
    return { commit: false, result: { ok: false, code: "not_found" } };
  }

  if (application.merchantId) {
    const completeMerchantId = await getCompleteLinkedMerchant(database, {
      merchantId: application.merchantId,
      applicationId: application.id,
      organizationId: input.organizationId
    });

    return completeMerchantId
      ? {
          commit: true,
          result: {
            ok: true,
            status: "already_linked",
            merchantId: completeMerchantId
          }
        }
      : {
          commit: false,
          result: { ok: false, code: "already_linked_conflict" }
        };
  }

  if (!isApplicationPromotionStatus(application.status)) {
    return {
      commit: false,
      result: { ok: false, code: "ineligible_status" }
    };
  }

  const merchantProfile = getSafeMerchantPromotionProfile({
    draftData: application.draftData,
    autosaveData: application.autosaveData
  });

  if (!merchantProfile.legalName) {
    return {
      commit: false,
      result: { ok: false, code: "missing_identity" }
    };
  }

  const economics = calculatePaymentProcessingEconomics({
    rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
    processor: input.processor,
    otherProcessorName: input.otherProcessorName,
    riskType: input.riskType,
    approvedMonthlyProcessingVolumeCents:
      input.approvedMonthlyProcessingVolumeCents,
    basisPoints: input.basisPoints
  });

  if (!economics.ok) {
    return {
      commit: false,
      result: {
        ok: false,
        code: "invalid_economics",
        fieldErrors: economics.fieldErrors
      }
    };
  }

  // Resolve only for a new Merchant. Already-linked retries must preserve later
  // manual assignment (including Unassigned), even if membership has changed.
  const preferredAssignee = await database.query<IdRow>(
    `select member_user.id
       from organization_memberships as target_membership
       join users as member_user on member_user.id = target_membership.user_id
      where target_membership.organization_id = $1
        and target_membership.status = 'active'
        and member_user.email = $2
      for share of target_membership`,
    [input.organizationId, process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL?.trim().toLowerCase() || null]
  );

  const now = input.now ?? new Date();
  const merchantInsert = await database.query<IdRow>(
    `insert into merchants (
       organization_id,
       legal_name,
       dba_name,
       business_phone,
       business_email,
       website,
       assignee_user_id,
       waiting_on,
       created_at,
       updated_at
     ) values ($1, $2, $3, $4, $5, $6, $7, 'merchant', $8, $8)
     returning id`,
    [
      input.organizationId,
      merchantProfile.legalName,
      merchantProfile.dbaName,
      merchantProfile.businessPhone,
      merchantProfile.businessEmail,
      merchantProfile.website,
      // Null preserves initialize_merchant_responsibility's existing Owner fallback.
      preferredAssignee.rows[0]?.id ?? null,
      now
    ]
  );
  const merchantId = merchantInsert.rows[0]?.id;

  if (!merchantId) {
    return {
      commit: false,
      result: { ok: false, code: "write_conflict" }
    };
  }

  const productInsert = await database.query<IdRow>(
    `insert into merchant_products (
       organization_id,
       merchant_id,
       product_type,
       created_at
     ) values ($1, $2, 'payment_processing', $3)
     returning id`,
    [input.organizationId, merchantId, now]
  );
  const productId = productInsert.rows[0]?.id;

  if (!productId) {
    return {
      commit: false,
      result: { ok: false, code: "write_conflict" }
    };
  }

  const profileInsert = await database.query<IdRow>(
    `insert into payment_processing_economics_profiles (
       organization_id,
       merchant_product_id,
       source_application_id,
       rules_version,
       processor,
       other_processor_name,
       risk_type,
       approved_monthly_processing_volume_cents,
       basis_points,
       created_at
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     returning id`,
    [
      input.organizationId,
      productId,
      application.id,
      economics.profile.rulesVersion,
      economics.profile.processor,
      economics.profile.otherProcessorName,
      economics.profile.riskType,
      economics.profile.approvedMonthlyProcessingVolumeCents.toString(),
      economics.profile.basisPoints,
      now
    ]
  );

  if (!profileInsert.rows[0]?.id) {
    return {
      commit: false,
      result: { ok: false, code: "write_conflict" }
    };
  }

  const applicationUpdate = await database.query<IdRow>(
    `update applications
        set merchant_id = $1,
            updated_at = $2
      where id = $3
        and organization_id = $4
        and merchant_id is null
        and archived_at is null
        and status in ('approved', 'boarded', 'live')
      returning id`,
    [merchantId, now, application.id, input.organizationId]
  );

  if (!applicationUpdate.rows[0]?.id) {
    return {
      commit: false,
      result: { ok: false, code: "write_conflict" }
    };
  }

  return {
    commit: true,
    result: { ok: true, status: "created", merchantId }
  };
}

export async function runApplicationPromotionTransaction({
  database,
  input
}: {
  database: ApplicationPromotionDatabase;
  input: ApplicationPromotionWriteInput;
}): Promise<ApplicationPromotionWriteResult> {
  let transactionStarted = false;

  try {
    await database.query("begin");
    transactionStarted = true;
    const outcome = await executeApplicationPromotionOperation({
      database,
      input
    });

    if (!outcome.commit) {
      await database.query("rollback");
      transactionStarted = false;
      return outcome.result;
    }

    await database.query("commit");
    transactionStarted = false;
    return outcome.result;
  } catch (error) {
    if (transactionStarted) {
      await database.query("rollback").catch(() => undefined);
    }

    return { ok: false, code: mapDatabaseFailure(error) };
  }
}

export async function promoteApplicationWithEconomics(
  input: ApplicationPromotionWriteInput
): Promise<ApplicationPromotionWriteResult> {
  if (!input.actorIsAdmin) {
    return { ok: false, code: "not_authorized" };
  }

  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    return { ok: false, code: "write_failed" };
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  pool.on("error", () => undefined);
  const client = await pool.connect().catch(() => null);

  if (!client) {
    await pool.end().catch(() => undefined);
    return { ok: false, code: "write_failed" };
  }

  try {
    return await runApplicationPromotionTransaction({
      database: asPromotionDatabase(client),
      input
    });
  } finally {
    client.release();
    await pool.end().catch(() => undefined);
  }
}
