import assert from "node:assert/strict";

type Environment = Readonly<Record<string, string | undefined>>;
type Read = (path: string) => Record<string, unknown>;
const storeId = (value: unknown) => typeof value === "string" ? /^vercel_blob_rw_([^_]+)_/.exec(value)?.[1] : undefined;

/** Live assignments, not local labels, establish non-Production Blob ownership. */
export function verifyDocumentBlobTarget(env: Environment, token: string, read: Read) {
  assert.notEqual(env.VERCEL_ENV, "production", "Production tests are not authorized");
  assert.notEqual(env.VERCEL_TARGET_ENV, "production", "Production tests are not authorized");
  const environment = env.QA_VERCEL_ENVIRONMENT ?? "development";
  assert.ok(environment === "development" || environment === "preview", "QA environment must be Development or Preview");
  const project = env.QA_VERCEL_PROJECT_ID?.trim() ?? "";
  const team = env.QA_VERCEL_TEAM_ID?.trim() ?? "";
  const expectedStore = env.QA_BLOB_STORE_ID?.trim() ?? "";
  assert.ok(/^prj_[A-Za-z0-9]+$/.test(project) && /^team_[A-Za-z0-9]+$/.test(team) && /^[A-Za-z0-9]+$/.test(expectedStore),
    "Explicit operator-owned QA project/team/store required");
  // Assert booleans so credential values never enter assertion diagnostics.
  assert.ok(storeId(token) === expectedStore, "Local Blob credential must match expected QA store");
  const response = read(`/v9/projects/${project}/env?teamId=${team}`);
  const envs = response.envs as Array<{ id: string; key: string; target: string[]; gitBranch?: string | null }>;
  assert.ok(Array.isArray(envs), "Live environment listing required");
  const blobs = envs.filter(entry => entry.key === "BLOB_READ_WRITE_TOKEN");
  const selected = blobs.filter(entry => entry.target.includes(environment));
  const production = blobs.filter(entry => entry.target.includes("production"));
  assert.equal(selected.length, 1, "Unique non-Production Blob assignment required");
  assert.ok(!selected[0].gitBranch, "Branch-specific Blob assignment requires a separately scoped verifier");
  const selectedToken = read(`/v1/projects/${project}/env/${encodeURIComponent(selected[0].id)}?teamId=${team}`).value;
  assert.ok(selectedToken === token && storeId(selectedToken) === expectedStore,
    "Local credential must match live selected environment assignment");
  // A new Development/Preview-only installation has no Production assignment.
  // If any exist, every one must be demonstrably separate from the test store.
  for (const assignment of production) {
    const value = read(`/v1/projects/${project}/env/${encodeURIComponent(assignment.id)}?teamId=${team}`).value;
    assert.ok(storeId(value) && storeId(value) !== expectedStore && value !== token, "Production Blob store must differ");
  }
  return { environment, storeId: expectedStore, productionAssignments: production.length };
}
