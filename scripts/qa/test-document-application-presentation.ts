import assert from "node:assert/strict";

import { getFriendlyApplicationReference } from "@/modules/applications/application-reference";
import { getDocumentApplicationSourceLabel } from "@/modules/documents/queries";

const id = "12345678-1234-4123-8123-123456789abc";
for (const externalReference of [
  null,
  "",
  "application-start:synthetic-receipt",
  " public-session:synthetic-session ",
  " application-start:synthetic-receipt ",
  "87654321-1234-4123-8123-123456789abc"
]) {
  assert.equal(getFriendlyApplicationReference({ id, externalReference }), "APP-12345678");
}
for (const externalReference of ["CUSTOMER-42", " Merchant reference 42 "]) {
  assert.equal(getFriendlyApplicationReference({ id, externalReference }), externalReference);
}

const canonicalOrigin = {
  applicationEntry: { kind: "online_form", formId: "synthetic-form", formVersion: 1 }
};
const cases = [
  { name: "canonical online using packet access", draftData: canonicalOrigin,
    publicSubmissionSourceType: "individual_packet", hasIndividualPacketCompletionLink: true,
    expected: "Reusable online form" },
  { name: "canonical origin without session continuity", draftData: canonicalOrigin,
    publicSubmissionSourceType: null, hasIndividualPacketCompletionLink: false,
    expected: "Reusable online form" },
  { name: "individual packet", draftData: {},
    publicSubmissionSourceType: "individual_packet", hasIndividualPacketCompletionLink: true,
    expected: "Individual packet" },
  { name: "unstarted individual packet", draftData: null,
    publicSubmissionSourceType: null, hasIndividualPacketCompletionLink: true,
    expected: "Individual packet" },
  { name: "legacy reusable with completion link", draftData: {},
    publicSubmissionSourceType: "evergreen_online_form", hasIndividualPacketCompletionLink: true,
    expected: "Reusable online form" },
  { name: "legacy reusable without completion link", draftData: null,
    publicSubmissionSourceType: "evergreen_online_form", hasIndividualPacketCompletionLink: false,
    expected: "Reusable online form" },
  { name: "manual internal", draftData: {},
    publicSubmissionSourceType: null, hasIndividualPacketCompletionLink: false,
    expected: "Manual/internal" }
];
for (const fixture of cases) {
  assert.equal(getDocumentApplicationSourceLabel(fixture), fixture.expected, fixture.name);
}
console.log("Documents Application identity and provenance checks passed.");
