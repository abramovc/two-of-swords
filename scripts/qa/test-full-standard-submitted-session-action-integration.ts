import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { config } from "dotenv";
import { eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationFinalArtifactVersions,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationResponsibilityHistory,
  applicationSigningCeremonies,
  applicationSigningInputSnapshots,
  applications,
  documentRequestRows,
  documentRequestRounds,
  documentRequestRoundItems,
  publicDocumentUploadLinks,
  individualPacketCompletionLinks,
  operationalEmailNotifications,
  onlineApplicationForms,
  organizationMemberships,
  organizations,
  publicSubmissionBankAccounts,
  publicSubmissionDocuments,
  publicSubmissionOwnerIdentityRecords,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";
import {
  getFiservPricingPayload,
  getInitialFiservPricingValues,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

config({ path: ".env.local" });

const localRequire = createRequire(
  `${process.cwd()}/scripts/qa/submitted-session-action-integration.ts`,
);
const serverOnlyPath = localRequire.resolve("server-only");
localRequire.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
  children: [],
  paths: [],
} as unknown as NodeJS.Module;
Object.assign(globalThis, { AsyncLocalStorage });

const UNAVAILABLE_MESSAGE =
  "This link is no longer available. Contact the person who sent it for help.";
const runId = randomUUID().slice(0, 8);
const organizationId = randomUUID();
const userId = randomUUID();
const protectedDob = "1980-01-02";
const protectedSsn = "123456789";
const protectedRoutingNumber = "021000021";
const protectedAccountNumber = "1234567890";

type SessionTokenModule = {
  generatePublicCompletionLinkToken: () => string;
  generatePublicSessionToken: () => string;
  getPublicSessionCookieName: (slug: string) => string;
  hashPublicCompletionLinkToken: (token: string) => string;
  hashPublicSessionToken: (token: string) => string;
};

type SubmissionActionModule = {
  capturePublicSubmissionSessionEmail: (
    previousState: undefined,
    formData: FormData,
  ) => Promise<{ error: string | null }>;
  savePublicSubmissionSessionBusinessInfo: (
    previousState: undefined,
    formData: FormData,
  ) => Promise<{
    formError: string | null;
    fieldErrors: Record<string, string>;
    saved?: boolean;
  }>;
  submitPublicSubmissionSession: (
    previousState: undefined,
    formData: FormData,
  ) => Promise<{ formError: string | null }>;
  savePublicSubmissionSessionOwnersInfo: (
    previousState: undefined,
    formData: FormData,
  ) => Promise<{
    formError: string | null;
    fieldErrors: Record<string, string>;
  }>;
  savePublicSubmissionSessionProcessingProfile: (
    previousState: undefined,
    formData: FormData,
  ) => Promise<{
    formError: string | null;
    fieldErrors: Record<string, string>;
  }>;
};

type PublicSubmissionQueryModule = {
  getActivePublicSubmissionSessionForSlug: (slug: string) => Promise<unknown>;
};

type ActionInvocation =
  | { state: { formError: string | null }; redirectUrl: null }
  | { state: null; redirectUrl: string };

type ActivePacketSessionReadBarrierContext = {
  activePacketSessionReadCount: number;
  blockAtRead: number;
  reached: () => void;
  release: Promise<void>;
};

const activePacketSessionReadBarrierStorage =
  new AsyncLocalStorage<ActivePacketSessionReadBarrierContext>();

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

function createActivePacketSessionReadBarrier(blockAtRead = 1) {
  const reached = createDeferred();
  const release = createDeferred();

  return {
    context: {
      activePacketSessionReadCount: 0,
      blockAtRead,
      reached: reached.resolve,
      release: release.promise,
    },
    reached: reached.promise,
    release: release.resolve,
  };
}

function isActivePacketSessionRead(body: BodyInit | null | undefined) {
  if (typeof body !== "string") {
    return false;
  }

  let payload: {
    query?: unknown;
    queries?: { query?: unknown }[];
  };

  try {
    payload = JSON.parse(body) as typeof payload;
  } catch {
    return false;
  }

  const queries = Array.isArray(payload.queries)
    ? payload.queries.map((query) => query.query)
    : [payload.query];

  return queries.some(
    (query) =>
      typeof query === "string" &&
      query.includes(
        'from "public_submission_sessions" inner join "individual_packet_completion_links"',
      ) &&
      query.includes('"individual_packet_completion_links"."token_hash"') &&
      query.includes('"public_submission_sessions"."session_token_hash"'),
  );
}

function installActivePacketSessionReadBarrier() {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input, init) => {
    const context = activePacketSessionReadBarrierStorage.getStore();

    if (context && isActivePacketSessionRead(init?.body)) {
      context.activePacketSessionReadCount += 1;

      if (context.activePacketSessionReadCount === context.blockAtRead) {
        context.reached();
        await context.release;
      }
    }

    return originalFetch(input, init);
  }) as typeof globalThis.fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

async function waitForBarrier(reached: Promise<void>) {
  let timeout: NodeJS.Timeout | null = null;

  try {
    await Promise.race([
      reached,
      new Promise<void>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Action did not reach the session re-fetch barrier.")),
          10_000,
        );
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function getDefaultExport<T>(module: unknown): T {
  const candidate = module as { default?: unknown };

  return (candidate.default ?? module) as T;
}

async function runWithRequestContext<T>({
  path,
  cookie,
  task,
}: {
  path: string;
  cookie: string;
  task: () => Promise<T>;
}) {
  const { NextRequest } = localRequire("next/server") as typeof import("next/server");
  const { createRequestStoreForAPI } = localRequire(
    "next/dist/server/async-storage/request-store.js",
  ) as typeof import("next/dist/server/async-storage/request-store.js");
  const { workAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-unit-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-unit-async-storage.external.js");
  const request = new NextRequest(`http://localhost${path}`, {
    headers: { cookie },
  });
  const requestStore = createRequestStoreForAPI(
    request,
    { pathname: path, search: "" },
    { tags: [], expirationsByCacheKind: new Map() },
    undefined,
    undefined,
  );
  const workStore = {
    route: "/forms/packet/[token]",
    page: "/forms/packet/[token]/page",
    isStaticGeneration: false,
    cacheComponentsEnabled: false,
    dev: false,
    incrementalCache: {},
    previouslyRevalidatedTags: [],
    refreshTagsByCacheKind: new Map(),
    shouldTrackFetchMetrics: false,
    buildId: "qa",
    runInCleanSnapshot: <TResult, TArgs extends unknown[]>(
      callback: (...args: TArgs) => TResult,
      ...args: TArgs
    ) => callback(...args),
    afterContext: {},
  } as unknown as Parameters<typeof workAsyncStorage.run>[0];

  return workAsyncStorage.run(workStore, () =>
    workUnitAsyncStorage.run(requestStore, task),
  );
}

async function invokeSubmissionAction({
  slug,
  sessionToken,
  sessionTokens,
  actions,
  readBarrierContext,
}: {
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
  actions: SubmissionActionModule;
  readBarrierContext?: ActivePacketSessionReadBarrierContext;
}): Promise<ActionInvocation> {
  const { isRedirectError } = localRequire(
    "next/dist/client/components/redirect-error.js",
  ) as typeof import("next/dist/client/components/redirect-error.js");
  const { getURLFromRedirectError } = localRequire(
    "next/dist/client/components/redirect.js",
  ) as typeof import("next/dist/client/components/redirect.js");
  const formData = new FormData();
  formData.set("slug", slug);
  formData.set("reviewAcknowledged", "true");
  const path = `/forms/${slug}`;
  const cookie = sessionToken ? `${sessionTokens.getPublicSessionCookieName(slug)}=${sessionToken}` : "";
  const task = () => actions.submitPublicSubmissionSession(undefined, formData);

  try {
    const state = await runWithRequestContext({
      path,
      cookie,
      task: async () => {
        // Match the review form's rendered hidden input, including the current
        // signing write authority. Capture it before the action's race barrier:
        // a competing write must not silently refresh this submitted snapshot.
        const { getActivePublicSubmissionSessionForSlug } = await import("@/modules/online-forms/queries");
        const current = await getActivePublicSubmissionSessionForSlug(slug);
        if (current) formData.set("expectedAutosaveData", JSON.stringify(current.autosaveData));
        return readBarrierContext
          ? activePacketSessionReadBarrierStorage.run(readBarrierContext, task)
          : task();
      },
    });

    return { state, redirectUrl: null };
  } catch (error) {
    if (!isRedirectError(error)) {
      throw error;
    }

    return { state: null, redirectUrl: getURLFromRedirectError(error) };
  }
}

async function invokeOwnerSaveAction({
  slug,
  sessionToken,
  sessionTokens,
  actions,
}: {
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
  actions: SubmissionActionModule;
}) {
  const formData = new FormData();
  formData.set("slug", slug);
  formData.set("firstName", "Updated");
  formData.set("lastName", "Merchant");
  formData.set("email", `updated-owner-${runId}@example.test`);
  formData.set("phone", "5125550199");
  formData.set("homeAddress", "3 QA Way");
  formData.set("city", "Austin");
  formData.set("state", "TX");
  formData.set("zip", "78703");
  formData.set("title", "Chief Executive Officer");
  formData.set("ownershipPct", "100");
  const path = `/forms/${slug}`;
  const cookie = `${sessionTokens.getPublicSessionCookieName(slug)}=${sessionToken}`;

  return runWithRequestContext({
    path,
    cookie,
    task: async () => {
      const { getActivePublicSubmissionSessionForSlug } = await import("@/modules/online-forms/queries");
      const current = await getActivePublicSubmissionSessionForSlug(slug);
      if (current) formData.set("expectedAutosaveData", JSON.stringify(current.autosaveData));
      return actions.savePublicSubmissionSessionOwnersInfo(undefined, formData);
    },
  });
}

function getReusableActionContext({
  slug,
  sessionToken,
  sessionTokens,
}: {
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
}) {
  return {
    path: `/forms/${slug}`,
    cookie: `${sessionTokens.getPublicSessionCookieName(slug)}=${sessionToken}`,
  };
}

async function invokeReusableRead({
  slug,
  sessionToken,
  sessionTokens,
  queries,
}: {
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
  queries: PublicSubmissionQueryModule;
}) {
  return runWithRequestContext({
    ...getReusableActionContext({ slug, sessionToken, sessionTokens }),
    task: () => queries.getActivePublicSubmissionSessionForSlug(slug),
  });
}

async function invokeReusableSave({
  kind,
  slug,
  sessionToken,
  sessionTokens,
  actions,
}: {
  kind: "business" | "owner" | "processing";
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
  actions: SubmissionActionModule;
}) {
  const formData = new FormData();
  formData.set("slug", slug);

  if (kind === "business") {
    for (const [field, value] of Object.entries({
      legalName: `Reusable lineage QA ${runId}`,
      dba: "Reusable QA",
      taxId: "123456789",
      businessStartDate: "2020-01-01",
      industry: "5812",
      businessEmail: `reusable-${runId}@example.test`,
      phone: "5125550100",
      website: "https://example.test",
      companyStructure: "LLC",
      stateFiled: "TX",
      productsServicesSold: "Synthetic QA services",
      hasAdditionalOwners25Pct: "No",
      businessAddressStreet: "1 QA Way",
      businessAddressCity: "Austin",
      businessAddressState: "TX",
      businessAddressZip: "78701",
      legalAddressSameAsBusiness: "true",
    })) {
      formData.set(field, value);
    }
  }

  return runWithRequestContext({
    ...getReusableActionContext({ slug, sessionToken, sessionTokens }),
    task: () =>
      kind === "business"
        ? actions.savePublicSubmissionSessionBusinessInfo(undefined, formData)
        : kind === "owner"
          ? actions.savePublicSubmissionSessionOwnersInfo(undefined, formData)
          : actions.savePublicSubmissionSessionProcessingProfile(
              undefined,
              formData,
            ),
  });
}

async function invokeReusableEmailCapture({
  slug,
  sessionToken,
  sessionTokens,
  actions,
}: {
  slug: string;
  sessionToken: string;
  sessionTokens: SessionTokenModule;
  actions: SubmissionActionModule;
}): Promise<ActionInvocation | { state: { error: string | null }; redirectUrl: null }> {
  const formData = new FormData();
  formData.set("slug", slug);
  formData.set("email", `capture-${runId}@example.test`);
  const context = getReusableActionContext({
    slug,
    sessionToken,
    sessionTokens,
  });
  const { isRedirectError } = localRequire(
    "next/dist/client/components/redirect-error.js",
  ) as typeof import("next/dist/client/components/redirect-error.js");
  const { getURLFromRedirectError } = localRequire(
    "next/dist/client/components/redirect.js",
  ) as typeof import("next/dist/client/components/redirect.js");

  try {
    return {
      state: await runWithRequestContext({
        ...context,
        task: () =>
          actions.capturePublicSubmissionSessionEmail(undefined, formData),
      }),
      redirectUrl: null,
    };
  } catch (error) {
    if (!isRedirectError(error)) {
      throw error;
    }

    return { state: null, redirectUrl: getURLFromRedirectError(error) };
  }
}

function contractMarker(version: "legacy" | 2) {
  return version === 2 ? { fiservApplicationFieldContractVersion: 2 } : {};
}

async function createReusableLineageFixture({
  sessionTokens,
  applicationVersion,
  sessionVersion,
  createApplication = true,
  attachApplication = true,
  conflictApplication = false,
}: {
  sessionTokens: SessionTokenModule;
  applicationVersion: "legacy" | 2;
  sessionVersion: "legacy" | 2;
  createApplication?: boolean;
  attachApplication?: boolean;
  conflictApplication?: boolean;
}) {
  const db = getDb();
  const applicationId = randomUUID();
  const onlineFormId = randomUUID();
  const sessionId = randomUUID();
  const sessionToken = sessionTokens.generatePublicSessionToken();
  const slug = `reusable-lineage-${runId}-${sessionId.slice(0, 8)}`;
  const pricing = getFiservPricingPayload(
    "ic_plus",
    getInitialFiservPricingValues("ic_plus", "fiserv_v2"),
    "fiserv_v2",
  );
  const formSnapshot = {
    packetPackage: "fiserv",
    productType: "payment_processing",
    processorTarget: "fiserv",
    signatureRequired: false,
    pricing,
    ...contractMarker(sessionVersion),
  };
  const autosaveData = { ...contractMarker(sessionVersion) };

  await db.insert(onlineApplicationForms).values({
    id: onlineFormId,
    organizationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    name: `Reusable lineage QA ${runId}`,
    slug,
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired: false,
    pricingMode: pricing.pricingMode,
    selectedPricingTemplateKey: pricing.selectedPricingTemplateKey,
    pricingData: pricing.pricingData,
    modifiedFromTemplate: pricing.modifiedFromTemplate,
    status: "published",
    publishedAt: new Date(),
  });
  if (createApplication) {
    await db.insert(applications).values({
      id: applicationId,
      organizationId,
      createdByUserId: userId,
      ownerUserId: userId,
      assigneeUserId: userId,
      productType: "payment_processing",
      processorTarget: "fiserv",
      status: "in_progress",
      statusChangedAt: new Date(),
      externalReference: conflictApplication
        ? `public-session:${sessionId}`
        : `QA-${applicationId}`,
      draftData: { ...contractMarker(applicationVersion) },
    });
  }
  await db.insert(publicSubmissionSessions).values({
    id: sessionId,
    organizationId,
    onlineApplicationFormId: onlineFormId,
    sourceType: "evergreen_online_form",
    status: "email_captured",
    sessionTokenHash: sessionTokens.hashPublicSessionToken(sessionToken),
    tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    email: `reusable-${sessionId}@example.test`,
    formSnapshot,
    autosaveData,
    convertedApplicationId: createApplication && attachApplication ? applicationId : null,
  });

  return { applicationId, sessionId, sessionToken, slug };
}

async function getReusableLineageState({
  applicationId,
  sessionId,
}: {
  applicationId: string;
  sessionId: string;
}) {
  const db = getDb();
  const [application] = await db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [session] = await db
    .select()
    .from(publicSubmissionSessions)
    .where(eq(publicSubmissionSessions.id, sessionId));
  const setups = await db
    .select()
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, applicationId));
  const pricing = await db
    .select()
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, applicationId));

  // Include the entire synthetic organization so an unexpected conversion cannot
  // hide behind a new Application ID or create assignment/history elsewhere.
  const organizationApplications = sortRows(await db.select().from(applications)
    .where(eq(applications.organizationId, organizationId)));
  const responsibilityHistory = sortRows(await db.select().from(applicationResponsibilityHistory)
    .where(eq(applicationResponsibilityHistory.organizationId, organizationId)));
  const organizationSessions = sortRows(await db.select().from(publicSubmissionSessions)
    .where(eq(publicSubmissionSessions.organizationId, organizationId)));
  return { application, session, setups, pricing,
    organizationApplications, responsibilityHistory, organizationSessions };
}

async function createPacket({
  sessionTokens,
  signatureRequired,
  createdFrom,
  currentStatus,
  withSubmittedSibling,
  completeData = false,
  fieldVersion,
}: {
  sessionTokens: SessionTokenModule;
  signatureRequired: boolean;
  createdFrom: "applications_detail" | "applications_new";
  currentStatus: "in_progress" | "submitted" | "converted";
  withSubmittedSibling: boolean;
  completeData?: boolean;
  fieldVersion?: 2;
}) {
  const db = getDb();
  const applicationId = randomUUID();
  const recipientId = randomUUID();
  const linkId = randomUUID();
  const currentSessionId = randomUUID();
  const linkToken = sessionTokens.generatePublicCompletionLinkToken();
  const currentSessionToken = sessionTokens.generatePublicSessionToken();
  const submittedAt = currentStatus === "submitted" ? new Date() : null;
  const fieldContractVersion: "legacy" | 2 | 3 = fieldVersion ?? (createdFrom === "applications_detail" ? 3 : "legacy");
  const pricingContract =
    fieldContractVersion === 3 ? "fiserv_v3" : "fiserv_v2";
  const pricing = getFiservPricingPayload(
    "ic_plus",
    getInitialFiservPricingValues("ic_plus", pricingContract),
    pricingContract,
  );
  const setupSnapshot = {
    sourceType: "individual_packet" as const,
    sourceLabel: "Fiserv packet",
    productType: "payment_processing",
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired,
    ...(fieldContractVersion !== "legacy"
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
    pricing,
    sourceMetadata: {
      createdFrom,
      mode: "individual_packet" as const,
    },
  };
  const sessionEmail = `merchant-${currentSessionId}@example.test`;
  const autosaveDataBase = completeData
    ? {
        business: {
          legalName: `Submitted action QA ${runId}`,
          dba: `Submitted action DBA ${runId}`,
          taxId: "12-3456789",
          businessStartDate: "2020-01-01",
          industry: "5812",
          businessAddress: {
            street: "1 QA Way",
            city: "Austin",
            state: "TX",
            zip: "78701",
          },
          legalAddressSameAsBusiness: true,
          email: sessionEmail,
          phone: "5125550100",
          website: "https://example.test",
          companyStructure: "LLC",
          stateFiled: "TX",
          productsServicesSold: "Synthetic QA goods",
        },
        owners: [
          {
            firstName: "Avery",
            lastName: "Merchant",
            email: sessionEmail,
            phone: "5125550101",
            homeAddress: {
              street: "2 QA Way",
              city: "Austin",
              state: "TX",
              zip: "78702",
            },
            title: "President",
            ownershipPct: "100",
          },
        ],
        ownersMeta: { hasAdditionalOwners25Pct: "No" },
        processing: {
          cardAcceptanceMethod: "in_person_only",
          grossMonthlySalesVolume: "10000",
          averageTicket: "85.25",
          highestTicketAmount: "1000",
          currentlyProcessesCreditCards: false,
          averageTransactionToDeliveryTimeframe: "0-7 days",
          refundPolicyType: "Refund within 30 days",
          saleTransactionMethod: {
            cardPresentSwipedInPerson: "100",
            keyed: "0",
            mailTelephoneOrder: "0",
            internetEcommerce: "0",
          },
        },
      }
    : {
        business: { legalName: `Submitted action QA ${runId}` },
        owners: [
          {
            firstName: "Avery",
            lastName: "Merchant",
            email: sessionEmail,
            title: "President",
          },
        ],
      };
  const autosaveData = {
    ...autosaveDataBase,
    ...(fieldContractVersion !== "legacy"
      ? { fiservApplicationFieldContractVersion: fieldContractVersion }
      : {}),
  };

  await db.insert(applications).values({
    id: applicationId,
    organizationId,
    createdByUserId: userId,
    ownerUserId: userId,
    assigneeUserId: userId,
    productType: "payment_processing",
    processorTarget: "fiserv",
    status: "in_progress",
    statusChangedAt: new Date(),
    externalReference: `QA-${applicationId}`,
    draftData:
      fieldContractVersion === 3
        ? (await import("@/modules/applications/fiserv-current-answers")).getApplicationCurrentAnswers(autosaveData)
        : fieldContractVersion !== "legacy"
        ? { fiservApplicationFieldContractVersion: fieldContractVersion }
        : {},
  });
  await db.insert(applicationPricing).values({
    organizationId,
    applicationId,
    ...pricing,
  });
  await db.insert(applicationRecipients).values({
    id: recipientId,
    organizationId,
    applicationId,
    firstName: "Avery",
    lastName: "Merchant",
    email: sessionEmail,
    sortOrder: 0,
  });
  await db.insert(applicationPacketSetups).values({
    organizationId,
    applicationId,
    packetPackage: "fiserv",
    signatureRequired,
    primarySignerRecipientId: recipientId,
    signerIsOwner: true,
    configuredOwnerCount: 1,
    ownerOneInitializedAt: new Date(),
  });
  await db.insert(individualPacketCompletionLinks).values({
    id: linkId,
    organizationId,
    applicationId,
    createdByUserId: userId,
    assignedAgentUserId: userId,
    tokenHash: sessionTokens.hashPublicCompletionLinkToken(linkToken),
    publicPath: `/forms/packet/${linkToken}`,
    setupSnapshot,
  });
  await db.insert(publicSubmissionSessions).values({
    id: currentSessionId,
    organizationId,
    individualPacketCompletionLinkId: linkId,
    sourceType: "individual_packet",
    status: currentStatus,
    submittedAt,
    sessionTokenHash: sessionTokens.hashPublicSessionToken(currentSessionToken),
    email: sessionEmail,
    firstName: "Avery",
    lastName: "Merchant",
    formSnapshot: setupSnapshot,
    autosaveData: fieldVersion === 2
      ? (await import("@/modules/applications/fiserv-draft")).getFiservDraftData(autosaveData)
      : autosaveData,
  });

  if (completeData) {
    const { upsertPublicSubmissionOwnerIdentityField } = await import(
      "@/modules/online-forms/owner-identity-records"
    );
    const { upsertPublicSubmissionBankAccount } = await import(
      "@/modules/online-forms/bank-account-records"
    );
    const { buildPackageDefaultRows, getRequiredDocumentRequestKeysForPublicSubmission } = await import(
      "@/modules/online-forms/document-request-rows"
    );

    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: currentSessionId,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
      value: protectedDob,
    });
    await upsertPublicSubmissionOwnerIdentityField({
      organizationId,
      publicSubmissionSessionId: currentSessionId,
      ownerIndex: 0,
      fieldKey: "ssn",
      value: protectedSsn,
    });
    await upsertPublicSubmissionBankAccount({
      organizationId,
      publicSubmissionSessionId: currentSessionId,
      accountHolderName: "Avery Merchant",
      bankName: "QA Bank",
      accountType: "checking",
      routingNumber: protectedRoutingNumber,
      accountNumber: protectedAccountNumber,
    });

    // Fixtures own their setup. Historical document readers no longer seed rows.
    await db.insert(documentRequestRows).values(buildPackageDefaultRows({
      organizationId, packetPackage: "fiserv", now: new Date(),
      scope: { scopeType: "public_submission_session", scopeId: currentSessionId,
        publicSubmissionSessionId: currentSessionId, applicationId },
    }));

    const requiredDocumentKeys =
      await getRequiredDocumentRequestKeysForPublicSubmission({
        id: currentSessionId,
        organizationId,
        formSnapshot: setupSnapshot,
      });
    const requestRows = await db
      .select()
      .from(documentRequestRows)
      .where(
        eq(documentRequestRows.publicSubmissionSessionId, currentSessionId),
      );
    const uploadedAt = new Date();

    await db.insert(publicSubmissionDocuments).values(
      requiredDocumentKeys.map((requirementKey) => {
        const requestRow = requestRows.find(
          (row) => row.requestKey === requirementKey,
        );

        assert.ok(requestRow);

        return {
          organizationId,
          publicSubmissionSessionId: currentSessionId,
          documentRequestRowId: requestRow.id,
          applicationId,
          requirementKey,
          documentType: requirementKey,
          safeDisplayFilename: `${requirementKey}.pdf`,
          mimeType: "application/pdf",
          sizeBytes: 1,
          storageProvider: "vercel_blob",
          storageKey: `qa/${runId}/${currentSessionId}/${requirementKey}`,
          status: "uploaded",
          uploadedByType: "merchant" as const,
          uploadedByPublicSessionId: currentSessionId,
          uploadedAt,
        };
      }),
    );
  }

  if (withSubmittedSibling) {
    const siblingId = randomUUID();
    await db.insert(publicSubmissionSessions).values({
      id: siblingId,
      organizationId,
      individualPacketCompletionLinkId: linkId,
      sourceType: "individual_packet",
      status: "submitted",
      submittedAt: new Date(),
      sessionTokenHash: sessionTokens.hashPublicSessionToken(
        sessionTokens.generatePublicSessionToken(),
      ),
      email: `merchant-${siblingId}@example.test`,
      firstName: "Avery",
      lastName: "Merchant",
      formSnapshot: setupSnapshot,
      autosaveData,
    });
  }

  return {
    applicationId,
    linkId,
    linkToken,
    slug: `packet/${linkToken}`,
    currentSessionId,
    currentSessionToken,
  };
}

function sortRows<TRow extends { id: string }>(rows: TRow[]) {
  return [...rows].sort((left, right) => left.id.localeCompare(right.id));
}

async function getDurableState({
  applicationId,
  linkId,
  currentSessionId,
}: {
  applicationId: string;
  linkId: string;
  currentSessionId: string;
}) {
  const db = getDb();
  const [application] = await db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId));
  const [setup] = await db
    .select()
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, applicationId));
  const [link] = await db
    .select()
    .from(individualPacketCompletionLinks)
    .where(eq(individualPacketCompletionLinks.id, linkId));
  const recipients = sortRows(
    await db
      .select()
      .from(applicationRecipients)
      .where(eq(applicationRecipients.applicationId, applicationId)),
  );
  const sessions = sortRows(
    await db
      .select()
      .from(publicSubmissionSessions)
      .where(eq(publicSubmissionSessions.individualPacketCompletionLinkId, linkId)),
  );
  const notifications = sortRows(
    await db
      .select()
      .from(operationalEmailNotifications)
      .where(eq(operationalEmailNotifications.applicationId, applicationId)),
  );
  const ownerIdentityRecords = sortRows(
    await db
      .select()
      .from(publicSubmissionOwnerIdentityRecords)
      .where(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          currentSessionId,
        ),
      ),
  );
  const bankAccounts = sortRows(
    await db
      .select()
      .from(publicSubmissionBankAccounts)
      .where(
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          currentSessionId,
        ),
      ),
  );
  const documents = sortRows(
    await db
      .select()
      .from(publicSubmissionDocuments)
      .where(
        eq(publicSubmissionDocuments.publicSubmissionSessionId, currentSessionId),
      ),
  );
  const documentRequests = sortRows(
    await db
      .select()
      .from(documentRequestRows)
      .where(
        eq(documentRequestRows.publicSubmissionSessionId, currentSessionId),
      ),
  );
  const signingSnapshots = sortRows(
    await db
      .select()
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.applicationId, applicationId)),
  );
  const signingCeremonies = sortRows(
    await db
      .select()
      .from(applicationSigningCeremonies)
      .where(eq(applicationSigningCeremonies.applicationId, applicationId)),
  );
  const artifacts = sortRows(
    await db
      .select()
      .from(applicationFinalArtifactVersions)
      .where(eq(applicationFinalArtifactVersions.applicationId, applicationId)),
  );

  return {
    application,
    setup,
    link,
    recipients,
    sessions,
    notifications,
    ownerIdentityRecords,
    bankAccounts,
    documents,
    documentRequests,
    signingSnapshots,
    signingCeremonies,
    artifacts,
  };
}

function disableSubmissionEmailDelivery() {
  const keys = [
    "RESEND_API_KEY",
    "PAYLINE_EMAIL_FROM",
    "PAYLINE_EMAIL_REPLY_TO",
    "PAYLINE_INTERNAL_NOTIFICATION_TO",
    "APP_BASE_URL",
  ] as const;
  const previous = new Map(
    keys.map((key) => [key, process.env[key]] as const),
  );

  for (const key of keys) {
    delete process.env[key];
  }

  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Full Standard submitted-session action target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`,
  );
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const restoreFetch = installActivePacketSessionReadBarrier();
  const restoreEmailEnvironment = disableSubmissionEmailDelivery();
  const db = getDb();
  const sessionTokens = getDefaultExport<SessionTokenModule>(
    await import("@/modules/online-forms/session-tokens"),
  );
  const actions = getDefaultExport<SubmissionActionModule>(
    await import("@/modules/online-forms/actions"),
  );
  const queries = getDefaultExport<PublicSubmissionQueryModule>(
    await import("@/modules/online-forms/queries"),
  );

  try {
    await db.insert(organizations).values({
      id: organizationId,
      name: "Submitted session action QA",
      slug: `submitted-session-action-qa-${runId}`,
    });
    await db.insert(users).values({
      id: userId,
      name: "Submitted session action QA",
      email: `submitted-session-action-${runId}@example.test`,
    });
    await db.insert(organizationMemberships).values({
      organizationId,
      userId,
      role: "admin",
      status: "active",
    });

    const matchingReusable = await createReusableLineageFixture({
      sessionTokens,
      applicationVersion: 2,
      sessionVersion: 2,
    });
    const matchingReusableBefore = await getReusableLineageState(matchingReusable);
    assert.equal(await invokeReusableRead({ ...matchingReusable, sessionTokens, queries }), null);
    for (const kind of ["business", "owner", "processing"] as const) {
      const result = await invokeReusableSave({ kind, ...matchingReusable, sessionTokens, actions });
      assert.equal(result.formError, UNAVAILABLE_MESSAGE, kind);
      assert.deepEqual(await getReusableLineageState(matchingReusable), matchingReusableBefore,
        `${kind} cannot restore retired reusable completion`);
    }
    const matchingReusableAfter = await getReusableLineageState(
      matchingReusable,
    );
    assert.equal(
      (
        matchingReusableAfter.application?.draftData as {
          fiservApplicationFieldContractVersion?: unknown;
        }
      ).fiservApplicationFieldContractVersion,
      2,
    );
    assert.equal(
      (
        matchingReusableAfter.session?.autosaveData as {
          fiservApplicationFieldContractVersion?: unknown;
        }
      ).fiservApplicationFieldContractVersion,
      2,
    );

    const mismatchedReusable = await createReusableLineageFixture({
      sessionTokens,
      applicationVersion: 2,
      sessionVersion: "legacy",
    });
    const mismatchedReusableBefore = await getReusableLineageState(
      mismatchedReusable,
    );
    assert.equal(
      await invokeReusableRead({
        ...mismatchedReusable,
        sessionTokens,
        queries,
      }),
      null,
    );
    for (const kind of ["business", "owner", "processing"] as const) {
      const result = await invokeReusableSave({
        kind,
        ...mismatchedReusable,
        sessionTokens,
        actions,
      });
      assert.equal(result.formError, UNAVAILABLE_MESSAGE, kind);
      assert.deepEqual(
        await getReusableLineageState(mismatchedReusable),
        mismatchedReusableBefore,
        `${kind} mismatch must not write`,
      );
    }
    assert.deepEqual(
      await invokeSubmissionAction({
        ...mismatchedReusable,
        sessionTokens,
        actions,
      }),
      {
        state: { formError: UNAVAILABLE_MESSAGE },
        redirectUrl: null,
      },
    );
    assert.deepEqual(
      await getReusableLineageState(mismatchedReusable),
      mismatchedReusableBefore,
    );

    const freshReusable = await createReusableLineageFixture({
      sessionTokens,
      applicationVersion: 2,
      sessionVersion: 2,
      createApplication: false,
      attachApplication: false,
    });
    const freshReusableBefore = await getReusableLineageState(freshReusable);
    assert.deepEqual(await invokeReusableEmailCapture({ ...freshReusable, sessionTokens, actions }), {
      state: { error: UNAVAILABLE_MESSAGE }, redirectUrl: null,
    });
    assert.deepEqual(await getReusableLineageState(freshReusable), freshReusableBefore,
      "retired email capture creates no Application, session binding or responsibility history");

    const matchingConflict = await createReusableLineageFixture({
      sessionTokens,
      applicationVersion: 2,
      sessionVersion: 2,
      attachApplication: false,
      conflictApplication: true,
    });
    const matchingConflictBefore = await getReusableLineageState(matchingConflict);
    assert.deepEqual(await invokeReusableEmailCapture({ ...matchingConflict, sessionTokens, actions }), {
      state: { error: UNAVAILABLE_MESSAGE }, redirectUrl: null,
    });
    const matchingConflictAfter = await getReusableLineageState(
      matchingConflict,
    );
    assert.deepEqual(matchingConflictAfter, matchingConflictBefore,
      "retired capture does not bind an existing external-reference conflict");
    assert.equal(matchingConflictAfter.session?.convertedApplicationId, null);
    assert.equal(
      (
        matchingConflictAfter.application?.draftData as {
          fiservApplicationFieldContractVersion?: unknown;
        }
      ).fiservApplicationFieldContractVersion,
      2,
    );
    assert.equal(
      (
        matchingConflictAfter.session?.formSnapshot as {
          fiservApplicationFieldContractVersion?: unknown;
        }
      ).fiservApplicationFieldContractVersion,
      2,
    );
    assert.equal(
      (
        matchingConflictAfter.session?.autosaveData as {
          fiservApplicationFieldContractVersion?: unknown;
        }
      ).fiservApplicationFieldContractVersion,
      2,
    );
    assert.equal(matchingConflictAfter.setups.length, 0,
      "retired capture does not create a packet setup");

    const mismatchedConflict = await createReusableLineageFixture({
      sessionTokens,
      applicationVersion: "legacy",
      sessionVersion: 2,
      attachApplication: false,
      conflictApplication: true,
    });
    const mismatchedConflictBefore = await getReusableLineageState(
      mismatchedConflict,
    );
    assert.deepEqual(
      await invokeReusableEmailCapture({
        ...mismatchedConflict,
        sessionTokens,
        actions,
      }),
      {
        state: { error: UNAVAILABLE_MESSAGE },
        redirectUrl: null,
      },
    );
    assert.deepEqual(
      await getReusableLineageState(mismatchedConflict),
      mismatchedConflictBefore,
    );

    const missingApplicationIdentity = await createPacket({
      sessionTokens,
      signatureRequired: true,
      createdFrom: "applications_detail",
      currentStatus: "converted",
      withSubmittedSibling: false,
      completeData: true,
    });
    await db
      .update(individualPacketCompletionLinks)
      .set({ applicationId: null })
      .where(
        eq(
          individualPacketCompletionLinks.id,
          missingApplicationIdentity.linkId,
        ),
      );
    const missingApplicationIdentityBefore = await getDurableState(
      missingApplicationIdentity,
    );
    const missingApplicationIdentitySessionBefore =
      missingApplicationIdentityBefore.sessions.find(
        (session) => session.id === missingApplicationIdentity.currentSessionId,
      );
    assert.ok(missingApplicationIdentitySessionBefore);
    assert.deepEqual(
      await invokeOwnerSaveAction({
        slug: missingApplicationIdentity.slug,
        sessionToken: missingApplicationIdentity.currentSessionToken,
        sessionTokens,
        actions,
      }),
      { formError: UNAVAILABLE_MESSAGE, fieldErrors: {} },
    );
    const missingApplicationIdentityAfter = await getDurableState(
      missingApplicationIdentity,
    );
    const missingApplicationIdentitySessionAfter =
      missingApplicationIdentityAfter.sessions.find(
        (session) => session.id === missingApplicationIdentity.currentSessionId,
      );
    assert.deepEqual(
      {
        autosaveData: missingApplicationIdentitySessionAfter?.autosaveData,
        status: missingApplicationIdentitySessionAfter?.status,
        lastSeenAt: missingApplicationIdentitySessionAfter?.lastSeenAt,
        updatedAt: missingApplicationIdentitySessionAfter?.updatedAt,
      },
      {
        autosaveData: missingApplicationIdentitySessionBefore.autosaveData,
        status: missingApplicationIdentitySessionBefore.status,
        lastSeenAt: missingApplicationIdentitySessionBefore.lastSeenAt,
        updatedAt: missingApplicationIdentitySessionBefore.updatedAt,
      },
    );
    assert.deepEqual(
      missingApplicationIdentityAfter.application,
      missingApplicationIdentityBefore.application,
    );
    assert.deepEqual(
      missingApplicationIdentityAfter.recipients,
      missingApplicationIdentityBefore.recipients,
    );

    // the related implementation: real readers, upload admission and Submit with persisted row policy.
    const packetDocs = await import("@/modules/online-forms/fiserv-packet-documents");
    const documentRows = await import("@/modules/online-forms/document-request-rows");
    const publicQueries = await import("@/modules/online-forms/queries");
    const { hasRequiredFiservSignedReviewDocuments } = await import("@/modules/online-forms/fiserv-signed-review-readiness");
    const { handlePublicSubmissionDocumentUpload } = await import("@/modules/online-forms/public-document-upload");
    const { listDocumentRequestRoundRowsWithFiles } = await import("@/modules/online-forms/document-request-rounds");
    for (const signatureRequired of [false, true]) {
      for (const zeroRequired of [false, true]) {
        const fixture = await createPacket({ sessionTokens, signatureRequired,
          createdFrom: "applications_detail", currentStatus: "in_progress",
          withSubmittedSibling: false, completeData: true });
        await documentRows.createSupportingDocumentRequestRow({
          scope: { organizationId, applicationId: fixture.applicationId,
            scopeType: "application", scopeId: fixture.applicationId }, label: "Internal only",
        });
        const before = await getDurableState(fixture);
        const initialRows = before.documentRequests;
        const first = initialRows.find((r) => r.requirementLevel === "required")!;
        const target = { organizationId, applicationId: fixture.applicationId,
          completionLinkId: fixture.linkId, publicSubmissionSessionId: fixture.currentSessionId };
        const scope = { organizationId, applicationId: fixture.applicationId,
          scopeType: "public_submission_session" as const, scopeId: fixture.currentSessionId,
          publicSubmissionSessionId: fixture.currentSessionId };
        const additional = await documentRows.createAgentDocumentRequestRow({
          scope, label: first.label, requirementLevel: "required",
        });
        const outstanding = await documentRows.createAgentDocumentRequestRow({
          scope, label: "Outstanding Additional", requirementLevel: "required",
        });
        const [documentLink] = await db.insert(publicDocumentUploadLinks).values({
          organizationId, applicationId: fixture.applicationId, publicSubmissionSessionId: fixture.currentSessionId,
          requestScopeType: scope.scopeType, requestScopeId: scope.scopeId,
          createdByUserId: userId, tokenHash: randomUUID(),
        }).returning();
        const [round] = await db.insert(documentRequestRounds).values({
          organizationId, applicationId: fixture.applicationId, publicDocumentUploadLinkId: documentLink.id,
          createdByUserId: userId, status: "active",
        }).returning();
        await db.insert(documentRequestRoundItems).values([first, additional, outstanding].map((row) => ({
          organizationId, documentRequestRoundId: round.id, documentRequestRowId: row.id,
        })));
        // Metadata receipts are a synthetic substitute for Blob upload in author QA.
        const [additionalReceipt] = await db.insert(publicSubmissionDocuments).values({
          organizationId, applicationId: fixture.applicationId, publicSubmissionSessionId: fixture.currentSessionId,
          documentRequestRowId: additional.id, documentRequestRoundId: round.id,
          requirementKey: additional.requestKey, documentType: additional.requestKey,
          safeDisplayFilename: "additional.pdf", mimeType: "application/pdf", sizeBytes: 1,
          storageKey: `qa/${runId}/${fixture.currentSessionId}/additional`, uploadedAt: new Date(),
        }).returning();
        const session = await runWithRequestContext({
          path: `/forms/packet/${fixture.linkToken}`, cookie: "",
          task: () => publicQueries.getActivePublicSubmissionSessionForSlug(fixture.slug),
        });
        assert.ok(session);
        assert.equal((await documentRows.getPacketDocumentRequestRowsForPublicSubmission(session)).length, 5);
        assert.equal((await documentRows.getPacketDocumentRequestRowsForPublicSubmission({
          ...session, sourceType: "evergreen_online_form", setupSnapshot: null,
        })).length, 7, "nearest reusable reader keeps its broad custom requirements");
        assert.equal((await documentRows.getApplicationDocumentStateWithFiles({
          organizationId, applicationId: fixture.applicationId, packetPackage: "fiserv", publicSubmissionSession: session,
        })).requestedRows.length, 7);
        assert.ok((await listDocumentRequestRoundRowsWithFiles({ organizationId, roundId: round.id }))
          .find((row) => row.id === additional.id)?.files.some((file) => file.id === additionalReceipt.id));
        const receipts = await runWithRequestContext({
          path: `/forms/packet/${fixture.linkToken}`, cookie: "",
          task: () => publicQueries.getCurrentPublicSubmissionDocumentSummariesForSlug(fixture.slug),
        });
        assert.equal(receipts.length, 4);
        assert.equal(receipts.some((receipt) => receipt.id === additionalReceipt.id), false);
        const uploadData = new FormData();
        uploadData.set("requirementKey", additional.requestKey);
        uploadData.set("documentType", additional.requestKey);
        let storageReached = false;
        const denied = await handlePublicSubmissionDocumentUpload({
          contextKey: fixture.slug,
          request: new Request("http://localhost/documents", { method: "POST", body: uploadData }),
          dependencies: { getSession: async () => session, uploadDocument: async () => {
            storageReached = true; throw new Error("unexpected storage access");
          } },
        });
        assert.equal(denied.status, 400);
        assert.deepEqual(await denied.json(), { error: "This document requirement is not available for this package." });
        assert.equal(storageReached, false);
        // A receipt with the matching key but the wrong request ID cannot satisfy a requirement.
        const requiredReceipt = before.documents.find((d) => d.documentRequestRowId === first.id)!;
        await db.update(publicSubmissionDocuments).set({ documentRequestRowId: additional.id })
          .where(eq(publicSubmissionDocuments.id, requiredReceipt.id));
        assert.equal(await hasRequiredFiservSignedReviewDocuments({ target }), false);
        const { persistFullStandardPublicApplicationCompletion, FullStandardPublicApplicationUnavailableError } =
          await import("@/modules/online-forms/full-standard-public-application-write");
        await assert.rejects(() => persistFullStandardPublicApplicationCompletion({
          session, autosaveData: session.autosaveData, now: new Date(),
        }), FullStandardPublicApplicationUnavailableError, "durable writer must also reject missing exact-row receipt");

        assert.equal((await packetDocs.getFiservPacketDocumentReceipts({ ...target, organizationId: randomUUID() })).length, 0);
        const blocked = await invokeSubmissionAction({ slug: fixture.slug,
          sessionToken: fixture.currentSessionToken, sessionTokens, actions });
        assert.equal(blocked.state?.formError, signatureRequired
          ? "Upload the required documents before submitting."
          : "Upload the required documents before submitting, or reload if document access changed.");
        assert.equal((await getDurableState(fixture)).application?.status, before.application?.status);
        await db.update(publicSubmissionDocuments).set({ documentRequestRowId: first.id })
          .where(eq(publicSubmissionDocuments.id, requiredReceipt.id));
        await db.update(publicSubmissionDocuments).set({ applicationId: null })
          .where(eq(publicSubmissionDocuments.id, requiredReceipt.id));
        assert.equal(await hasRequiredFiservSignedReviewDocuments({ target }), false,
          "canonical receipt must also retain its Application binding");
        await db.update(publicSubmissionDocuments).set({ applicationId: fixture.applicationId })
          .where(eq(publicSubmissionDocuments.id, requiredReceipt.id));
        // Optional/removed rows no longer require their receipts. All-optional is valid too.
        for (const row of zeroRequired ? initialRows : [first]) {
          await documentRows.updateDocumentRequestRowDetails({ organizationId, rowId: row.id,
            label: row.label, requirementLevel: "requested" });
        }
        await documentRows.softRemoveDocumentRequestRow({ organizationId, rowId: initialRows[initialRows.length - 1].id });
        if (zeroRequired) {
          await db.update(publicSubmissionDocuments).set({ deletedAt: new Date() })
            .where(eq(publicSubmissionDocuments.publicSubmissionSessionId, fixture.currentSessionId));
        } else {
          await db.update(publicSubmissionDocuments).set({ deletedAt: new Date() })
            .where(eq(publicSubmissionDocuments.id, requiredReceipt.id));
        }
        assert.equal(await hasRequiredFiservSignedReviewDocuments({ target }), true);
        if (zeroRequired) {
          // v3 answers belong to the Application. Removing a session mirror's
          // email no longer makes an otherwise complete Application incomplete.
          const draftData = before.application!.draftData;
          await db.update(applications).set({ draftData: { ...draftData,
            business: { ...(draftData.business as Record<string, unknown>), taxId: "" },
          } }).where(eq(applications.id, fixture.applicationId));
          const incomplete = await invokeSubmissionAction({ slug: fixture.slug,
            sessionToken: fixture.currentSessionToken, sessionTokens, actions });
          assert.ok(incomplete.state?.formError, "zero documents does not waive other prerequisites");
          await db.update(applications).set({ draftData })
            .where(eq(applications.id, fixture.applicationId));
        }
        const frozen = await getDurableState(fixture);
        const result = await invokeSubmissionAction({ slug: fixture.slug,
          sessionToken: fixture.currentSessionToken, sessionTokens, actions });
        assert.equal(result.state, null);
        assert.ok(result.redirectUrl?.endsWith(signatureRequired ? "/review" : "?session=submitted"));
        const after = await getDurableState(fixture);
        assert.equal(after.application?.status, signatureRequired ? "in_progress" : "submitted");
        assert.deepEqual(after.documentRequests, frozen.documentRequests);
        assert.deepEqual(after.documents, frozen.documents);
        assert.deepEqual((await db.select().from(publicDocumentUploadLinks).where(eq(publicDocumentUploadLinks.id, documentLink.id)))[0], documentLink);
      }
    }

    // Former applications_new reconciliation is retired. Reads and actual Submit
    // must deny before modifying the persisted answers, protected data or documents.
    const unsignedNew = await createPacket({
      sessionTokens, signatureRequired: false, createdFrom: "applications_new",
      currentStatus: "in_progress", withSubmittedSibling: false, completeData: true,
      fieldVersion: 2,
    });
    const unsignedNewBefore = await getDurableState(unsignedNew);
    const { getActivePublicSubmissionSessionForSlug } = await import("@/modules/online-forms/queries");
    assert.equal(await runWithRequestContext({
      path: `/forms/packet/${unsignedNew.linkToken}`, cookie: "",
      task: () => getActivePublicSubmissionSessionForSlug(unsignedNew.slug),
    }), null);
    assert.deepEqual(await getDurableState(unsignedNew), unsignedNewBefore);
    assert.deepEqual(await invokeSubmissionAction({
      slug: unsignedNew.slug, sessionToken: "", sessionTokens, actions,
    }), { state: { formError: UNAVAILABLE_MESSAGE }, redirectUrl: null });
    assert.deepEqual(await getDurableState(unsignedNew), unsignedNewBefore);

    const unsignedRace = await createPacket({
      sessionTokens,
      signatureRequired: false,
      createdFrom: "applications_detail",
      currentStatus: "in_progress",
      withSubmittedSibling: false,
      completeData: true,
    });
    // Retain the stale rendered request while the competing canonical action
    // accepts. Pause before the first action admission read, not a removed legacy
    // reconciliation/refetch. The loser must replay the same immutable occurrence.
    const unsignedRaceBarrier = createActivePacketSessionReadBarrier();
    const losingUnsignedRequest = invokeSubmissionAction({
      slug: unsignedRace.slug,
      sessionToken: unsignedRace.currentSessionToken,
      sessionTokens,
      actions,
      readBarrierContext: unsignedRaceBarrier.context,
    });
    await waitForBarrier(unsignedRaceBarrier.reached);

    let winningUnsignedResult: ActionInvocation | null = null;
    let unsignedWinnerState: Awaited<ReturnType<typeof getDurableState>> | null =
      null;

    try {
      winningUnsignedResult = await invokeSubmissionAction({
        slug: unsignedRace.slug,
        sessionToken: unsignedRace.currentSessionToken,
        sessionTokens,
        actions,
      });
      unsignedWinnerState = await getDurableState(unsignedRace);
    } finally {
      unsignedRaceBarrier.release();
    }
    const losingUnsignedResult = await losingUnsignedRequest;

    assert.deepEqual(winningUnsignedResult, {
      state: null,
      redirectUrl: `/forms/packet/${unsignedRace.linkToken}?session=submitted`,
    });
    assert.ok(unsignedWinnerState);
    const unsignedWinnerSession = unsignedWinnerState.sessions.find(
      (session) => session.id === unsignedRace.currentSessionId,
    );
    assert.equal(unsignedWinnerState.application?.status, "submitted");
    assert.equal(
      unsignedWinnerState.application?.externalReference,
      `QA-${unsignedRace.applicationId}`,
    );
    assert.equal(unsignedWinnerSession?.status, "submitted");
    assert.equal(
      unsignedWinnerSession?.convertedApplicationId,
      unsignedRace.applicationId,
    );
    assert.ok(unsignedWinnerSession?.submittedAt);
    assert.equal(
      unsignedWinnerState.application?.statusChangedAt.toISOString(),
      unsignedWinnerSession.submittedAt.toISOString(),
    );
    assert.equal(unsignedWinnerState.notifications.length, 1);
    assert.equal(
      unsignedWinnerState.notifications[0]?.notificationType,
      "application_submitted",
    );
    assert.equal(unsignedWinnerState.ownerIdentityRecords.length, 2);
    assert.equal(unsignedWinnerState.bankAccounts.length, 1);
    assert.equal(unsignedWinnerState.documents.length, 4);
    assert.equal(unsignedWinnerState.documentRequests.length, 5);
    assert.equal(unsignedWinnerState.signingSnapshots.length, 0);
    assert.equal(unsignedWinnerState.signingCeremonies.length, 0);
    assert.equal(unsignedWinnerState.artifacts.length, 0);

    assert.deepEqual(losingUnsignedResult, {
      state: null,
      redirectUrl: `/forms/packet/${unsignedRace.linkToken}?session=submitted`,
    });
    const unsignedAfterLosingRequest = await getDurableState(unsignedRace);
    assert.deepEqual(unsignedAfterLosingRequest, unsignedWinnerState);
    assert.equal(unsignedAfterLosingRequest.notifications.length, 1);
    assert.equal(
      unsignedAfterLosingRequest.sessions.find(
        (session) => session.id === unsignedRace.currentSessionId,
      )?.submittedAt?.toISOString(),
      unsignedWinnerSession.submittedAt.toISOString(),
    );

    const signedRefetch = await createPacket({
      sessionTokens,
      signatureRequired: true,
      createdFrom: "applications_detail",
      currentStatus: "in_progress",
      withSubmittedSibling: false,
    });
    // A browser snapshot captured while active must not bypass a later submitted
    // state. Pause the actual action admission read after capturing that snapshot.
    const signedRefetchBarrier = createActivePacketSessionReadBarrier();
    const signedRefetchRequest = invokeSubmissionAction({
      slug: signedRefetch.slug,
      sessionToken: signedRefetch.currentSessionToken,
      sessionTokens,
      actions,
      readBarrierContext: signedRefetchBarrier.context,
    });
    await waitForBarrier(signedRefetchBarrier.reached);
    const signedRefetchSubmittedAt = new Date();
    let signedRefetchSubmittedState: Awaited<
      ReturnType<typeof getDurableState>
    > | null = null;

    try {
      await db
        .update(publicSubmissionSessions)
        .set({
          status: "submitted",
          submittedAt: signedRefetchSubmittedAt,
          updatedAt: signedRefetchSubmittedAt,
        })
        .where(eq(publicSubmissionSessions.id, signedRefetch.currentSessionId));
      signedRefetchSubmittedState = await getDurableState(signedRefetch);
    } finally {
      signedRefetchBarrier.release();
    }
    const signedRefetchResult = await signedRefetchRequest;

    assert.ok(signedRefetchSubmittedState);
    assert.deepEqual(signedRefetchResult, {
      state: { formError: UNAVAILABLE_MESSAGE },
      redirectUrl: null,
    });
    assert.deepEqual(
      await getDurableState(signedRefetch),
      signedRefetchSubmittedState,
    );

    const normalSigned = await createPacket({
      sessionTokens,
      signatureRequired: true,
      createdFrom: "applications_detail",
      currentStatus: "in_progress",
      withSubmittedSibling: false,
      completeData: true,
    });
    assert.deepEqual(
      await invokeSubmissionAction({
        slug: normalSigned.slug,
        sessionToken: normalSigned.currentSessionToken,
        sessionTokens,
        actions,
      }),
      {
        state: null,
        redirectUrl: `/forms/packet/${normalSigned.linkToken}/review`,
      },
    );
    const normalSignedState = await getDurableState(normalSigned);
    assert.equal(normalSignedState.application?.status, "in_progress");
    assert.equal(
      normalSignedState.sessions.find(
        (session) => session.id === normalSigned.currentSessionId,
      )?.status,
      "in_progress",
    );
    assert.equal(normalSignedState.notifications.length, 0);

    const signedSibling = await createPacket({
      sessionTokens,
      signatureRequired: true,
      createdFrom: "applications_detail",
      currentStatus: "in_progress",
      withSubmittedSibling: true,
    });
    const signedSiblingBefore = await getDurableState(signedSibling);
    assert.deepEqual(
      await invokeSubmissionAction({
        slug: signedSibling.slug,
        sessionToken: signedSibling.currentSessionToken,
        sessionTokens,
        actions,
      }),
      { state: { formError: UNAVAILABLE_MESSAGE }, redirectUrl: null },
    );
    assert.deepEqual(await getDurableState(signedSibling), signedSiblingBefore);

    const submittedSignedCurrent = await createPacket({
      sessionTokens,
      signatureRequired: true,
      createdFrom: "applications_detail",
      currentStatus: "submitted",
      withSubmittedSibling: false,
    });
    const submittedSignedCurrentBefore = await getDurableState(
      submittedSignedCurrent,
    );
    assert.deepEqual(
      await invokeSubmissionAction({
        slug: submittedSignedCurrent.slug,
        sessionToken: submittedSignedCurrent.currentSessionToken,
        sessionTokens,
        actions,
      }),
      { state: { formError: UNAVAILABLE_MESSAGE }, redirectUrl: null },
    );
    assert.deepEqual(
      await getDurableState(submittedSignedCurrent),
      submittedSignedCurrentBefore,
    );

    const unsignedSibling = await createPacket({
      sessionTokens,
      signatureRequired: false,
      createdFrom: "applications_detail",
      currentStatus: "in_progress",
      withSubmittedSibling: true,
    });
    const unsignedSiblingBefore = await getDurableState(unsignedSibling);
    assert.deepEqual(
      await invokeSubmissionAction({
        slug: unsignedSibling.slug,
        sessionToken: unsignedSibling.currentSessionToken,
        sessionTokens,
        actions,
      }),
      {
        state: { formError: UNAVAILABLE_MESSAGE },
        redirectUrl: null,
      },
    );
    assert.deepEqual(
      await getDurableState(unsignedSibling),
      unsignedSiblingBefore,
    );

    for (const currentStatus of ["in_progress", "submitted"] as const) {
      const legacy = await createPacket({
        sessionTokens,
        signatureRequired: true,
        createdFrom: "applications_new",
        currentStatus,
        withSubmittedSibling: currentStatus === "in_progress",
      });
      const legacyBefore = await getDurableState(legacy);
      assert.deepEqual(
        await invokeSubmissionAction({
          slug: legacy.slug,
          sessionToken: legacy.currentSessionToken,
          sessionTokens,
          actions,
        }),
        { state: { formError: UNAVAILABLE_MESSAGE }, redirectUrl: null },
        `legacy ${currentStatus}`,
      );
      assert.deepEqual(await getDurableState(legacy), legacyBefore);
    }

    console.log(
      "Exported submitted-session action retired reusable/packet denial, canonical same-session race, stale admission, document/history preservation and current/sibling fail-closed checks passed.",
    );
  } finally {
    try {
      await db
        .delete(onlineApplicationForms)
        .where(eq(onlineApplicationForms.organizationId, organizationId));
      await db.delete(organizations).where(eq(organizations.id, organizationId));
      await db.delete(users).where(eq(users.id, userId));
      for (const table of [applications, publicSubmissionSessions, documentRequestRows, publicSubmissionDocuments,
        documentRequestRounds, documentRequestRoundItems, publicDocumentUploadLinks]) {
        assert.equal((await db.select({ id: table.id }).from(table).where(eq(table.organizationId, organizationId))).length, 0);
      }

    } finally {
      restoreFetch();
      restoreEmailEnvironment();
    }
  }
}

main().catch((error) => {
  console.error("Submitted-session action integration checks failed.");
  if (error instanceof Error) {
    console.error(error.stack?.split("\n").filter((line) => line.trim().startsWith("at ")).join("\n"));
  }
  process.exitCode = 1;
});
