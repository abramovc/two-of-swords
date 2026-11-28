import { neon } from "@neondatabase/serverless";

type NeonTarget = {
  projectId: string | null;
  branchId: string | null;
  databaseName: string;
};

export type FullStandardSetupIntegrationTarget = {
  databaseUrl: string;
  target: { projectId: string; branchId: string; databaseName: string };
};

type Environment = Readonly<Record<string, string | undefined>>;

function sameTarget(left: NeonTarget, right: NeonTarget) {
  return (
    left.projectId === right.projectId &&
    left.branchId === right.branchId &&
    left.databaseName === right.databaseName
  );
}

function isValidNeonConnectionUrl(value: string, databaseName: string) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
      url.hostname.endsWith(".neon.tech") &&
      url.pathname.slice(1) === databaseName
    );
  } catch {
    return false;
  }
}

export function getFullStandardSetupIntegrationTarget(
  environment: Environment,
): FullStandardSetupIntegrationTarget {
  if (environment.FULL_STANDARD_SETUP_INTEGRATION_ALLOW !== "1") {
    throw new Error(
      "Full Standard setup integration test requires FULL_STANDARD_SETUP_INTEGRATION_ALLOW=1.",
    );
  }

  const databaseUrl = environment.FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL;
  const target = { projectId: environment.QA_NEON_PROJECT_ID ?? "", branchId: environment.QA_NEON_BRANCH_ID ?? "", databaseName: environment.QA_DATABASE_NAME ?? "" };
  if (environment.VERCEL_ENV === "production" || Object.values(target).some(v => !v.trim()) ||
      target.branchId === environment.QA_PRODUCTION_NEON_BRANCH_ID) {
    throw new Error("Explicit isolated QA target identity is required.");
  }

  if (!databaseUrl || !isValidNeonConnectionUrl(databaseUrl, target.databaseName)) {
    throw new Error(
      "Full Standard setup integration test requires a valid dedicated Neon development database URL.",
    );
  }

  return { databaseUrl, target };
}

export function describeFullStandardSetupIntegrationTarget(target: NeonTarget) {
  return `Neon project ${target.projectId}, branch ${target.branchId}, database ${target.databaseName}`;
}

export async function verifyFullStandardSetupIntegrationTarget(
  environment: Environment = process.env,
) {
  const configured = getFullStandardSetupIntegrationTarget(environment);
  const sql = neon(configured.databaseUrl);
  const rows = await sql`
    select
      current_database() as "databaseName",
      current_setting('neon.project_id', true) as "projectId",
      current_setting('neon.branch_id', true) as "branchId"
  `;
  const actual = rows[0] as NeonTarget | undefined;

  if (!actual || actual.branchId === environment.QA_PRODUCTION_NEON_BRANCH_ID) {
    throw new Error("Full Standard setup integration target is not approved development.");
  }

  if (!sameTarget(actual, configured.target)) {
    throw new Error("Full Standard setup integration target did not match approved development.");
  }

  return configured;
}
