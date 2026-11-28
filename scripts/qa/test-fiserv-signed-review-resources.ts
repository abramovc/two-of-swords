import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import {
  getFiservSignedReviewManifest,
  getFiservSignedReviewResource,
  readVerifiedFiservSignedReviewResource,
} from "@/modules/online-forms/fiserv-signed-review-resources";

async function main() {
const manifest = getFiservSignedReviewManifest();

assert.equal(manifest.contractVersion, "fiserv_signed_review_v1");
assert.equal(manifest.resources.length, 2);
assert.deepEqual(
  manifest.resources.map((resource) => resource.resourceId),
  ["fiserv-citizens-mpa", "fiserv_program_guide"],
);
assert.equal(
  manifest.fingerprint,
  "79eee16c457a501d8c7e6f779b956b919aa6d43bd12d5bb9ea469599cffc1d9e",
);

for (const expected of [
  {
    resourceId: "fiserv-citizens-mpa",
    version: "v2905-2026",
    pageCount: 10,
    sizeBytes: 324520,
    checksumSha256:
      "aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884",
  },
  {
    resourceId: "fiserv_program_guide",
    version: "GenCP-KB-2907_PG_07.01.26",
    pageCount: 38,
    sizeBytes: 787531,
    checksumSha256:
      "57f0d95c1fc0520d4f2fbae1cfcb2d1741553936f3d3a03f3cb5233405ec0ce3",
  },
]) {
  const registration = getFiservSignedReviewResource(expected.resourceId);
  const verified = await readVerifiedFiservSignedReviewResource(
    expected.resourceId,
  );

  assert.ok(registration);
  assert.ok(verified);
  assert.equal(verified.resource.version, expected.version);
  assert.equal(verified.resource.checksumSha256, expected.checksumSha256);
  assert.equal(verified.bytes.byteLength, expected.sizeBytes);
  assert.ok(verified.bytes.subarray(0, 5).equals(Buffer.from("%PDF-")));

  const pdfInfo = execFileSync(
    "pdfinfo",
    [registration.repositoryPath],
    { encoding: "utf8" },
  );
  const pageMatch = pdfInfo.match(/^Pages:\s+(\d+)$/m);

  assert.ok(pageMatch, `${expected.resourceId} must expose a PDF page count.`);
  assert.equal(Number(pageMatch[1]), expected.pageCount);
}

assert.equal(getFiservSignedReviewResource("fiserv_merchant_processing_application"), null);
assert.equal(getFiservSignedReviewResource("../Program Guide.pdf"), null);

console.log(
  "Fiserv signed-Review resource order, identity, bytes, page counts, and canonical fingerprint checks passed.",
);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
