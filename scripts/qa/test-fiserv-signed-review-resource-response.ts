import assert from "node:assert/strict";

import { getFiservSignedReviewResourceResponse } from "@/modules/online-forms/fiserv-signed-review-resource-response";

async function main() {
let readCalls = 0;
const denied = await getFiservSignedReviewResourceResponse(
  {
    routeToken: "denied",
    resourceId: "fiserv_program_guide",
    disposition: "inline",
  },
  {
    canAccess: async () => false,
    readResource: async () => {
      readCalls += 1;
      return null;
    },
  },
);
assert.equal(denied.status, 404);
assert.equal(readCalls, 0, "Denied cohorts must not read repository assets.");

const unknown = await getFiservSignedReviewResourceResponse(
  {
    routeToken: "allowed",
    resourceId: "../../secret",
    disposition: "inline",
  },
  {
    canAccess: async () => true,
    readResource: async () => {
      readCalls += 1;
      return null;
    },
  },
);
assert.equal(unknown.status, 404);

const unreadable = await getFiservSignedReviewResourceResponse(
  {
    routeToken: "allowed",
    resourceId: "fiserv_program_guide",
    disposition: "inline",
  },
  {
    canAccess: async () => true,
    readResource: async () => {
      throw new Error("synthetic repository path must not escape");
    },
  },
);
assert.equal(unreadable.status, 404);
assert.equal(await unreadable.text(), "");

let authorizationChecks = 0;
const revokedDuringRead = await getFiservSignedReviewResourceResponse(
  {
    routeToken: "allowed-then-revoked",
    resourceId: "fiserv_program_guide",
    disposition: "inline",
  },
  {
    canAccess: async () => {
      authorizationChecks += 1;
      return authorizationChecks === 1;
    },
    readResource: async () => ({
      resource: {
        resourceId: "fiserv_program_guide",
        displayName: "Program Guide",
        legalTitle: "Merchant Services Program Terms and Conditions",
        version: "GenCP-KB-2907_PG_07.01.26",
        pageCount: 38,
        checksumSha256: "a".repeat(64),
        repositoryPath: "not-exposed.pdf",
        downloadFilename: "fiserv-program-guide.pdf",
      },
      bytes: Buffer.from("%PDF-revoked-during-read"),
    }),
  },
);
assert.equal(revokedDuringRead.status, 404);
assert.equal(authorizationChecks, 2);

const bytes = Buffer.from("%PDF-synthetic-safe-response");
const attachment = await getFiservSignedReviewResourceResponse(
  {
    routeToken: "allowed",
    resourceId: "fiserv_program_guide",
    disposition: "attachment",
  },
  {
    canAccess: async () => true,
    readResource: async () => ({
      resource: {
        resourceId: "fiserv_program_guide",
        displayName: "Program Guide",
        legalTitle: "Merchant Services Program Terms and Conditions",
        version: "GenCP-KB-2907_PG_07.01.26",
        pageCount: 38,
        checksumSha256: "a".repeat(64),
        repositoryPath: "not-exposed.pdf",
        downloadFilename: "fiserv-program-guide.pdf",
      },
      bytes,
    }),
  },
);
assert.equal(attachment.status, 200);
assert.equal(attachment.headers.get("content-type"), "application/pdf");
assert.match(attachment.headers.get("content-disposition") ?? "", /^attachment;/);
assert.equal(attachment.headers.get("cache-control"), "private, no-store");
assert.equal(attachment.headers.get("x-content-type-options"), "nosniff");
assert.equal(attachment.headers.get("referrer-policy"), "no-referrer");
assert.equal(attachment.headers.get("content-length"), String(bytes.byteLength));
assert.equal(Buffer.from(await attachment.arrayBuffer()).compare(bytes), 0);
assert.doesNotMatch(
  [...attachment.headers.values()].join(" "),
  /not-exposed\.pdf/,
);

console.log(
  "Fiserv signed-Review resource denial, allowlist, exact-byte response, and private-header checks passed.",
);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
