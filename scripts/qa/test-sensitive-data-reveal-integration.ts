import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  Pool,
  type PoolClient,
  type QueryResultRow,
} from "@neondatabase/serverless";
import { config } from "dotenv";

import { evaluateClerkRecentFirstFactor } from "@/lib/auth/recent-first-factor";
import {
  getSensitiveDataRevealAvailabilityForDatabase,
  revealApplicationSensitiveData,
  revealApplicationSensitiveDataInTransaction,
  type SensitiveDataRevealActor,
  type SensitiveDataRevealDatabase,
} from "@/modules/applications/sensitive-data-reveal";
import { encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";
import { verifyFullStandardSetupIntegrationTarget } from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local" });

const FIXTURE_REFERENCE = "qa-fixture:10N-590:sensitive-data-reveal";
const syntheticDob = "1980-01-02";
const syntheticSsn = "900000001";
const syntheticRouting = "021000021";
const syntheticAccount = "000012345678";
let safeStage = "preflight";
let rollbackScenarioNumber = 0;

type Fixture = {
  applicationId: string;
  completionLinkId: string;
  organizationId: string;
  sessionId: string;
  userId: string;
  membershipId: string;
  expectedEmail: string;
};

function asDatabase(client: PoolClient): SensitiveDataRevealDatabase {
  return {
    query: async <Row extends QueryResultRow>(text: string, values?: unknown[]) =>
      client.query<Row>(text, values),
  };
}

function freshEvaluation() {
  return evaluateClerkRecentFirstFactor({
    factorVerificationAge: [0, -1],
    isAuthenticated: true,
  });
}

function staleEvaluation() {
  return evaluateClerkRecentFirstFactor({
    factorVerificationAge: [10, -1],
    isAuthenticated: true,
  });
}

function actorFor(fixture: Fixture): SensitiveDataRevealActor {
  return {
    organizationId: fixture.organizationId,
    userId: fixture.userId,
    membershipId: fixture.membershipId,
    expectedEmail: fixture.expectedEmail,
  };
}

function isLockUnavailable(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "55P03"
  );
}

function ownerPayload(fieldKey: "date_of_birth" | "ssn", value: string) {
  return encryptSensitiveJsonPayload({
    fieldKey,
    value,
    savedAt: "2026-08-16T00:00:00.000Z",
  });
}

function bankPayload(purpose = "deposits_and_withdrawals") {
  return encryptSensitiveJsonPayload({
    accountHolderName: "Synthetic Holder",
    bankName: "Synthetic Bank",
    accountType: "checking",
    routingNumber: syntheticRouting,
    accountNumber: syntheticAccount,
    purpose,
    savedAt: "2026-08-16T00:00:00.000Z",
  });
}

function malformedAtomicBankPayload() {
  return encryptSensitiveJsonPayload({
    accountHolderName: "Synthetic Holder",
    bankName: "Synthetic Bank",
    accountType: "checking",
    routingNumber: syntheticRouting,
    purpose: "deposits_and_withdrawals",
    savedAt: "2026-08-16T00:00:00.000Z"
  });
}

async function getFixtureByReference(client: PoolClient) {
  const result = await client.query<{
    applicationId: string;
    completionLinkId: string | null;
    organizationId: string;
    sessionId: string | null;
  }>(
    `select
       application.id as "applicationId",
       application.organization_id as "organizationId",
       public_session.id as "sessionId",
       public_session.individual_packet_completion_link_id as "completionLinkId"
     from applications as application
     left join public_submission_sessions as public_session
       on public_session.converted_application_id = application.id
      and public_session.organization_id = application.organization_id
     where application.external_reference = $1`,
    [FIXTURE_REFERENCE],
  );

  if (result.rows.length > 1) {
    throw new Error("Synthetic reveal fixture authority is ambiguous.");
  }

  return result.rows[0] ?? null;
}

async function createFixture(client: PoolClient, email: string): Promise<Fixture> {
  const existing = await getFixtureByReference(client);
  if (existing) {
    throw new Error("Synthetic reveal fixture already exists; clean it up first.");
  }

  const actorResult = await client.query<{
    organizationId: string;
    userId: string;
    membershipId: string;
    role: string;
    status: string;
    canRevealSensitiveData: boolean;
  }>(
    `select
       organization.id as "organizationId",
       internal_user.id as "userId",
       membership.id as "membershipId",
       membership.role::text as role,
       membership.status::text as status,
       membership.can_reveal_sensitive_data as "canRevealSensitiveData"
     from organizations as organization
     inner join organization_memberships as membership
       on membership.organization_id = organization.id
     inner join users as internal_user
       on internal_user.id = membership.user_id
     where organization.slug = 'two-of-swords-internal'
       and lower(trim(internal_user.email)) = $1`,
    [email],
  );
  const actor = actorResult.rows[0];
  if (
    actorResult.rows.length !== 1 ||
    !actor ||
    actor.role !== "admin" ||
    actor.status !== "active" ||
    !actor.canRevealSensitiveData
  ) {
    throw new Error("Synthetic reveal fixture requires one authorized Admin membership.");
  }

  const applicationId = randomUUID();
  const completionLinkId = randomUUID();
  const sessionId = randomUUID();
  const dob = ownerPayload("date_of_birth", syntheticDob);
  const ssn = ownerPayload("ssn", syntheticSsn);
  const secondOwnerDob = ownerPayload("date_of_birth", "1975-03-04");
  const secondOwnerSsn = ownerPayload("ssn", "900000002");
  const bank = bankPayload();
  const setupSnapshot = {
    sourceType: "individual_packet",
    sourceLabel: "10N-590 synthetic reveal fixture",
    productType: "payment_processing",
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired: false,
    sourceMetadata: {
      createdFrom: "applications_detail",
      mode: "individual_packet",
    },
  };

  await client.query("begin");
  try {
    await client.query(
      `insert into applications (
         id, organization_id, created_by_user_id, owner_user_id,
         assignee_user_id, status, external_reference
       ) values ($1, $2, $3, $3, $3, 'in_progress', $4)`,
      [applicationId, actor.organizationId, actor.userId, FIXTURE_REFERENCE],
    );
    await client.query(
      `insert into application_packet_setups (
         organization_id, application_id, packet_package, assigned_agent_user_id,
         signature_required, configured_owner_count
       ) values ($1, $2, 'fiserv', $3, false, 1)`,
      [actor.organizationId, applicationId, actor.userId],
    );
    await client.query(
      `insert into individual_packet_completion_links (
         id, organization_id, created_by_user_id, assigned_agent_user_id,
         application_id, token_hash, status, setup_snapshot
       ) values ($1, $2, $3, $3, $4, $5, 'active', $6::jsonb)`,
      [
        completionLinkId,
        actor.organizationId,
        actor.userId,
        applicationId,
        `10n590-link-${randomUUID()}`,
        JSON.stringify(setupSnapshot),
      ],
    );
    await client.query(
      `insert into public_submission_sessions (
         id, organization_id, individual_packet_completion_link_id,
         source_type, status, session_token_hash, email,
         converted_application_id, submitted_at
       ) values ($1, $2, $3, 'individual_packet', 'submitted', $4, $5, $6, clock_timestamp())`,
      [
        sessionId,
        actor.organizationId,
        completionLinkId,
        `10n590-session-${randomUUID()}`,
        "synthetic-reveal@example.test",
        applicationId,
      ],
    );
    await client.query(
      `insert into public_submission_owner_identity_records (
         organization_id, public_submission_session_id, owner_index, field_key,
         encrypted_payload, masked_summary, encryption_key_id, encryption_version,
         created_by_user_id, updated_by_user_id
       ) values
       ($1, $2, 0, 'date_of_birth', $3::jsonb, $4::jsonb, $5, $6, $7, $7),
       ($1, $2, 0, 'ssn', $8::jsonb, $9::jsonb, $10, $11, $7, $7)`,
      [
        actor.organizationId,
        sessionId,
        JSON.stringify(dob.encryptedPayload),
        JSON.stringify({
          fieldKey: "date_of_birth",
          hasValue: true,
          label: "Date of birth saved",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        dob.encryptionKeyId,
        dob.encryptionVersion,
        actor.userId,
        JSON.stringify(ssn.encryptedPayload),
        JSON.stringify({
          fieldKey: "ssn",
          hasValue: true,
          label: "SSN saved",
          ssnLast4: syntheticSsn.slice(-4),
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        ssn.encryptionKeyId,
        ssn.encryptionVersion,
      ],
    );
    await client.query(
      `insert into public_submission_bank_accounts (
         organization_id, public_submission_session_id, purpose,
         encrypted_payload, masked_summary, encryption_key_id, encryption_version
       ) values ($1, $2, 'deposits_and_withdrawals', $3::jsonb, $4::jsonb, $5, $6)`,
      [
        actor.organizationId,
        sessionId,
        JSON.stringify(bank.encryptedPayload),
        JSON.stringify({
          bankName: "Synthetic Bank",
          accountType: "checking",
          accountLast4: syntheticAccount.slice(-4),
          routingLast4: syntheticRouting.slice(-4),
          purpose: "deposits_and_withdrawals",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        bank.encryptionKeyId,
        bank.encryptionVersion,
      ],
    );
    await client.query(
      `insert into public_submission_owner_identity_records (
         organization_id, public_submission_session_id, owner_index, field_key,
         encrypted_payload, masked_summary, encryption_key_id, encryption_version,
         created_by_user_id, updated_by_user_id
       ) values
       ($1, $2, 1, 'date_of_birth', $3::jsonb, $4::jsonb, $5, $6, $7, $7),
       ($1, $2, 1, 'ssn', $8::jsonb, $9::jsonb, $10, $11, $7, $7)`,
      [
        actor.organizationId,
        sessionId,
        JSON.stringify(secondOwnerDob.encryptedPayload),
        JSON.stringify({
          fieldKey: "date_of_birth",
          hasValue: true,
          label: "Date of birth saved",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        secondOwnerDob.encryptionKeyId,
        secondOwnerDob.encryptionVersion,
        actor.userId,
        JSON.stringify(secondOwnerSsn.encryptedPayload),
        JSON.stringify({
          fieldKey: "ssn",
          hasValue: true,
          label: "SSN saved",
          ssnLast4: "0002",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        secondOwnerSsn.encryptionKeyId,
        secondOwnerSsn.encryptionVersion,
      ],
    );
    await client.query("commit");
  } catch {
    await client.query("rollback").catch(() => undefined);
    throw new Error("Synthetic reveal fixture setup failed.");
  }

  return {
    applicationId,
    completionLinkId,
    organizationId: actor.organizationId,
    sessionId,
    userId: actor.userId,
    membershipId: actor.membershipId,
    expectedEmail: email,
  };
}

async function getUnchangedState(client: PoolClient, fixture: Fixture) {
  const result = await client.query(
    `select
       application.status::text as application_status,
       application.archived_at::text as application_archived_at,
       application.draft_data::text as application_draft,
       application.updated_at::text as application_updated_at,
       application.merchant_id::text as merchant_id,
       public_session.status::text as session_status,
       public_session.converted_application_id::text as converted_application_id,
       public_session.autosave_data::text as session_autosave,
       public_session.updated_at::text as session_updated_at,
       (select count(*)::integer from public_submission_owner_identity_records where public_submission_session_id = $2) as owner_records,
       (select count(*)::integer from public_submission_bank_accounts where public_submission_session_id = $2) as bank_records,
       (select count(*)::integer from application_notes where application_id = $1) as notes,
       (select count(*)::integer from application_responsibility_history where application_id = $1) as responsibility_history,
       (select count(*)::integer from application_signing_input_snapshots where application_id = $1) as signing_snapshots,
       (select count(*)::integer from application_signing_ceremonies where application_id = $1) as signing_ceremonies,
       (select count(*)::integer from application_final_artifact_versions where application_id = $1) as final_artifacts
     from applications as application
     inner join public_submission_sessions as public_session
       on public_session.id = $2
      and public_session.organization_id = application.organization_id
     where application.id = $1`,
    [fixture.applicationId, fixture.sessionId],
  );
  assert.equal(result.rows.length, 1);
  return result.rows[0];
}

async function withRollbackScenario(
  client: PoolClient,
  run: () => Promise<void>,
) {
  rollbackScenarioNumber += 1;
  safeStage = `rollback-scenario-${rollbackScenarioNumber}`;
  await client.query("begin");
  try {
    await run();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
    ) {
      safeStage = `${safeStage}-db-${error.code}`;
      if ("constraint" in error && typeof error.constraint === "string") {
        safeStage = `${safeStage}-${error.constraint}`;
      }
    }
    throw error;
  } finally {
    await client.query("rollback");
  }
}

async function insertSyntheticFinalArtifactState({
  client,
  fixture,
  status,
  objectKinds,
}: {
  client: PoolClient;
  fixture: Fixture;
  status: "finalizing" | "finalization_failed" | "finalized";
  objectKinds: Array<"signed_pdf" | "esignature_certificate">;
}) {
  const ceremonyId = randomUUID();
  const artifactVersionId = randomUUID();
  const signedPdfChecksum = "a".repeat(64);
  const certificateChecksum = "b".repeat(64);
  const ceremonyStatus =
    status === "finalized"
      ? "finalized"
      : status === "finalization_failed"
        ? "finalization_failed"
        : "signed_pending_finalization";
  await client.query(
    `insert into application_signing_ceremonies (
       id, organization_id, application_id, public_submission_session_id,
       individual_packet_completion_link_id, status, signing_mode,
       signer_typed_legal_name, confirmed_initials, signer_email, signer_title,
       signer_authority, authority_affirmed_at, esign_consent_accepted_at,
       disclosure_version, ceremony_version, completed_at, timezone,
       evidence_fingerprint, evidence_snapshot, is_synthetic_fixture,
       created_by_user_id
     ) values (
       $1, $2, $3, $4, $5, $6, 'typed',
       'Synthetic Signer', 'SS', 'synthetic-signer@example.test', 'Owner',
       'owner', clock_timestamp(), clock_timestamp(),
       '10n590-synthetic-disclosure:v1', '10n590-synthetic-ceremony:v1',
       clock_timestamp(), 'America/Phoenix', $7, '{}'::jsonb, true, $8
     )`,
    [
      ceremonyId,
      fixture.organizationId,
      fixture.applicationId,
      fixture.sessionId,
      fixture.completionLinkId,
      ceremonyStatus,
      "c".repeat(64),
      fixture.userId,
    ],
  );
  await client.query(
    `insert into application_final_artifact_versions (
       id, organization_id, application_id, signing_ceremony_id,
       artifact_version, status, finalization_fingerprint,
       template_id, template_version, template_checksum_sha256,
       mapping_fingerprint, disclosure_version, ceremony_version,
       signature_renderer_version, signature_appearance_fingerprint,
       application_data_snapshot_fingerprint, signer_evidence_fingerprint,
       signed_pdf_checksum_sha256, certificate_checksum_sha256,
       metadata_snapshot, finalized_at, finalized_by_user_id
     ) values (
       $1, $2, $3, $4, 1, $5, $6,
       'synthetic-template', 'v1', $7, $8,
       '10n590-synthetic-disclosure:v1', '10n590-synthetic-ceremony:v1',
       'synthetic-renderer:v1', $9, $10, $11,
       $12, $13, '{}'::jsonb, $14, $15
     )`,
    [
      artifactVersionId,
      fixture.organizationId,
      fixture.applicationId,
      ceremonyId,
      status,
      `10n590-${status}-${randomUUID()}`,
      "d".repeat(64),
      "e".repeat(64),
      "f".repeat(64),
      "1".repeat(64),
      "c".repeat(64),
      status === "finalized" ? signedPdfChecksum : null,
      status === "finalized" ? certificateChecksum : null,
      status === "finalized" ? new Date() : null,
      fixture.userId,
    ],
  );
  for (const kind of objectKinds) {
    const checksum =
      kind === "signed_pdf" ? signedPdfChecksum : certificateChecksum;
    await client.query(
      `insert into application_final_artifact_objects (
         organization_id, application_id, artifact_version_id, kind,
         storage_key, storage_version, mime_type, safe_filename,
         size_bytes, checksum_sha256, status, stored_at
       ) values (
         $1, $2, $3, $4, $5, 'synthetic-version', 'application/pdf',
         $6, 1, $7, 'stored', clock_timestamp()
       )`,
      [
        fixture.organizationId,
        fixture.applicationId,
        artifactVersionId,
        kind,
        `synthetic/10n590/${artifactVersionId}/${kind}`,
        kind === "signed_pdf" ? "synthetic-signed.pdf" : "synthetic-certificate.pdf",
        checksum,
      ],
    );
  }

  return {
    ceremonyId,
    artifactVersionId,
    signedPdfChecksum,
    certificateChecksum,
  };
}

type SyntheticFinalArtifactState = Awaited<
  ReturnType<typeof insertSyntheticFinalArtifactState>
>;

async function insertSyntheticSigningStartedState({
  client,
  fixture,
}: {
  client: PoolClient;
  fixture: Fixture;
}) {
  const ceremonyId = randomUUID();
  await client.query(
    `insert into application_signing_ceremonies (
       id, organization_id, application_id, public_submission_session_id,
       individual_packet_completion_link_id, status, signing_mode,
       signer_typed_legal_name, confirmed_initials, signer_email, signer_title,
       signer_authority, authority_affirmed_at, esign_consent_accepted_at,
       disclosure_version, ceremony_version, completed_at, timezone,
       evidence_fingerprint, evidence_snapshot, is_synthetic_fixture,
       created_by_user_id
     ) values (
       $1, $2, $3, $4, $5, 'signed_pending_finalization', 'typed',
       'Synthetic Signer', 'SS', 'synthetic-signer@example.test', 'Owner',
       'owner', clock_timestamp(), clock_timestamp(),
       '10n590-synthetic-disclosure:v1', '10n590-synthetic-ceremony:v1',
       clock_timestamp(), 'America/Phoenix', $6, '{}'::jsonb, true, $7
     )`,
    [
      ceremonyId,
      fixture.organizationId,
      fixture.applicationId,
      fixture.sessionId,
      fixture.completionLinkId,
      `10n590-signing-started-${randomUUID()}`,
      fixture.userId,
    ],
  );
}

async function insertSyntheticSigningSnapshot({
  client,
  fixture,
}: {
  client: PoolClient;
  fixture: Fixture;
}) {
  await client.query(
    `insert into application_signing_input_snapshots (
       organization_id, application_id, revision, status, build_token,
       ordinary_values, provenance, logical_fingerprint,
       protected_material_fingerprint, signable_pdf_storage_key,
       signable_pdf_checksum_sha256, signable_pdf_size_bytes,
       signable_pdf_stored_at, activated_at, created_by_user_id
     ) values (
       $1, $2, 1, 'active', $3,
       '{}'::jsonb, '{}'::jsonb, $4, $5,
       $6, $7, 1, clock_timestamp(), clock_timestamp(), $8
     )`,
    [
      fixture.organizationId,
      fixture.applicationId,
      randomUUID(),
      "7".repeat(64),
      "8".repeat(64),
      `synthetic/10n590/${fixture.applicationId}/signable.pdf`,
      "9".repeat(64),
      fixture.userId,
    ],
  );
}

async function activateSyntheticFinalArtifactPair({
  client,
  fixture,
  artifact,
}: {
  client: PoolClient;
  fixture: Fixture;
  artifact: SyntheticFinalArtifactState;
}) {
  return client.query(
    `with locked_application as materialized (
       select application.id
       from applications as application
       where application.id = $1
         and application.organization_id = $2
         and application.archived_at is null
       for update of application
     ), locked_version as materialized (
       select version.id
       from application_final_artifact_versions as version,
            locked_application
       where version.id = $3
         and version.application_id = $1
         and version.organization_id = $2
         and version.status = 'finalizing'
       for update of version
     ), inserted_objects as (
       insert into application_final_artifact_objects (
         organization_id, application_id, artifact_version_id, kind,
         storage_key, storage_version, mime_type, safe_filename,
         size_bytes, checksum_sha256, status, stored_at
       )
       select $2, $1, locked_version.id, object_data.kind,
              object_data.storage_key, 'synthetic-version', 'application/pdf',
              object_data.safe_filename, 1, object_data.checksum,
              'stored', clock_timestamp()
       from locked_version
       cross join (values
         ('signed_pdf'::application_final_artifact_object_kind,
          $4::text, 'synthetic-signed.pdf'::text, $5::text),
         ('esignature_certificate'::application_final_artifact_object_kind,
          $6::text, 'synthetic-certificate.pdf'::text, $7::text)
       ) as object_data(kind, storage_key, safe_filename, checksum)
       returning id
     ), finalized_version as (
       update application_final_artifact_versions as version
          set status = 'finalized',
              signed_pdf_checksum_sha256 = $5,
              certificate_checksum_sha256 = $7,
              finalized_at = clock_timestamp(),
              finalized_by_user_id = $8,
              updated_at = clock_timestamp()
        where version.id in (select id from locked_version)
          and (select count(*) from inserted_objects) = 2
       returning version.signing_ceremony_id
     )
     update application_signing_ceremonies as ceremony
        set status = 'finalized',
            updated_at = clock_timestamp()
      where ceremony.id = $9
        and ceremony.id in (select signing_ceremony_id from finalized_version)
     returning ceremony.id`,
    [
      fixture.applicationId,
      fixture.organizationId,
      artifact.artifactVersionId,
      `synthetic/10n590/${artifact.artifactVersionId}/signed_pdf`,
      artifact.signedPdfChecksum,
      `synthetic/10n590/${artifact.artifactVersionId}/certificate`,
      artifact.certificateChecksum,
      fixture.userId,
      artifact.ceremonyId,
    ],
  );
}

async function deleteSyntheticFinalArtifactState({
  client,
  artifact,
}: {
  client: PoolClient;
  artifact: SyntheticFinalArtifactState;
}) {
  await client.query(
    `delete from application_final_artifact_objects
     where artifact_version_id = $1`,
    [artifact.artifactVersionId],
  );
  await client.query(
    `delete from application_final_artifact_versions where id = $1`,
    [artifact.artifactVersionId],
  );
  await client.query(
    `delete from application_signing_ceremonies where id = $1`,
    [artifact.ceremonyId],
  );
}

async function runIntegration(client: PoolClient, fixture: Fixture) {
  safeStage = "committed-reveal";
  const actor = actorFor(fixture);
  const beforeState = await getUnchangedState(client, fixture);
  const beforeAudit = await client.query<{ count: number }>(
    `select count(*)::integer as count
     from application_sensitive_data_access_events
     where application_id = $1`,
    [fixture.applicationId],
  );
  assert.equal(
    await getSensitiveDataRevealAvailabilityForDatabase({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      organizationId: fixture.organizationId,
      packetPackage: "fiserv"
    }),
    "available"
  );
  const reveal = await revealApplicationSensitiveData({
    applicationId: fixture.applicationId,
    actor,
    freshness: freshEvaluation(),
  });
  assert.equal(reveal.ok, true);
  if (reveal.ok) {
    assert.equal(reveal.owners.length, 2);
    assert.equal(reveal.owners[0]?.fields.date_of_birth.status, "revealed");
    assert.equal(reveal.owners[0]?.fields.ssn.status, "revealed");
    assert.equal(reveal.bank.routingNumber.status, "revealed");
    assert.equal(reveal.bank.accountNumber.status, "revealed");
  }

  const afterState = await getUnchangedState(client, fixture);
  assert.deepEqual(afterState, beforeState);
  const audit = await client.query<{
    ownerIdentityReleased: boolean;
    bankReleased: boolean;
    authAssurance: string;
    authPolicy: string;
    result: string;
  }>(
    `select
       owner_identity_released as "ownerIdentityReleased",
       bank_released as "bankReleased",
       auth_assurance as "authAssurance",
       auth_policy as "authPolicy",
       result::text as result
     from application_sensitive_data_access_events
     where application_id = $1
     order by occurred_at desc`,
    [fixture.applicationId],
  );
  assert.equal(
    audit.rows.length,
    (beforeAudit.rows[0]?.count ?? 0) + 1,
  );
  assert.deepEqual(audit.rows[0], {
    ownerIdentityReleased: true,
    bankReleased: true,
    authAssurance: "clerk_recent_first_factor",
    authPolicy: "clerk_recent_first_factor_lt_10m:v1",
    result: "revealed",
  });

  safeStage = "persisted-partial-unavailable-audit";
  const ownerMetadata = await client.query<{
    encryptedPayload: unknown;
    id: string;
    encryptionKeyId: string;
    encryptionVersion: number;
    ownerIndex: number;
    fieldKey: string;
  }>(
    `select id,
            encrypted_payload as "encryptedPayload",
            encryption_key_id as "encryptionKeyId",
            encryption_version as "encryptionVersion",
            owner_index as "ownerIndex",
            field_key as "fieldKey"
       from public_submission_owner_identity_records
      where public_submission_session_id = $1
      order by owner_index, field_key`,
    [fixture.sessionId],
  );
  const bankMetadata = await client.query<{
    encryptedPayload: unknown;
    id: string;
    encryptionKeyId: string;
    encryptionVersion: number;
  }>(
    `select id,
            encrypted_payload as "encryptedPayload",
            encryption_key_id as "encryptionKeyId",
            encryption_version as "encryptionVersion"
       from public_submission_bank_accounts
      where public_submission_session_id = $1`,
    [fixture.sessionId],
  );
  const restoreProtectedMetadata = async () => {
    await client.query("begin");
    try {
      for (const row of ownerMetadata.rows) {
        await client.query(
          `update public_submission_owner_identity_records
              set encrypted_payload = $2::jsonb,
                  encryption_key_id = $3,
                  encryption_version = $4
            where id = $1`,
          [
            row.id,
            JSON.stringify(row.encryptedPayload),
            row.encryptionKeyId,
            row.encryptionVersion
          ]
        );
      }
      for (const row of bankMetadata.rows) {
        await client.query(
          `update public_submission_bank_accounts
              set encrypted_payload = $2::jsonb,
                  encryption_key_id = $3,
                  encryption_version = $4
            where id = $1`,
          [
            row.id,
            JSON.stringify(row.encryptedPayload),
            row.encryptionKeyId,
            row.encryptionVersion
          ]
        );
      }
      await client.query("commit");
    } catch {
      await client.query("rollback").catch(() => undefined);
      throw new Error("Synthetic protected metadata restoration failed.");
    }
  };
  try {
    const partialTarget = ownerMetadata.rows.find(
      (row) => row.ownerIndex === 0 && row.fieldKey === "date_of_birth",
    );
    assert.ok(partialTarget);
    assert.equal(
      typeof partialTarget.encryptedPayload === "object" &&
        partialTarget.encryptedPayload !== null &&
        "ciphertext" in partialTarget.encryptedPayload,
      true
    );
    const partialPayload = partialTarget.encryptedPayload as Record<
      string,
      unknown
    >;
    await client.query(
      `update public_submission_owner_identity_records
          set encrypted_payload = $2::jsonb
        where id = $1`,
      [
        partialTarget.id,
        JSON.stringify({ ...partialPayload, ciphertext: "AA" })
      ]
    );
    const partialReveal = await revealApplicationSensitiveData({
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(partialReveal.ok, true);
    if (partialReveal.ok) {
      assert.equal(
        partialReveal.owners[0]?.fields.date_of_birth.status,
        "unreadable",
      );
      assert.equal(partialReveal.owners[0]?.fields.ssn.status, "revealed");
      assert.equal(partialReveal.bank.accountNumber.status, "revealed");
    }
    const partialAudit = await client.query<{
      ownerIdentityReleased: boolean;
      bankReleased: boolean;
      result: string;
    }>(
      `select owner_identity_released as "ownerIdentityReleased",
              bank_released as "bankReleased",
              result::text as result
         from application_sensitive_data_access_events
        where application_id = $1
        order by occurred_at desc
        limit 1`,
      [fixture.applicationId],
    );
    assert.deepEqual(partialAudit.rows[0], {
      ownerIdentityReleased: true,
      bankReleased: true,
      result: "partially_revealed",
    });

    await restoreProtectedMetadata();
    await client.query(
      `update public_submission_owner_identity_records
          set encrypted_payload = jsonb_set(encrypted_payload, '{ciphertext}', '"AA"'::jsonb)
        where public_submission_session_id = $1`,
      [fixture.sessionId],
    );
    await client.query(
      `update public_submission_bank_accounts
          set encrypted_payload = jsonb_set(encrypted_payload, '{ciphertext}', '"AA"'::jsonb)
        where public_submission_session_id = $1`,
      [fixture.sessionId],
    );
    const unavailableReveal = await revealApplicationSensitiveData({
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.deepEqual(unavailableReveal, {
      ok: false,
      code: "protected_data_unavailable"
    });
    const unavailableAudit = await client.query<{
      ownerIdentityReleased: boolean;
      bankReleased: boolean;
      result: string;
    }>(
      `select owner_identity_released as "ownerIdentityReleased",
              bank_released as "bankReleased",
              result::text as result
         from application_sensitive_data_access_events
        where application_id = $1
        order by occurred_at desc
        limit 1`,
      [fixture.applicationId],
    );
    assert.deepEqual(unavailableAudit.rows[0], {
      ownerIdentityReleased: false,
      bankReleased: false,
      result: "unavailable",
    });
  } finally {
    await restoreProtectedMetadata();
  }
  safeStage = "rollback-matrix";

  await withRollbackScenario(client, async () => {
    await client.query(
      `update organization_memberships
          set can_reveal_sensitive_data = false
        where id = $1`,
      [fixture.membershipId],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "not_authorized" },
    );
  });

  await withRollbackScenario(client, async () => {
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: randomUUID(),
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "not_authorized" },
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor: { ...actor, organizationId: randomUUID() },
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "not_authorized" },
    );
  });

  for (const status of ["invited", "disabled"] as const) {
    await withRollbackScenario(client, async () => {
      const inactiveUserId = randomUUID();
      await client.query(
        `insert into users (id, email, name) values ($1, $2, 'Synthetic Inactive User')`,
        [inactiveUserId, `inactive-${randomUUID()}@example.test`],
      );
      const inactiveMembership = await client.query<{ id: string }>(
        `insert into organization_memberships (
           organization_id, user_id, role, status, can_reveal_sensitive_data
         ) values ($1, $2, 'standard', $3, true)
         returning id`,
        [fixture.organizationId, inactiveUserId, status],
      );
      const statusResult = await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor: {
          organizationId: fixture.organizationId,
          userId: inactiveUserId,
          membershipId: inactiveMembership.rows[0]!.id,
          expectedEmail: `inactive-${status}@example.test`,
        },
        freshness: freshEvaluation(),
      });
      safeStage = `${safeStage}-${status}-${statusResult.ok ? "unexpected-ok" : statusResult.code}`;
      assert.deepEqual(statusResult, { ok: false, code: "not_authorized" });
    });
  }

  await withRollbackScenario(client, async () => {
    await client.query(
      `update applications set archived_at = clock_timestamp() where id = $1`,
      [fixture.applicationId],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "application_ineligible" },
    );
  });

  await withRollbackScenario(client, async () => {
    await insertSyntheticSigningStartedState({ client, fixture });
    const signingStartedOnly = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(signingStartedOnly.ok, true);
  });

  await withRollbackScenario(client, async () => {
    await insertSyntheticSigningSnapshot({ client, fixture });
    const snapshotOnly = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(snapshotOnly.ok, true);
  });

  for (const status of ["finalizing", "finalization_failed"] as const) {
    await withRollbackScenario(client, async () => {
      await insertSyntheticFinalArtifactState({
        client,
        fixture,
        status,
        objectKinds: [],
      });
      const eligible = await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      });
      assert.equal(eligible.ok, true);
    });
  }

  await withRollbackScenario(client, async () => {
    await insertSyntheticFinalArtifactState({
      client,
      fixture,
      status: "finalized",
      objectKinds: ["signed_pdf"],
    });
    const incompletePair = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(incompletePair.ok, true);
  });

  await withRollbackScenario(client, async () => {
    await insertSyntheticFinalArtifactState({
      client,
      fixture,
      status: "finalized",
      objectKinds: ["signed_pdf", "esignature_certificate"],
    });
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "application_ineligible" },
    );
  });

  await withRollbackScenario(client, async () => {
    const deniedUserId = randomUUID();
    await client.query(
      `insert into users (id, email, name) values ($1, $2, 'Synthetic Denied User')`,
      [deniedUserId, `denied-${randomUUID()}@example.test`],
    );
    await client.query(
      `insert into organization_memberships (
         organization_id, user_id, role, status, can_reveal_sensitive_data
       ) values ($1, $2, 'standard', 'active', false)`,
      [fixture.organizationId, deniedUserId],
    );
    await client.query(
      `update organization_memberships set role = 'standard' where id = $1`,
      [fixture.membershipId],
    );
    await client.query(
      `update applications
          set owner_user_id = $2, assignee_user_id = $2
        where id = $1`,
      [fixture.applicationId, deniedUserId],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "not_authorized" },
    );
  });

  await withRollbackScenario(client, async () => {
    const staleResult = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: staleEvaluation(),
    });
    assert.deepEqual(staleResult, {
      ok: false,
      code: "fresh_auth_required",
      expectedEmail: fixture.expectedEmail,
    });
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update public_submission_sessions
          set converted_application_id = null
        where id = $1`,
      [fixture.sessionId],
    );
    const indirect = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(indirect.ok, true);
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update public_submission_sessions
          set converted_application_id = null
        where id = $1`,
      [fixture.sessionId],
    );
    await client.query(
      `update individual_packet_completion_links
          set application_id = null
        where id = $1`,
      [fixture.completionLinkId],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: staleEvaluation()
      }),
      { ok: false, code: "no_revealable_values" }
    );
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update individual_packet_completion_links
          set application_id = null
        where id = $1`,
      [fixture.completionLinkId],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "protected_data_unavailable" },
    );
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update public_submission_sessions
          set converted_application_id = null
        where id = $1`,
      [fixture.sessionId],
    );
    const secondLinkId = randomUUID();
    await client.query(
      `insert into individual_packet_completion_links (
         id, organization_id, created_by_user_id, assigned_agent_user_id,
         application_id, token_hash, status
       ) values ($1, $2, $3, $3, $4, $5, 'active')`,
      [
        secondLinkId,
        fixture.organizationId,
        fixture.userId,
        fixture.applicationId,
        `10n590-ambiguous-link-${randomUUID()}`,
      ],
    );
    await client.query(
      `insert into public_submission_sessions (
         organization_id, individual_packet_completion_link_id,
         source_type, status, session_token_hash
       ) values ($1, $2, 'individual_packet', 'in_progress', $3)`,
      [
        fixture.organizationId,
        secondLinkId,
        `10n590-ambiguous-session-${randomUUID()}`,
      ],
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "protected_data_unavailable" },
    );
  });

  await withRollbackScenario(client, async () => {
    const siblingLinkId = randomUUID();
    await client.query(
      `insert into individual_packet_completion_links (
         id, organization_id, created_by_user_id, assigned_agent_user_id,
         application_id, token_hash, status
       ) values ($1, $2, $3, $3, $4, $5, 'active')`,
      [
        siblingLinkId,
        fixture.organizationId,
        fixture.userId,
        fixture.applicationId,
        `10n590-sibling-link-${randomUUID()}`,
      ],
    );
    await client.query(
      `insert into public_submission_sessions (
         organization_id, individual_packet_completion_link_id,
         source_type, status, session_token_hash
       ) values ($1, $2, 'individual_packet', 'in_progress', $3)`,
      [
        fixture.organizationId,
        siblingLinkId,
        `10n590-sibling-session-${randomUUID()}`,
      ],
    );
    const ambiguousDirect = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.deepEqual(ambiguousDirect, { ok: false, code: "protected_data_unavailable" });
    assert.equal(await getSensitiveDataRevealAvailabilityForDatabase({
      database: asDatabase(client), applicationId: fixture.applicationId,
      organizationId: fixture.organizationId,
      packetPackage: "fiserv",
    }), "integrity_unavailable");
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update public_submission_sessions
          set source_type = 'evergreen_online_form',
              individual_packet_completion_link_id = null
        where id = $1`,
      [fixture.sessionId],
    );
    const evergreen = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(evergreen.ok, true);
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `update public_submission_owner_identity_records
          set encrypted_payload = jsonb_set(encrypted_payload, '{ciphertext}', '"AA"'::jsonb)
        where public_submission_session_id = $1
          and field_key = 'date_of_birth'`,
      [fixture.sessionId],
    );
    const corrupt = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(corrupt.ok, true);
    if (corrupt.ok) {
      assert.equal(corrupt.owners[0]?.fields.date_of_birth.status, "unreadable");
      assert.equal(corrupt.owners[0]?.fields.ssn.status, "revealed");
      assert.equal(corrupt.bank.accountNumber.status, "revealed");
    }
  });

  await withRollbackScenario(client, async () => {
    const ownerTwoDob = ownerPayload("date_of_birth", "1970-05-06");
    const ownerTwoSsn = ownerPayload("ssn", "900000003");
    await client.query(
      `insert into public_submission_owner_identity_records (
         organization_id, public_submission_session_id, owner_index, field_key,
         encrypted_payload, masked_summary, encryption_key_id, encryption_version
       ) values
       ($1, $2, 2, 'date_of_birth', $3::jsonb, $4::jsonb, $5, $6),
       ($1, $2, 2, 'ssn', $7::jsonb, $8::jsonb, $9, $10)`,
      [
        fixture.organizationId,
        fixture.sessionId,
        JSON.stringify(ownerTwoDob.encryptedPayload),
        JSON.stringify({
          fieldKey: "date_of_birth",
          hasValue: true,
          label: "Date of birth saved",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        ownerTwoDob.encryptionKeyId,
        ownerTwoDob.encryptionVersion,
        JSON.stringify(ownerTwoSsn.encryptedPayload),
        JSON.stringify({
          fieldKey: "ssn",
          hasValue: true,
          label: "SSN saved",
          ssnLast4: "0003",
          savedAt: "2026-08-16T00:00:00.000Z",
        }),
        ownerTwoSsn.encryptionKeyId,
        ownerTwoSsn.encryptionVersion,
      ],
    );
    const multipleOwners = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(multipleOwners.ok, true);
    if (multipleOwners.ok) {
      assert.deepEqual(
        multipleOwners.owners.map((owner) => owner.ownerIndex),
        [0, 1, 2],
      );
    }
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `delete from public_submission_bank_accounts
       where public_submission_session_id = $1`,
      [fixture.sessionId],
    );
    const noBank = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(noBank.ok, true);
    if (noBank.ok) {
      assert.equal(noBank.bank.routingNumber.status, "not_saved");
    }
  });

  await withRollbackScenario(client, async () => {
    await client.query(
      `delete from public_submission_owner_identity_records
       where public_submission_session_id = $1`,
      [fixture.sessionId]
    );
    const bankOnly = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation()
    });
    assert.equal(bankOnly.ok, true);
    if (bankOnly.ok) {
      assert.equal(bankOnly.owners[0]?.fields.ssn.status, "not_saved");
      assert.equal(bankOnly.bank.routingNumber.status, "revealed");
      assert.equal(bankOnly.bank.accountNumber.status, "revealed");
    }
  });

  await withRollbackScenario(client, async () => {
    const invalidBank = bankPayload("unexpected-purpose");
    const auditBeforeMalformedBankWithOwner = await client.query<{
      count: number;
    }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    await client.query(
      `update public_submission_bank_accounts
          set encrypted_payload = $2::jsonb
        where public_submission_session_id = $1`,
      [fixture.sessionId, JSON.stringify(invalidBank.encryptedPayload)],
    );
    const corruptBank = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.deepEqual(corruptBank, {
      ok: false,
      code: "protected_data_unavailable"
    });
    const serializedCorruptBankResult = JSON.stringify(corruptBank);
    for (const rawValue of [
      syntheticDob,
      syntheticSsn,
      syntheticRouting,
      syntheticAccount
    ]) {
      assert.equal(serializedCorruptBankResult.includes(rawValue), false);
    }
    const malformedBankWithOwnerAudit = await client.query<{
      bankReleased: boolean;
      ownerIdentityReleased: boolean;
      result: string;
    }>(
      `select owner_identity_released as "ownerIdentityReleased",
              bank_released as "bankReleased",
              result::text as result
         from application_sensitive_data_access_events
        where application_id = $1
        order by occurred_at desc
        limit 1`,
      [fixture.applicationId]
    );
    assert.deepEqual(malformedBankWithOwnerAudit.rows[0], {
      ownerIdentityReleased: false,
      bankReleased: false,
      result: "unavailable"
    });
    const auditAfterMalformedBankWithOwner = await client.query<{
      count: number;
    }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    assert.equal(
      auditAfterMalformedBankWithOwner.rows[0]?.count,
      (auditBeforeMalformedBankWithOwner.rows[0]?.count ?? 0) + 1
    );
  });

  await withRollbackScenario(client, async () => {
    const malformedBank = malformedAtomicBankPayload();
    const auditBeforeMalformedBank = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    await client.query(
      `delete from public_submission_owner_identity_records
       where public_submission_session_id = $1`,
      [fixture.sessionId]
    );
    await client.query(
      `update public_submission_bank_accounts
          set encrypted_payload = $2::jsonb
        where public_submission_session_id = $1`,
      [fixture.sessionId, JSON.stringify(malformedBank.encryptedPayload)]
    );
    assert.equal(
      await getSensitiveDataRevealAvailabilityForDatabase({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        organizationId: fixture.organizationId,
        packetPackage: "fiserv"
      }),
      "available"
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation()
      }),
      { ok: false, code: "protected_data_unavailable" }
    );
    const malformedBankAudit = await client.query<{
      bankReleased: boolean;
      ownerIdentityReleased: boolean;
      result: string;
    }>(
      `select owner_identity_released as "ownerIdentityReleased",
              bank_released as "bankReleased",
              result::text as result
         from application_sensitive_data_access_events
        where application_id = $1
        order by occurred_at desc
        limit 1`,
      [fixture.applicationId]
    );
    assert.deepEqual(malformedBankAudit.rows[0], {
      ownerIdentityReleased: false,
      bankReleased: false,
      result: "unavailable"
    });
    const auditAfterMalformedBank = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    assert.equal(
      auditAfterMalformedBank.rows[0]?.count,
      (auditBeforeMalformedBank.rows[0]?.count ?? 0) + 1
    );
  });

  await withRollbackScenario(client, async () => {
    const auditBeforeIntegrity = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    await client.query(
      `update public_submission_bank_accounts
          set masked_summary = jsonb_set(masked_summary, '{accountLast4}', '"invalid"'::jsonb)
        where public_submission_session_id = $1`,
      [fixture.sessionId]
    );
    assert.equal(
      await getSensitiveDataRevealAvailabilityForDatabase({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        organizationId: fixture.organizationId,
        packetPackage: "fiserv"
      }),
      "integrity_unavailable"
    );
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        actor,
        freshness: staleEvaluation()
      }),
      { ok: false, code: "protected_data_unavailable" }
    );
    const auditAfterIntegrity = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    assert.equal(
      auditAfterIntegrity.rows[0]?.count,
      auditBeforeIntegrity.rows[0]?.count
    );
  });

  await withRollbackScenario(client, async () => {
    const auditBeforeZero = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    await client.query(
      `delete from public_submission_owner_identity_records
       where public_submission_session_id = $1`,
      [fixture.sessionId],
    );
    await client.query(
      `delete from public_submission_bank_accounts
       where public_submission_session_id = $1`,
      [fixture.sessionId],
    );
    assert.equal(
      await getSensitiveDataRevealAvailabilityForDatabase({
        database: asDatabase(client),
        applicationId: fixture.applicationId,
        organizationId: fixture.organizationId,
        packetPackage: "fiserv"
      }),
      "none"
    );
    const unavailable = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: staleEvaluation()
    });
    assert.deepEqual(unavailable, {
      ok: false,
      code: "no_revealable_values"
    });
    const auditAfterZero = await client.query<{ count: number }>(
      `select count(*)::integer as count
         from application_sensitive_data_access_events
        where application_id = $1`,
      [fixture.applicationId]
    );
    assert.equal(auditAfterZero.rows[0]?.count, auditBeforeZero.rows[0]?.count);
  });

  safeStage = "lock-verification";
  const lockPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
  });
  const lockClient = await lockPool.connect();
  let concurrencyArtifact: SyntheticFinalArtifactState | null = null;
  try {
    await client.query("begin");
    concurrencyArtifact = await insertSyntheticFinalArtifactState({
      client,
      fixture,
      status: "finalizing",
      objectKinds: [],
    });
    await client.query("commit");

    await client.query("begin");
    const lockedReveal = await revealApplicationSensitiveDataInTransaction({
      database: asDatabase(client),
      applicationId: fixture.applicationId,
      actor,
      freshness: freshEvaluation(),
    });
    assert.equal(lockedReveal.ok, true);

    await lockClient.query("begin");
    await lockClient.query(`set local lock_timeout = '100ms'`);
    await assert.rejects(
      () =>
        lockClient.query(
          `update applications
              set archived_at = clock_timestamp(),
                  archived_by_user_id = $2,
                  updated_at = clock_timestamp()
            where id = $1
              and organization_id = $3
              and archived_at is null
          returning id`,
          [fixture.applicationId, fixture.userId, fixture.organizationId],
        ),
      isLockUnavailable,
    );
    await lockClient.query("rollback");

    await lockClient.query("begin");
    await lockClient.query(`set local lock_timeout = '100ms'`);
    await assert.rejects(
      () =>
        lockClient.query(
          `update organization_memberships
              set can_reveal_sensitive_data = false,
                  updated_at = clock_timestamp()
            where id = $1
              and organization_id = $2
          returning id`,
          [fixture.membershipId, fixture.organizationId],
        ),
      isLockUnavailable,
    );
    await lockClient.query("rollback");

    await lockClient.query("begin");
    await lockClient.query(`set local lock_timeout = '100ms'`);
    await assert.rejects(
      () =>
        activateSyntheticFinalArtifactPair({
          client: lockClient,
          fixture,
          artifact: concurrencyArtifact!,
        }),
      isLockUnavailable,
    );
    await lockClient.query("rollback");
    await client.query("commit");

    await lockClient.query("begin");
    const archived = await lockClient.query(
      `update applications
          set archived_at = clock_timestamp(),
              archived_by_user_id = $2,
              updated_at = clock_timestamp()
        where id = $1
          and organization_id = $3
          and archived_at is null
      returning id`,
      [fixture.applicationId, fixture.userId, fixture.organizationId],
    );
    assert.equal(archived.rows.length, 1);
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(lockClient),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "application_ineligible" },
    );
    await lockClient.query("rollback");

    await lockClient.query("begin");
    const capabilityRevoked = await lockClient.query(
      `update organization_memberships
          set can_reveal_sensitive_data = false,
              updated_at = clock_timestamp()
        where id = $1
          and organization_id = $2
      returning id`,
      [fixture.membershipId, fixture.organizationId],
    );
    assert.equal(capabilityRevoked.rows.length, 1);
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(lockClient),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "not_authorized" },
    );
    await lockClient.query("rollback");

    await lockClient.query("begin");
    const activated = await activateSyntheticFinalArtifactPair({
      client: lockClient,
      fixture,
      artifact: concurrencyArtifact,
    });
    assert.equal(activated.rows.length, 1);
    await lockClient.query("commit");

    await lockClient.query("begin");
    assert.deepEqual(
      await revealApplicationSensitiveDataInTransaction({
        database: asDatabase(lockClient),
        applicationId: fixture.applicationId,
        actor,
        freshness: freshEvaluation(),
      }),
      { ok: false, code: "application_ineligible" },
    );
    await lockClient.query("rollback");

    const activatedState = await lockClient.query<{
      ceremonyStatus: string;
      versionStatus: string;
      objectCount: number;
    }>(
      `select
         ceremony.status::text as "ceremonyStatus",
         version.status::text as "versionStatus",
         count(object.id)::integer as "objectCount"
       from application_final_artifact_versions as version
       inner join application_signing_ceremonies as ceremony
         on ceremony.id = version.signing_ceremony_id
       left join application_final_artifact_objects as object
         on object.artifact_version_id = version.id
       where version.id = $1
       group by ceremony.status, version.status`,
      [concurrencyArtifact.artifactVersionId],
    );
    assert.deepEqual(activatedState.rows[0], {
      ceremonyStatus: "finalized",
      versionStatus: "finalized",
      objectCount: 2,
    });

    await client.query("begin");
    await deleteSyntheticFinalArtifactState({
      client,
      artifact: concurrencyArtifact,
    });
    await client.query("commit");
    concurrencyArtifact = null;
  } finally {
    await client.query("rollback").catch(() => undefined);
    await lockClient.query("rollback").catch(() => undefined);
    if (concurrencyArtifact) {
      await client.query("begin").catch(() => undefined);
      await deleteSyntheticFinalArtifactState({
        client,
        artifact: concurrencyArtifact,
      })
        .then(() => client.query("commit"))
        .catch(async () => {
          await client.query("rollback").catch(() => undefined);
        });
    }
    lockClient.release();
    await lockPool.end().catch(() => undefined);
  }

  safeStage = "final-audit";
  const finalAudit = await client.query<{ count: number }>(
    `select count(*)::integer as count
     from application_sensitive_data_access_events
     where application_id = $1`,
    [fixture.applicationId],
  );
  assert.equal(finalAudit.rows[0]?.count, (beforeAudit.rows[0]?.count ?? 0) + 4);
  const finalSecurityState = await client.query<{
    archivedAt: string | null;
    canRevealSensitiveData: boolean;
    artifactVersionCount: number;
    artifactObjectCount: number;
  }>(
    `select
       application.archived_at::text as "archivedAt",
       membership.can_reveal_sensitive_data as "canRevealSensitiveData",
       (select count(*)::integer from application_final_artifact_versions where application_id = $1) as "artifactVersionCount",
       (select count(*)::integer from application_final_artifact_objects where application_id = $1) as "artifactObjectCount"
     from applications as application
     inner join organization_memberships as membership on membership.id = $2
     where application.id = $1`,
    [fixture.applicationId, fixture.membershipId],
  );
  assert.deepEqual(finalSecurityState.rows[0], {
    archivedAt: null,
    canRevealSensitiveData: true,
    artifactVersionCount: 0,
    artifactObjectCount: 0,
  });
}

async function cleanupFixture(client: PoolClient) {
  const fixture = await getFixtureByReference(client);
  if (!fixture) {
    console.log("No 10N-590 synthetic Development fixture required cleanup.");
    return;
  }

  await client.query("begin");
  try {
    const auditDelete = await client.query(
      `delete from application_sensitive_data_access_events
       where application_id = $1 and organization_id = $2`,
      [fixture.applicationId, fixture.organizationId],
    );
    await client.query(
      `delete from public_submission_sessions where id = $1 and organization_id = $2`,
      [fixture.sessionId, fixture.organizationId],
    );
    await client.query(
      `delete from individual_packet_completion_links where id = $1 and organization_id = $2`,
      [fixture.completionLinkId, fixture.organizationId],
    );
    await client.query(
      `delete from applications where id = $1 and organization_id = $2 and external_reference = $3`,
      [fixture.applicationId, fixture.organizationId, FIXTURE_REFERENCE],
    );
    const remaining = await getFixtureByReference(client);
    if (remaining) {
      throw new Error("Synthetic reveal fixture cleanup was incomplete.");
    }
    await client.query("commit");
    console.log(
      `Cleaned one 10N-590 synthetic Development Application and ${auditDelete.rowCount ?? 0} synthetic audit event(s).`,
    );
  } catch {
    await client.query("rollback").catch(() => undefined);
    throw new Error("Synthetic reveal fixture cleanup failed.");
  }
}

async function main() {
  if (process.env.SENSITIVE_DATA_REVEAL_INTEGRATION_ALLOW !== "1") {
    throw new Error("Sensitive Data Reveal integration is not authorized.");
  }
  const databaseUrl = process.env.DATABASE_URL;
  const expectedEmail = process.env.SENSITIVE_DATA_REVEAL_INTEGRATION_EMAIL
    ?.trim()
    .toLowerCase();
  if (!databaseUrl || !expectedEmail) {
    throw new Error("Sensitive Data Reveal integration inputs are unavailable.");
  }

  await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: databaseUrl,
  });
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();

  try {
    if (process.env.SENSITIVE_DATA_REVEAL_INTEGRATION_MODE === "cleanup") {
      await cleanupFixture(client);
      return;
    }

    const fixture = await createFixture(client, expectedEmail);
    await runIntegration(client, fixture);
    console.log("Sensitive Data Reveal Development integration QA passed.");
    console.log(
      `Retained one synthetic browser fixture at /applications/${fixture.applicationId}.`,
    );
  } finally {
    client.release();
    await pool.end().catch(() => undefined);
  }
}

void main().catch(() => {
  console.error(
    `Sensitive Data Reveal Development integration QA failed at ${safeStage}.`,
  );
  process.exitCode = 1;
});
