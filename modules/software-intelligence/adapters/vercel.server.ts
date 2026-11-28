import { deploymentHost, deploymentProjectId } from "../deployment-config";
import "server-only";

import type {
  SoftwareIntelligenceProductionChanges,
  SoftwareIntelligenceSourceResult,
} from "@/modules/software-intelligence/contracts";
import {
  normalizeProductionChanges,
  type VercelDeploymentPayload,
} from "@/modules/software-intelligence/normalization/production-changes";
import {
  createCachedSourceReader,
  readUncachedSource,
  SoftwareIntelligenceSourceError,
} from "@/modules/software-intelligence/source-state.server";

const VERCEL_API = "https://api.vercel.com";
const VERCEL_PROJECT_ID = deploymentProjectId();
const PRODUCTION_HOST = deploymentHost();
const PAGE_LIMIT = 50;
const MAX_PAGES = 2;
const TIMEOUT_MS = 8_000;

type DeploymentListPayload = {
  deployments?: unknown;
  pagination?: { next?: unknown };
};

type VercelGet = (path: string) => Promise<unknown>;

async function vercelGet(path: string) {
  const token = process.env.VERCEL_SOFTWARE_INTELLIGENCE_TOKEN;
  if (!token || !VERCEL_PROJECT_ID || !PRODUCTION_HOST) {
    throw new SoftwareIntelligenceSourceError(
      "Missing VERCEL_SOFTWARE_INTELLIGENCE_TOKEN.",
    );
  }

  let response: Response;
  try {
    response = await fetch(`${VERCEL_API}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SoftwareIntelligenceSourceError("Vercel Production read failed.");
  }
  if (!response.ok) {
    throw new SoftwareIntelligenceSourceError(
      `Vercel Production read failed (${response.status}).`,
    );
  }
  return response.json() as Promise<unknown>;
}

function listPayload(value: unknown): DeploymentListPayload {
  if (!value || typeof value !== "object") {
    throw new SoftwareIntelligenceSourceError(
      "Vercel returned an unsupported deployment result shape.",
    );
  }
  return value as DeploymentListPayload;
}

function deploymentRows(payload: DeploymentListPayload) {
  if (!Array.isArray(payload.deployments)) {
    throw new SoftwareIntelligenceSourceError(
      "Vercel returned an unsupported deployment result shape.",
    );
  }
  return payload.deployments.filter(
    (deployment): deployment is VercelDeploymentPayload =>
      Boolean(deployment) && typeof deployment === "object",
  );
}

function idFromDeployment(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const deployment = value as Record<string, unknown>;
  const id = deployment.uid ?? deployment.id;
  return typeof id === "string" && id.trim() ? id : null;
}

export function createVercelDeploymentListPath({
  since,
  until,
}: {
  since: number;
  until?: number;
}) {
  const params = new URLSearchParams({
    projectId: VERCEL_PROJECT_ID,
    target: "production",
    since: String(since),
    limit: String(PAGE_LIMIT),
  });
  if (until !== undefined) params.set("until", String(until));
  return `/v6/deployments?${params.toString()}`;
}

const productionChangesCache =
  createCachedSourceReader<SoftwareIntelligenceProductionChanges>({
    source: "productionChanges",
    ttlMs: 10 * 60_000,
    maxStaleMs: 60 * 60_000,
    defaultFailureLimitation: "Vercel Production Changes refresh failed.",
  });

export async function readVercelProductionChanges({
  get = vercelGet,
  now = new Date(),
  uncached = false,
}: {
  get?: VercelGet;
  now?: Date;
  uncached?: boolean;
} = {}): Promise<SoftwareIntelligenceSourceResult<SoftwareIntelligenceProductionChanges>> {
  return (uncached ? readUncachedSource : productionChangesCache.read)(async () => {
    const since = now.getTime() - 30 * 86_400_000;
    const first = listPayload(await get(createVercelDeploymentListPath({ since })));
    const rows = deploymentRows(first);
    let next =
      typeof first.pagination?.next === "number"
        ? first.pagination.next
        : typeof first.pagination?.next === "string" &&
            Number.isFinite(Number(first.pagination.next))
          ? Number(first.pagination.next)
          : null;
    let pages = 1;

    if (next !== null && rows.length < PAGE_LIMIT * MAX_PAGES) {
      const second = listPayload(
        await get(createVercelDeploymentListPath({ since, until: next })),
      );
      rows.push(...deploymentRows(second).slice(0, PAGE_LIMIT));
      next = second.pagination?.next == null ? null : next;
      pages += 1;
    }

    let currentDeploymentId: string | null = null;
    let currentLookupUnavailable = false;
    try {
      currentDeploymentId = idFromDeployment(
        await get(`/v13/deployments/${PRODUCTION_HOST}?withGitRepoInfo=true`),
      );
    } catch {
      currentLookupUnavailable = true;
    }

    const data = normalizeProductionChanges({
      deployments: rows.slice(0, PAGE_LIMIT * MAX_PAGES),
      currentDeploymentId,
    });
    const productionRows = rows.filter(
      (row) =>
        typeof row.target === "string" && row.target.toLowerCase() === "production",
    );
    const nonProductionRows = rows.length - productionRows.length;
    const malformedProductionRows = productionRows.length - data.deploymentCount;
    const truncated = pages === MAX_PAGES && next !== null;
    const currentMissingFromHistory =
      currentDeploymentId !== null &&
      !data.deployments.some((deployment) => deployment.current);
    const missingShaCount = data.deployments.filter(
      (deployment) => deployment.gitSha === null,
    ).length;
    const partial =
      currentLookupUnavailable ||
      currentMissingFromHistory ||
      nonProductionRows > 0 ||
      malformedProductionRows > 0 ||
      missingShaCount > 0 ||
      truncated;
    const asOf = data.deployments.reduce<string | null>((latest, deployment) => {
      const candidate = deployment.readyAt ?? deployment.createdAt;
      return !latest || candidate > latest ? candidate : latest;
    }, null);

    return {
      data,
      availability: partial ? "partial" : "complete",
      outcome: data.deploymentCount > 0 ? "data" : "zero",
      asOf,
      limitations: [
        "READY represents Vercel deployment lifecycle success, not application health.",
        ...(currentLookupUnavailable
          ? ["The canonical current Production deployment could not be resolved."]
          : []),
        ...(currentMissingFromHistory
          ? ["The current Production deployment was outside or absent from the bounded history."]
          : []),
        ...(nonProductionRows > 0
          ? ["Unexpected non-Production deployments were excluded."]
          : []),
        ...(malformedProductionRows > 0
          ? ["One or more Production deployments lacked required Vercel fields."]
          : []),
        ...(missingShaCount > 0
          ? ["One or more Production deployment groups lacked an exact Git SHA."]
          : []),
        ...(truncated
          ? ["The 30-day Production window exceeded the 100-deployment read bound."]
          : []),
      ],
    };
  }, now);
}

export const vercelAdapterTestSupport = {
  clearCache: () => productionChangesCache.clear(),
};
