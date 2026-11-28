import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  ApplicationDetailSignedAgreementCard,
  SignedAgreementFinalizedRailSection,
} from "@/components/applications/signed-agreement-download-link";

const repositoryRoot = process.cwd();
const pageSource = readFileSync(
  path.join(repositoryRoot, "modules/applications/application-detail-data.ts"),
  "utf8",
);
const workspaceSource = readFileSync(
  path.join(
    repositoryRoot,
    "app/dashboard/applications/[id]/application-detail-workspace.tsx",
  ),
  "utf8",
);
const sharedPrimitiveSource = readFileSync(
  path.join(
    repositoryRoot,
    "components/applications/signed-agreement-download-link.tsx",
  ),
  "utf8",
);

function renderApplicationDetail(
  props: React.ComponentProps<typeof ApplicationDetailSignedAgreementCard>,
) {
  return renderToStaticMarkup(
    React.createElement(ApplicationDetailSignedAgreementCard, props),
  );
}

const notFinalizedMarkup = renderApplicationDetail({
  state: "not_finalized",
});
assert.match(notFinalizedMarkup, /Signed agreement/);
assert.match(
  notFinalizedMarkup,
  /Available once the merchant completes signing\. The signed documents appear here after signing evidence is captured\./,
);
assert.match(notFinalizedMarkup, /text-\[12\.5px\] leading-relaxed/);
assert.doesNotMatch(notFinalizedMarkup, /href=/);

const preparingMarkup = renderApplicationDetail({ state: "preparing" });
assert.match(preparingMarkup, /Preparing signed agreement…/);
assert.match(
  preparingMarkup,
  /The signed documents are being generated and finalized\./,
);
assert.match(
  preparingMarkup,
  /mt-0\.5 size-4 shrink-0 animate-spin text-\[#0F766E\]/,
);
assert.doesNotMatch(preparingMarkup, /href=/);

const failedMarkup = renderApplicationDetail({
  state: "failed",
  canRetry: true,
});
assert.match(failedMarkup, /Finalization failed/);
assert.match(
  failedMarkup,
  /We couldn&#x27;t finalize the signed agreement\. Retry to generate the signed documents again\./,
);
assert.match(failedMarkup, /bg-\[#FDF2F2\] px-3\.5 py-3/);
assert.match(failedMarkup, /Retry finalization/);
assert.match(failedMarkup, /inline-flex w-full items-center/);

const failedWithoutRetryMarkup = renderApplicationDetail({
  state: "failed",
  isSyntheticFixture: true,
  canRetry: false,
});
assert.doesNotMatch(failedWithoutRetryMarkup, /Retry finalization/);

const signedApplicationHref =
  "/applications/application-a/fiserv-artifacts/version-a/signed_pdf/download";
const signatureCertificateHref =
  "/applications/application-a/fiserv-artifacts/version-a/esignature_certificate/download";
const finalizedMarkup = renderApplicationDetail({
  state: "finalized",
  signedApplicationHref,
  signatureCertificateHref,
  metadata: "v3 · Jul 11, 2026, 9:41 AM",
  isSyntheticFixture: true,
});
assert.match(finalizedMarkup, /Signed Application/);
assert.match(finalizedMarkup, /Signature Certificate/);
assert.match(finalizedMarkup, new RegExp(`href="${signedApplicationHref}"`));
assert.match(finalizedMarkup, new RegExp(`href="${signatureCertificateHref}"`));
assert.notEqual(signedApplicationHref, signatureCertificateHref);
assert.match(finalizedMarkup, /v3 · Jul 11, 2026, 9:41 AM/);
assert.match(finalizedMarkup, /space-y-1/);
assert.match(finalizedMarkup, /gap-3 py-2 text-left/);
assert.match(finalizedMarkup, /size-4 shrink-0 text-\[#94A3B8\]/);
assert.match(
  finalizedMarkup,
  /transition-colors group-hover:text-\[#0F766E\]/,
);
assert.match(finalizedMarkup, /mt-1 border-t border-\[#EEF2F6\] pt-2/);
assert.match(
  finalizedMarkup,
  /Synthetic fixture evidence\. Do not treat as merchant-signed\./,
);
assert.match(finalizedMarkup, /bg-\[#FFF3E9\] px-3 py-2\.5/);
assert.doesNotMatch(finalizedMarkup, /hover:bg-\[#FAFBFC\]/);

const malformedFinalizedMarkup = renderApplicationDetail({
  state: "finalized",
  signedApplicationHref,
  signatureCertificateHref: null,
  metadata: "v3 · Jul 11, 2026, 9:41 AM",
});
assert.match(
  malformedFinalizedMarkup,
  /Available once the merchant completes signing/,
);
assert.doesNotMatch(malformedFinalizedMarkup, /href=/);

assert.match(
  sharedPrimitiveSource,
  /ShieldCheck[\s\S]*className="size-4 shrink-0 text-\[#94A3B8\]"[\s\S]*strokeWidth=\{1\.8\}/,
);
assert.match(
  sharedPrimitiveSource,
  /FileText[\s\S]*className="size-4 shrink-0 text-\[#94A3B8\]"[\s\S]*strokeWidth=\{1\.8\}/,
);
assert.match(sharedPrimitiveSource, /presentation = "documents"/);

const documentsMarkup = renderToStaticMarkup(
  React.createElement(SignedAgreementFinalizedRailSection, {
    signedApplicationHref: "/documents/signed",
    signatureCertificateHref: "/documents/certificate",
    metadata: "v2 · Existing Documents treatment",
    isSyntheticFixture: true,
  }),
);
assert.match(documentsMarkup, /rounded-\[7px\] px-2 py-1\.5/);
assert.match(documentsMarkup, /inline-flex size-7/);
assert.doesNotMatch(documentsMarkup, /presentation="application-detail"/);
assert.doesNotMatch(documentsMarkup, /lucide-file-text/);

assert.match(pageSource, /const hasArtifactVersionRecords =\s*\(fiservFinalArtifactStatus\?\.versions\.length \?\? 0\) > 0;/);
assert.match(
  pageSource,
  /const fiservFinalArtifacts:[\s\S]*?hasArtifactVersionRecords\s*\? \{[\s\S]*?: null;/,
);
assert.doesNotMatch(pageSource, /applicationSigningCeremonies/);
assert.doesNotMatch(pageSource, /hasSigningCeremonyHistory/);
assert.match(
  pageSource,
  /fiservFinalArtifactStatus\?\.state === "finalized"[\s\S]*signedApplication\.available === true[\s\S]*signatureCertificate\.available === true/,
);
assert.match(
  pageSource,
  /artifactVersionId: authoritativeArtifactVersion\.id,[\s\S]*kind: "signed_pdf"/,
);
assert.match(
  pageSource,
  /artifactVersionId: authoritativeArtifactVersion\.id,[\s\S]*kind: "esignature_certificate"/,
);
assert.doesNotMatch(pageSource, /storageKey|blob\.vercel-storage\.com/);

const signedRailStart = workspaceSource.indexOf(
  "function ApplicationSignedAgreementRailSection",
);
const signedRailEnd = workspaceSource.indexOf(
  "function AssignmentCard",
  signedRailStart,
);
assert.ok(signedRailStart >= 0 && signedRailEnd > signedRailStart);
const signedRailSource = workspaceSource.slice(signedRailStart, signedRailEnd);
assert.match(signedRailSource, /if \(!artifacts\) \{\s*return null;/);
assert.doesNotMatch(signedRailSource, /signatureRequired|hasSigningCeremonyHistory/);
assert.match(
  signedRailSource,
  /artifacts\?\.state === "failed" && !artifacts\.isSyntheticFixture/,
);
assert.match(signedRailSource, /router\.refresh\(\)/);
assert.match(
  signedRailSource,
  /result\.status === "preparing"[\s\S]*router\.refresh\(\)[\s\S]*return;/,
);
assert.doesNotMatch(signedRailSource, /Signed agreement is ready/);
assert.doesNotMatch(signedRailSource, /useSyntheticEvidence/);

const railStart = workspaceSource.indexOf("function Rail(");
const railEnd = workspaceSource.indexOf("function SectionCard", railStart);
assert.ok(railStart >= 0 && railEnd > railStart);
const railSource = workspaceSource.slice(railStart, railEnd);
const assignmentIndex = railSource.indexOf("<AssignmentCard");
const agreementIndex = railSource.indexOf(
  "<ApplicationSignedAgreementRailSection",
);
const pricingIndex = railSource.indexOf("<PricingCard");
const sourceIndex = railSource.indexOf("<SourceCard");
const recordIndex = railSource.indexOf("<RecordCard");
assert.ok(
  assignmentIndex < agreementIndex &&
    agreementIndex < pricingIndex &&
    pricingIndex < sourceIndex &&
    sourceIndex < recordIndex,
  "rail ordering must remain Assignment → Signed agreement → Pricing → Source → Record",
);
assert.match(workspaceSource, /grid grid-cols-\[1fr_320px\] gap-6 pt-5/);
assert.match(
  workspaceSource,
  /active === "overview" \? <Rail application=\{localApplication\} \/> : null/,
);

console.log("Application Detail signed-agreement tests passed.");
