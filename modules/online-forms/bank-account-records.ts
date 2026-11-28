import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { executeFullStandardAnswerWrite } from "./full-standard-current-answer-write";
import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  publicSubmissionBankAccounts,
  type PublicSubmissionSensitiveEncryptedPayload,
  type PublicSubmissionBankAccountMaskedSummary,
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

type BankAccountType = "checking" | "savings";

type BankSensitivePayload = {
  accountHolderName: string;
  bankName: string;
  accountType: BankAccountType;
  routingNumber: string;
  accountNumber: string;
  purpose: "deposits_and_withdrawals";
  savedAt: string;
};

export type UpsertPublicSubmissionBankAccountInput = {
  organizationId: string;
  publicSubmissionSessionId: string;
  accountHolderName: string;
  bankName: string;
  accountType: BankAccountType;
  routingNumber: string;
  accountNumber: string;
};

export type PublicSubmissionBankAccountRawValues = {
  bankName: string;
  accountType: BankAccountType;
  routingNumber: string;
  accountNumber: string;
};

export const BANK_ACCOUNT_PURPOSE = "deposits_and_withdrawals";

function isBankAccountType(value: unknown): value is BankAccountType {
  return value === "checking" || value === "savings";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertBankPayload(value: unknown): asserts value is BankSensitivePayload {
  if (
    !isRecord(value) ||
    value.purpose !== BANK_ACCOUNT_PURPOSE ||
    typeof value.bankName !== "string" ||
    !isBankAccountType(value.accountType) ||
    typeof value.routingNumber !== "string" ||
    typeof value.accountNumber !== "string"
  ) {
    throw new Error("Bank protected payload is invalid.");
  }
}

function isValidAbaRoutingNumber(routingNumber: string) {
  if (!/^\d{9}$/.test(routingNumber)) {
    return false;
  }

  const digits = routingNumber.split("").map((digit) => Number(digit));
  const checksum =
    3 * (digits[0] + digits[3] + digits[6]) +
    7 * (digits[1] + digits[4] + digits[7]) +
    (digits[2] + digits[5] + digits[8]);

  return checksum % 10 === 0;
}

export function decodePublicSubmissionBankAccountRow({
  encryptedPayload,
  encryptionKeyId,
  encryptionVersion,
  storedPurpose,
}: {
  encryptedPayload: unknown;
  encryptionKeyId: unknown;
  encryptionVersion: unknown;
  storedPurpose: unknown;
}) {
  const validatedEncryptedPayload = assertSensitiveDataEncryptionMetadata({
    encryptedPayload,
    encryptionKeyId,
    encryptionVersion,
  });
  const payload = decryptSensitiveJsonPayload(validatedEncryptedPayload);
  assertBankPayload(payload);

  if (
    storedPurpose !== BANK_ACCOUNT_PURPOSE ||
    payload.purpose !== BANK_ACCOUNT_PURPOSE ||
    !isValidAbaRoutingNumber(payload.routingNumber) ||
    !/^\d{4,17}$/.test(payload.accountNumber)
  ) {
    throw new Error("Bank protected record is invalid.");
  }

  return {
    bankName: payload.bankName,
    accountType: payload.accountType,
    routingNumber: payload.routingNumber,
    accountNumber: payload.accountNumber,
  } satisfies PublicSubmissionBankAccountRawValues;
}

export function prepareBankAccountWrite({
  accountHolderName,
  bankName,
  accountType,
  routingNumber,
  accountNumber,
}: Omit<
  UpsertPublicSubmissionBankAccountInput,
  "organizationId" | "publicSubmissionSessionId"
>) {
  const now = new Date();
  const savedAt = now.toISOString();
  const sensitivePayload = {
    accountHolderName,
    bankName,
    accountType,
    routingNumber,
    accountNumber,
    purpose: BANK_ACCOUNT_PURPOSE,
    savedAt,
  } satisfies BankSensitivePayload;
  const maskedSummary = {
    bankName,
    accountType,
    accountLast4: accountNumber.slice(-4),
    routingLast4: routingNumber.slice(-4),
    purpose: BANK_ACCOUNT_PURPOSE,
    savedAt,
  } satisfies PublicSubmissionBankAccountMaskedSummary;

  return {
    now,
    maskedSummary,
    encryptedBankPayload: encryptSensitiveJsonPayload(sensitivePayload),
  };
}

export async function upsertPublicSubmissionBankAccount({
  organizationId,
  publicSubmissionSessionId,
  accountHolderName,
  bankName,
  accountType,
  routingNumber,
  accountNumber,
}: UpsertPublicSubmissionBankAccountInput) {
  const db = getDb();
  const [existing] = await db
    .select({
      encryptedPayload: publicSubmissionBankAccounts.encryptedPayload,
      maskedSummary: publicSubmissionBankAccounts.maskedSummary,
    })
    .from(publicSubmissionBankAccounts)
    .where(
      and(
        eq(publicSubmissionBankAccounts.organizationId, organizationId),
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          publicSubmissionSessionId,
        ),
        eq(publicSubmissionBankAccounts.purpose, BANK_ACCOUNT_PURPOSE),
      ),
    );

  if (existing) {
    const existingPayload = decryptSensitiveJsonPayload(existing.encryptedPayload);
    assertBankPayload(existingPayload);

    if (
      existingPayload.accountHolderName === accountHolderName &&
      existingPayload.bankName === bankName &&
      existingPayload.accountType === accountType &&
      existingPayload.routingNumber === routingNumber &&
      existingPayload.accountNumber === accountNumber
    ) {
      return existing.maskedSummary;
    }
  }

  const { now, maskedSummary, encryptedBankPayload } = prepareBankAccountWrite({
    accountHolderName,
    bankName,
    accountType,
    routingNumber,
    accountNumber,
  });
  await db
    .insert(publicSubmissionBankAccounts)
    .values({
      organizationId,
      publicSubmissionSessionId,
      purpose: BANK_ACCOUNT_PURPOSE,
      encryptedPayload: encryptedBankPayload.encryptedPayload,
      maskedSummary,
      encryptionKeyId: encryptedBankPayload.encryptionKeyId,
      encryptionVersion: encryptedBankPayload.encryptionVersion,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        publicSubmissionBankAccounts.publicSubmissionSessionId,
        publicSubmissionBankAccounts.purpose,
      ],
      set: {
        encryptedPayload: encryptedBankPayload.encryptedPayload,
        maskedSummary,
        encryptionKeyId: encryptedBankPayload.encryptionKeyId,
        encryptionVersion: encryptedBankPayload.encryptionVersion,
        updatedAt: now,
      },
    });

  return maskedSummary;
}

type GuardedBankAccountRow = {
  maskedSummary: PublicSubmissionBankAccountMaskedSummary;
};

type GuardedBankAccountExistingRow = GuardedBankAccountRow & {
  encryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
};

export async function upsertWritableFullStandardPublicSubmissionBankAccount({
  database = getDb(),
  target,
  countryObservation,
  organizationId,
  publicSubmissionSessionId,
  accountHolderName,
  bankName,
  accountType,
  routingNumber,
  accountNumber,
}: UpsertPublicSubmissionBankAccountInput & {
  database?: FullStandardPublicApplicationWriteDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  countryObservation?: PublicFormCountry;
}): Promise<
  | { ok: true; signingWriteAuthority?: string; summary: PublicSubmissionBankAccountMaskedSummary }
  | FullStandardPublicApplicationUnavailableResult
> {
  if (
    organizationId !== target.organizationId ||
    publicSubmissionSessionId !== target.publicSubmissionSessionId
  ) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  const eligibilityCtes =
    getFullStandardPublicApplicationEligibilityCtes(target);
  const existingResult = await executeFullStandardAnswerWrite<GuardedBankAccountExistingRow>(database, target, sql`
    with ${eligibilityCtes},
    locked_bank_account as materialized (
      select bank_account.encrypted_payload as "encryptedPayload",
             bank_account.masked_summary as "maskedSummary"
      from public_submission_bank_accounts as bank_account
      inner join eligible
        on eligible.public_submission_session_id = bank_account.public_submission_session_id
       and eligible.organization_id = bank_account.organization_id
      where bank_account.organization_id = ${organizationId}
        and bank_account.purpose = ${BANK_ACCOUNT_PURPOSE}
      for update of bank_account
    )
    select locked_bank_account."encryptedPayload", locked_bank_account."maskedSummary"
    from eligible, locked_bank_account
  `, true);
  const existing = existingResult.rows[0];
  if (existing) {
    const existingPayload = decryptSensitiveJsonPayload(existing.encryptedPayload);
    assertBankPayload(existingPayload);
    if (
      existingPayload.accountHolderName === accountHolderName &&
      existingPayload.bankName === bankName &&
      existingPayload.accountType === accountType &&
      existingPayload.routingNumber === routingNumber &&
      existingPayload.accountNumber === accountNumber
    ) {
      return { ok: true, summary: existing.maskedSummary, signingWriteAuthority: existingResult.signingWriteAuthority };
    }
  }

  const { maskedSummary, encryptedBankPayload } = prepareBankAccountWrite({
    accountHolderName,
    bankName,
    accountType,
    routingNumber,
    accountNumber,
  });
  const result = await executeFullStandardAnswerWrite<GuardedBankAccountRow>(database, target, sql`
    with ${eligibilityCtes},
    locked_bank_account as materialized (
      select bank_account.id
      from public_submission_bank_accounts as bank_account
      inner join eligible
        on eligible.public_submission_session_id = bank_account.public_submission_session_id
      where bank_account.organization_id = ${organizationId}
        and bank_account.purpose = ${BANK_ACCOUNT_PURPOSE}
      for update of bank_account
    ),
    upserted_bank_account as (
      insert into public_submission_bank_accounts (
        organization_id,
        public_submission_session_id,
        purpose,
        encrypted_payload,
        masked_summary,
        encryption_key_id,
        encryption_version,
        created_at,
        updated_at
      )
      select
        ${organizationId},
        eligible.public_submission_session_id,
        ${BANK_ACCOUNT_PURPOSE},
        ${JSON.stringify(encryptedBankPayload.encryptedPayload)}::jsonb,
        ${JSON.stringify(maskedSummary)}::jsonb,
        ${encryptedBankPayload.encryptionKeyId},
        ${encryptedBankPayload.encryptionVersion},
        clock_timestamp(),
        clock_timestamp()
      from eligible
      left join locked_bank_account on true
      on conflict (public_submission_session_id, purpose)
      do update set
        encrypted_payload = excluded.encrypted_payload,
        masked_summary = excluded.masked_summary,
        encryption_key_id = excluded.encryption_key_id,
        encryption_version = excluded.encryption_version,
        updated_at = clock_timestamp()
      returning masked_summary as "maskedSummary"
    ),
    updated_session as (
      update public_submission_sessions as public_session
         set status = case when public_session.submitted_at is not null then public_session.status else 'in_progress'::public_submission_session_status end,
             last_seen_at = clock_timestamp(),
             updated_at = clock_timestamp()
        from eligible, upserted_bank_account
       where public_session.id = eligible.public_submission_session_id
         and public_session.organization_id = ${organizationId}

      returning public_session.id, public_session.updated_at as "observedAt"
    )
    , country_observation as materialized (
      ${insertCountryObservation(target, countryObservation, "save", sql`updated_session`, sql`updated_session."observedAt"`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || updated_session."observedAt"::text`)}
    )
    select upserted_bank_account."maskedSummary"
    from upserted_bank_account, updated_session
    where (select count(*) from country_observation) >= 0
  `, true);
  const [row] = result.rows;

  if (!row) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  return { ok: true, summary: row.maskedSummary, signingWriteAuthority: result.signingWriteAuthority };
}

export async function getPublicSubmissionBankAccountRawValues({
  organizationId,
  publicSubmissionSessionId,
}: {
  organizationId: string;
  publicSubmissionSessionId: string;
}) {
  const db = getDb();
  const [row] = await db
    .select({
      encryptedPayload: publicSubmissionBankAccounts.encryptedPayload,
      encryptionKeyId: publicSubmissionBankAccounts.encryptionKeyId,
      encryptionVersion: publicSubmissionBankAccounts.encryptionVersion,
      purpose: publicSubmissionBankAccounts.purpose,
    })
    .from(publicSubmissionBankAccounts)
    .where(
      and(
        eq(publicSubmissionBankAccounts.organizationId, organizationId),
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          publicSubmissionSessionId,
        ),
        eq(publicSubmissionBankAccounts.purpose, BANK_ACCOUNT_PURPOSE),
      ),
    );

  if (!row) {
    return null;
  }

  return decodePublicSubmissionBankAccountRow({
    encryptedPayload: row.encryptedPayload,
    encryptionKeyId: row.encryptionKeyId,
    encryptionVersion: row.encryptionVersion,
    storedPurpose: row.purpose,
  });
}
