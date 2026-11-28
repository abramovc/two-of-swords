import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { executeFullStandardAnswerWrite } from "./full-standard-current-answer-write";
import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  publicSubmissionOwnerIdentityRecords,
  type PublicSubmissionSensitiveEncryptedPayload,
  type PublicSubmissionOwnerIdentityFieldKey,
  type PublicSubmissionOwnerIdentityMaskedSummary,
} from "@/db/schema";
import {
  assertSensitiveDataEncryptionMetadata,
  decryptSensitiveJsonPayload,
  encryptSensitiveJsonPayload,
} from "@/modules/online-forms/sensitive-data";
import {
  FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE,
  getFullStandardPublicApplicationEligibilityCtes,
  type FullStandardPublicApplicationEligibilityTarget,
  type FullStandardPublicApplicationUnavailableResult,
  type FullStandardPublicApplicationWriteDb,
} from "@/modules/online-forms/full-standard-public-application-eligibility";

export type PublicSubmissionOwnerIdentityInputFieldName =
  | "ownerIndex"
  | "fieldKey"
  | "value";

export type PublicSubmissionOwnerIdentityFieldSummary =
  PublicSubmissionOwnerIdentityMaskedSummary & {
    ownerIndex: number;
  };

export type UpsertPublicSubmissionOwnerIdentityFieldInput = {
  organizationId: string;
  publicSubmissionSessionId: string;
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  value: string;
  updatedByUserId?: string | null;
};

type OwnerIdentitySensitivePayload = {
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  value: string;
  savedAt: string;
};

export class PublicSubmissionOwnerIdentityValidationError extends Error {
  fieldErrors: Partial<Record<PublicSubmissionOwnerIdentityInputFieldName, string>>;

  constructor(
    fieldErrors: Partial<
      Record<PublicSubmissionOwnerIdentityInputFieldName, string>
    >,
  ) {
    super("Owner identity value is invalid.");
    this.name = "PublicSubmissionOwnerIdentityValidationError";
    this.fieldErrors = fieldErrors;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPublicSubmissionOwnerIdentityFieldKey(
  value: unknown,
): value is PublicSubmissionOwnerIdentityFieldKey {
  return value === "date_of_birth" || value === "ssn";
}

function assertValidOwnerIndex(ownerIndex: number) {
  if (!Number.isInteger(ownerIndex) || ownerIndex < 0) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      ownerIndex: "Choose a valid owner.",
    });
  }
}

function normalizeDateOfBirth(value: string) {
  const trimmedValue = value.trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedValue)) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      value: "Enter a valid date of birth.",
    });
  }

  const [yearText, monthText, dayText] = trimmedValue.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isValidDate =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;

  if (!isValidDate || date.getTime() > Date.now()) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      value: "Enter a valid date of birth.",
    });
  }

  return trimmedValue;
}

function normalizeSsn(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!/^\d{9}$/.test(digits)) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      value: "Enter a valid SSN.",
    });
  }

  return digits;
}

export function normalizeOwnerIdentityFieldValue(
  fieldKey: PublicSubmissionOwnerIdentityFieldKey,
  value: string,
) {
  if (fieldKey === "date_of_birth") {
    return normalizeDateOfBirth(value);
  }

  return normalizeSsn(value);
}

function assertOwnerIdentitySensitivePayload(
  value: unknown,
): asserts value is OwnerIdentitySensitivePayload {
  if (
    !isRecord(value) ||
    !isPublicSubmissionOwnerIdentityFieldKey(value.fieldKey) ||
    typeof value.value !== "string" ||
    typeof value.savedAt !== "string"
  ) {
    throw new Error("Owner identity protected payload is invalid.");
  }
}

export function decodePublicSubmissionOwnerIdentityRow({
  encryptedPayload,
  encryptionKeyId,
  encryptionVersion,
  storedFieldKey,
  expectedFieldKey,
}: {
  encryptedPayload: unknown;
  encryptionKeyId: unknown;
  encryptionVersion: unknown;
  storedFieldKey: unknown;
  expectedFieldKey: PublicSubmissionOwnerIdentityFieldKey;
}) {
  const validatedEncryptedPayload = assertSensitiveDataEncryptionMetadata({
    encryptedPayload,
    encryptionKeyId,
    encryptionVersion,
  });
  const payload = decryptSensitiveJsonPayload(validatedEncryptedPayload);
  assertOwnerIdentitySensitivePayload(payload);

  if (
    storedFieldKey !== expectedFieldKey ||
    payload.fieldKey !== expectedFieldKey ||
    normalizeOwnerIdentityFieldValue(expectedFieldKey, payload.value) !==
      payload.value
  ) {
    throw new Error("Owner identity protected field is invalid.");
  }

  return payload.value;
}

function getMaskedSummaryForOwnerIdentityField({
  fieldKey,
  normalizedValue,
  savedAt,
}: {
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  normalizedValue: string;
  savedAt: string;
}) {
  if (fieldKey === "date_of_birth") {
    return {
      fieldKey,
      hasValue: true,
      label: "Date of birth saved",
      savedAt,
    } satisfies PublicSubmissionOwnerIdentityMaskedSummary;
  }

  return {
    fieldKey,
    hasValue: true,
    label: "SSN saved",
    ssnLast4: normalizedValue.slice(-4),
    savedAt,
  } satisfies PublicSubmissionOwnerIdentityMaskedSummary;
}

export function prepareOwnerIdentityFieldWrite({
  ownerIndex,
  fieldKey,
  normalizedValue,
  updatedByUserId,
}: {
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  normalizedValue: string;
  updatedByUserId: string | null;
}) {
  const now = new Date();
  const savedAt = now.toISOString();
  const maskedSummary = getMaskedSummaryForOwnerIdentityField({
    fieldKey,
    normalizedValue,
    savedAt,
  });
  const sensitivePayload = {
    fieldKey,
    value: normalizedValue,
    savedAt,
  } satisfies OwnerIdentitySensitivePayload;
  const encryptedOwnerIdentityPayload =
    encryptSensitiveJsonPayload(sensitivePayload);

  return {
    ownerIndex,
    fieldKey,
    maskedSummary,
    encryptedOwnerIdentityPayload,
    updatedByUserId,
    now,
  };
}

export function isPublicSubmissionOwnerIdentityMaskedSummary(
  value: unknown,
): value is PublicSubmissionOwnerIdentityMaskedSummary {
  if (!isRecord(value)) {
    return false;
  }

  if (
    value.fieldKey === "date_of_birth" &&
    value.hasValue === true &&
    value.label === "Date of birth saved" &&
    typeof value.savedAt === "string"
  ) {
    return true;
  }

  return (
    value.fieldKey === "ssn" &&
    value.hasValue === true &&
    value.label === "SSN saved" &&
    typeof value.ssnLast4 === "string" &&
    /^\d{4}$/.test(value.ssnLast4) &&
    typeof value.savedAt === "string"
  );
}

export async function upsertPublicSubmissionOwnerIdentityField({
  organizationId,
  publicSubmissionSessionId,
  ownerIndex,
  fieldKey,
  value,
  updatedByUserId = null,
}: UpsertPublicSubmissionOwnerIdentityFieldInput) {
  assertValidOwnerIndex(ownerIndex);

  if (!isPublicSubmissionOwnerIdentityFieldKey(fieldKey)) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      fieldKey: "Choose a valid identity field.",
    });
  }

  const normalizedValue = normalizeOwnerIdentityFieldValue(fieldKey, value);
  const db = getDb();
  const [existing] = await db
    .select({
      encryptedPayload: publicSubmissionOwnerIdentityRecords.encryptedPayload,
      maskedSummary: publicSubmissionOwnerIdentityRecords.maskedSummary,
    })
    .from(publicSubmissionOwnerIdentityRecords)
    .where(
      and(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          publicSubmissionSessionId,
        ),
        eq(publicSubmissionOwnerIdentityRecords.organizationId, organizationId),
        eq(publicSubmissionOwnerIdentityRecords.ownerIndex, ownerIndex),
        eq(publicSubmissionOwnerIdentityRecords.fieldKey, fieldKey),
      ),
    );

  if (existing) {
    const existingPayload = decryptSensitiveJsonPayload(existing.encryptedPayload);
    assertOwnerIdentitySensitivePayload(existingPayload);

    if (
      existingPayload.fieldKey === fieldKey &&
      existingPayload.value === normalizedValue &&
      isPublicSubmissionOwnerIdentityMaskedSummary(existing.maskedSummary)
    ) {
      return {
        ownerIndex,
        ...existing.maskedSummary,
      } satisfies PublicSubmissionOwnerIdentityFieldSummary;
    }
  }

  const {
    now,
    maskedSummary,
    encryptedOwnerIdentityPayload,
  } = prepareOwnerIdentityFieldWrite({
    ownerIndex,
    fieldKey,
    normalizedValue,
    updatedByUserId,
  });
  await db
    .insert(publicSubmissionOwnerIdentityRecords)
    .values({
      organizationId,
      publicSubmissionSessionId,
      ownerIndex,
      fieldKey,
      encryptedPayload: encryptedOwnerIdentityPayload.encryptedPayload,
      maskedSummary,
      encryptionKeyId: encryptedOwnerIdentityPayload.encryptionKeyId,
      encryptionVersion: encryptedOwnerIdentityPayload.encryptionVersion,
      createdByUserId: updatedByUserId,
      updatedByUserId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
        publicSubmissionOwnerIdentityRecords.ownerIndex,
        publicSubmissionOwnerIdentityRecords.fieldKey,
      ],
      set: {
        encryptedPayload: encryptedOwnerIdentityPayload.encryptedPayload,
        maskedSummary,
        encryptionKeyId: encryptedOwnerIdentityPayload.encryptionKeyId,
        encryptionVersion: encryptedOwnerIdentityPayload.encryptionVersion,
        updatedByUserId,
        updatedAt: now,
      },
    });

  return {
    ownerIndex,
    ...maskedSummary,
  } satisfies PublicSubmissionOwnerIdentityFieldSummary;
}

type GuardedOwnerIdentityRow = {
  maskedSummary: PublicSubmissionOwnerIdentityMaskedSummary;
};

type GuardedOwnerIdentityExistingRow = GuardedOwnerIdentityRow & {
  encryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
};

export async function upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
  database = getDb(),
  target,
  countryObservation,
  organizationId,
  publicSubmissionSessionId,
  ownerIndex,
  fieldKey,
  value,
  updatedByUserId = null,
}: UpsertPublicSubmissionOwnerIdentityFieldInput & {
  database?: FullStandardPublicApplicationWriteDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  countryObservation?: PublicFormCountry;
}): Promise<
  | { ok: true; signingWriteAuthority?: string; summary: PublicSubmissionOwnerIdentityFieldSummary }
  | FullStandardPublicApplicationUnavailableResult
> {
  assertValidOwnerIndex(ownerIndex);

  if (!isPublicSubmissionOwnerIdentityFieldKey(fieldKey)) {
    throw new PublicSubmissionOwnerIdentityValidationError({
      fieldKey: "Choose a valid identity field.",
    });
  }

  if (
    organizationId !== target.organizationId ||
    publicSubmissionSessionId !== target.publicSubmissionSessionId
  ) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  const normalizedValue = normalizeOwnerIdentityFieldValue(fieldKey, value);
  const eligibilityCtes =
    getFullStandardPublicApplicationEligibilityCtes(target);
  const existingResult = await executeFullStandardAnswerWrite<GuardedOwnerIdentityExistingRow>(database, target, sql`
    with ${eligibilityCtes},
    locked_owner_identity as materialized (
      select owner_identity.encrypted_payload as "encryptedPayload",
             owner_identity.masked_summary as "maskedSummary"
      from public_submission_owner_identity_records as owner_identity
      inner join eligible
        on eligible.public_submission_session_id = owner_identity.public_submission_session_id
       and eligible.organization_id = owner_identity.organization_id
      where owner_identity.organization_id = ${organizationId}
        and owner_identity.owner_index = ${ownerIndex}
        and owner_identity.field_key = ${fieldKey}
      for update of owner_identity
    )
    select locked_owner_identity."encryptedPayload", locked_owner_identity."maskedSummary"
    from eligible, locked_owner_identity
  `, true);
  const existing = existingResult.rows[0];
  if (existing) {
    const existingPayload = decryptSensitiveJsonPayload(existing.encryptedPayload);
    assertOwnerIdentitySensitivePayload(existingPayload);
    if (
      existingPayload.fieldKey === fieldKey &&
      existingPayload.value === normalizedValue &&
      isPublicSubmissionOwnerIdentityMaskedSummary(existing.maskedSummary)
    ) {
      if (countryObservation) await executeFullStandardAnswerWrite(database, target, sql`
        with ${eligibilityCtes}, observed as (select clock_timestamp() as at from eligible), country_observation as materialized (
          ${insertCountryObservation(target, countryObservation, "save", sql`observed`, sql`observed.at`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || observed.at::text`)}
        ) select 1 from observed where (select count(*) from country_observation) >= 0
      `);
      return {
        ok: true,
        signingWriteAuthority: existingResult.signingWriteAuthority,
        summary: { ownerIndex, ...existing.maskedSummary },
      };
    }
  }

  const { maskedSummary, encryptedOwnerIdentityPayload } =
    prepareOwnerIdentityFieldWrite({
      ownerIndex,
      fieldKey,
      normalizedValue,
      updatedByUserId,
    });
  const result = await executeFullStandardAnswerWrite<GuardedOwnerIdentityRow>(database, target, sql`
    with ${eligibilityCtes},
    locked_owner_identity as materialized (
      select owner_identity.id
      from public_submission_owner_identity_records as owner_identity
      inner join eligible
        on eligible.public_submission_session_id = owner_identity.public_submission_session_id
      where owner_identity.organization_id = ${organizationId}
        and owner_identity.owner_index = ${ownerIndex}
        and owner_identity.field_key = ${fieldKey}
      for update of owner_identity
    ),
    upserted_owner_identity as (
      insert into public_submission_owner_identity_records (
        organization_id,
        public_submission_session_id,
        owner_index,
        field_key,
        encrypted_payload,
        masked_summary,
        encryption_key_id,
        encryption_version,
        created_by_user_id,
        updated_by_user_id,
        created_at,
        updated_at
      )
      select
        ${organizationId},
        eligible.public_submission_session_id,
        ${ownerIndex},
        ${fieldKey},
        ${JSON.stringify(encryptedOwnerIdentityPayload.encryptedPayload)}::jsonb,
        ${JSON.stringify(maskedSummary)}::jsonb,
        ${encryptedOwnerIdentityPayload.encryptionKeyId},
        ${encryptedOwnerIdentityPayload.encryptionVersion},
        ${updatedByUserId},
        ${updatedByUserId},
        clock_timestamp(),
        clock_timestamp()
      from eligible
      left join locked_owner_identity on true
      on conflict (public_submission_session_id, owner_index, field_key)
      do update set
        encrypted_payload = excluded.encrypted_payload,
        masked_summary = excluded.masked_summary,
        encryption_key_id = excluded.encryption_key_id,
        encryption_version = excluded.encryption_version,
        updated_by_user_id = excluded.updated_by_user_id,
        updated_at = clock_timestamp()
      returning masked_summary as "maskedSummary"
    ),
    updated_session as (
      update public_submission_sessions as public_session
         set status = case when public_session.submitted_at is not null then public_session.status else 'in_progress'::public_submission_session_status end,
             last_seen_at = clock_timestamp(),
             updated_at = clock_timestamp()
        from eligible, upserted_owner_identity
       where public_session.id = eligible.public_submission_session_id
         and public_session.organization_id = ${organizationId}

      returning public_session.id, public_session.updated_at as "observedAt"
    )
    , country_observation as materialized (
      ${insertCountryObservation(target, countryObservation, "save", sql`updated_session`, sql`updated_session."observedAt"`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || updated_session."observedAt"::text`)}
    )
    select upserted_owner_identity."maskedSummary"
    from upserted_owner_identity, updated_session
    where (select count(*) from country_observation) >= 0
  `, true);
  const [row] = result.rows;

  if (!row) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  return {
    ok: true,
    signingWriteAuthority: result.signingWriteAuthority,
    summary: {
      ownerIndex,
      ...row.maskedSummary,
    },
  };
}

export async function getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
  organizationId,
  publicSubmissionSessionId,
}: {
  organizationId: string;
  publicSubmissionSessionId: string;
}) {
  const db = getDb();
  const rows = await db
    .select({
      ownerIndex: publicSubmissionOwnerIdentityRecords.ownerIndex,
      fieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
      maskedSummary: publicSubmissionOwnerIdentityRecords.maskedSummary,
    })
    .from(publicSubmissionOwnerIdentityRecords)
    .where(
      and(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          publicSubmissionSessionId,
        ),
        eq(publicSubmissionOwnerIdentityRecords.organizationId, organizationId),
      ),
    )
    .orderBy(
      asc(publicSubmissionOwnerIdentityRecords.ownerIndex),
      asc(publicSubmissionOwnerIdentityRecords.fieldKey),
    );

  return rows.reduce<PublicSubmissionOwnerIdentityFieldSummary[]>(
    (summaries, row) => {
      if (
        !isPublicSubmissionOwnerIdentityMaskedSummary(row.maskedSummary) ||
        row.fieldKey !== row.maskedSummary.fieldKey
      ) {
        return summaries;
      }

      summaries.push({
        ownerIndex: row.ownerIndex,
        ...row.maskedSummary,
      });

      return summaries;
    },
    [],
  );
}

export async function getPublicSubmissionOwnerIdentityRawValue({
  organizationId,
  publicSubmissionSessionId,
  ownerIndex,
  fieldKey,
}: {
  organizationId: string;
  publicSubmissionSessionId: string;
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
}) {
  assertValidOwnerIndex(ownerIndex);

  const db = getDb();
  const [row] = await db
    .select({
      encryptedPayload: publicSubmissionOwnerIdentityRecords.encryptedPayload,
      encryptionKeyId: publicSubmissionOwnerIdentityRecords.encryptionKeyId,
      encryptionVersion: publicSubmissionOwnerIdentityRecords.encryptionVersion,
      storedFieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
    })
    .from(publicSubmissionOwnerIdentityRecords)
    .where(
      and(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          publicSubmissionSessionId,
        ),
        eq(publicSubmissionOwnerIdentityRecords.organizationId, organizationId),
        eq(publicSubmissionOwnerIdentityRecords.ownerIndex, ownerIndex),
        eq(publicSubmissionOwnerIdentityRecords.fieldKey, fieldKey),
      ),
    );

  if (!row) {
    return null;
  }

  return decodePublicSubmissionOwnerIdentityRow({
    encryptedPayload: row.encryptedPayload,
    encryptionKeyId: row.encryptionKeyId,
    encryptionVersion: row.encryptionVersion,
    storedFieldKey: row.storedFieldKey,
    expectedFieldKey: fieldKey,
  });
}
