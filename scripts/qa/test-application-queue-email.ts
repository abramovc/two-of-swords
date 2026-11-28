import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  APPLICATION_QUEUE_MISSING_EMAIL_LABEL,
  resolveApplicationQueueMerchantEmail,
  type ResolveApplicationQueueMerchantEmailInput,
} from "@/modules/applications/application-queue-email";

type QueueEmailFixture = ResolveApplicationQueueMerchantEmailInput & {
  applicationId: string;
  completionLinkSession: null | {
    convertedApplicationId: string | null;
    email: string | null;
  };
  recipientEmail?: string;
  operationalOwnerEmail?: string;
};

function resolveFixture(fixture: QueueEmailFixture) {
  return resolveApplicationQueueMerchantEmail({
    packetPackage: fixture.packetPackage,
    draftData: fixture.draftData,
    publicSubmissionAutosaveData: fixture.publicSubmissionAutosaveData,
  });
}

function fiservFixture({
  ownerEmail = "",
  businessEmail = "",
  autosaveOwnerEmail = "",
  autosaveBusinessEmail = "",
  ...overrides
}: Partial<QueueEmailFixture> & {
  ownerEmail?: string;
  businessEmail?: string;
  autosaveOwnerEmail?: string;
  autosaveBusinessEmail?: string;
} = {}): QueueEmailFixture {
  return {
    applicationId: "11111111-1111-4111-8111-111111111111",
    packetPackage: "fiserv",
    draftData: {
      business: { email: businessEmail },
      owners: [{ email: ownerEmail }],
    },
    publicSubmissionAutosaveData: {
      business: { email: autosaveBusinessEmail },
      owners: [{ email: autosaveOwnerEmail }],
    },
    completionLinkSession: null,
    ...overrides,
  };
}

function preApplicationFixture({
  ownerEmail = "",
  autosaveOwnerEmail,
  ...overrides
}: Partial<QueueEmailFixture> & {
  ownerEmail?: string;
  autosaveOwnerEmail?: string;
} = {}): QueueEmailFixture {
  return {
    applicationId: "22222222-2222-4222-8222-222222222222",
    packetPackage: "pre_application",
    draftData: { owner: { email: ownerEmail } },
    publicSubmissionAutosaveData:
      autosaveOwnerEmail === undefined
        ? null
        : { owners: [{ email: autosaveOwnerEmail }] },
    completionLinkSession: null,
    ...overrides,
  };
}

function assertMissingEmailWithoutThrow(
  fixture: QueueEmailFixture,
  message: string,
) {
  let result: ReturnType<typeof resolveFixture> | undefined;

  assert.doesNotThrow(() => {
    result = resolveFixture(fixture);
  }, `${message}: must not throw`);
  assert.deepEqual(
    result,
    { email: null, displayEmail: APPLICATION_QUEUE_MISSING_EMAIL_LABEL },
    message,
  );
}

assert.deepEqual(
  resolveFixture(fiservFixture({ ownerEmail: " owner@example.test " })),
  { email: "owner@example.test", displayEmail: "owner@example.test" },
  "Full Standard must resolve its primary Owner email",
);

assert.deepEqual(
  resolveFixture(
    fiservFixture({
      ownerEmail: "owner@example.test",
      businessEmail: "business@example.test",
    }),
  ),
  { email: "owner@example.test", displayEmail: "owner@example.test" },
  "Full Standard Owner email must win over Business email",
);

assert.deepEqual(
  resolveFixture(fiservFixture({ businessEmail: "business@example.test" })),
  { email: "business@example.test", displayEmail: "business@example.test" },
  "Full Standard Business email must be used only when Owner email is absent",
);

assert.deepEqual(
  resolveFixture(fiservFixture()),
  { email: null, displayEmail: APPLICATION_QUEUE_MISSING_EMAIL_LABEL },
  "Full Standard with neither authority must use the missing-email display",
);

const canonicalStart = {
  packetPackage: "fiserv",
  draftData: {
    fiservApplicationFieldContractVersion: 3,
    documentRequestOwnershipVersion: 1,
    applicationEntry: { kind: "online_form" },
    business: { email: "start@example.test" },
  },
  publicSubmissionAutosaveData: null,
};
assert.deepEqual(resolveApplicationQueueMerchantEmail(canonicalStart),
  { email: "start@example.test", displayEmail: "start@example.test" },
  "Sparse canonical Start resolves Business email without Owner answers or a joined session");
assert.equal(resolveApplicationQueueMerchantEmail({
  ...canonicalStart,
  draftData: { ...canonicalStart.draftData, owners: [{ email: "owner@example.test" }] },
}).email, "owner@example.test", "Canonical Owner email still takes precedence");
assert.equal(resolveApplicationQueueMerchantEmail({
  ...canonicalStart,
  draftData: { ...canonicalStart.draftData, business: { email: "" } },
  publicSubmissionAutosaveData: { business: { email: "obsolete@example.test" } },
}).displayEmail, APPLICATION_QUEUE_MISSING_EMAIL_LABEL,
"An intentionally cleared canonical email is not refilled from session answers");

assertMissingEmailWithoutThrow(
  fiservFixture({
    draftData: {
      fiservApplicationFieldContractVersion: 99,
      owners: [{ email: "incompatible-version@example.test" }],
    },
    publicSubmissionAutosaveData: null,
  }),
  "Full Standard with an incompatible field-contract version must fail closed",
);

assertMissingEmailWithoutThrow(
  fiservFixture({
    draftData: {
      fiservApplicationFieldContractVersion: 2,
      owners: [{ email: "persisted-v2@example.test" }],
    },
    publicSubmissionAutosaveData: {
      owners: [{ email: "legacy-autosave@example.test" }],
    },
  }),
  "Full Standard with mismatched persisted and autosave lineage must fail closed",
);

const unrelatedFiservResolverError = new Error(
  "Unrelated Full Standard resolver failure",
);
const throwingFiservDraft = new Proxy<Record<string, unknown>>(
  {},
  {
    get() {
      throw unrelatedFiservResolverError;
    },
  },
);
assert.throws(
  () =>
    resolveFixture(
      fiservFixture({
        draftData: throwingFiservDraft,
        publicSubmissionAutosaveData: null,
      }),
    ),
  (error) => error === unrelatedFiservResolverError,
  "Unrelated Full Standard resolver errors must propagate unchanged",
);

assert.deepEqual(
  resolveFixture(preApplicationFixture({ ownerEmail: "preapp-owner@example.test" })),
  {
    email: "preapp-owner@example.test",
    displayEmail: "preapp-owner@example.test",
  },
  "PreApp must resolve its singular Owner email shape",
);

assert.equal(
  resolveFixture(
    preApplicationFixture({
      ownerEmail: "persisted-preapp-owner@example.test",
      autosaveOwnerEmail: "autosave-preapp-owner@example.test",
    }),
  ).email,
  "persisted-preapp-owner@example.test",
  "Persisted PreApp singular Owner email must win over autosave Owner email",
);

assert.deepEqual(
  resolveFixture(preApplicationFixture()),
  { email: null, displayEmail: APPLICATION_QUEUE_MISSING_EMAIL_LABEL },
  "PreApp without Owner email must use the missing-email display",
);

assertMissingEmailWithoutThrow(
  preApplicationFixture({
    draftData: {
      owners: [{ email: "wrong-persisted-shape@example.test" }],
    },
  }),
  "Persisted PreApp plural owners data must not become the queue email",
);

assert.equal(
  resolveFixture(
    preApplicationFixture({
      autosaveOwnerEmail: "preapp-autosave-owner@example.test",
    }),
  ).email,
  "preapp-autosave-owner@example.test",
  "PreApp autosave must resolve its expected plural Owner shape",
);

assertMissingEmailWithoutThrow(
  preApplicationFixture({
    draftData: {
      owner: "malformed-owner",
      owners: [{ email: "wrong-persisted-fallback@example.test" }],
    },
    publicSubmissionAutosaveData: {
      owners: { email: "malformed-autosave@example.test" },
    },
  }),
  "Malformed persisted and autosave PreApp shapes must fail closed",
);

assertMissingEmailWithoutThrow(
  preApplicationFixture({
    publicSubmissionAutosaveData: {
      owner: { email: "wrong-autosave-shape@example.test" },
    },
  }),
  "PreApp autosave singular Owner data must not become the queue email",
);

assert.equal(
  resolveFixture(
    fiservFixture({
      ownerEmail: "application-owner@example.test",
      recipientEmail: "different-recipient@example.test",
      operationalOwnerEmail: "internal-owner@example.test",
    }),
  ).email,
  "application-owner@example.test",
  "Recipient and operational Owner emails must not override merchant Owner email",
);

const genericSessionOnly = fiservFixture({
  completionLinkSession: {
    convertedApplicationId: null,
    email: "generic-session-contact@example.test",
  },
});
assert.deepEqual(
  resolveFixture(genericSessionOnly),
  { email: null, displayEmail: APPLICATION_QUEUE_MISSING_EMAIL_LABEL },
  "Generic public-session contact email must not be a presentation fallback",
);

assert.equal(
  resolveFixture(fiservFixture({ autosaveOwnerEmail: "autosave-owner@example.test" }))
    .email,
  "autosave-owner@example.test",
  "Effective reusable autosave Owner email must be respected",
);

assert.equal(
  resolveFixture(
    fiservFixture({ autosaveBusinessEmail: "autosave-business@example.test" }),
  ).email,
  "autosave-business@example.test",
  "Effective reusable autosave Business email must be respected",
);

const noPublicSessionFixture = preApplicationFixture({
  ownerEmail: "no-session-owner@example.test",
  completionLinkSession: null,
});
assert.equal(
  resolveFixture(noPublicSessionFixture).email,
  "no-session-owner@example.test",
  "A no-public-session Production shape must resolve from Application Owner data",
);

const unconvertedLinkSessionFixture = fiservFixture({
  ownerEmail: "unconverted-owner@example.test",
  completionLinkSession: {
    convertedApplicationId: null,
    email: "non-authoritative-session@example.test",
  },
});
assert.equal(
  resolveFixture(unconvertedLinkSessionFixture).email,
  "unconverted-owner@example.test",
  "A link-bound unconverted session must not control the queue email",
);

const missingEmail = resolveFixture(
  fiservFixture({
    applicationId: "33333333-3333-4333-8333-333333333333",
  }),
);
assert.equal(missingEmail.displayEmail, APPLICATION_QUEUE_MISSING_EMAIL_LABEL);
assert.doesNotMatch(missingEmail.displayEmail, /33333333/);

const queueSource = readFileSync(
  resolve(
    process.cwd(),
    "app/dashboard/applications/applications-operational-queue.tsx",
  ),
  "utf8",
);

assert.equal(
  (queueSource.match(/content=\{app\.displayEmail\}/g) ?? []).length,
  1,
  "The canonical table tooltip must consume the resolved display value at every width",
);
assert.equal(
  (queueSource.match(/\{app\.displayEmail\}/g) ?? []).length,
  2,
  "The canonical table text and tooltip must share the resolved display value",
);
assert.doesNotMatch(queueSource, /app\.email \?\? app\.id/);
assert.doesNotMatch(queueSource, /app\.email \?\? "No email yet"/);

console.log("Application queue merchant-email contract: passed");
