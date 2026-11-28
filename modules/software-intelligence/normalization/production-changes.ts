import { deploymentProjectId } from "../deployment-config";
import type {
  ProductionCadenceDay,
  ProductionDeployment,
  ProductionDeploymentState,
  SoftwareIntelligenceProductionChanges,
} from "@/modules/software-intelligence/contracts";

export type VercelDeploymentPayload = {
  uid?: unknown;
  id?: unknown;
  url?: unknown;
  state?: unknown;
  readyState?: unknown;
  target?: unknown;
  created?: unknown;
  createdAt?: unknown;
  buildingAt?: unknown;
  ready?: unknown;
  readyAt?: unknown;
  inspectorUrl?: unknown;
  meta?: unknown;
};

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function timestamp(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === "string") {
    const numeric = Number(value);
    const parsed = Number.isFinite(numeric) ? numeric : Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function state(value: unknown): ProductionDeploymentState {
  const normalized = text(value)?.toUpperCase();
  if (
    normalized === "READY" ||
    normalized === "BUILDING" ||
    normalized === "ERROR" ||
    normalized === "CANCELED" ||
    normalized === "QUEUED" ||
    normalized === "INITIALIZING"
  ) {
    return normalized;
  }
  return "UNKNOWN";
}

function safeHttpsUrl(value: unknown, allowVercelDeploymentHost = false) {
  const raw = text(value);
  if (!raw) return null;
  const candidate = raw.startsWith("http") ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    const validHost =
      url.hostname.endsWith("vercel.com") ||
      (allowVercelDeploymentHost && url.hostname.endsWith("vercel.app"));
    return url.protocol === "https:" && validHost ? url.toString() : null;
  } catch {
    return null;
  }
}

function safeCommitMessage(value: unknown) {
  const message = text(value)?.split(/\r?\n/, 1)[0]?.trim();
  if (!message) return null;
  return message
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[identifier]")
    .slice(0, 160);
}

function deploymentMeta(payload: VercelDeploymentPayload) {
  return payload.meta && typeof payload.meta === "object"
    ? (payload.meta as Record<string, unknown>)
    : {};
}

function normalizeDeployment(
  payload: VercelDeploymentPayload,
  currentDeploymentId: string | null,
): ProductionDeployment | null {
  const deploymentId = text(payload.uid) ?? text(payload.id);
  const createdAt = timestamp(payload.createdAt ?? payload.created);
  const deploymentUrl = safeHttpsUrl(payload.url, true);
  if (!deploymentId || !createdAt || !deploymentUrl) return null;

  const meta = deploymentMeta(payload);
  const gitSha = text(meta.githubCommitSha) ?? text(meta.gitCommitSha);
  const branch = text(meta.githubCommitRef) ?? text(meta.gitCommitRef);
  const commitMessage =
    safeCommitMessage(meta.githubCommitMessage) ??
    safeCommitMessage(meta.gitCommitMessage);
  const buildingAt = timestamp(payload.buildingAt);
  const readyAt = timestamp(payload.readyAt ?? payload.ready);
  const durationSeconds =
    buildingAt && readyAt
      ? Math.max(0, Math.round((Date.parse(readyAt) - Date.parse(buildingAt)) / 1000))
      : null;
  const shortSha = gitSha ? gitSha.slice(0, 7) : null;

  return {
    deploymentId,
    state: state(payload.state ?? payload.readyState),
    createdAt,
    buildingAt,
    readyAt,
    durationSeconds,
    gitSha,
    shortSha,
    branch,
    title:
      commitMessage ??
      (shortSha ? `Production deployment ${shortSha}` : "Production deployment"),
    deploymentUrl,
    inspectorUrl: safeHttpsUrl(payload.inspectorUrl),
    current: deploymentId === currentDeploymentId,
    redeployCount: 1,
  };
}

function groupRedeployments(rows: ProductionDeployment[]) {
  const groups = new Map<string, ProductionDeployment[]>();
  for (const row of rows) {
    const key = row.gitSha ? `sha:${row.gitSha}` : `deployment:${row.deploymentId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return Array.from(groups.values())
    .map((group) => {
      const current = group.find((row) => row.current);
      const representative = current ?? group[0];
      return {
        ...representative,
        current: group.some((row) => row.current),
        redeployCount: group.length,
      };
    })
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

function cadence(rows: ProductionDeployment[]): ProductionCadenceDay[] {
  const days = new Map<string, ProductionCadenceDay>();
  for (const row of rows) {
    const date = row.createdAt.slice(0, 10);
    const day = days.get(date) ?? { date, deployments: 0, ready: 0, failed: 0 };
    day.deployments += 1;
    if (row.state === "READY") day.ready += 1;
    if (row.state === "ERROR" || row.state === "CANCELED") day.failed += 1;
    days.set(date, day);
  }
  return Array.from(days.values()).sort((left, right) =>
    left.date.localeCompare(right.date),
  );
}

export function normalizeProductionChanges({
  deployments,
  currentDeploymentId,
}: {
  deployments: VercelDeploymentPayload[];
  currentDeploymentId: string | null;
}): SoftwareIntelligenceProductionChanges {
  const normalized = deployments
    .filter((deployment) => text(deployment.target)?.toLowerCase() === "production")
    .map((deployment) => normalizeDeployment(deployment, currentDeploymentId))
    .filter((deployment): deployment is ProductionDeployment => Boolean(deployment));

  return {
    source: "vercel",
    environment: "production",
    window: "30d",
    projectId: deploymentProjectId(),
    deployments: groupRedeployments(normalized),
    cadence: cadence(normalized),
    deploymentCount: normalized.length,
    readyCount: normalized.filter((deployment) => deployment.state === "READY").length,
    failedCount: normalized.filter(
      (deployment) => deployment.state === "ERROR" || deployment.state === "CANCELED",
    ).length,
    currentDeploymentId,
  };
}
