import "server-only";

import { isIndividualPacketLineageValid } from "@/modules/online-forms/individual-packet-lineage";

import { Pool, type PoolClient, type QueryResultRow } from "@neondatabase/serverless";

import type { PublicSubmissionOwnerIdentityFieldKey } from "@/db/schema";
import {
  CLERK_RECENT_FIRST_FACTOR_ASSURANCE,
  type ClerkRecentFirstFactorEvaluation,
} from "@/lib/auth/recent-first-factor";
import {
  hasAuthoritativeFinalizedArtifactPair,
  type AuthoritativeFinalArtifactPairState,
} from "@/modules/applications/fiserv-final-artifacts";
import {
  SENSITIVE_DATA_REVEAL_AUTH_POLICY,
  type SensitiveDataRevealFailure,
  type SensitiveDataRevealField,
  type SensitiveDataRevealOwner,
  type SensitiveDataRevealSuccess,
} from "@/modules/applications/sensitive-data-reveal-contract";
import {
  BANK_ACCOUNT_PURPOSE,
  decodePublicSubmissionBankAccountRow,
} from "@/modules/online-forms/bank-account-records";
import {
  decodePublicSubmissionOwnerIdentityRow,
  isPublicSubmissionOwnerIdentityMaskedSummary
} from "@/modules/online-forms/owner-identity-records";
import { assertSensitiveDataEncryptionMetadata } from "@/modules/online-forms/sensitive-data";

type QueryResult<Row extends QueryResultRow> = {
  rows: Row[];
  rowCount: number | null;
};

export type SensitiveDataRevealDatabase = {
  query<Row extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>>;
};

export type SensitiveDataRevealActor = {
  organizationId: string;
  userId: string;
  membershipId: string;
  expectedEmail: string;
};

type ApplicationAuthorizationRow = QueryResultRow & {
  applicationId: string;
  archivedAt: Date | string | null;
  packetPackage: string | null;
};

type FinalArtifactRow = QueryResultRow & AuthoritativeFinalArtifactPairState;

type ProtectedSessionRow = QueryResultRow & {
  organizationId: string;
  id: string;
  sourceType: string;
  convertedApplicationId: string | null;
  onlineApplicationFormId: string | null;
  onlineFormOrganizationId: string | null;
  individualPacketCompletionLinkId: string | null;
  linkApplicationId: string | null;
  linkOrganizationId: string | null;
};

type OwnerIdentityRow = QueryResultRow & {
  ownerIndex: number;
  fieldKey: string;
  encryptedPayload: unknown;
  maskedSummary: unknown;
  encryptionKeyId: string;
  encryptionVersion: number;
};

type BankAccountRow = QueryResultRow & {
  purpose: string;
  encryptedPayload: unknown;
  maskedSummary: unknown;
  encryptionKeyId: string;
  encryptionVersion: number;
};

type AvailableOwnerIdentityRow = Omit<OwnerIdentityRow, "fieldKey"> & {
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
};

type RevealResult = SensitiveDataRevealSuccess | SensitiveDataRevealFailure;

export type SensitiveDataRevealAvailability =
  "available" | "integrity_unavailable" | "none";

type ProtectedSessionResolution =
  | { status: "integrity_unavailable" }
  | { status: "none" }
  | { session: ProtectedSessionRow; status: "resolved" };

type SensitiveDataRevealAvailabilityInspection =
  | { availability: "integrity_unavailable" }
  | { availability: "none" }
  | {
      availability: "available";
      bankRow: BankAccountRow | null;
      ownerRows: AvailableOwnerIdentityRow[];
    };

type RevealOperationOutcome = {
  commit: boolean;
  result: RevealResult;
};

const OWNER_FIELD_KEYS = ["date_of_birth", "ssn"] as const;

function failure(
  code: SensitiveDataRevealFailure["code"],
  expectedEmail?: string,
): SensitiveDataRevealFailure {
  return expectedEmail ? { ok: false, code, expectedEmail } : { ok: false, code };
}

function isOwnerFieldKey(
  fieldKey: string,
): fieldKey is PublicSubmissionOwnerIdentityFieldKey {
  return fieldKey === "date_of_birth" || fieldKey === "ssn";
}

function getInitialOwnerFields(
  status: "not_saved" | "not_applicable",
): SensitiveDataRevealOwner["fields"] {
  return {
    date_of_birth: { status },
    ssn: { status },
  };
}

function isIndividualLineageValid({
  session,
  applicationId,
  organizationId,
  requireUnconverted,
}: {
  session: ProtectedSessionRow;
  applicationId: string;
  organizationId: string;
  requireUnconverted: boolean;
}) {
  return (
    isIndividualPacketLineageValid(session, applicationId, organizationId)
    && (!requireUnconverted || session.convertedApplicationId === null)
  );
}

function isDirectSessionLineageValid({
  session,
  applicationId,
  organizationId,
}: {
  session: ProtectedSessionRow;
  applicationId: string;
  organizationId: string;
}) {
  if (session.convertedApplicationId !== applicationId) {
    return false;
  }

  if (session.sourceType === "individual_packet") {
    return isIndividualLineageValid({
      session,
      applicationId,
      organizationId,
      requireUnconverted: false,
    });
  }

  if (session.sourceType !== "evergreen_online_form") {
    return false;
  }

  return (
    session.individualPacketCompletionLinkId === null &&
    (session.onlineApplicationFormId === null ||
      session.onlineFormOrganizationId === organizationId)
  );
}

export async function resolveAuthoritativeProtectedSession({
  database,
  applicationId,
  organizationId,
  lockRows
}: {
  database: SensitiveDataRevealDatabase;
  applicationId: string;
  organizationId: string;
  lockRows: boolean;
}): Promise<ProtectedSessionResolution> {
  const lockClause = lockRows ? "for update of public_session" : "";
  // Inspect the complete lineage before selecting a protected source. A direct
  // conversion does not override an indirect sibling or a contradictory tenant.
  // This query reads ownership metadata only, never protected records.
  const result = await database.query<ProtectedSessionRow>(
    `select
       public_session.id,
       public_session.organization_id as "organizationId",
       public_session.source_type as "sourceType",
       public_session.converted_application_id as "convertedApplicationId",
       public_session.online_application_form_id as "onlineApplicationFormId",
       online_form.organization_id as "onlineFormOrganizationId",
       public_session.individual_packet_completion_link_id as "individualPacketCompletionLinkId",
       completion_link.application_id as "linkApplicationId",
       completion_link.organization_id as "linkOrganizationId"
     from public_submission_sessions as public_session
     left join online_application_forms as online_form
       on online_form.id = public_session.online_application_form_id
     left join individual_packet_completion_links as completion_link
       on completion_link.id = public_session.individual_packet_completion_link_id
     where public_session.converted_application_id = $1
        or completion_link.application_id = $1
     ${lockClause}`,
    [applicationId]
  );

  if (result.rows.length === 0) return { status: "none" };
  if (result.rows.length !== 1) return { status: "integrity_unavailable" };
  const session = result.rows[0];
  if (session.organizationId !== organizationId) {
    return { status: "integrity_unavailable" };
  }
  const valid = session.convertedApplicationId === applicationId
    ? isDirectSessionLineageValid({ session, applicationId, organizationId })
    : isIndividualLineageValid({
        session, applicationId, organizationId, requireUnconverted: true,
      });
  return valid
    ? { session, status: "resolved" }
    : { status: "integrity_unavailable" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBankMaskedSummary(value: unknown) {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.bankName === "string" &&
    (value.accountType === "checking" || value.accountType === "savings") &&
    typeof value.accountLast4 === "string" &&
    /^\d{4}$/.test(value.accountLast4) &&
    (value.routingLast4 === undefined ||
      (typeof value.routingLast4 === "string" &&
        /^\d{4}$/.test(value.routingLast4))) &&
    value.purpose === BANK_ACCOUNT_PURPOSE &&
    typeof value.savedAt === "string"
  );
}

function hasValidEncryptionMetadata({
  encryptedPayload,
  encryptionKeyId,
  encryptionVersion
}: {
  encryptedPayload: unknown;
  encryptionKeyId: unknown;
  encryptionVersion: unknown;
}) {
  try {
    assertSensitiveDataEncryptionMetadata({
      encryptedPayload,
      encryptionKeyId,
      encryptionVersion
    });
    return true;
  } catch {
    return false;
  }
}

async function inspectSensitiveDataRevealAvailability({
  database,
  applicationId,
  organizationId,
  packetPackage,
  lockRows
}: {
  database: SensitiveDataRevealDatabase;
  applicationId: string;
  organizationId: string;
  packetPackage: string | null;
  lockRows: boolean;
}): Promise<SensitiveDataRevealAvailabilityInspection> {
  if (packetPackage !== "fiserv") {
    return { availability: "none" };
  }

  const resolution = await resolveAuthoritativeProtectedSession({
    database,
    applicationId,
    organizationId,
    lockRows
  });

  if (resolution.status !== "resolved") {
    return {
      availability:
        resolution.status === "none" ? "none" : "integrity_unavailable"
    };
  }

  const ownerLockClause = lockRows ? "for share of owner_identity" : "";
  const ownerResult = await database.query<OwnerIdentityRow>(
    `select
       owner_identity.owner_index as "ownerIndex",
       owner_identity.field_key as "fieldKey",
       owner_identity.encrypted_payload as "encryptedPayload",
       owner_identity.masked_summary as "maskedSummary",
       owner_identity.encryption_key_id as "encryptionKeyId",
       owner_identity.encryption_version as "encryptionVersion"
     from public_submission_owner_identity_records as owner_identity
     where owner_identity.organization_id = $1
       and owner_identity.public_submission_session_id = $2
     order by owner_identity.owner_index, owner_identity.field_key
     ${ownerLockClause}`,
    [organizationId, resolution.session.id]
  );
  const seenOwnerFields = new Set<string>();
  const ownerRows: AvailableOwnerIdentityRow[] = [];

  for (const row of ownerResult.rows) {
    if (
      !Number.isInteger(row.ownerIndex) ||
      row.ownerIndex < 0 ||
      !isOwnerFieldKey(row.fieldKey)
    ) {
      return { availability: "integrity_unavailable" };
    }

    const recordKey = `${row.ownerIndex}:${row.fieldKey}`;
    if (seenOwnerFields.has(recordKey)) {
      return { availability: "integrity_unavailable" };
    }
    seenOwnerFields.add(recordKey);

    if (
      !isPublicSubmissionOwnerIdentityMaskedSummary(row.maskedSummary) ||
      row.maskedSummary.fieldKey !== row.fieldKey ||
      !hasValidEncryptionMetadata(row)
    ) {
      return { availability: "integrity_unavailable" };
    }

    ownerRows.push({ ...row, fieldKey: row.fieldKey });
  }

  const bankLockClause = lockRows ? "for share of bank_account" : "";
  const bankResult = await database.query<BankAccountRow>(
    `select
       bank_account.purpose,
       bank_account.encrypted_payload as "encryptedPayload",
       bank_account.masked_summary as "maskedSummary",
       bank_account.encryption_key_id as "encryptionKeyId",
       bank_account.encryption_version as "encryptionVersion"
     from public_submission_bank_accounts as bank_account
     where bank_account.organization_id = $1
       and bank_account.public_submission_session_id = $2
     ${bankLockClause}`,
    [organizationId, resolution.session.id]
  );

  if (bankResult.rows.length > 1) {
    return { availability: "integrity_unavailable" };
  }

  const bankRow = bankResult.rows[0] ?? null;
  if (
    bankRow &&
    (bankRow.purpose !== BANK_ACCOUNT_PURPOSE ||
      !isBankMaskedSummary(bankRow.maskedSummary) ||
      !hasValidEncryptionMetadata(bankRow))
  ) {
    return { availability: "integrity_unavailable" };
  }

  if (bankRow || ownerRows.length > 0) {
    return { availability: "available", bankRow, ownerRows };
  }

  return { availability: "none" };
}

export async function getSensitiveDataRevealAvailabilityForDatabase({
  database,
  applicationId,
  organizationId,
  packetPackage
}: {
  database: SensitiveDataRevealDatabase;
  applicationId: string;
  organizationId: string;
  packetPackage: string | null;
}): Promise<SensitiveDataRevealAvailability> {
  return (
    await inspectSensitiveDataRevealAvailability({
      database,
      applicationId,
      organizationId,
      packetPackage,
      lockRows: false
    })
  ).availability;
}

function countFieldsByStatus(
  fields: SensitiveDataRevealField[],
  status: SensitiveDataRevealField["status"],
) {
  return fields.filter((field) => field.status === status).length;
}

async function executeSensitiveDataRevealOperation({
  database,
  applicationId,
  actor,
  freshness,
}: {
  database: SensitiveDataRevealDatabase;
  applicationId: string;
  actor: SensitiveDataRevealActor;
  freshness: ClerkRecentFirstFactorEvaluation;
}): Promise<RevealOperationOutcome> {
  const applicationResult = await database.query<ApplicationAuthorizationRow>(
    `select
       application.id as "applicationId",
       application.archived_at as "archivedAt",
       packet_setup.packet_package as "packetPackage"
     from applications as application
     inner join organization_memberships as membership
       on membership.id = $4
      and membership.organization_id = application.organization_id
      and membership.user_id = $3
     left join application_packet_setups as packet_setup
       on packet_setup.application_id = application.id
      and packet_setup.organization_id = application.organization_id
     where application.id = $1
       and application.organization_id = $2
       and membership.status = 'active'
       and membership.can_reveal_sensitive_data is true
       and (
         membership.role = 'admin'
         or application.owner_user_id = $3
         or application.assignee_user_id = $3
       )
     for update of application, membership`,
    [applicationId, actor.organizationId, actor.userId, actor.membershipId],
  );
  const application = applicationResult.rows[0];

  if (!application || applicationResult.rows.length !== 1) {
    return { commit: false, result: failure("not_authorized") };
  }

  if (application.archivedAt !== null) {
    return { commit: false, result: failure("application_ineligible") };
  }

  const finalArtifactResult = await database.query<FinalArtifactRow>(
    `select
       version.status::text as status,
       ceremony.status::text as "ceremonyStatus",
       count(object.id)::integer as "objectCount",
       count(object.id) filter (
         where object.kind = 'signed_pdf'
           and object.status = 'stored'
           and object.checksum_sha256 = version.signed_pdf_checksum_sha256
       )::integer as "signedPdfCount",
       count(object.id) filter (
         where object.kind = 'esignature_certificate'
           and object.status = 'stored'
           and object.checksum_sha256 = version.certificate_checksum_sha256
       )::integer as "certificateCount"
     from (select 1) as seed
     left join lateral (
       select candidate.*
       from application_final_artifact_versions as candidate
       where candidate.application_id = $1
         and candidate.organization_id = $2
         and candidate.status in ('finalizing', 'finalization_failed', 'finalized')
       order by
         case candidate.status when 'finalized' then 0 else 1 end,
         candidate.artifact_version desc
       limit 1
     ) as version on true
     left join application_signing_ceremonies as ceremony
       on ceremony.id = version.signing_ceremony_id
      and ceremony.application_id = $1
      and ceremony.organization_id = $2
     left join application_final_artifact_objects as object
       on object.artifact_version_id = version.id
      and object.application_id = $1
      and object.organization_id = $2
     group by version.id, version.status, ceremony.status`,
    [applicationId, actor.organizationId],
  );

  if (hasAuthoritativeFinalizedArtifactPair(finalArtifactResult.rows[0])) {
    return { commit: false, result: failure("application_ineligible") };
  }

  const availability = await inspectSensitiveDataRevealAvailability({
    database,
    applicationId,
    organizationId: actor.organizationId,
    packetPackage: application.packetPackage,
    lockRows: true
  });

  if (availability.availability === "none") {
    return { commit: false, result: failure("no_revealable_values") };
  }

  if (availability.availability === "integrity_unavailable") {
    return { commit: false, result: failure("protected_data_unavailable") };
  }

  if (!freshness.fresh) {
    return {
      commit: false,
      result: failure("fresh_auth_required", actor.expectedEmail)
    };
  }

  let owners: SensitiveDataRevealOwner[] = [
    {
      ownerIndex: 0,
      fields: getInitialOwnerFields("not_saved")
    }
  ];
  let bank: SensitiveDataRevealSuccess["bank"] = {
    routingNumber: { status: "not_saved" },
    accountNumber: { status: "not_saved" }
  };
  const ownersByIndex = new Map<number, SensitiveDataRevealOwner>([
    [0, owners[0]]
  ]);
  let bankIntegrityUnavailable = false;

  if (availability.bankRow) {
    try {
      const decodedBank = decodePublicSubmissionBankAccountRow({
        encryptedPayload: availability.bankRow.encryptedPayload,
        encryptionKeyId: availability.bankRow.encryptionKeyId,
        encryptionVersion: availability.bankRow.encryptionVersion,
        storedPurpose: availability.bankRow.purpose
      });
      bank = {
        routingNumber: {
          status: "revealed",
          value: decodedBank.routingNumber
        },
        accountNumber: {
          status: "revealed",
          value: decodedBank.accountNumber
        }
      };
    } catch {
      bankIntegrityUnavailable = true;
      bank = {
        routingNumber: { status: "unreadable" },
        accountNumber: { status: "unreadable" }
      };
    }
  }

  if (!bankIntegrityUnavailable) {
    for (const row of availability.ownerRows) {
      const owner = ownersByIndex.get(row.ownerIndex) ?? {
        ownerIndex: row.ownerIndex,
        fields: getInitialOwnerFields("not_saved")
      };
      ownersByIndex.set(row.ownerIndex, owner);

      try {
        owner.fields[row.fieldKey] = {
          status: "revealed",
          value: decodePublicSubmissionOwnerIdentityRow({
            encryptedPayload: row.encryptedPayload,
            encryptionKeyId: row.encryptionKeyId,
            encryptionVersion: row.encryptionVersion,
            storedFieldKey: row.fieldKey,
            expectedFieldKey: row.fieldKey
          })
        };
      } catch {
        owner.fields[row.fieldKey] = { status: "unreadable" };
      }
    }
  }

  owners = Array.from(ownersByIndex.values()).sort(
    (left, right) => left.ownerIndex - right.ownerIndex
  );

  const ownerFields = owners.flatMap((owner) => OWNER_FIELD_KEYS.map(
    (fieldKey) => owner.fields[fieldKey],
  ));
  const bankFields = [bank.routingNumber, bank.accountNumber];
  const applicableFields = [...ownerFields, ...bankFields].filter(
    (field) => field.status !== "not_applicable",
  );
  const releasedFieldCount = countFieldsByStatus(applicableFields, "revealed");
  const ownerIdentityReleased = countFieldsByStatus(ownerFields, "revealed") > 0;
  const bankReleased = countFieldsByStatus(bankFields, "revealed") > 0;
  const auditResult =
    releasedFieldCount === 0
      ? "unavailable"
      : releasedFieldCount === applicableFields.length
        ? "revealed"
        : "partially_revealed";
  const auditInsert = await database.query<QueryResultRow & { id: string }>(
    `insert into application_sensitive_data_access_events (
       organization_id,
       application_id,
       actor_user_id,
       owner_identity_released,
       bank_released,
       auth_assurance,
       auth_policy,
       result
     ) values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [
      actor.organizationId,
      applicationId,
      actor.userId,
      ownerIdentityReleased,
      bankReleased,
      CLERK_RECENT_FIRST_FACTOR_ASSURANCE,
      SENSITIVE_DATA_REVEAL_AUTH_POLICY,
      auditResult,
    ],
  );

  if (auditInsert.rows.length !== 1) {
    throw new Error("Sensitive data access audit was not persisted.");
  }

  if (bankIntegrityUnavailable || releasedFieldCount === 0) {
    return {
      commit: true,
      result: failure("protected_data_unavailable")
    };
  }

  return {
    commit: true,
    result: {
      ok: true,
      firstFactorAgeMinutes: freshness.firstFactorAgeMinutes,
      owners,
      bank
    }
  };
}

export async function revealApplicationSensitiveDataInTransaction(
  input: Parameters<typeof executeSensitiveDataRevealOperation>[0]
): Promise<RevealResult> {
  return (await executeSensitiveDataRevealOperation(input)).result;
}

function asRevealDatabase(client: PoolClient): SensitiveDataRevealDatabase {
  return {
    query: async <Row extends QueryResultRow>(text: string, values?: unknown[]) =>
      client.query<Row>(text, values),
  };
}

export async function getSensitiveDataRevealAvailability({
  applicationId,
  organizationId,
  packetPackage
}: {
  applicationId: string;
  organizationId: string;
  packetPackage: string | null;
}): Promise<SensitiveDataRevealAvailability> {
  if (packetPackage !== "fiserv") {
    return "none";
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new SensitiveDataRevealServiceUnavailableError();
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  pool.on("error", () => undefined);
  const client = await pool.connect().catch(() => null);

  if (!client) {
    await pool.end().catch(() => undefined);
    throw new SensitiveDataRevealServiceUnavailableError();
  }

  try {
    const inspection = await inspectSensitiveDataRevealAvailability({
      database: asRevealDatabase(client),
      applicationId,
      organizationId,
      packetPackage,
      lockRows: false
    });
    return inspection.availability;
  } catch {
    throw new SensitiveDataRevealServiceUnavailableError();
  } finally {
    client.release();
    await pool.end().catch(() => undefined);
  }
}

export class SensitiveDataRevealServiceUnavailableError extends Error {
  constructor() {
    super("Sensitive data reveal is temporarily unavailable.");
    this.name = "SensitiveDataRevealServiceUnavailableError";
  }
}

export async function runSensitiveDataRevealTransaction({
  database,
  applicationId,
  actor,
  freshness,
}: {
  database: SensitiveDataRevealDatabase;
  applicationId: string;
  actor: SensitiveDataRevealActor;
  freshness: ClerkRecentFirstFactorEvaluation;
}): Promise<RevealResult> {
  let transactionStarted = false;
  try {
    await database.query("begin");
    transactionStarted = true;
    const outcome = await executeSensitiveDataRevealOperation({
      database,
      applicationId,
      actor,
      freshness,
    });

    if (!outcome.commit) {
      await database.query("rollback");
      transactionStarted = false;
      return outcome.result;
    }

    await database.query("commit");
    transactionStarted = false;
    return outcome.result;
  } catch {
    if (transactionStarted) {
      await database.query("rollback").catch(() => undefined);
    }
    throw new SensitiveDataRevealServiceUnavailableError();
  }
}

export async function revealApplicationSensitiveData({
  applicationId,
  actor,
  freshness,
}: {
  applicationId: string;
  actor: SensitiveDataRevealActor;
  freshness: ClerkRecentFirstFactorEvaluation;
}): Promise<RevealResult> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new SensitiveDataRevealServiceUnavailableError();
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  pool.on("error", () => undefined);
  const client = await pool.connect().catch(() => null);

  if (!client) {
    await pool.end().catch(() => undefined);
    throw new SensitiveDataRevealServiceUnavailableError();
  }

  try {
    return await runSensitiveDataRevealTransaction({
      database: asRevealDatabase(client),
      applicationId,
      actor,
      freshness,
    });
  } catch {
    throw new SensitiveDataRevealServiceUnavailableError();
  } finally {
    client.release();
    await pool.end().catch(() => undefined);
  }
}
