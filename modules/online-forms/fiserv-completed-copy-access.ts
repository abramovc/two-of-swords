import "server-only";

import { sql } from "drizzle-orm";
import { acquiredSignatureSql, signedSourceSql } from "@/modules/applications/signature-acquisition-contract";
import { individualPacketAuthorityPredicate } from "./individual-packet-lineage";

import { getDb } from "@/db/client";
import {
  getFiservCompletedCopyArtifactState,
  readVerifiedFiservCompletedCopy,
  type FiservCompletedCopyReadyArtifact,
  type FiservCompletedCopyScope,
} from "@/modules/applications/fiserv-final-artifacts/completed-copy";

import { getPublicFormContact } from "./public-contact";
import { getFiservCompletedCopyDownloadPath } from "./public-paths";
import {
  COMPLETED_COPY_COOKIE_NAME,
  generateCompletedCopyToken,
  getCompletedCopyTokenExpiry,
  hashCompletedCopyToken,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
  isCompletedCopyToken,
} from "./session-tokens";

type CompletedCopyDb = Pick<ReturnType<typeof getDb>, "execute">;

type OriginalAccessRow = FiservCompletedCopyScope & {
  contactName: string | null;
  contactEmail: string | null;
};

type CredentialRow = FiservCompletedCopyScope & {
  credentialId: string;
  expiresAt: Date | string;
};

export type FiservSignedCompletionAccess = {
  scope: FiservCompletedCopyScope;
  completion: NonNullable<
    Awaited<ReturnType<typeof getFiservCompletedCopyArtifactState>>
  >["completion"];
  signedCopyStatus: "preparing" | "ready" | "issue";
  publicContact: ReturnType<typeof getPublicFormContact>;
};

export function getFiservCompletedCopyBrowserHandoff({
  routeToken,
  rawToken,
  expiresAt,
  secure,
}: {
  routeToken: string;
  rawToken: string;
  expiresAt: Date;
  secure: boolean;
}) {
  const downloadPath = getFiservCompletedCopyDownloadPath(routeToken);

  return {
    downloadPath,
    cookie: {
      name: COMPLETED_COPY_COOKIE_NAME,
      value: rawToken,
      httpOnly: true,
      sameSite: "lax" as const,
      secure,
      path: downloadPath,
      expires: expiresAt,
    },
  };
}

function sameReadyArtifact(
  first: FiservCompletedCopyReadyArtifact,
  second: FiservCompletedCopyReadyArtifact,
) {
  return (
    first.artifactVersionId === second.artifactVersionId &&
    first.signedPdfObjectId === second.signedPdfObjectId &&
    first.storageKey === second.storageKey &&
    first.checksumSha256 === second.checksumSha256 &&
    first.sizeBytes === second.sizeBytes &&
    first.scope.organizationId === second.scope.organizationId &&
    first.scope.applicationId === second.scope.applicationId &&
    first.scope.ceremonyId === second.scope.ceremonyId
  );
}

// Canonical acquired Applications already grant same-link access without the old
// browser cookie. Resolve that same authority again for status and issuance.
// Historical signing continues to require its original session credential.
function originalSessionAuthority(rawSessionToken?: string) {
  return sql`(public_session.session_token_hash = ${rawSessionToken ? hashPublicSessionToken(rawSessionToken) : null}
    or exists (select 1 from applications application
      join application_packet_setups setup on setup.application_id = application.id
        and setup.organization_id = application.organization_id
      where application.id = completion_link.application_id
        and application.organization_id = completion_link.organization_id
        and application.archived_at is null
        and ${acquiredSignatureSql()}
        and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
        and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
        and completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
        and ${signedSourceSql()}
        and public_session.source_type = 'individual_packet'
        and public_session.online_application_form_id is null
        and public_session.converted_application_id = application.id
        and public_session.status = 'submitted' and public_session.submitted_at is not null
        and ${individualPacketAuthorityPredicate(sql`application.id`, sql`public_session.id`)}))`;
}

async function resolveOriginalAccess({
  routeToken,
  rawSessionToken,
  now,
  database,
}: {
  routeToken: string;
  rawSessionToken?: string;
  now: Date;
  database: CompletedCopyDb;
}) {
  const completionTokenHash = hashPublicCompletionLinkToken(routeToken);
  const result = await database.execute<OriginalAccessRow>(sql`
    select
      ceremony.organization_id as "organizationId",
      ceremony.application_id as "applicationId",
      ceremony.id as "ceremonyId",
      ceremony.individual_packet_completion_link_id as "completionLinkId",
      ceremony.public_submission_session_id as "publicSubmissionSessionId",
      agent.name as "contactName",
      agent.email as "contactEmail"
    from individual_packet_completion_links as completion_link
    inner join public_submission_sessions as public_session
      on public_session.individual_packet_completion_link_id = completion_link.id
     and public_session.organization_id = completion_link.organization_id
    inner join application_signing_ceremonies as ceremony
      on ceremony.individual_packet_completion_link_id = completion_link.id
     and ceremony.public_submission_session_id = public_session.id
     and ceremony.application_id = completion_link.application_id
     and ceremony.organization_id = completion_link.organization_id
    inner join application_signing_input_snapshots as snapshot
      on snapshot.id = ceremony.signing_input_snapshot_id
     and snapshot.revision = ceremony.signing_input_snapshot_revision
     and snapshot.application_id = ceremony.application_id
     and snapshot.organization_id = ceremony.organization_id
    left join users as agent
      on agent.id = completion_link.assigned_agent_user_id
    where completion_link.token_hash = ${completionTokenHash}
      and ${originalSessionAuthority(rawSessionToken)}
      and completion_link.status = 'active'
      and completion_link.revoked_at is null
      and public_session.revoked_at is null
      and (
        completion_link.token_expires_at is null
        or completion_link.token_expires_at > ${now}
      )
      and (
        public_session.token_expires_at is null
        or public_session.token_expires_at > ${now}
      )
      and ceremony.is_synthetic_fixture is false
    order by ceremony.completed_at desc, ceremony.created_at desc
    limit 2
  `);

  return result.rows.length === 1 ? result.rows[0] : null;
}

export async function resolveFiservSignedCompletionAccess({
  routeToken,
  rawSessionToken,
  now = new Date(),
  database = getDb(),
}: {
  routeToken: string;
  rawSessionToken?: string;
  now?: Date;
  database?: CompletedCopyDb;
}): Promise<FiservSignedCompletionAccess | null> {
  const originalAccess = await resolveOriginalAccess({
    routeToken,
    rawSessionToken,
    now,
    database,
  });
  if (!originalAccess) return null;

  const artifactState = await getFiservCompletedCopyArtifactState({
    scope: originalAccess,
    database,
  });
  if (!artifactState) return null;

  return {
    scope: originalAccess,
    completion: artifactState.completion,
    signedCopyStatus: artifactState.status,
    publicContact: getPublicFormContact({
      name: originalAccess.contactName,
      email: originalAccess.contactEmail,
    }),
  };
}

export async function issueFiservCompletedCopyCredential({
  routeToken,
  rawSessionToken,
  now = new Date(),
  database = getDb(),
  testHooks,
}: {
  routeToken: string;
  rawSessionToken?: string;
  now?: Date;
  database?: CompletedCopyDb;
  testHooks?: { beforePersist?: () => void | Promise<void> };
}) {
  const originalAccess = await resolveOriginalAccess({
    routeToken,
    rawSessionToken,
    now,
    database,
  });
  if (!originalAccess) return null;

  const artifactState = await getFiservCompletedCopyArtifactState({
    scope: originalAccess,
    database,
  });
  if (artifactState?.status !== "ready" || !artifactState.readyArtifact) {
    return null;
  }

  await testHooks?.beforePersist?.();

  const rawToken = generateCompletedCopyToken();
  const tokenHash = hashCompletedCopyToken(rawToken);
  const expiresAt = getCompletedCopyTokenExpiry(now);
  const completionTokenHash = hashPublicCompletionLinkToken(routeToken);
  const readyArtifact = artifactState.readyArtifact;
  const inserted = await database.execute<{
    credentialId: string;
    expiresAt: Date | string;
  }>(sql`
    insert into application_completed_copy_credentials (
      organization_id,
      application_id,
      signing_ceremony_id,
      token_hash,
      expires_at,
      created_at,
      updated_at
    )
    select
      ceremony.organization_id,
      ceremony.application_id,
      ceremony.id,
      ${tokenHash},
      ${expiresAt},
      ${now},
      ${now}
    from individual_packet_completion_links as completion_link
    inner join public_submission_sessions as public_session
      on public_session.individual_packet_completion_link_id = completion_link.id
     and public_session.organization_id = completion_link.organization_id
    inner join application_signing_ceremonies as ceremony
      on ceremony.id = ${originalAccess.ceremonyId}
     and ceremony.individual_packet_completion_link_id = completion_link.id
     and ceremony.public_submission_session_id = public_session.id
     and ceremony.application_id = completion_link.application_id
     and ceremony.organization_id = completion_link.organization_id
    inner join application_final_artifact_versions as version
      on version.id = ${readyArtifact.artifactVersionId}
     and version.signing_ceremony_id = ceremony.id
     and version.application_id = ceremony.application_id
     and version.organization_id = ceremony.organization_id
     and version.status = 'finalized'
    where completion_link.token_hash = ${completionTokenHash}
      and ${originalSessionAuthority(rawSessionToken)}
      and completion_link.status = 'active'
      and completion_link.revoked_at is null
      and public_session.revoked_at is null
      and (
        completion_link.token_expires_at is null
        or completion_link.token_expires_at > ${now}
      )
      and (
        public_session.token_expires_at is null
        or public_session.token_expires_at > ${now}
      )
      and ceremony.is_synthetic_fixture is false
      and ceremony.status = 'finalized'
      and (
        select count(*)
        from application_final_artifact_objects as object
        where object.artifact_version_id = version.id
          and object.application_id = version.application_id
          and object.organization_id = version.organization_id
      ) = 2
      and (
        select count(*)
        from application_final_artifact_objects as object
        where object.artifact_version_id = version.id
          and object.application_id = version.application_id
          and object.organization_id = version.organization_id
          and object.status = 'stored'
          and (
            (object.kind = 'signed_pdf'
              and object.checksum_sha256 = version.signed_pdf_checksum_sha256)
            or (object.kind = 'esignature_certificate'
              and object.checksum_sha256 = version.certificate_checksum_sha256)
          )
      ) = 2
    returning id as "credentialId", expires_at as "expiresAt"
  `);
  const credential = inserted.rows[0];
  if (!credential || inserted.rows.length !== 1) return null;

  return {
    rawToken,
    expiresAt:
      typeof credential.expiresAt === "string"
        ? new Date(credential.expiresAt)
        : credential.expiresAt,
  };
}

async function resolveActiveCredential({
  rawToken,
  routeToken,
  now,
  database,
  expectedCredentialId,
}: {
  rawToken: string;
  routeToken: string;
  now: Date;
  database: CompletedCopyDb;
  expectedCredentialId?: string;
}) {
  if (!isCompletedCopyToken(rawToken)) return null;
  const tokenHash = hashCompletedCopyToken(rawToken);
  const completionTokenHash = hashPublicCompletionLinkToken(routeToken);
  const result = await database.execute<CredentialRow>(sql`
    select
      credential.id as "credentialId",
      credential.organization_id as "organizationId",
      credential.application_id as "applicationId",
      credential.signing_ceremony_id as "ceremonyId",
      credential.expires_at as "expiresAt",
      ceremony.individual_packet_completion_link_id as "completionLinkId",
      ceremony.public_submission_session_id as "publicSubmissionSessionId"
    from application_completed_copy_credentials as credential
    inner join application_signing_ceremonies as ceremony
      on ceremony.id = credential.signing_ceremony_id
     and ceremony.application_id = credential.application_id
     and ceremony.organization_id = credential.organization_id
    inner join individual_packet_completion_links as completion_link
      on completion_link.id = ceremony.individual_packet_completion_link_id
     and completion_link.application_id = ceremony.application_id
     and completion_link.organization_id = ceremony.organization_id
    where credential.token_hash = ${tokenHash}
      and completion_link.token_hash = ${completionTokenHash}
      and credential.revoked_at is null
      and credential.expires_at > ${now}
      and (${expectedCredentialId ?? null}::uuid is null or credential.id = ${expectedCredentialId ?? null})
      and ceremony.is_synthetic_fixture is false
      and ceremony.individual_packet_completion_link_id is not null
      and ceremony.public_submission_session_id is not null
    limit 2
  `);

  return result.rows.length === 1 ? result.rows[0] : null;
}

export async function downloadFiservCompletedCopy({
  rawToken,
  routeToken,
  now = () => new Date(),
  database = getDb(),
  readVerified = readVerifiedFiservCompletedCopy,
  testHooks,
}: {
  rawToken: string;
  routeToken: string;
  now?: () => Date;
  database?: CompletedCopyDb;
  readVerified?: typeof readVerifiedFiservCompletedCopy;
  testHooks?: { afterBlobRead?: () => void | Promise<void> };
}) {
  const credential = await resolveActiveCredential({
    rawToken,
    routeToken,
    now: now(),
    database,
  });
  if (!credential) return null;

  const firstState = await getFiservCompletedCopyArtifactState({
    scope: credential,
    database,
  });
  if (firstState?.status !== "ready" || !firstState.readyArtifact) return null;

  const verified = await readVerified({
    readyArtifact: firstState.readyArtifact,
  });
  if (!verified) return null;

  await testHooks?.afterBlobRead?.();

  const currentCredential = await resolveActiveCredential({
    rawToken,
    routeToken,
    now: now(),
    database,
    expectedCredentialId: credential.credentialId,
  });
  if (!currentCredential) return null;

  const currentState = await getFiservCompletedCopyArtifactState({
    scope: currentCredential,
    database,
  });
  if (
    currentState?.status !== "ready" ||
    !currentState.readyArtifact ||
    !sameReadyArtifact(firstState.readyArtifact, currentState.readyArtifact)
  ) {
    return null;
  }

  return { bytes: verified.bytes };
}

export async function revokeFiservCompletedCopyCredential({
  credentialId,
  scope,
  now = new Date(),
  database = getDb(),
}: {
  credentialId: string;
  scope: Pick<FiservCompletedCopyScope, "organizationId" | "applicationId" | "ceremonyId">;
  now?: Date;
  database?: CompletedCopyDb;
}) {
  const result = await database.execute<{ credentialId: string }>(sql`
    update application_completed_copy_credentials
    set revoked_at = coalesce(revoked_at, ${now}),
        updated_at = ${now}
    where id = ${credentialId}
      and organization_id = ${scope.organizationId}
      and application_id = ${scope.applicationId}
      and signing_ceremony_id = ${scope.ceremonyId}
    returning id as "credentialId"
  `);
  return result.rows.length === 1;
}

export async function revokeAllFiservCompletedCopyCredentials({
  scope,
  now = new Date(),
  database = getDb(),
}: {
  scope: Pick<FiservCompletedCopyScope, "organizationId" | "applicationId" | "ceremonyId">;
  now?: Date;
  database?: CompletedCopyDb;
}) {
  const result = await database.execute<{ credentialId: string }>(sql`
    update application_completed_copy_credentials
    set revoked_at = ${now},
        updated_at = ${now}
    where organization_id = ${scope.organizationId}
      and application_id = ${scope.applicationId}
      and signing_ceremony_id = ${scope.ceremonyId}
      and revoked_at is null
    returning id as "credentialId"
  `);
  return result.rows.length;
}

export async function reissueFiservCompletedCopyCredential({
  credentialId,
  scope,
  now = new Date(),
  database = getDb(),
  testHooks,
}: {
  credentialId: string;
  scope: FiservCompletedCopyScope;
  now?: Date;
  database?: CompletedCopyDb;
  testHooks?: { beforePersist?: () => void | Promise<void> };
}) {
  const artifactState = await getFiservCompletedCopyArtifactState({
    scope,
    database,
  });
  if (artifactState?.status !== "ready" || !artifactState.readyArtifact) {
    return null;
  }

  const rawToken = generateCompletedCopyToken();
  const tokenHash = hashCompletedCopyToken(rawToken);
  const expiresAt = getCompletedCopyTokenExpiry(now);
  await testHooks?.beforePersist?.();
  const result = await database.execute<{ expiresAt: Date | string }>(sql`
    with eligible as (
      select credential.id
      from application_completed_copy_credentials as credential
      inner join application_signing_ceremonies as ceremony
        on ceremony.id = credential.signing_ceremony_id
       and ceremony.organization_id = credential.organization_id
       and ceremony.application_id = credential.application_id
      inner join application_final_artifact_versions as version
        on version.id = ${artifactState.readyArtifact.artifactVersionId}
       and version.organization_id = credential.organization_id
       and version.application_id = credential.application_id
       and version.signing_ceremony_id = credential.signing_ceremony_id
       and version.status = 'finalized'
      where credential.id = ${credentialId}
        and credential.organization_id = ${scope.organizationId}
        and credential.application_id = ${scope.applicationId}
        and credential.signing_ceremony_id = ${scope.ceremonyId}
        and ceremony.individual_packet_completion_link_id = ${scope.completionLinkId}
        and ceremony.public_submission_session_id = ${scope.publicSubmissionSessionId}
        and ceremony.status = 'finalized'
        and ceremony.is_synthetic_fixture is false
        and (
          select count(*)
          from application_final_artifact_objects as object
          where object.artifact_version_id = version.id
            and object.application_id = version.application_id
            and object.organization_id = version.organization_id
        ) = 2
        and (
          select count(*)
          from application_final_artifact_objects as object
          where object.artifact_version_id = version.id
            and object.application_id = version.application_id
            and object.organization_id = version.organization_id
            and object.status = 'stored'
            and (
              (object.kind = 'signed_pdf'
                and object.checksum_sha256 = version.signed_pdf_checksum_sha256)
              or (object.kind = 'esignature_certificate'
                and object.checksum_sha256 = version.certificate_checksum_sha256)
            )
        ) = 2
    ), revoked as (
      update application_completed_copy_credentials as credential
      set revoked_at = coalesce(credential.revoked_at, ${now}),
          updated_at = ${now}
      from eligible
      where credential.id = eligible.id
      returning credential.organization_id,
                credential.application_id,
                credential.signing_ceremony_id
    )
    insert into application_completed_copy_credentials (
      organization_id,
      application_id,
      signing_ceremony_id,
      token_hash,
      expires_at,
      created_at,
      updated_at
    )
    select organization_id,
           application_id,
           signing_ceremony_id,
           ${tokenHash},
           ${expiresAt},
           ${now},
           ${now}
    from revoked
    returning expires_at as "expiresAt"
  `);
  const issued = result.rows[0];
  if (!issued || result.rows.length !== 1) return null;

  return {
    rawToken,
    expiresAt:
      typeof issued.expiresAt === "string"
        ? new Date(issued.expiresAt)
        : issued.expiresAt,
  };
}
