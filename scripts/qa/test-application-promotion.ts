import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  APPLICATION_PROMOTION_STATUSES,
  getApplicationPromotionEligibility,
  parsePromotionVolumeToCents,
  type ApplicationPromotionEconomicsInput
} from "@/modules/applications/application-promotion";
import { promoteApplicationToMerchantActionCore } from "@/modules/applications/application-promotion-action-core";
import {
  runApplicationPromotionTransaction,
  type ApplicationPromotionDatabase,
  type ApplicationPromotionWriteInput
} from "@/modules/applications/application-promotion-write";

const applicationId = "00000000-0000-4000-8000-000000000101";
const organizationId = "00000000-0000-4000-8000-000000000102";
const actorUserId = "00000000-0000-4000-8000-000000000103";
const merchantId = "00000000-0000-4000-8000-000000000104";
const productId = "00000000-0000-4000-8000-000000000105";
const profileId = "00000000-0000-4000-8000-000000000106";
const protectedCanary = "PROTECTED-OWNER-BANK-CANARY";

const economicsInput: ApplicationPromotionEconomicsInput = {
  processor: "other",
  otherProcessorName: "Acme Processor",
  riskType: "moderate",
  approvedMonthlyProcessingVolumeCents: "1250500",
  basisPoints: "90"
};

const writeInput: ApplicationPromotionWriteInput = {
  applicationId,
  organizationId,
  actorUserId,
  actorIsAdmin: true,
  now: new Date("2026-09-05T12:00:00.000Z"),
  ...economicsInput
};

type ScriptedDatabaseOptions = {
  status?: string;
  linkedMerchantId?: string | null;
  membership?: boolean;
  preferredAssigneeId?: string;
  completeLinkedChain?: boolean;
  failOn?: string;
  failure?: unknown;
};

function scriptedDatabase(options: ScriptedDatabaseOptions = {}) {
  const calls: { text: string; values: unknown[] }[] = [];
  const database = {
    async query(text: string, values: unknown[] = []) {
      calls.push({ text, values });
      const normalized = text.replace(/\s+/g, " ").trim().toLowerCase();

      if (options.failOn && normalized.includes(options.failOn)) {
        throw options.failure ?? new Error("synthetic transaction failure");
      }

      let rows: Record<string, unknown>[] = [];
      if (normalized.includes("from organization_memberships as target_membership")) {
        rows = options.preferredAssigneeId ? [{ id: options.preferredAssigneeId }] : [];
      } else if (normalized.includes("from organization_memberships")) {
        rows = options.membership === false ? [] : [{ id: "membership-id" }];
      } else if (normalized.includes("from applications as application")) {
        rows = [
          {
            id: applicationId,
            status: options.status ?? "approved",
            merchantId: options.linkedMerchantId ?? null,
            draftData: {
              business: {
                legalName: "Safe Merchant LLC",
                dba: "Safe Merchant",
                phone: "555-0100",
                email: "business@example.test",
                website: "https://safe.example.test"
              },
              owners: [{ ssn: protectedCanary, dob: protectedCanary }],
              bank: { routingNumber: protectedCanary }
            },
            autosaveData: {
              business: { businessEmail: "business@example.test" },
              owners: [{ email: protectedCanary }]
            }
          }
        ];
      } else if (normalized.startsWith("select merchant.id")) {
        rows = options.completeLinkedChain === false ? [] : [{ id: merchantId }];
      } else if (normalized.startsWith("insert into merchants")) {
        rows = [{ id: merchantId }];
      } else if (normalized.startsWith("insert into merchant_products")) {
        rows = [{ id: productId }];
      } else if (
        normalized.startsWith("insert into payment_processing_economics_profiles")
      ) {
        rows = [{ id: profileId }];
      } else if (normalized.startsWith("update applications")) {
        rows = [{ id: applicationId }];
      }

      return { rows, rowCount: rows.length };
    }
  } as ApplicationPromotionDatabase;

  return { database, calls };
}

function appContext(role: "admin" | "standard") {
  return {
    organization: { id: organizationId },
    user: { id: actorUserId },
    membership: { role }
  } as never;
}

async function main() {
  assert.deepEqual(APPLICATION_PROMOTION_STATUSES, ["approved", "boarded", "live"]);
  for (const status of APPLICATION_PROMOTION_STATUSES) {
    assert.deepEqual(
      getApplicationPromotionEligibility({
        isAdmin: true,
        status,
        merchantId: null,
        hasLegalName: true
      }),
      { state: "available", disabledReason: null }
    );
  }
  for (const status of ["submitted", "in_review", "needs_information", "pending"]) {
    assert.equal(
      getApplicationPromotionEligibility({
        isAdmin: true,
        status,
        merchantId: null,
        hasLegalName: true
      }).state,
      "disabled"
    );
  }
  assert.equal(
    getApplicationPromotionEligibility({
      isAdmin: false,
      status: "approved",
      merchantId: null,
      hasLegalName: true
    }).state,
    "hidden"
  );
  assert.equal(
    getApplicationPromotionEligibility({
      isAdmin: false,
      status: "approved",
      merchantId,
      hasLegalName: true
    }).state,
    "linked"
  );

  assert.equal(parsePromotionVolumeToCents("$12,505.00"), "1250500");
  assert.equal(parsePromotionVolumeToCents("10.5"), "1050");
  assert.equal(parsePromotionVolumeToCents("10.001"), null);
  assert.equal(parsePromotionVolumeToCents("0"), null);

  let promoteCalls = 0;
  const standardResult = await promoteApplicationToMerchantActionCore(
    { applicationId, ...economicsInput },
    {
      getCurrentAppContext: async () => appContext("standard"),
      promote: async () => {
        promoteCalls += 1;
        return { ok: false, code: "write_failed" };
      }
    }
  );
  assert.equal(standardResult.errorCode, "not_authorized");
  assert.equal(promoteCalls, 0, "A Standard user must never reach the writer");

  const staleExistingMerchantRequest = await promoteApplicationToMerchantActionCore(
    { applicationId, ...economicsInput, selectedMerchantId: merchantId } as never,
    {
      getCurrentAppContext: async () => appContext("admin"),
      promote: async () => {
        promoteCalls += 1;
        return { ok: false, code: "write_failed" };
      }
    }
  );
  assert.equal(
    staleExistingMerchantRequest.errorCode,
    "existing_merchant_selection_not_supported"
  );
  assert.equal(promoteCalls, 0, "The removed existing-Merchant path must stay unreachable");

  const serverValidation = await promoteApplicationToMerchantActionCore(
    { applicationId, ...economicsInput },
    {
      getCurrentAppContext: async () => appContext("admin"),
      promote: async () => ({
        ok: false,
        code: "invalid_economics",
        fieldErrors: { basisPoints: "Synthetic field error" }
      })
    }
  );
  assert.equal(serverValidation.errorCode, "invalid_economics");
  assert.equal(serverValidation.fieldErrors.basisPoints, "Synthetic field error");

  const happy = scriptedDatabase();
  const happyResult = await runApplicationPromotionTransaction({
    database: happy.database,
    input: writeInput
  });
  assert.deepEqual(happyResult, { ok: true, status: "created", merchantId });
  const statements = happy.calls.map((call) => call.text.replace(/\s+/g, " ").trim());
  assert.match(statements[0] ?? "", /^begin$/i);
  assert.match(statements[1] ?? "", /organization_memberships/i);
  assert.match(statements[2] ?? "", /for update of application/i);
  assert.match(statements[3] ?? "", /for share of target_membership/i);
  assert.match(statements[4] ?? "", /^insert into merchants/i);
  assert.match(statements[5] ?? "", /^insert into merchant_products/i);
  assert.match(statements[6] ?? "", /^insert into payment_processing_economics_profiles/i);
  assert.match(statements[7] ?? "", /^update applications/i);
  assert.match(statements[8] ?? "", /^commit$/i);
  assert.equal(happy.calls[4].values[6], null, "Absent preference retains the trigger's Owner fallback");
  assert.match(statements[4], /'merchant'/);
  const preferred = scriptedDatabase({ preferredAssigneeId: actorUserId });
  assert.deepEqual(await runApplicationPromotionTransaction({ database: preferred.database, input: writeInput }),
    { ok: true, status: "created", merchantId });
  assert.equal(preferred.calls[4].values[6], actorUserId);
  assert.deepEqual(preferred.calls[3].values, [organizationId]);
  const serializedWriteValues = JSON.stringify(happy.calls.map((call) => call.values));
  assert.doesNotMatch(serializedWriteValues, new RegExp(protectedCanary));
  assert.match(serializedWriteValues, /Safe Merchant LLC/);
  assert.match(serializedWriteValues, /business@example\.test/);

  const invalid = scriptedDatabase();
  const invalidResult = await runApplicationPromotionTransaction({
    database: invalid.database,
    input: { ...writeInput, processor: "fiserv", riskType: "high", basisPoints: "2" }
  });
  assert.equal(invalidResult.ok, false);
  if (!invalidResult.ok) {
    assert.equal(invalidResult.code, "invalid_economics");
    assert.match(invalidResult.fieldErrors?.basisPoints ?? "", /must exceed/i);
  }
  assert.equal(
    invalid.calls.some((call) => /insert into merchants/i.test(call.text)),
    false
  );
  assert.match(invalid.calls.at(-1)?.text ?? "", /^rollback$/i);

  const staleStatus = scriptedDatabase({ status: "pending" });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: staleStatus.database,
      input: writeInput
    }),
    { ok: false, code: "ineligible_status" }
  );
  assert.equal(
    staleStatus.calls.some((call) => /insert into merchants/i.test(call.text)),
    false
  );
  assert.match(staleStatus.calls.at(-1)?.text ?? "", /^rollback$/i);

  const failedProfile = scriptedDatabase({
    failOn: "insert into payment_processing_economics_profiles"
  });
  const failedProfileResult = await runApplicationPromotionTransaction({
    database: failedProfile.database,
    input: writeInput
  });
  assert.deepEqual(failedProfileResult, { ok: false, code: "write_failed" });
  assert.equal(
    failedProfile.calls.some((call) => /^\s*update applications/i.test(call.text)),
    false,
    "The Application link must be last and must not run after profile failure"
  );
  assert.match(failedProfile.calls.at(-1)?.text ?? "", /^rollback$/i);

  const merchantConflict = scriptedDatabase({
    failOn: "insert into merchants",
    failure: { code: "23505", constraint: "merchants_org_legal_name_idx" }
  });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: merchantConflict.database,
      input: writeInput
    }),
    { ok: false, code: "merchant_exists" }
  );

  const productConflict = scriptedDatabase({
    failOn: "insert into merchant_products",
    failure: {
      cause: {
        code: "23505",
        constraint: "merchant_products_merchant_product_type_idx"
      }
    }
  });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: productConflict.database,
      input: writeInput
    }),
    { ok: false, code: "product_conflict" }
  );

  const profileConflict = scriptedDatabase({
    failOn: "insert into payment_processing_economics_profiles",
    failure: {
      code: "23505",
      constraint: "payment_processing_economics_profiles_source_application_id_idx"
    }
  });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: profileConflict.database,
      input: writeInput
    }),
    { ok: false, code: "profile_conflict" }
  );

  const alreadyLinked = scriptedDatabase({ linkedMerchantId: merchantId });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: alreadyLinked.database,
      input: writeInput
    }),
    { ok: true, status: "already_linked", merchantId }
  );
  assert.match(alreadyLinked.calls.at(-1)?.text ?? "", /^commit$/i);
  assert.equal(alreadyLinked.calls.some(call => /target_membership|insert into|update applications/i.test(call.text)), false,
    "Already-linked retries neither resolve defaults nor mutate saved state");

  const incompleteLinked = scriptedDatabase({
    linkedMerchantId: merchantId,
    completeLinkedChain: false
  });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: incompleteLinked.database,
      input: writeInput
    }),
    { ok: false, code: "already_linked_conflict" }
  );
  assert.match(incompleteLinked.calls.at(-1)?.text ?? "", /^rollback$/i);

  const forgedAdmin = scriptedDatabase({ membership: false });
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: forgedAdmin.database,
      input: writeInput
    }),
    { ok: false, code: "not_authorized" }
  );
  assert.match(forgedAdmin.calls.at(-1)?.text ?? "", /^rollback$/i);

  const clientRoleDenied = scriptedDatabase();
  assert.deepEqual(
    await runApplicationPromotionTransaction({
      database: clientRoleDenied.database,
      input: { ...writeInput, actorIsAdmin: false }
    }),
    { ok: false, code: "not_authorized" }
  );
  assert.equal(
    clientRoleDenied.calls.some((call) => /from applications as application/i.test(call.text)),
    false
  );

  const actionSource = readFileSync(
    resolve(process.cwd(), "modules/applications/actions.ts"),
    "utf8"
  );
  assert.doesNotMatch(actionSource, /selectedMerchantId/);
  assert.match(actionSource, /promoteApplicationToMerchantActionCore/);
  const writerSource = readFileSync(
    resolve(process.cwd(), "modules/applications/application-promotion-write.ts"),
    "utf8"
  );
  assert.match(writerSource, /new Pool\(/);
  assert.match(writerSource, /membership\.status = 'active'/);
  assert.match(writerSource, /for update of membership/);
  assert.match(writerSource, /for update of application/);
  assert.match(writerSource, /payment_processing_economics_v1/);
  const modalSource = readFileSync(
    resolve(process.cwd(), "components/applications/promote-to-merchant-modal.tsx"),
    "utf8"
  );
  assert.match(modalSource, /calculatePaymentProcessingEconomics\(/);
  assert.doesNotMatch(modalSource, /RISK_FACTOR|setPromoted|selectedMerchantId/);
  assert.ok(
    modalSource.includes(
      'className="relative z-[61] flex max-h-[92vh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[16px] border border-[#E8EDF2] bg-white shadow-[0_24px_64px_-16px_rgba(16,24,40,0.4)] sm:rounded-[16px]"'
    ),
    "The modal must preserve the pinned 460px flex-column shell"
  );
  assert.doesNotMatch(modalSource, /max-w-\[500px\]/);
  assert.ok(
    modalSource.includes('className="mt-4 flex-1 overflow-y-auto px-5"'),
    "The form must own the internal scrolling region"
  );
  assert.ok(
    modalSource.includes(
      'className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"'
    ),
    "The form must preserve the pinned responsive two-column grid"
  );
  assert.match(
    modalSource,
    /className=\{processor === "other" \? "sm:col-span-1" : "sm:col-span-2"\}/
  );
  assert.match(
    modalSource,
    /label="Risk type"[\s\S]*?className="sm:col-span-2"/
  );
  assert.match(
    modalSource,
    /label="Approved monthly volume"[\s\S]*?label="Basis points"[\s\S]*?hint="50 = 0\.50%"/
  );
  assert.ok(
    modalSource.includes(
      'className="mt-2 flex items-center gap-1.5 text-[12px] text-[#697A8B]"'
    ),
    "Merchant identity must remain the pinned quiet inline line"
  );
  assert.doesNotMatch(
    modalSource,
    /mx-5 mt-4 rounded-\[10px\] border border-\[#EEF2F6\]/
  );
  assert.ok(modalSource.includes('"cursor-pointer appearance-none pr-8"'));
  assert.ok(
    modalSource.includes(
      'className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-[#94A3B8]"'
    ),
    "Select controls must preserve the pinned custom chevron"
  );
  assert.ok(
    modalSource.includes(
      'className="mb-1 mt-4 flex items-center justify-between rounded-[10px] border border-[#DCEEE9] bg-[#F2FAF8] px-3.5 py-3"'
    ),
    "The estimate must remain the pinned compact horizontal result row"
  );
  assert.ok(modalSource.includes('aria-live="polite"'));
  assert.match(modalSource, />\s*\/ mo\s*</);
  assert.ok(
    modalSource.includes(
      'className="mt-4 flex items-center justify-end gap-2 border-t border-[#F1F4F7] px-5 py-4"'
    ),
    "The footer must preserve the pinned divider and spacing"
  );
  assert.ok(
    modalSource.includes('"cursor-not-allowed bg-[#B6C2CD]"'),
    "The disabled Promote action must preserve the pinned treatment"
  );
  for (const callerPath of [
    "app/dashboard/applications/[id]/application-detail-workspace.tsx",
    "app/dashboard/applications/applications-operational-queue.tsx"
  ]) {
    const callerSource = readFileSync(resolve(process.cwd(), callerPath), "utf8");
    assert.match(callerSource, /<PromoteToMerchantModal/);
    assert.match(callerSource, /promoteApplicationToMerchantAction\(\{/);
    assert.match(callerSource, /if \(result\.errorCode\)/);
    assert.match(callerSource, /router\.push\(result\.merchantPath\)/);
  }
  const detailCallerSource = readFileSync(
    resolve(
      process.cwd(),
      "app/dashboard/applications/[id]/application-detail-workspace.tsx"
    ),
    "utf8"
  );
  assert.match(
    detailCallerSource,
    /promotionEligibility\.state === "available" \? \(/
  );
  assert.doesNotMatch(
    detailCallerSource,
    /promotionEligibility\.state !== "hidden" \? \(/
  );
  assert.ok(
    detailCallerSource.includes(
      'className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC] disabled:pointer-events-none disabled:opacity-50"'
    ),
    "The detail Promote action must preserve the pinned white bordered treatment"
  );
  assert.ok(
    detailCallerSource.includes(
      '<Store className="size-3.5 text-[#0F766E]" strokeWidth={2} />'
    ),
    "The detail Promote action must preserve the pinned teal icon treatment"
  );
  const listCallerSource = readFileSync(
    resolve(
      process.cwd(),
      "app/dashboard/applications/applications-operational-queue.tsx"
    ),
    "utf8"
  );
  assert.match(
    listCallerSource,
    /app\.canPromoteApplications &&\s+!app\.merchantPath &&\s+!app\.promoteDisabledReason/
  );

  console.log("Application promotion contract checks passed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
