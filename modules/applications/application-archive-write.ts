import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import { getAcceptedFiservExecutionCeremoniesSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { getAuthoritativeFinalizedArtifactPairExistsSql } from "@/modules/applications/fiserv-final-artifacts/finalization";

export const SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE =
  "This signed Application can't be archived until finalization is complete.";

export type ApplicationArchiveWriteDb = Pick<
  ReturnType<typeof getDb>,
  "batch" | "execute"
>;

export type ArchiveApplicationForContextResult =
  | {
      ok: true;
      application: {
        id: string;
        merchantId: string | null;
        archivedAt: Date;
        archivedByUserId: string;
        updatedAt: Date;
        changed: boolean;
      };
    }
  | {
      ok: false;
      code:
        | "not_authorized"
        | "not_found"
        | "signed_finalization_incomplete"
        | "write_failed";
    };

type ArchiveApplicationDecisionRow = {
  id: string;
  merchantId: string | null;
  archivedAt: Date | string | null;
  archivedByUserId: string | null;
  updatedAt: Date | string;
  changed: boolean;
  acceptedCeremonyCount: number;
  finalizedAcceptedCeremonyCount: number;
};

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Production Application archive boundary.
 *
 * The first statement serializes on the organization-scoped Application row.
 * The second receives a fresh Read Committed snapshot, correlates durable
 * accepted authority with its exact authoritative final artifact pair, and
 * performs the archive mutation only when that lifecycle decision allows it.
 */
export async function archiveApplicationForContext(
  database: ApplicationArchiveWriteDb,
  {
    applicationId,
    organizationId,
    actorUserId,
    actorIsAdmin,
    now = new Date(),
  }: {
    applicationId: string;
    organizationId: string;
    actorUserId: string;
    actorIsAdmin: boolean;
    now?: Date;
  },
): Promise<ArchiveApplicationForContextResult> {
  if (!actorIsAdmin) {
    return { ok: false, code: "not_authorized" };
  }

  const lockQuery = database.execute(sql`
    select application.id
    from applications as application
    where application.id = ${applicationId}
      and application.organization_id = ${organizationId}
    for update of application
  `);
  const acceptedCeremonies = getAcceptedFiservExecutionCeremoniesSql({
    applicationId,
    organizationId,
  });
  const finalizedAcceptedPair = getAuthoritativeFinalizedArtifactPairExistsSql({
    applicationId,
    organizationId,
    signingCeremonyId: sql`accepted_ceremony.id`,
  });
  const decisionQuery = database.execute<ArchiveApplicationDecisionRow>(sql`
    with scoped_application as materialized (
      select
        application.id,
        application.organization_id,
        application.merchant_id,
        application.archived_at,
        application.archived_by_user_id,
        application.updated_at
      from applications as application
      where application.id = ${applicationId}
        and application.organization_id = ${organizationId}
    ), accepted_ceremony as materialized (
      ${acceptedCeremonies}
    ), signed_lifecycle as materialized (
      select
        count(*)::integer as accepted_ceremony_count,
        count(*) filter (where ${finalizedAcceptedPair})::integer
          as finalized_accepted_ceremony_count
      from accepted_ceremony
    ), decision as materialized (
      select
        application.*,
        signed_lifecycle.accepted_ceremony_count,
        signed_lifecycle.finalized_accepted_ceremony_count,
        (
          signed_lifecycle.accepted_ceremony_count = 0
          or (
            signed_lifecycle.accepted_ceremony_count = 1
            and signed_lifecycle.finalized_accepted_ceremony_count = 1
          )
        ) as archive_allowed
      from scoped_application as application
      cross join signed_lifecycle
    ), archived_application as (
      update applications as application
         set archived_at = ${now},
             archived_by_user_id = ${actorUserId},
             updated_at = ${now}
        from decision
       where application.id = decision.id
         and application.organization_id = decision.organization_id
         and decision.archived_at is null
         and decision.archive_allowed is true
      returning
        application.id,
        application.merchant_id,
        application.archived_at,
        application.archived_by_user_id,
        application.updated_at
    )
    select
      decision.id,
      coalesce(archived_application.merchant_id, decision.merchant_id)
        as "merchantId",
      coalesce(archived_application.archived_at, decision.archived_at)
        as "archivedAt",
      coalesce(
        archived_application.archived_by_user_id,
        decision.archived_by_user_id
      ) as "archivedByUserId",
      coalesce(archived_application.updated_at, decision.updated_at)
        as "updatedAt",
      archived_application.id is not null as changed,
      decision.accepted_ceremony_count as "acceptedCeremonyCount",
      decision.finalized_accepted_ceremony_count
        as "finalizedAcceptedCeremonyCount"
    from decision
    left join archived_application on archived_application.id = decision.id
  `);
  const [, decisionResult] = await database.batch([lockQuery, decisionQuery]);
  const row = decisionResult.rows[0] as
    ArchiveApplicationDecisionRow | undefined;

  if (!row) return { ok: false, code: "not_found" };

  if (
    row.archivedAt === null &&
    (row.acceptedCeremonyCount !== 0 ||
      row.finalizedAcceptedCeremonyCount !== 0)
  ) {
    return { ok: false, code: "signed_finalization_incomplete" };
  }

  if (!row.archivedAt || !row.archivedByUserId) {
    return { ok: false, code: "write_failed" };
  }

  return {
    ok: true,
    application: {
      id: row.id,
      merchantId: row.merchantId,
      archivedAt: asDate(row.archivedAt),
      archivedByUserId: row.archivedByUserId,
      updatedAt: asDate(row.updatedAt),
      changed: row.changed,
    },
  };
}
