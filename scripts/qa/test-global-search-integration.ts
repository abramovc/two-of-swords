import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { eq, inArray, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import { getMerchantDetailForAppContext, listMerchantRowsForAppContext } from "@/modules/merchants/queries";
import { writeMerchantOperation } from "@/modules/merchants/operations-write";
import type { MerchantOperationInput } from "@/modules/merchants/operations";
import type { AppContext } from "@/lib/visibility";
import {
  applications,
  documentRequestRows,
  earningsPayees,
  merchants,
  onlineApplicationForms,
  opportunities,
  organizationMemberships,
  organizations,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import {
  escapeGlobalSearchLikePattern,
  searchGlobalSearch,
  type GlobalSearchContext
} from "@/modules/global-search/queries";
import {
  GLOBAL_SEARCH_RESULT_LIMIT,
  GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE,
  GLOBAL_SEARCH_TYPE_ORDER,
  isGlobalSearchResponse,
  type GlobalSearchResult,
  type GlobalSearchType
} from "@/modules/global-search/types";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";
import { verifyOpportunitySearchIdentity } from "./global-search-opportunity-identity";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const adminId = randomUUID();
const ownerId = randomUUID();
const assigneeId = randomUUID();
const unrelatedId = randomUUID();
const crossOrgAdminId = randomUUID();
const membershipUserId = randomUUID();
const allUserIds = [
  adminId,
  ownerId,
  assigneeId,
  unrelatedId,
  crossOrgAdminId,
  membershipUserId
];

// These pre-Partner fixtures intentionally match the original five entities.
const originalSearchTypes: GlobalSearchType[] = ["application", "merchant", "document", "form", "opportunity"];

const ownerNeedle = `owner-${runId}`;
const assigneeNeedle = `assignee-${runId}`;
const unrelatedNeedle = `unrelated-${runId}`;
const crossOrgNeedle = `cross-${runId}`;
const limitNeedle = `limit-${runId}`;
const sessionNeedle = `session-${runId}`;
const requestNeedle = `request-${runId}`;
const requestFileNeedle = `request-file-${runId}`;
const archivedApplicationNeedle = `archived-app-${runId}`;
const archivedFormNeedle = `archived-form-${runId}`;
const staleNeedle = `stale-${runId}`;
const membershipNeedle = `membership-${runId}`;
const sensitiveSentinels = [
  `ssn-${randomUUID()}`,
  `routing-${randomUUID()}`,
  `storage-${randomUUID()}`,
  `token-${randomUUID()}`,
  `internal-${randomUUID()}`
];

function context({
  userId,
  organizationId = organizationAId,
  role
}: {
  userId: string;
  organizationId?: string;
  role: "admin" | "standard";
}): GlobalSearchContext {
  return {
    user: { id: userId },
    organization: { id: organizationId },
    membership: { role }
  };
}

function resultsOfType(results: GlobalSearchResult[], type: GlobalSearchType) {
  return results.filter((result) => result.type === type);
}

function assertExactDto(results: GlobalSearchResult[]) {
  for (const result of results) {
    assert.deepEqual(Object.keys(result).sort(), [
      "destination",
      "id",
      "meta",
      "title",
      "type"
    ]);
  }
}

function assertTypes(results: GlobalSearchResult[], expected: GlobalSearchType[]) {
  assert.deepEqual(
    Array.from(new Set(results.map((result) => result.type))),
    expected
  );
}

function runStaticContractChecks() {
  assert.equal(escapeGlobalSearchLikePattern("50%_off\\sale"), "50\\%\\_off\\\\sale");
  assert.equal(GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE, 5);
  assert.equal(GLOBAL_SEARCH_RESULT_LIMIT, 30);
  assert.deepEqual(GLOBAL_SEARCH_TYPE_ORDER, [
    "application",
    "merchant",
    "document",
    "form",
    "opportunity",
    "partner"
  ]);
  assert.equal(isGlobalSearchResponse({ results: [] }), true);
  assert.equal(
    isGlobalSearchResponse({
      results: [
        {
          id: "one",
          type: "application",
          title: "One",
          meta: "Safe",
          destination: "/applications/one",
          leaked: sensitiveSentinels[0]
        }
      ]
    }),
    false
  );
  assert.equal(
    isGlobalSearchResponse({
      results: Array.from({ length: GLOBAL_SEARCH_RESULT_LIMIT + 1 }, (_, index) => ({
        id: String(index),
        type: "application",
        title: "Application",
        meta: "Safe",
        destination: `/applications/${index}`
      }))
    }),
    false
  );
}

async function runQueryCompositionChecks() {
  const dialect = new PgDialect();
  const queries: ReturnType<PgDialect["sqlToQuery"]>[] = [];
  const id = randomUUID();
  const db = { execute: async (statement: SQL) => {
    const query = dialect.sqlToQuery(statement);
    queries.push(query);
    return { rows: query.sql.includes("from opportunities opportunity") ? [{
      id, title: "Synthetic opportunity", status: "application_created", archived: true,
      ownerUserId: ownerId, ownerName: "Global Owner", ownerEmail: "owner@example.test"
    }] : [] };
  } } as unknown as ReturnType<typeof getDb>;
  const results = await searchGlobalSearch({ db, appContext: context({ userId: ownerId, role: "standard" }), query: "50%_off\\sale" });
  assert.equal(queries.length, 6);
  const opportunityQuery = queries[4];
  assert.ok(opportunityQuery.params.includes("%50\\%\\_off\\\\sale%"));
  assert.equal(opportunityQuery.params.at(-1), 5);
  assert.deepEqual(results, [{ id, type: "opportunity", title: "Synthetic opportunity",
    meta: `Application created · Archived · Owner Global Owner · ID ${id.slice(0, 8)}`,
    destination: `/opportunities/${id}` }]);
  assert.equal(isGlobalSearchResponse({ results: Array.from({ length: GLOBAL_SEARCH_RESULT_LIMIT }, () => results[0]) }), true);
  console.log("Global Search query composition/DTO checks passed with synthetic returned rows; SQL execution and authorization not proved.");
}

async function runDatabaseIntegration() {
  const databaseUrl = process.env.GLOBAL_SEARCH_INTEGRATION_DATABASE_URL;
  const dedicatedDevelopmentDatabaseUrl =
    databaseUrl ?? process.env.FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL;
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:
      dedicatedDevelopmentDatabaseUrl
  });

  console.log(
    `Global Search integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );

  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();
  const now = Date.now();
  const ownerMerchantId = randomUUID();
  const assigneeMerchantId = randomUUID();
  const unrelatedMerchantId = randomUUID();
  const crossOrgMerchantId = randomUUID();
  const archivedMerchantId = randomUUID();
  const staleMerchantId = randomUUID();
  const ownerApplicationId = randomUUID();
  const assigneeApplicationId = randomUUID();
  const unrelatedApplicationId = randomUUID();
  const crossOrgApplicationId = randomUUID();
  const archivedApplicationId = randomUUID();
  const staleApplicationId = randomUUID();
  const ownerFormId = randomUUID();
  const assigneeFormId = randomUUID();
  const unrelatedFormId = randomUUID();
  const crossOrgFormId = randomUUID();
  const archivedFormId = randomUUID();
  const staleFormId = randomUUID();
  const ownerSessionId = randomUUID();
  const ownerRequestId = randomUUID();
  const requestFileRowId = randomUUID();
  const capApplicationIds = Array.from({ length: 7 }, () => randomUUID());
  const capMerchantIds = Array.from({ length: 7 }, () => randomUUID());
  const capFormIds = Array.from({ length: 7 }, () => randomUUID());
  const ownerOpportunityId = randomUUID();
  const staleOpportunityId = randomUUID();
  const capPartnerIds = Array.from({ length: 7 }, () => randomUUID());
  const foreignPartnerId = randomUUID();
  const capOpportunityIds = Array.from({ length: 7 }, () => randomUUID());
  const createdOrganizationIds = [organizationAId, organizationBId];

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: `Global Search QA A ${runId}`,
        slug: `global-search-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: `Global Search QA B ${runId}`,
        slug: `global-search-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values([
      { id: adminId, email: `global-admin-${runId}@example.test`, name: "Global Admin" },
      { id: ownerId, email: `global-owner-${runId}@example.test`, name: "Global Owner", clerkUserId: `939-search-${runId}` },
      { id: assigneeId, email: `global-assignee-${runId}@example.test`, name: "Global Assignee" },
      { id: unrelatedId, email: `global-unrelated-${runId}@example.test`, name: "Global Unrelated" },
      { id: crossOrgAdminId, email: `global-cross-${runId}@example.test`, name: "Global Cross Admin" },
      { id: membershipUserId, email: `global-membership-${runId}@example.test`, name: "Opportunity Member" }
    ]);
    await db.insert(organizationMemberships).values([
      { organizationId: organizationAId, userId: adminId, role: "admin", status: "active" },
      { organizationId: organizationAId, userId: ownerId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: assigneeId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: unrelatedId, role: "standard", status: "active" },
      { organizationId: organizationBId, userId: crossOrgAdminId, role: "admin", status: "active" },
      { organizationId: organizationAId, userId: membershipUserId, role: "standard", status: "active" }
    ]);

    await db.insert(merchants).values([
      { id: ownerMerchantId, organizationId: organizationAId, legalName: `${ownerNeedle} Merchant`, businessEmail: `${ownerNeedle}@example.test` },
      { id: assigneeMerchantId, organizationId: organizationAId, legalName: `${assigneeNeedle} Merchant` },
      { id: unrelatedMerchantId, organizationId: organizationAId, legalName: `${unrelatedNeedle} Merchant` },
      { id: crossOrgMerchantId, organizationId: organizationBId, legalName: `${crossOrgNeedle} Merchant` },
      { id: archivedMerchantId, organizationId: organizationAId, legalName: `${archivedApplicationNeedle} Merchant` },
      { id: staleMerchantId, organizationId: organizationAId, legalName: `${staleNeedle} Merchant` },
      ...capMerchantIds.map((id, index) => ({
        id,
        organizationId: organizationAId,
        legalName: `${limitNeedle} Merchant ${index}`,
        updatedAt: new Date(now + index * 1_000)
      }))
    ]);

    await db.insert(applications).values([
      {
        id: ownerApplicationId,
        organizationId: organizationAId,
        merchantId: ownerMerchantId,
        createdByUserId: adminId,
        ownerUserId: ownerId,
        assigneeUserId: ownerId,
        externalReference: `OWNER-${runId}`,
        draftData: {
          business: { legalName: `${ownerNeedle} Draft` },
          ssn: sensitiveSentinels[0],
          routingNumber: sensitiveSentinels[1]
        }
      },
      {
        id: assigneeApplicationId,
        organizationId: organizationAId,
        merchantId: assigneeMerchantId,
        createdByUserId: adminId,
        ownerUserId: unrelatedId,
        assigneeUserId: assigneeId,
        draftData: { business: { dba: `${assigneeNeedle} Draft` } }
      },
      {
        id: unrelatedApplicationId,
        organizationId: organizationAId,
        merchantId: unrelatedMerchantId,
        createdByUserId: adminId,
        ownerUserId: unrelatedId,
        assigneeUserId: unrelatedId,
        draftData: { business: { legalName: `${unrelatedNeedle} Draft` } }
      },
      {
        id: crossOrgApplicationId,
        organizationId: organizationBId,
        merchantId: crossOrgMerchantId,
        createdByUserId: crossOrgAdminId,
        ownerUserId: crossOrgAdminId,
        assigneeUserId: crossOrgAdminId,
        draftData: { business: { legalName: `${crossOrgNeedle} Draft` } }
      },
      {
        id: archivedApplicationId,
        organizationId: organizationAId,
        merchantId: archivedMerchantId,
        createdByUserId: adminId,
        ownerUserId: ownerId,
        assigneeUserId: ownerId,
        archivedAt: new Date(now),
        draftData: { business: { legalName: `${archivedApplicationNeedle} Draft` } }
      },
      {
        id: staleApplicationId,
        organizationId: organizationAId,
        merchantId: staleMerchantId,
        createdByUserId: adminId,
        ownerUserId: ownerId,
        assigneeUserId: ownerId,
        draftData: { business: { legalName: `${staleNeedle} Draft` } }
      },
      ...capApplicationIds.map((id, index) => ({
        id,
        organizationId: organizationAId,
        merchantId: capMerchantIds[index],
        createdByUserId: adminId,
        ownerUserId: index === 0 ? ownerId : unrelatedId,
        assigneeUserId: index === 0 ? ownerId : unrelatedId,
        externalReference: `${limitNeedle}-${index}`,
        draftData: { business: { legalName: `${limitNeedle} Application ${index}` } },
        updatedAt: new Date(now + index * 1_000)
      }))
    ]);

    await db.insert(onlineApplicationForms).values([
      {
        id: ownerFormId,
        organizationId: organizationAId,
        createdByUserId: ownerId,
        assignedAgentUserId: ownerId,
        name: `${ownerNeedle} Form`,
        slug: `${ownerNeedle}-form`,
        internalDescription: sensitiveSentinels[4]
      },
      {
        id: assigneeFormId,
        organizationId: organizationAId,
        createdByUserId: unrelatedId,
        assignedAgentUserId: assigneeId,
        name: `${assigneeNeedle} Form`,
        slug: `${assigneeNeedle}-form`
      },
      {
        id: unrelatedFormId,
        organizationId: organizationAId,
        createdByUserId: unrelatedId,
        assignedAgentUserId: unrelatedId,
        name: `${unrelatedNeedle} Form`,
        slug: `${unrelatedNeedle}-form`
      },
      {
        id: crossOrgFormId,
        organizationId: organizationBId,
        createdByUserId: crossOrgAdminId,
        assignedAgentUserId: crossOrgAdminId,
        name: `${crossOrgNeedle} Form`,
        slug: `${crossOrgNeedle}-form`
      },
      {
        id: archivedFormId,
        organizationId: organizationAId,
        createdByUserId: ownerId,
        assignedAgentUserId: ownerId,
        name: `${archivedFormNeedle} Form`,
        slug: `${archivedFormNeedle}-form`,
        status: "archived",
        archivedAt: new Date(now)
      },
      {
        id: staleFormId,
        organizationId: organizationAId,
        createdByUserId: ownerId,
        assignedAgentUserId: ownerId,
        name: `${staleNeedle} Form`,
        slug: `${staleNeedle}-form`
      },
      ...capFormIds.map((id, index) => ({
        id,
        organizationId: organizationAId,
        createdByUserId: index === 0 ? ownerId : unrelatedId,
        assignedAgentUserId: index === 0 ? ownerId : unrelatedId,
        name: `${limitNeedle} Form ${index}`,
        slug: `${limitNeedle}-form-${index}`,
        updatedAt: new Date(now + index * 1_000)
      }))
    ]);

    await db.insert(publicSubmissionSessions).values({
      id: ownerSessionId,
      organizationId: organizationAId,
      convertedApplicationId: ownerApplicationId,
      status: "submitted",
      sessionTokenHash: sensitiveSentinels[3],
      email: `${ownerNeedle}-public@example.test`,
      autosaveData: {
        business: { legalName: `${ownerNeedle} Public` },
        bank: { routingNumber: sensitiveSentinels[1] }
      }
    });
    await db.insert(documentRequestRows).values([
      {
        id: ownerRequestId,
        organizationId: organizationAId,
        scopeType: "application",
        scopeId: ownerApplicationId,
        applicationId: ownerApplicationId,
        requestKey: `request-${runId}`,
        label: `${requestNeedle} Bank verification`,
        requirementLevel: "requested",
        source: "agent_added"
      },
      {
        id: requestFileRowId,
        organizationId: organizationAId,
        scopeType: "public_submission_session",
        scopeId: ownerSessionId,
        publicSubmissionSessionId: ownerSessionId,
        requestKey: `request-file-${runId}`,
        label: `${requestFileNeedle} Supporting document`,
        requirementLevel: "requested",
        source: "agent_added"
      }
    ]);

    const uploadedAt = new Date(now);
    await db.insert(publicSubmissionDocuments).values([
      {
        organizationId: organizationAId,
        applicationId: ownerApplicationId,
        requirementKey: `owner-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${ownerNeedle}-statement.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: sensitiveSentinels[2],
        uploadedAt
      },
      {
        organizationId: organizationAId,
        publicSubmissionSessionId: ownerSessionId,
        requirementKey: `session-${runId}`,
        documentType: "voided_check",
        safeDisplayFilename: `${sessionNeedle}-check.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/session.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationAId,
        publicSubmissionSessionId: ownerSessionId,
        documentRequestRowId: requestFileRowId,
        requirementKey: `request-file-${runId}`,
        documentType: "supporting_document",
        safeDisplayFilename: `${requestFileNeedle}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/request-file.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationAId,
        applicationId: assigneeApplicationId,
        requirementKey: `assignee-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${assigneeNeedle}-statement.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/assignee.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationAId,
        applicationId: unrelatedApplicationId,
        requirementKey: `unrelated-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${unrelatedNeedle}-statement.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/unrelated.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationBId,
        applicationId: crossOrgApplicationId,
        requirementKey: `cross-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${crossOrgNeedle}-statement.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/cross.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationAId,
        applicationId: archivedApplicationId,
        requirementKey: `archived-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${archivedApplicationNeedle}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/archived.pdf`,
        uploadedAt
      },
      {
        organizationId: organizationAId,
        applicationId: staleApplicationId,
        requirementKey: `stale-${runId}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${staleNeedle}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/stale.pdf`,
        uploadedAt
      },
      ...capApplicationIds.map((applicationId, index) => ({
        organizationId: organizationAId,
        applicationId,
        requirementKey: `${limitNeedle}-${index}`,
        documentType: "bank_statement",
        safeDisplayFilename: `${limitNeedle}-${index}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 128,
        storageKey: `qa/${runId}/limit-${index}.pdf`,
        uploadedAt,
        updatedAt: new Date(now + index * 1_000)
      }))
    ]);

    await db.insert(opportunities).values([
      { id: ownerOpportunityId, organizationId: organizationAId, createdByUserId: adminId,
        ownerUserId: ownerId, assigneeUserId: null, intake: { business_legal_name: `${ownerNeedle} Opportunity` } },
      { id: randomUUID(), organizationId: organizationAId, createdByUserId: adminId,
        ownerUserId: null, assigneeUserId: assigneeId, intake: { business_legal_name: `${assigneeNeedle} Opportunity` } },
      { id: randomUUID(), organizationId: organizationAId, createdByUserId: adminId,
        ownerUserId: unrelatedId, assigneeUserId: unrelatedId, intake: { business_legal_name: `${unrelatedNeedle} Opportunity` } },
      { id: randomUUID(), organizationId: organizationBId, createdByUserId: crossOrgAdminId,
        ownerUserId: crossOrgAdminId, assigneeUserId: null, intake: { business_legal_name: `${crossOrgNeedle} Opportunity` } },
      { id: staleOpportunityId, organizationId: organizationAId, createdByUserId: ownerId,
        ownerUserId: ownerId, assigneeUserId: ownerId, intake: { business_legal_name: `${staleNeedle} Opportunity` } },
      { id: randomUUID(), organizationId: organizationAId, createdByUserId: membershipUserId,
        ownerUserId: membershipUserId, assigneeUserId: null, intake: { business_legal_name: `${membershipNeedle} Opportunity` } },
      ...capOpportunityIds.map((id, index) => ({
        id, organizationId: organizationAId, createdByUserId: adminId,
        ownerUserId: index === 0 ? ownerId : unrelatedId, assigneeUserId: null,
        intake: { business_legal_name: `${limitNeedle} Opportunity ${index}` },
        updatedAt: new Date(now + index * 1_000)
      }))
    ].map((record) => ({ ...record, startOperationId: randomUUID() })));

    await db.insert(earningsPayees).values([
      ...capPartnerIds.map((id, index) => ({
        id, organizationId: organizationAId, kind: "agent", name: `${limitNeedle} Partner ${index}`,
        email: `partner-${index}-${runId}@example.test`,
        userId: index === 0 ? ownerId : null,
        userLinkEvidence: index === 0 ? { source: "synthetic verified-local search fixture" } : null,
      })),
      { id: foreignPartnerId, organizationId: organizationBId, kind: "referral", name: `${limitNeedle} Foreign Partner` },
    ]);

    const adminContext = context({ userId: adminId, role: "admin" });
    const ownerContext = context({ userId: ownerId, role: "standard" });
    const assigneeContext = context({ userId: assigneeId, role: "standard" });
    const unrelatedContext = context({ userId: unrelatedId, role: "standard" });
    const crossAdminContext = context({
      userId: crossOrgAdminId,
      organizationId: organizationBId,
      role: "admin"
    });

    // Real writers + real list/detail readers catch SQL correlation errors that
    // adapter tests cannot. Other-field edits/no-ops must not move Since values.
    const operationActor = { organizationId: organizationAId, userId: adminId };
    const operationInput: MerchantOperationInput = { merchantId: ownerMerchantId, field: "status", value: "live", expectedRevision: 0 };
    for (const change of [operationInput, { ...operationInput, field: "waitingOn" as const, value: null, expectedRevision: 1 }, { ...operationInput, field: "assigneeUserId" as const, value: assigneeId, expectedRevision: 2 }]) {
      assert.deepEqual(await writeMerchantOperation(operationActor, change), { ok: true, changed: true });
    }
    const readOperations = async () => {
      const detail = await getMerchantDetailForAppContext({ merchantId: ownerMerchantId, appContext: ownerContext as AppContext });
      const list = (await listMerchantRowsForAppContext(ownerContext as AppContext)).find(row => row.id === ownerMerchantId);
      assert.ok(detail && list);
      for (const field of ["statusSince", "waitingSince", "assigneeSince"] as const) {
        assert.ok(detail.operations[field] instanceof Date, `${field} must resolve actual history`);
        assert.equal(list.operations[field]?.getTime(), detail.operations[field]?.getTime());
      }
      return [detail.operations.statusSince, detail.operations.waitingSince, detail.operations.assigneeSince];
    };
    const since = await readOperations();
    assert.deepEqual(await writeMerchantOperation(operationActor, { ...operationInput, expectedRevision: 3 }), { ok: true, changed: false });
    assert.deepEqual(await writeMerchantOperation(operationActor, { ...operationInput, field: "mid", value: "000000000012", expectedRevision: 3 }), { ok: true, changed: true });
    assert.deepEqual(await readOperations(), since, "no-op and MID edit preserve field-specific Since");

    const ownerResults = await searchGlobalSearch({ appContext: ownerContext, query: ownerNeedle });
    const assigneeResults = await searchGlobalSearch({ appContext: assigneeContext, query: assigneeNeedle });
    const adminResults = await searchGlobalSearch({ appContext: adminContext, query: unrelatedNeedle });
    assertTypes(ownerResults, originalSearchTypes);
    assertTypes(assigneeResults, originalSearchTypes);
    assertTypes(adminResults, originalSearchTypes);
    assert.equal((await searchGlobalSearch({ appContext: unrelatedContext, query: ownerNeedle })).length, 0);
    assert.equal((await searchGlobalSearch({ appContext: adminContext, query: crossOrgNeedle })).length, 0);
    assertTypes(
      await searchGlobalSearch({ appContext: crossAdminContext, query: crossOrgNeedle }),
      originalSearchTypes
    );

    assert.equal(resultsOfType(ownerResults, "merchant")[0]?.id, ownerMerchantId);
    assert.equal(resultsOfType(ownerResults, "document")[0]?.id, ownerApplicationId);
    assert.equal(resultsOfType(ownerResults, "form")[0]?.destination, `/online-forms/${ownerFormId}`);
    assert.equal(resultsOfType(ownerResults, "document")[0]?.destination, `/documents/${ownerApplicationId}`);
    assert.equal(resultsOfType(ownerResults, "opportunity")[0]?.destination, `/opportunities/${ownerOpportunityId}`);
    assert.equal(ownerResults.some((result) => result.destination.startsWith("/forms/")), false);

    for (const linkageNeedle of [sessionNeedle, requestNeedle, requestFileNeedle]) {
      const linkageResults = await searchGlobalSearch({ appContext: ownerContext, query: linkageNeedle });
      assert.equal(resultsOfType(linkageResults, "document")[0]?.id, ownerApplicationId);
      assert.equal(resultsOfType(linkageResults, "document").length, 1);
    }

    const archivedAppResults = await searchGlobalSearch({ appContext: adminContext, query: archivedApplicationNeedle });
    assert.equal(resultsOfType(archivedAppResults, "application").length, 0);
    assert.equal(resultsOfType(archivedAppResults, "document").length, 0);
    assert.equal(resultsOfType(archivedAppResults, "merchant").length, 1);
    for (const independentContext of [ownerContext, assigneeContext]) {
      // The archived source's Owner inherits Merchant ownership; Admin assignment
      // creates an independent Assignee without granting source content access.
      await db.update(merchants).set({ assigneeUserId: assigneeId }).where(eq(merchants.id, archivedMerchantId));
      const results = await searchGlobalSearch({ appContext: independentContext, query: archivedApplicationNeedle });
      assert.equal(resultsOfType(results, "merchant")[0]?.id, archivedMerchantId);
      assert.match(resultsOfType(results, "merchant")[0]?.meta ?? "", /0 applications/);
      assert.equal(resultsOfType(results, "application").length, 0);
      assert.equal(resultsOfType(results, "document").length, 0);
    }
    assert.equal((await searchGlobalSearch({ appContext: unrelatedContext, query: archivedApplicationNeedle })).length, 0);
    assert.equal((await searchGlobalSearch({ appContext: crossAdminContext, query: archivedApplicationNeedle })).length, 0);
    const archivedFormResults = await searchGlobalSearch({ appContext: ownerContext, query: archivedFormNeedle });
    assert.equal(resultsOfType(archivedFormResults, "form")[0]?.id, archivedFormId);
    assert.match(resultsOfType(archivedFormResults, "form")[0]?.meta ?? "", /Archived/);

    const limitAdminResults = await searchGlobalSearch({ appContext: adminContext, query: limitNeedle });
    assert.equal(limitAdminResults.length, 30);
    for (const type of GLOBAL_SEARCH_TYPE_ORDER) {
      assert.equal(resultsOfType(limitAdminResults, type).length, 5);
    }
    assertTypes(limitAdminResults, [...GLOBAL_SEARCH_TYPE_ORDER]);

    const limitOwnerResults = await searchGlobalSearch({ appContext: ownerContext, query: limitNeedle });
    assert.equal(limitOwnerResults.length, 6);
    assertTypes(limitOwnerResults, [...GLOBAL_SEARCH_TYPE_ORDER]);
    assert.equal(resultsOfType(limitOwnerResults, "application")[0]?.id, capApplicationIds[0]);
    assert.equal(resultsOfType(limitOwnerResults, "merchant")[0]?.id, capMerchantIds[0]);
    assert.equal(resultsOfType(limitOwnerResults, "document")[0]?.id, capApplicationIds[0]);
    assert.equal(resultsOfType(limitOwnerResults, "form")[0]?.id, capFormIds[0]);
    assert.equal(resultsOfType(limitOwnerResults, "opportunity")[0]?.id, capOpportunityIds[0]);

    assert.equal(resultsOfType(limitOwnerResults, "partner")[0]?.id, capPartnerIds[0]);
    assert.equal(resultsOfType(limitOwnerResults, "partner")[0]?.destination, `/partners/${capPartnerIds[0]}`);
    assert.equal(resultsOfType(await searchGlobalSearch({ appContext: assigneeContext, query: limitNeedle }), "partner").length, 0);
    assert.deepEqual(resultsOfType(await searchGlobalSearch({ appContext: crossAdminContext, query: limitNeedle }), "partner").map(p => p.id), [foreignPartnerId]);
    await db.update(earningsPayees).set({ userId: null, userLinkEvidence: null }).where(eq(earningsPayees.id, capPartnerIds[0]));
    assert.equal(resultsOfType(await searchGlobalSearch({ appContext: ownerContext, query: limitNeedle }), "partner").length, 0, "Unlink revokes Partner search without changing other entity access");

    const allProofResults = [
      ...ownerResults,
      ...assigneeResults,
      ...adminResults,
      ...limitAdminResults
    ];
    assertExactDto(allProofResults);
    assert.equal(isGlobalSearchResponse({ results: ownerResults }), true);
    const serializedResults = JSON.stringify(allProofResults);
    for (const sentinel of sensitiveSentinels) {
      assert.equal(serializedResults.includes(sentinel), false);
    }

    assertTypes(
      await searchGlobalSearch({ appContext: ownerContext, query: staleNeedle }),
      originalSearchTypes
    );
    await db
      .update(applications)
      .set({ ownerUserId: unrelatedId, assigneeUserId: unrelatedId })
      .where(eq(applications.id, staleApplicationId));
    await db
      .update(onlineApplicationForms)
      .set({ createdByUserId: unrelatedId, assignedAgentUserId: unrelatedId })
      .where(eq(onlineApplicationForms.id, staleFormId));
    await db.update(opportunities).set({ ownerUserId: unrelatedId, assigneeUserId: unrelatedId })
      .where(eq(opportunities.id, staleOpportunityId));
    const durableMerchantResults = await searchGlobalSearch({ appContext: ownerContext, query: staleNeedle });
    assertTypes(durableMerchantResults, ["merchant"]);
    assert.match(durableMerchantResults[0].meta, /0 applications/);
    // Source reassignment does not revoke durable Merchant ownership. Separate
    // Admin edits to both Merchant responsibilities do revoke independent access.
    for (const [index, field] of (["ownerUserId", "assigneeUserId"] as const).entries()) {
      assert.deepEqual(await writeMerchantOperation(operationActor, { merchantId: staleMerchantId, field, value: unrelatedId, expectedRevision: index }), { ok: true, changed: true });
    }
    assert.equal(
      (await searchGlobalSearch({ appContext: ownerContext, query: staleNeedle })).length,
      0
    );
    assertTypes(
      await searchGlobalSearch({ appContext: adminContext, query: staleNeedle }),
      originalSearchTypes
    );
    await db
      .update(applications)
      .set({ archivedAt: new Date() })
      .where(eq(applications.id, staleApplicationId));
    await db
      .update(onlineApplicationForms)
      .set({ status: "archived", archivedAt: new Date() })
      .where(eq(onlineApplicationForms.id, staleFormId));
    const staleAfterArchive = await searchGlobalSearch({
      appContext: adminContext,
      query: staleNeedle
    });
    assert.equal(resultsOfType(staleAfterArchive, "application").length, 0);
    assert.equal(resultsOfType(staleAfterArchive, "document").length, 0);
    assert.equal(resultsOfType(staleAfterArchive, "merchant").length, 1);
    assert.equal(resultsOfType(staleAfterArchive, "form").length, 1);

    // Current database membership wins even when the supplied context is stale.
    // Use an Opportunity-only member: Application responsibility forbids disabling
    // the existing owner fixture while its Applications still reference it.
    const membershipContext = context({ userId: membershipUserId, role: "standard" });
    const membershipResults = async () => resultsOfType(await searchGlobalSearch({ appContext: membershipContext, query: membershipNeedle }), "opportunity");
    assert.equal((await membershipResults()).length, 1);
    for (const status of ["invited", "disabled"] as const) {
      await db.update(organizationMemberships).set({ status }).where(eq(organizationMemberships.userId, membershipUserId));
      assert.equal((await membershipResults()).length, 0);
    }
    await db.update(organizationMemberships).set({ status: "active" }).where(eq(organizationMemberships.userId, membershipUserId));
    assert.equal((await membershipResults()).length, 1);
    await db.update(organizationMemberships).set({ role: "standard" }).where(eq(organizationMemberships.userId, adminId));
    assert.equal(resultsOfType(await searchGlobalSearch({ appContext: adminContext, query: unrelatedNeedle }), "opportunity").length, 0,
      "Neither stale Admin context nor creator history grants access");
    await db.update(organizationMemberships).set({ role: "admin" }).where(eq(organizationMemberships.userId, adminId));

    await db.update(opportunities).set({ archivedAt: new Date(), status: "application_created",
      waitingOn: "application", linkedApplicationId: ownerApplicationId }).where(eq(opportunities.id, ownerOpportunityId));
    const archivedOpportunity = resultsOfType(await searchGlobalSearch({ appContext: ownerContext, query: ownerNeedle }), "opportunity")[0];
    assert.equal(archivedOpportunity?.id, ownerOpportunityId);
    assert.match(archivedOpportunity.meta, /Application created · Archived · Owner Global Owner/);
    await verifyOpportunitySearchIdentity(db, ownerContext);

    console.log("Global Search high-risk database integration checks passed.");
  } finally {
    await db.delete(earningsPayees).where(inArray(earningsPayees.organizationId, createdOrganizationIds));
    await db.delete(opportunities).where(inArray(opportunities.organizationId, createdOrganizationIds));
    await db.delete(organizations).where(inArray(organizations.id, createdOrganizationIds));
    await db.delete(users).where(inArray(users.id, allUserIds));

    const [remainingOrganizations, remainingUsers] = await Promise.all([
      db
        .select({ id: organizations.id })
        .from(organizations)
        .where(inArray(organizations.id, createdOrganizationIds)),
      db.select({ id: users.id }).from(users).where(inArray(users.id, allUserIds))
    ]);
    assert.equal(remainingOrganizations.length, 0);
    assert.equal(remainingUsers.length, 0);
    console.log("Global Search integration fixture cleanup verified: zero residue.");
  }
}

async function main() {
  runStaticContractChecks();
  await runQueryCompositionChecks();
  console.log("Global Search static contract checks passed.");

  if (process.env.GLOBAL_SEARCH_INTEGRATION_ALLOW !== "1") {
    console.log(
      "Global Search database integration skipped; set GLOBAL_SEARCH_INTEGRATION_ALLOW=1 with the dedicated Development URL to run it."
    );
    return;
  }

  await runDatabaseIntegration();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
