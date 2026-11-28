import { deploymentHost, deploymentProjectId } from "@/modules/software-intelligence/deployment-config";
import type { SoftwareIntelligenceReadModel, SoftwareIntelligenceSourceResult } from "@/modules/software-intelligence/contracts";
import { SOURCE_NAMES, type Snapshot, type SnapshotIdentity } from "@/modules/software-intelligence/snapshot";
import type { SourceCollectors } from "@/modules/software-intelligence/refresh.server";

export function snapshotFixture(identity: SnapshotIdentity, at = new Date()): Snapshot {
  const timestamp = at.toISOString();
  function source<T>(data: T, posthog = false): SoftwareIntelligenceSourceResult<T> {
    return { data, availability: "complete", freshness: "fresh", outcome: "zero", asOf: timestamp,
      fetchedAt: timestamp, limitations: [], ...(posthog ? { calculation: { calculatedAt: timestamp, isCached: false,
        cacheTargetAge: null, nextAllowedClientRefresh: null } } : {}) };
  }
  const usageIdentity = { source: "posthog", environment: "production", host: deploymentHost(),
    comparisonWindow: "current_30d_vs_previous_30d", identifiedCountsAreLowerBounds: true } as const;
  const report: SoftwareIntelligenceReadModel = {
    generatedAt: timestamp,
    experience: source({ source: "posthog", environment: "production", host: deploymentHost(),
      comparisonWindow: "current_7d_vs_previous_7d", contextWindow: "30d", minimumSamples: 10, metrics: [] }, true),
    usageWhere: source({ ...usageIdentity, authenticatedRoutePageviews: { current: 0, previous: 0 }, identifiedRouteStaff: null, routes: [] }, true),
    usageCapabilities: source({ ...usageIdentity, approvedCapabilityEvents: { current: 0, previous: 0 }, identifiedCapabilityStaff: null, capabilities: [] }, true),
    journeys: source({ source: "runtime", environment: "production", unit: "durable_records", families: [] }),
    reliability: source({ source: "sentry", environment: "vercel-production", window: "14d_split_7d", issueLimit: 20, issues: [] }),
    productionChanges: source({ source: "vercel", environment: "production", window: "30d", projectId: deploymentProjectId(),
      deployments: [], cadence: [], deploymentCount: 0, readyCount: 0, failedCount: 0, currentDeploymentId: null }),
  };
  return { ...identity, formatVersion: 1, report,
    refresh: Object.fromEntries(SOURCE_NAMES.map((name) => [name, { attemptedAt: timestamp, succeeded: true }])) as Snapshot["refresh"] };
}

export function fixtureCollectors(snapshot: Snapshot): SourceCollectors {
  return { experience: async () => snapshot.report.experience, usageWhere: async () => snapshot.report.usageWhere,
    usageCapabilities: async () => snapshot.report.usageCapabilities, journeys: async () => snapshot.report.journeys,
    reliability: async () => snapshot.report.reliability, productionChanges: async () => snapshot.report.productionChanges };
}
