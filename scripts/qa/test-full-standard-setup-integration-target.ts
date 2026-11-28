import assert from "node:assert/strict";

import {
  getFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const identity = { QA_NEON_PROJECT_ID: "synthetic-project", QA_NEON_BRANCH_ID: "br-synthetic", QA_DATABASE_NAME: "neondb" };
const developmentUrl =
  "postgresql://qa:password@ep-example-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";

assert.throws(
  () => getFullStandardSetupIntegrationTarget({}),
  /FULL_STANDARD_SETUP_INTEGRATION_ALLOW=1/,
);
assert.throws(
  () =>
    getFullStandardSetupIntegrationTarget({
      ...identity, FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    }),
  /dedicated Neon development database URL/,
);
assert.throws(
  () =>
    getFullStandardSetupIntegrationTarget({
      ...identity, FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
      FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:
        "postgresql://qa:password@example.test/neondb",
    }),
  /dedicated Neon development database URL/,
);

const configured = getFullStandardSetupIntegrationTarget({
  DATABASE_URL:
    "postgresql://production:password@ep-production.us-east-2.aws.neon.tech/neondb?sslmode=require",
  ...identity, FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
  FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: developmentUrl,
});

assert.equal(configured.databaseUrl, developmentUrl);
assert.equal(configured.target.branchId, identity.QA_NEON_BRANCH_ID);

console.log("Full Standard setup integration target guard checks passed.");

assert.throws(() => getFullStandardSetupIntegrationTarget({ FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: developmentUrl }), /identity/);
assert.throws(() => getFullStandardSetupIntegrationTarget({ ...identity, VERCEL_ENV: "production", FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: developmentUrl }), /identity/);
