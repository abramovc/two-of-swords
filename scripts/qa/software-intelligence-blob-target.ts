import { deploymentHost, deploymentProjectId } from "@/modules/software-intelligence/deployment-config";

type Environment = Readonly<Record<string, string | undefined>>;
export type BlobQaTarget = { project: string; team: string; developmentStore: string; productionStore: string };

const storeId = (token: unknown) => typeof token === "string" ? /^vercel_blob_rw_([^_]+)_/.exec(token)?.[1] : undefined;

/** No provider reads or writes are allowed before this explicit target check. */
export function getSoftwareIntelligenceBlobTarget(env: Environment): BlobQaTarget {
  if (env.SI_BLOB_QA_ALLOW !== "1" || env.VERCEL_ENV === "production" || env.VERCEL_TARGET_ENV === "production") {
    throw new Error("Explicit isolated Development Blob opt-in required.");
  }
  const project = env.QA_VERCEL_PROJECT_ID?.trim() ?? "";
  const team = env.QA_VERCEL_TEAM_ID?.trim() ?? "";
  const developmentStore = env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT?.trim() ?? "";
  const productionStore = env.SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION?.trim() ?? "";
  if (!/^prj_[A-Za-z0-9]+$/.test(project) || !/^team_[A-Za-z0-9]+$/.test(team) ||
      !deploymentHost(env) || deploymentProjectId(env) !== project ||
      !/^[A-Za-z0-9]+$/.test(developmentStore) || !/^[A-Za-z0-9]+$/.test(productionStore) ||
      developmentStore === productionStore || storeId(env.BLOB_READ_WRITE_TOKEN) !== developmentStore) {
    throw new Error("Explicit project, team, snapshot identity and distinct Blob store bindings are required.");
  }
  return { project, team, developmentStore, productionStore };
}

export function verifySoftwareIntelligenceBlobBinding(
  target: BlobQaTarget,
  token: string,
  read: (path: string) => Record<string, unknown>,
) {
  const { project, team } = target;
  const envs = read(`/v9/projects/${project}/env?teamId=${team}`).envs as Array<{ id: string; key: string; target: string[] }>;
  const dev = envs.filter(env => env.key === "BLOB_READ_WRITE_TOKEN" && env.target.includes("development"));
  const prod = envs.filter(env => env.key === "BLOB_READ_WRITE_TOKEN" && env.target.includes("production"));
  if (dev.length !== 1 || prod.length !== 1) throw new Error("Unique Development and Production Blob assignments required.");
  const devToken = read(`/v1/projects/${project}/env/${encodeURIComponent(dev[0].id)}?teamId=${team}`).value;
  const prodToken = read(`/v1/projects/${project}/env/${encodeURIComponent(prod[0].id)}?teamId=${team}`).value;
  // Do not expose credentials in assertion diagnostics.
  if (devToken !== token || storeId(devToken) !== target.developmentStore) throw new Error("Credential does not match live Development assignment.");
  if (prodToken === token || storeId(prodToken) !== target.productionStore) throw new Error("Production Blob assignment does not match the distinct expected store.");
}
