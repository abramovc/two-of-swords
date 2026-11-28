import assert from "node:assert/strict";

import { hasRequiredPublicFormDocuments } from "@/components/online-forms/public-form-documents-step";
import { getPublicFormDocumentsSummary } from "@/modules/online-forms/public-form-document-summary";
import {
  getInitialPublicFormResumeStep,
  shouldStartPublicFormAtBusiness,
} from "@/modules/online-forms/public-form-resume-routing";
import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";

assert.equal(shouldStartPublicFormAtBusiness("email_captured"), true);
assert.equal(shouldStartPublicFormAtBusiness("in_progress"), false);

const completedRequiredSteps = {
  hasBusiness: true,
  hasOwners: true,
  hasProcessing: true,
  hasBank: true,
  requiresBank: true,
  hasIncompleteRequiredDocuments: false,
};

assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasBusiness: false,
  }),
  "business",
);
assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasOwners: false,
  }),
  "owners",
);
assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasProcessing: false,
  }),
  "processing",
);
assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasBank: false,
  }),
  "bank",
);
assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasIncompleteRequiredDocuments: true,
  }),
  "documents",
);
assert.equal(
  getInitialPublicFormResumeStep(completedRequiredSteps),
  "review",
);
assert.equal(
  getInitialPublicFormResumeStep({
    ...completedRequiredSteps,
    hasBank: false,
    requiresBank: false,
  }),
  "review",
);

const requestedDocuments: PublicFormRequestedDocument[] = [
  {
    requirementKey: "required_bank_statement",
    label: "Bank statement",
    helperText: null,
    requirement: "required",
    requirementLabel: "Required",
    required: true,
  },
  {
    requirementKey: "optional_processing_statement",
    label: "Processing statement",
    helperText: null,
    requirement: "requested",
    requirementLabel: "Optional",
    required: false,
  },
];
const requiredDocumentSummary: PublicSubmissionDocumentSummary = {
  id: "document-required",
  requirementKey: "required_bank_statement",
  documentType: "bank_statement",
  safeDisplayFilename: "bank-statement.pdf",
  status: "uploaded",
  uploadedAt: "2026-08-18T00:00:00.000Z",
  sizeBytes: 1024,
  sizeLabel: "1 KB",
  mimeCategory: "pdf",
};

assert.equal(
  hasRequiredPublicFormDocuments({
    documentSummaries: [],
    requestedDocuments: [requestedDocuments[0]],
    showRequestedDocuments: true,
  }),
  false,
);
assert.equal(
  hasRequiredPublicFormDocuments({
    documentSummaries: [requiredDocumentSummary],
    requestedDocuments: [requestedDocuments[0]],
    showRequestedDocuments: true,
  }),
  true,
);
assert.equal(
  hasRequiredPublicFormDocuments({
    documentSummaries: [],
    requestedDocuments: [requestedDocuments[1]],
    showRequestedDocuments: true,
  }),
  true,
);

assert.equal(
  getPublicFormDocumentsSummary({
    documentSummaries: [requiredDocumentSummary],
    requestedDocuments,
    showRequestedDocuments: true,
  }),
  "1/1 required received · 0/1 optional received",
);
assert.equal(
  getPublicFormDocumentsSummary({
    documentSummaries: [],
    requestedDocuments: [requestedDocuments[1]],
    showRequestedDocuments: true,
  }),
  "0/1 optional received",
);

console.log("Public form resume routing contract: passed");
