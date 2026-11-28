import assert from "node:assert/strict";
import { createRequire } from "node:module";
import React from "react";
import {
  FOUR_MODEL_PRICING_REVISION,
  getFiservPricingPayload,
  getInitialFiservPricingValues,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getEffectivePublicFiservPricingDisclosure } from "@/modules/online-forms/public-fiserv-pricing";
import type { PublicFormShellProps } from "@/components/online-forms/public-form-shell";

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
function mock(path: string, exports: object) {
  require.cache[require.resolve(path)] = { exports } as NodeJS.Module;
}
// Do not execute the shell: the regression is in props BEFORE it can filter them.
function ShellProbe() {
  throw new Error("Shell must not execute for this proof");
}
mock("@/components/online-forms/public-form-shell", {
  PublicFormShell: ShellProbe,
});
mock("@/components/online-forms/complete-start-operation", {
  CompleteStartOperation: () => null,
});
mock("next/headers", {
  headers: async () => new Headers({ host: "localhost:3000" }),
});
mock("next/navigation", {
  redirect: () => {
    throw new Error("Unexpected redirect");
  },
});
let link: Record<string, unknown>;
let form: Record<string, unknown>;
let session: PublicFormShellProps["currentSession"];
let submittedSibling: PublicFormShellProps["currentSession"] = null;
mock("@/modules/online-forms/queries", {
  getActiveIndividualPacketCompletionLinkByToken: async () => link,
  getCurrentPublicSubmissionSessionForSlug: async () => session,
  getSubmittedPacketSessionForApplication: async () => submittedSibling,
  getCurrentPublicSubmissionBankSummaryForSlug: async () => null,
  getCurrentPublicSubmissionOwnerIdentitySummariesForSlug: async () => [],
  getCurrentPublicSubmissionDocumentSummariesForSlug: async () => [],
  getCurrentPublicSubmissionRequestedDocumentPolicyPropsForSlug: async () => ({
    requestedDocuments: [],
    showRequestedDocuments: false,
  }),
  getPublishedOnlineApplicationFormBySlug: async () => form,
});
mock("@/modules/online-forms/fiserv-signed-review-base-route", {
  resolveFiservSignedReviewBaseRoute: async () => ({
    kind: "editable",
    value: session,
  }),
});
const PacketPage = require("@/app/forms/packet/[token]/page").default;
const FormPage = require("@/app/forms/[slug]/page").default;
const secret = "001234-private-pricing-canary";
const setup = { adminDefaults: { cardAcceptance: "private-setup-canary" } };
function shellProps(tree: React.ReactNode): PublicFormShellProps {
  if (!React.isValidElement<Record<string, unknown>>(tree))
    throw new Error("Missing shell");
  if (tree.type === ShellProbe) return tree.props as PublicFormShellProps;
  const child = React.Children.toArray(
    tree.props.children as React.ReactNode,
  ).find((value) => React.isValidElement(value) && value.type === ShellProbe);
  assert.ok(child);
  return (child as React.ReactElement<PublicFormShellProps>).props;
}
function assertSafeSerializedProps(tree: React.ReactNode) {
  const wire = JSON.stringify(tree, (_key, value) =>
    typeof value === "function" ? value.name : value,
  );
  for (const forbidden of [
    "discount_method",
    "pin_debit",
    "accept_ebt",
    "dns_number",
    "fiservSetup",
    "adminDefaults",
    secret,
    "private-setup-canary",
  ])
    assert.equal(
      wire.includes(forbidden),
      false,
      `Route serialized ${forbidden}`,
    );
  return shellProps(tree);
}
async function main() {
  for (const prospective of [false, true]) {
    const revision = prospective ? FOUR_MODEL_PRICING_REVISION : undefined;
    const mode = prospective ? "cash_discount" : "surcharge";
    const pricing = getFiservPricingPayload(
      mode,
      getInitialFiservPricingValues(mode, "fiserv_v3", revision),
      "fiserv_v3",
      revision,
    ).pricingData;
    if (!prospective) pricing.debit_card_transaction_fee = "0.37";
    const internalPricing = {
      ...pricing,
      discount_method: "daily",
      pin_debit: "yes",
      accept_ebt: "no",
      dns_number: secret,
    };
    form = {
      slug: "synthetic",
      name: "Synthetic",
      publicTitle: null,
      packetPackage: "fiserv",
      processorTarget: "fiserv",
      productType: "payment_processing",
      pricingData: internalPricing,
      fiservSetup: setup,
    };
    link = {
      id: "link",
      organizationId: "org",
      applicationId: "application",
      pricingData: internalPricing,
      applicationDraftData: {
        fiservApplicationFieldContractVersion: 3,
        fiservSetup: setup,
      },
      setupSnapshot: {
        sourceType: "individual_packet",
        sourceLabel: "Fiserv packet",
        packetPackage: "fiserv",
        productType: "payment_processing",
        signatureRequired: false,
        sourceMetadata: { createdFrom: "applications_detail" },
        pricing: { pricingData: internalPricing },
        fiservSetup: setup,
      },
    };
    session = null;
    assertSafeSerializedProps(
      await FormPage({ params: Promise.resolve({ slug: "synthetic" }) }),
    );
    assertSafeSerializedProps(
      await PacketPage({ params: Promise.resolve({ token: "synthetic" }) }),
    );
    for (const status of ["opened", "in_progress", "submitted"] as const) {
      const accepted =
        status === "submitted"
          ? {
              id: "occurrence",
              applicationId: "application",
              submittedAt: new Date("2026-10-14T00:00:00Z"),
              actor: "Merchant" as const,
              actorSessionId: "session",
              firstName: "Synthetic",
              lastName: "Merchant",
              email: "synthetic@example.test",
              privatePricing: internalPricing,
            }
          : null;
      session = {
        status,
        email: "synthetic@example.test",
        submittedAt: accepted?.submittedAt ?? null,
        acceptedSubmission: accepted,
        autosaveData: {
          fiservApplicationFieldContractVersion: 3,
          business: { legalName: "Original answer" },
          review: { accepted: true },
          signingWriteAuthority: "original-authority",
          fiservSetup: setup,
        },
        formSnapshot: {
          fiservApplicationFieldContractVersion: 3,
          pricing: { pricingData: internalPricing },
          fiservSetup: setup,
        },
        applicationPricingData: internalPricing,
      };
      const before = JSON.stringify({ form, link, session });
      const props = assertSafeSerializedProps(
        await PacketPage({ params: Promise.resolve({ token: "synthetic" }) }),
      );
      const projected = props.currentSession!;
      assert.deepEqual(
        projected.autosaveData.business,
        session.autosaveData.business,
      );
      assert.deepEqual(
        projected.autosaveData.review,
        session.autosaveData.review,
      );
      assert.equal(
        projected.autosaveData.signingWriteAuthority,
        "original-authority",
      );
      assert.equal(
        projected.acceptedSubmission?.submittedAt,
        accepted?.submittedAt,
      );
      assert.deepEqual(
        getEffectivePublicFiservPricingDisclosure({
          applicationPricingData: projected.applicationPricingData,
          formSnapshot: projected.formSnapshot,
          liveFormPricingData: props.form.pricingData,
          hasCurrentSession: true,
        }),
        getEffectivePublicFiservPricingDisclosure({
          applicationPricingData: session.applicationPricingData,
          formSnapshot: session.formSnapshot,
          liveFormPricingData: internalPricing,
          hasCurrentSession: true,
        }),
      );
      assert.equal(
        JSON.stringify({ form, link, session }),
        before,
        "Projection must not mutate saved inputs",
      );
    }
    // Historical submitted sibling, with snapshot-only pricing in the old root shape.
    session = null;
    submittedSibling = {
      status: "submitted",
      email: "synthetic@example.test",
      submittedAt: new Date(),
      autosaveData: {
        business: { legalName: "Historical answer" },
        fiservSetup: setup,
      },
      formSnapshot: { pricingData: internalPricing, fiservSetup: setup },
    };
    Object.assign(link, {
      applicationDraftData: {},
      pricingData: null,
      setupSnapshot: {
        ...(link.setupSnapshot as object),
        sourceMetadata: { createdFrom: "applications_new" },
      },
    });
    const historical = assertSafeSerializedProps(
      await PacketPage({ params: Promise.resolve({ token: "synthetic" }) }),
    );
    assert.equal(historical.currentSession?.status, "submitted");
    const disclosure = getEffectivePublicFiservPricingDisclosure({
      formSnapshot: historical.currentSession?.formSnapshot,
      hasCurrentSession: true,
    });
    assert.equal(
      disclosure?.coreRows.at(-1)?.value,
      prospective ? "$0.10" : "0.37%",
    );
    submittedSibling = null;
  }
  console.log(
    "Actual packet/form route JSX serialized before shell execution: pricing/session/snapshot/confirmation exclusions and historical disclosure passed.",
  );
}
void main();
