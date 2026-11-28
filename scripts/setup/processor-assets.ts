import { getFiservSignedReviewProvenance, getFiservSignedReviewResource, readVerifiedFiservSignedReviewResource } from "../../modules/online-forms/fiserv-signed-review-resources";

async function main() {
  for (const expected of getFiservSignedReviewProvenance().resources) {
    const registered = getFiservSignedReviewResource(expected.resourceId)!;
    const verified = await readVerifiedFiservSignedReviewResource(expected.resourceId).catch(() => null);
    console.log(`${verified ? "Verified" : "Missing or invalid"}: ${registered.repositoryPath}`);
    if (!verified) process.exitCode = 1;
  }
  if (process.exitCode) {
    console.error("Supply authorized exact-version files using docs/operator-processor-assets.md. No download or replacement is performed.");
  }
}
void main();
