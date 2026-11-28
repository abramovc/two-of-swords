import assert from "node:assert/strict";

import type { QueryResultRow } from "@neondatabase/serverless";

import { evaluateClerkRecentFirstFactor } from "@/lib/auth/recent-first-factor";
import { hasAuthoritativeFinalizedArtifactPair } from "@/modules/applications/fiserv-final-artifacts";
import {
  getSensitiveDataRevealAvailabilityForDatabase,
  revealApplicationSensitiveDataInTransaction,
  runSensitiveDataRevealTransaction,
  type SensitiveDataRevealDatabase,
} from "@/modules/applications/sensitive-data-reveal";
import { getSensitiveDataRevealFailureClass } from "@/modules/applications/sensitive-data-reveal-contract";
import { getSensitiveDataRevealFailurePresentation } from "@/modules/applications/sensitive-data-reveal-presentation";
import {
  getSensitiveDataRevealFailureStatus,
  hasEmptySensitiveDataRevealJsonBody,
  hasValidSensitiveDataRevealOrigin,
  SENSITIVE_DATA_REVEAL_RESPONSE_HEADERS,
} from "@/modules/applications/sensitive-data-reveal-request";
import { decodePublicSubmissionBankAccountRow } from "@/modules/online-forms/bank-account-records";
import { decodePublicSubmissionOwnerIdentityRow } from "@/modules/online-forms/owner-identity-records";
import { encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";

process.env.FORM_SENSITIVE_DATA_KEY = Buffer.alloc(32, 7).toString("hex");

const applicationId = "00000000-0000-4000-8000-000000000101";
const organizationId = "00000000-0000-4000-8000-000000000102";
const userId = "00000000-0000-4000-8000-000000000103";
const membershipId = "00000000-0000-4000-8000-000000000104";
const sessionId = "00000000-0000-4000-8000-000000000105";
const completionLinkId = "00000000-0000-4000-8000-000000000106";
const expectedEmail = "authorized-qa@example.test";
const syntheticDob = "1980-01-02";
const syntheticSsn = "900000001";
const syntheticRouting = "021000021";
const syntheticAccount = "000012345678";
let safeStage = "focused-contract";

const actor = { organizationId, userId, membershipId, expectedEmail };
const fresh = evaluateClerkRecentFirstFactor({
  factorVerificationAge: [0, -1],
  isAuthenticated: true,
});
const stale = evaluateClerkRecentFirstFactor({
  factorVerificationAge: [10, -1],
  isAuthenticated: true,
});

assert.equal(fresh.fresh, true);
assert.equal(stale.fresh, false);
assert.equal(hasAuthoritativeFinalizedArtifactPair(finalized()), true);
for (const status of ["finalizing", "finalization_failed"] as const) {
  assert.equal(
    hasAuthoritativeFinalizedArtifactPair({
      ...finalized(),
      status,
      ceremonyStatus: "signed_pending_finalization",
    }),
    false,
  );
}
assert.equal(
  hasAuthoritativeFinalizedArtifactPair({
    ...finalized(),
    certificateCount: 0,
    objectCount: 1,
  }),
  false,
);

type Responder = (text: string, values: unknown[]) => QueryResultRow[];

class ScriptedDatabase implements SensitiveDataRevealDatabase {
  readonly calls: Array<{ text: string; values: unknown[] }> = [];

  constructor(private readonly responder: Responder) {}

  async query<Row extends QueryResultRow>(text: string, values: unknown[] = []) {
    this.calls.push({ text, values });
    const rows = this.responder(text, values);
    return { rows: rows as Row[], rowCount: rows.length };
  }
}

function encryptedOwner(fieldKey: "date_of_birth" | "ssn", value: string) {
  const savedAt = "2026-08-16T00:00:00.000Z";
  return {
    fieldKey,
    maskedSummary:
      fieldKey === "date_of_birth"
        ? {
            fieldKey,
            hasValue: true,
            label: "Date of birth saved",
            savedAt
          }
        : {
            fieldKey,
            hasValue: true,
            label: "SSN saved",
            ssnLast4: value.slice(-4),
            savedAt
          },
    ...encryptSensitiveJsonPayload({
      fieldKey,
      value,
      savedAt
    })
  };
}

function encryptedBank() {
  const savedAt = "2026-08-16T00:00:00.000Z";
  return {
    purpose: "deposits_and_withdrawals",
    maskedSummary: {
      bankName: "Synthetic Bank",
      accountType: "checking",
      accountLast4: syntheticAccount.slice(-4),
      routingLast4: syntheticRouting.slice(-4),
      purpose: "deposits_and_withdrawals",
      savedAt
    },
    ...encryptSensitiveJsonPayload({
      accountHolderName: "Synthetic Holder",
      bankName: "Synthetic Bank",
      accountType: "checking",
      routingNumber: syntheticRouting,
      accountNumber: syntheticAccount,
      purpose: "deposits_and_withdrawals",
      savedAt
    })
  };
}

function ownerRow(fixture: ReturnType<typeof encryptedOwner>, ownerIndex = 0) {
  return { ownerIndex, ...fixture };
}

function bankRow(fixture: ReturnType<typeof encryptedBank>) {
  return fixture;
}

function authorizedApplication(packetPackage = "fiserv") {
  return {
    applicationId,
    archivedAt: null,
    packetPackage,
  };
}

function notFinalized() {
  return {
    status: null,
    ceremonyStatus: null,
    objectCount: 0,
    signedPdfCount: 0,
    certificateCount: 0,
  };
}

function finalized() {
  return {
    status: "finalized",
    ceremonyStatus: "finalized",
    objectCount: 2,
    signedPdfCount: 1,
    certificateCount: 1,
  };
}

function directEvergreenSession() {
  return {
    id: sessionId,
    organizationId,
    sourceType: "evergreen_online_form",
    convertedApplicationId: applicationId,
    onlineApplicationFormId: null,
    onlineFormOrganizationId: null,
    individualPacketCompletionLinkId: null,
    linkApplicationId: null,
    linkOrganizationId: null,
  };
}

function indirectIndividualSession(id = sessionId) {
  return {
    id,
    organizationId,
    sourceType: "individual_packet",
    convertedApplicationId: null,
    onlineApplicationFormId: null,
    onlineFormOrganizationId: null,
    individualPacketCompletionLinkId: completionLinkId,
    linkApplicationId: applicationId,
    linkOrganizationId: organizationId,
  };
}

function getBaseRows({
  text,
  directRows = [directEvergreenSession()],
  indirectRows = [],
  ownerRows = [],
  bankRows = [],
  applicationRows = [authorizedApplication()],
  artifactRows = [notFinalized()],
}: {
  text: string;
  directRows?: QueryResultRow[];
  indirectRows?: QueryResultRow[];
  ownerRows?: QueryResultRow[];
  bankRows?: QueryResultRow[];
  applicationRows?: QueryResultRow[];
  artifactRows?: QueryResultRow[];
}) {
  if (text.includes("from applications as application")) {
    return applicationRows;
  }
  if (text.includes("from (select 1) as seed")) {
    return artifactRows;
  }
  if (
    text.includes("from public_submission_sessions as public_session") &&
    text.includes("converted_application_id = $1")
  ) {
    return [...new Map([...directRows, ...indirectRows].map((row) => [row.id, row])).values()];
  }
  if (text.includes("from public_submission_owner_identity_records")) {
    return ownerRows;
  }
  if (text.includes("from public_submission_bank_accounts")) {
    return bankRows;
  }
  if (text.includes("insert into application_sensitive_data_access_events")) {
    return [{ id: "00000000-0000-4000-8000-000000000107" }];
  }
  throw new Error("Unexpected sensitive-data reveal query.");
}

async function main() {
const dob = encryptedOwner("date_of_birth", syntheticDob);
const ssn = encryptedOwner("ssn", syntheticSsn);
const bankPayload = encryptedBank();
assert.throws(() =>
  decodePublicSubmissionOwnerIdentityRow({
    encryptedPayload: dob.encryptedPayload,
    encryptionKeyId: dob.encryptionKeyId,
    encryptionVersion: dob.encryptionVersion + 1,
    storedFieldKey: "date_of_birth",
    expectedFieldKey: "date_of_birth",
  }),
);
assert.throws(() =>
  decodePublicSubmissionOwnerIdentityRow({
    encryptedPayload: dob.encryptedPayload,
    encryptionKeyId: dob.encryptionKeyId,
    encryptionVersion: dob.encryptionVersion,
    storedFieldKey: "ssn",
    expectedFieldKey: "ssn",
  }),
);
assert.throws(() =>
  decodePublicSubmissionOwnerIdentityRow({
    encryptedPayload: {
      ...dob.encryptedPayload,
      ciphertext: `${dob.encryptedPayload.ciphertext.slice(0, -2)}AA`,
    },
    encryptionKeyId: dob.encryptionKeyId,
    encryptionVersion: dob.encryptionVersion,
    storedFieldKey: "date_of_birth",
    expectedFieldKey: "date_of_birth",
  }),
);
assert.throws(() =>
  decodePublicSubmissionBankAccountRow({
    encryptedPayload: bankPayload.encryptedPayload,
    encryptionKeyId: bankPayload.encryptionKeyId,
    encryptionVersion: bankPayload.encryptionVersion,
    storedPurpose: "unexpected-purpose",
  }),
);
const fullDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    ownerRows: [ownerRow(dob), ownerRow(ssn)],
    bankRows: [bankRow(bankPayload)]
  }),
);
const fullResult = await revealApplicationSensitiveDataInTransaction({
  database: fullDatabase,
  applicationId,
  actor,
  freshness: fresh,
});
assert.equal(fullResult.ok, true);
if (fullResult.ok) {
  assert.equal(fullResult.owners[0]?.fields.date_of_birth.status, "revealed");
  assert.equal(fullResult.owners[0]?.fields.ssn.status, "revealed");
  assert.equal(fullResult.bank.routingNumber.status, "revealed");
  assert.equal(fullResult.bank.accountNumber.status, "revealed");
}
const fullAuditCall = fullDatabase.calls.find((call) =>
  call.text.includes("insert into application_sensitive_data_access_events"),
);
assert.ok(fullAuditCall);
assert.deepEqual(fullAuditCall.values.slice(3, 8), [
  true,
  true,
  "clerk_recent_first_factor",
  "clerk_recent_first_factor_lt_10m:v1",
  "revealed",
]);
const auditValues = JSON.stringify(fullAuditCall.values);
for (const rawValue of [syntheticDob, syntheticSsn, syntheticRouting, syntheticAccount]) {
  assert.equal(auditValues.includes(rawValue), false);
}

const partialDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    ownerRows: [
      {
        ...ownerRow(dob),
        encryptedPayload: {
          ...dob.encryptedPayload,
          ciphertext: `${dob.encryptedPayload.ciphertext.slice(0, -2)}AA`
        }
      },
      ownerRow(ssn, 1)
    ],
  }),
);
const partialResult = await revealApplicationSensitiveDataInTransaction({
  database: partialDatabase,
  applicationId,
  actor,
  freshness: fresh,
});
assert.equal(partialResult.ok, true);
if (partialResult.ok) {
  assert.equal(partialResult.owners.length, 2);
  assert.equal(partialResult.owners[0]?.fields.date_of_birth.status, "unreadable");
  assert.equal(partialResult.owners[0]?.fields.ssn.status, "not_saved");
  assert.equal(partialResult.owners[1]?.fields.ssn.status, "revealed");
  assert.equal(partialResult.bank.routingNumber.status, "not_saved");
}
const partialAudit = partialDatabase.calls.find((call) =>
  call.text.includes("insert into application_sensitive_data_access_events"),
);
assert.deepEqual(partialAudit?.values.slice(3, 8), [
  true,
  false,
  "clerk_recent_first_factor",
  "clerk_recent_first_factor_lt_10m:v1",
  "partially_revealed",
]);

const zeroDataDatabase = new ScriptedDatabase((text) => getBaseRows({ text }));
const zeroDataResult = await revealApplicationSensitiveDataInTransaction({
  database: zeroDataDatabase,
  applicationId,
  actor,
  freshness: stale
});
assert.deepEqual(zeroDataResult, { ok: false, code: "no_revealable_values" });
assert.equal(
  zeroDataDatabase.calls.some((call) =>
    call.text.includes("insert into application_sensitive_data_access_events")
  ),
  false
);
assert.equal(
  zeroDataDatabase.calls.some((call) =>
    call.text.includes("from public_submission_sessions")
  ),
  true
);

const unreadableOwner = {
  ...ownerRow(ssn),
  encryptedPayload: {
    ...ssn.encryptedPayload,
    ciphertext: `${ssn.encryptedPayload.ciphertext.slice(0, -2)}AA`
  }
};
const unavailableDatabase = new ScriptedDatabase((text) =>
  getBaseRows({ text, ownerRows: [unreadableOwner] })
);
const unavailableResult = await revealApplicationSensitiveDataInTransaction({
  database: unavailableDatabase,
  applicationId,
  actor,
  freshness: fresh
});
assert.deepEqual(unavailableResult, {
  ok: false,
  code: "protected_data_unavailable"
});
const unavailableAudit = unavailableDatabase.calls.find((call) =>
  call.text.includes("insert into application_sensitive_data_access_events")
);
assert.deepEqual(unavailableAudit?.values.slice(3, 8), [
  false,
  false,
  "clerk_recent_first_factor",
  "clerk_recent_first_factor_lt_10m:v1",
  "unavailable",
]);

async function availabilityFor({
  directRows,
  indirectRows,
  ownerRows = [],
  bankRows = []
}: {
  directRows?: QueryResultRow[];
  indirectRows?: QueryResultRow[];
  ownerRows?: QueryResultRow[];
  bankRows?: QueryResultRow[];
}) {
  return getSensitiveDataRevealAvailabilityForDatabase({
    database: new ScriptedDatabase((text) =>
      getBaseRows({ text, directRows, indirectRows, ownerRows, bankRows })
    ),
    applicationId,
    organizationId,
    packetPackage: "fiserv"
  });
}

assert.equal(await availabilityFor({}), "none");
assert.equal(
  await availabilityFor({ directRows: [], indirectRows: [] }),
  "none"
);
assert.equal(await availabilityFor({ ownerRows: [ownerRow(ssn)] }), "available");
assert.equal(
  await availabilityFor({
    ownerRows: [{ ...ownerRow(ssn), maskedSummary: { hasValue: true } }]
  }),
  "integrity_unavailable"
);
assert.equal(
  await availabilityFor({
    ownerRows: [
      { ...ownerRow(dob), encryptionKeyId: "unexpected-key" },
      ownerRow(ssn, 1)
    ]
  }),
  "integrity_unavailable"
);
assert.equal(
  await availabilityFor({
    bankRows: [
      {
        ...bankRow(bankPayload),
        maskedSummary: {
          ...bankPayload.maskedSummary,
          accountLast4: "invalid"
        }
      }
    ]
  }),
  "integrity_unavailable"
);

const malformedAtomicBankPayload = encryptSensitiveJsonPayload({
  accountHolderName: "Synthetic Holder",
  bankName: "Synthetic Bank",
  accountType: "checking",
  routingNumber: syntheticRouting,
  purpose: "deposits_and_withdrawals",
  savedAt: "2026-08-16T00:00:00.000Z"
});
for (const ownerRows of [[], [ownerRow(ssn)]]) {
  const malformedAtomicBankDatabase = new ScriptedDatabase((text) =>
    getBaseRows({
      text,
      ownerRows,
      bankRows: [
        {
          ...bankRow(bankPayload),
          ...malformedAtomicBankPayload
        }
      ]
    })
  );
  const malformedAtomicBankResult =
    await revealApplicationSensitiveDataInTransaction({
      database: malformedAtomicBankDatabase,
      applicationId,
      actor,
      freshness: fresh
    });
  assert.deepEqual(malformedAtomicBankResult, {
    ok: false,
    code: "protected_data_unavailable"
  });
  assert.equal(
    JSON.stringify(malformedAtomicBankResult).includes(syntheticSsn),
    false
  );
  assert.equal(
    JSON.stringify(malformedAtomicBankResult).includes(syntheticRouting),
    false
  );
  assert.deepEqual(
    malformedAtomicBankDatabase.calls
      .find((call) =>
        call.text.includes("insert into application_sensitive_data_access_events")
      )
      ?.values.slice(3, 8),
    [
      false,
      false,
      "clerk_recent_first_factor",
      "clerk_recent_first_factor_lt_10m:v1",
      "unavailable"
    ]
  );
}

for (const protectedShape of ["dob_only", "ssn_only", "bank_only"] as const) {
  const shapeDatabase = new ScriptedDatabase((text) =>
    getBaseRows({
      text,
      ownerRows:
        protectedShape === "dob_only"
          ? [ownerRow(dob)]
          : protectedShape === "ssn_only"
            ? [ownerRow(ssn)]
            : [],
      bankRows:
        protectedShape === "bank_only"
          ? [bankRow(bankPayload)]
          : [],
    }),
  );
  const shapeResult = await revealApplicationSensitiveDataInTransaction({
    database: shapeDatabase,
    applicationId,
    actor,
    freshness: fresh,
  });
  assert.equal(shapeResult.ok, true);
  if (shapeResult.ok) {
    assert.equal(
      shapeResult.owners[0]?.fields.date_of_birth.status,
      protectedShape === "dob_only" ? "revealed" : "not_saved",
    );
    assert.equal(
      shapeResult.owners[0]?.fields.ssn.status,
      protectedShape === "ssn_only" ? "revealed" : "not_saved",
    );
    assert.equal(
      shapeResult.bank.accountNumber.status,
      protectedShape === "bank_only" ? "revealed" : "not_saved",
    );
  }
}

const standardDatabase = new ScriptedDatabase((text) =>
  getBaseRows({ text, applicationRows: [authorizedApplication("pre_application")] }),
);
const standardResult = await revealApplicationSensitiveDataInTransaction({
  database: standardDatabase,
  applicationId,
  actor,
  freshness: fresh,
});
assert.deepEqual(standardResult, {
  ok: false,
  code: "no_revealable_values"
});
assert.equal(
  standardDatabase.calls.some((call) =>
    call.text.includes("public_submission_owner_identity_records"),
  ),
  false,
);

const staleDatabase = new ScriptedDatabase((text) => getBaseRows({ text }));
const staleResult = await revealApplicationSensitiveDataInTransaction({
  database: staleDatabase,
  applicationId,
  actor,
  freshness: stale,
});
assert.deepEqual(staleResult, {
  ok: false,
  code: "no_revealable_values"
});
assert.equal(
  staleDatabase.calls.some((call) =>
    call.text.includes("from public_submission_sessions")
  ),
  true
);

const staleAvailableDatabase = new ScriptedDatabase((text) =>
  getBaseRows({ text, ownerRows: [ownerRow(ssn)] })
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: staleAvailableDatabase,
    applicationId,
    actor,
    freshness: stale
  }),
  {
    ok: false,
    code: "fresh_auth_required",
    expectedEmail
  }
);

const deniedDatabase = new ScriptedDatabase((text) =>
  getBaseRows({ text, applicationRows: [] }),
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: deniedDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "not_authorized" },
);

const finalizedDatabase = new ScriptedDatabase((text) =>
  getBaseRows({ text, artifactRows: [finalized()] }),
);

for (const status of ["finalizing", "finalization_failed"] as const) {
  const eligibleDatabase = new ScriptedDatabase((text) =>
    getBaseRows({
      text,
      ownerRows: [ownerRow(ssn)],
      artifactRows: [
        {
          ...notFinalized(),
          status,
          ceremonyStatus: "signed_pending_finalization",
        },
      ],
    }),
  );
  const eligibleResult = await revealApplicationSensitiveDataInTransaction({
    database: eligibleDatabase,
    applicationId,
    actor,
    freshness: fresh,
  });
  assert.equal(eligibleResult.ok, true);
}
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: finalizedDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "application_ineligible" },
);

const ambiguousDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    directRows: [],
    indirectRows: [
      indirectIndividualSession(),
      indirectIndividualSession("00000000-0000-4000-8000-000000000108"),
    ],
  }),
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: ambiguousDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "protected_data_unavailable" },
);

// A direct conversion must not outrank an indirect sibling. No protected
// reads or release audit may occur once complete lineage is ambiguous.
for (const direct of [
  directEvergreenSession(),
  { ...indirectIndividualSession(), convertedApplicationId: applicationId },
]) {
  const directRows = [direct];
  const indirectRows = [indirectIndividualSession("00000000-0000-4000-8000-000000000108")];
  assert.equal(await availabilityFor({ directRows, indirectRows }), "integrity_unavailable");
  const database = new ScriptedDatabase((text) => getBaseRows({ text, directRows, indirectRows }));
  assert.deepEqual(await revealApplicationSensitiveDataInTransaction({
    database, applicationId, actor, freshness: fresh,
  }), { ok: false, code: "protected_data_unavailable" });
  assert.equal(database.calls.some(({ text }) =>
    text.includes("from public_submission_owner_identity_records")
    || text.includes("from public_submission_bank_accounts")
    || text.includes("insert into application_sensitive_data_access_events")), false);
}

const inconsistentDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    directRows: [
      {
        ...indirectIndividualSession(),
        convertedApplicationId: applicationId,
        linkApplicationId: "00000000-0000-4000-8000-000000000999",
      },
    ],
  }),
);

const crossOrganizationSessionDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    directRows: [
      {
        ...directEvergreenSession(),
        onlineApplicationFormId: "00000000-0000-4000-8000-000000000110",
        onlineFormOrganizationId: "00000000-0000-4000-8000-000000000111",
      },
    ],
  }),
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: crossOrganizationSessionDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "protected_data_unavailable" },
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: inconsistentDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "protected_data_unavailable" },
);

const duplicateBankDatabase = new ScriptedDatabase((text) =>
  getBaseRows({
    text,
    bankRows: [bankRow(bankPayload), bankRow(bankPayload)]
  }),
);
assert.deepEqual(
  await revealApplicationSensitiveDataInTransaction({
    database: duplicateBankDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
  { ok: false, code: "protected_data_unavailable" },
);

const auditFailureDatabase = new ScriptedDatabase((text) => {
  if (text.includes("insert into application_sensitive_data_access_events")) {
    throw new Error("Synthetic audit failure.");
  }
  return getBaseRows({ text, ownerRows: [ownerRow(ssn)] });
});
await assert.rejects(() =>
  revealApplicationSensitiveDataInTransaction({
    database: auditFailureDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
);

class TransactionDatabase extends ScriptedDatabase {
  constructor(responder: Responder, failCommit = false) {
    super((text, values) => {
      if (text === "begin" || text === "rollback") {
        return [];
      }
      if (text === "commit") {
        if (failCommit) {
          throw new Error("Synthetic commit failure.");
        }
        return [];
      }
      return responder(text, values);
    });
  }
}

const zeroTransactionDatabase = new TransactionDatabase((text) =>
  getBaseRows({ text })
);
assert.deepEqual(
  await runSensitiveDataRevealTransaction({
    database: zeroTransactionDatabase,
    applicationId,
    actor,
    freshness: stale
  }),
  { ok: false, code: "no_revealable_values" }
);
assert.equal(
  zeroTransactionDatabase.calls.some((call) => call.text === "rollback"),
  true
);
assert.equal(
  zeroTransactionDatabase.calls.some((call) => call.text === "commit"),
  false
);
assert.equal(
  zeroTransactionDatabase.calls.some((call) =>
    call.text.includes("insert into application_sensitive_data_access_events")
  ),
  false
);

const unavailableTransactionDatabase = new TransactionDatabase((text) =>
  getBaseRows({ text, ownerRows: [unreadableOwner] })
);
assert.deepEqual(
  await runSensitiveDataRevealTransaction({
    database: unavailableTransactionDatabase,
    applicationId,
    actor,
    freshness: fresh
  }),
  { ok: false, code: "protected_data_unavailable" }
);
assert.equal(
  unavailableTransactionDatabase.calls.some((call) => call.text === "commit"),
  true
);
assert.equal(
  unavailableTransactionDatabase.calls.some((call) => call.text === "rollback"),
  false
);

const committedDatabase = new TransactionDatabase((text) =>
  getBaseRows({ text, ownerRows: [ownerRow(ssn)] })
);
const committedResult = await runSensitiveDataRevealTransaction({
  database: committedDatabase,
  applicationId,
  actor,
  freshness: fresh,
});
assert.equal(committedResult.ok, true);
const auditCallIndex = committedDatabase.calls.findIndex((call) =>
  call.text.includes("insert into application_sensitive_data_access_events"),
);
const commitCallIndex = committedDatabase.calls.findIndex(
  (call) => call.text === "commit",
);
assert.ok(auditCallIndex >= 0);
assert.ok(commitCallIndex > auditCallIndex);

const commitFailureDatabase = new TransactionDatabase(
  (text) => getBaseRows({ text, ownerRows: [ownerRow(ssn)] }),
  true,
);
await assert.rejects(() =>
  runSensitiveDataRevealTransaction({
    database: commitFailureDatabase,
    applicationId,
    actor,
    freshness: fresh,
  }),
);
assert.equal(
  commitFailureDatabase.calls.some((call) => call.text === "rollback"),
  true,
);

const routePath = `http://localhost/applications/${applicationId}/sensitive-data-reveal`;
safeStage = "route-guards";
const routeRequests = [
  new Request(routePath, {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "https://unexpected.example.test",
      "content-type": "application/json",
      "x-tennickels-sensitive-data-reveal": "1",
    },
    body: "{}",
  }),
  new Request(routePath, {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "http://localhost",
      "content-type": "application/json",
    },
    body: "{}",
  }),
  new Request(routePath, {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "http://localhost",
      "content-type": "application/json",
      "x-tennickels-sensitive-data-reveal": "1",
    },
    body: JSON.stringify({ unexpected: true }),
  }),
] as const;
assert.equal(hasValidSensitiveDataRevealOrigin(routeRequests[0]), false);
assert.equal(hasValidSensitiveDataRevealOrigin(routeRequests[1]), true);
assert.equal(hasValidSensitiveDataRevealOrigin(routeRequests[2]), true);
assert.equal(hasEmptySensitiveDataRevealJsonBody({}), true);
assert.equal(hasEmptySensitiveDataRevealJsonBody({ unexpected: true }), false);
assert.deepEqual(
  [
    "invalid_request",
    "not_authenticated",
    "not_authorized",
    "fresh_auth_required",
    "application_ineligible",
    "no_revealable_values",
    "protected_data_unavailable",
    "service_unavailable",
  ].map((code) =>
    getSensitiveDataRevealFailureStatus(
      code as Parameters<typeof getSensitiveDataRevealFailureStatus>[0],
    ),
  ),
  [400, 401, 404, 428, 409, 409, 409, 503]
);
assert.deepEqual(
  [
    "no_revealable_values",
    "fresh_auth_required",
    "service_unavailable",
    "protected_data_unavailable",
    "not_authenticated"
  ].map((code) =>
    getSensitiveDataRevealFailureClass(
      code as Parameters<typeof getSensitiveDataRevealFailureClass>[0]
    )
  ),
  [
    "known_no_data",
    "authentication_required",
    "retriable",
    "non_retriable",
    "session_ended"
  ]
);
assert.deepEqual(
  getSensitiveDataRevealFailurePresentation({
    ok: false,
    code: "service_unavailable"
  }),
  {
    title: "Sensitive data is temporarily unavailable",
    message: "We couldn’t load the saved sensitive data. Try again in a moment.",
    retryable: true
  }
);
assert.deepEqual(
  getSensitiveDataRevealFailurePresentation({
    ok: false,
    code: "protected_data_unavailable"
  }),
  {
    title: "Sensitive data is unavailable",
    message:
      "We couldn’t securely access the saved sensitive data. Please contact an administrator if this continues.",
    retryable: false
  }
);
assert.deepEqual(
  getSensitiveDataRevealFailurePresentation({
    ok: false,
    code: "no_revealable_values"
  }),
  { title: "", message: "", retryable: false }
);
const routeFailureResponse = Response.json(
  { ok: false, code: "invalid_request" },
  { status: 400, headers: SENSITIVE_DATA_REVEAL_RESPONSE_HEADERS },
);
const routeFailureText = await routeFailureResponse.text();
assert.equal(routeFailureResponse.headers.get("cache-control"), "private, no-store");
assert.equal(routeFailureResponse.headers.get("pragma"), "no-cache");
assert.equal(routeFailureResponse.headers.get("vary"), "Cookie, Authorization");
for (const rawValue of [
  syntheticDob,
  syntheticSsn,
  syntheticRouting,
  syntheticAccount,
]) {
  assert.equal(routeFailureText.includes(rawValue), false);
}

console.log("Sensitive Data Reveal focused QA passed.");
}

void main().catch(() => {
  console.error(`Sensitive Data Reveal focused QA failed at ${safeStage}.`);
  process.exitCode = 1;
});
