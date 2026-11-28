import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { readPostHogExperience, readPostHogUsageWhere, readPostHogUsageCapabilities } from "./adapters/posthog.server";
import { readRuntimeJourneys } from "./adapters/runtime-journeys.server";
import { readSentryReliability } from "./adapters/sentry.server";
import { readVercelProductionChanges } from "./adapters/vercel.server";
import type { SoftwareIntelligenceReadModel } from "./contracts";
import { ageSource, evidenceTime, incompatibleSnapshot, parseSnapshot, SOURCE_NAMES, unavailable,
  unavailableReport, validSource, type Snapshot, type SnapshotIdentity, type SourceName } from "./snapshot";
import { snapshotEnvironment, snapshotStorage, type SnapshotStorage } from "./snapshot-storage.server";

export type SourceCollectors = { [K in SourceName]: (organizationId: string) => Promise<SoftwareIntelligenceReadModel[K]> };
export const sourceCollectors: SourceCollectors = {
  experience: () => readPostHogExperience({ uncached: true }),
  usageWhere: () => readPostHogUsageWhere({ uncached: true }),
  usageCapabilities: () => readPostHogUsageCapabilities({ uncached: true }),
  journeys: (organizationId) => readRuntimeJourneys({ organizationId, uncached: true }),
  reliability: () => readSentryReliability({ uncached: true }),
  productionChanges: () => readVercelProductionChanges({ uncached: true }),
};

export async function refreshSoftwareIntelligence({
  identity, storage = snapshotStorage, collectors = sourceCollectors, now = () => new Date(),
}: {
  identity: SnapshotIdentity; storage?: SnapshotStorage; collectors?: SourceCollectors; now?: () => Date;
}) {
  // Hold the same ETag through collection. An unavailable store or incompatible
  // writer must not collect or overwrite blindly.
  const stored = await storage.read(identity);
  if (stored && incompatibleSnapshot(stored.value, identity)) throw new Error("Incompatible Software Intelligence snapshot.");
  const startedAt = now();
  const previous = stored ? parseSnapshot(stored.value, identity, startedAt) : null;
  const results = await Promise.all(SOURCE_NAMES.map(async (name) => {
    try { return await collectors[name](identity.organizationId); }
    catch { return unavailable(now().toISOString(), "Source refresh failed."); }
  }));
  const completedAt = now();
  const report = unavailableReport(completedAt, "Source refresh failed.");
  delete report.reportLimitation;
  const refresh = {} as Snapshot["refresh"];
  for (const [index, name] of SOURCE_NAMES.entries()) {
    const result = results[index];
    const candidate = validSource(name, result) && Date.parse(result.fetchedAt) <= completedAt.getTime()
      && evidenceTime(result) <= completedAt.getTime()
      ? ageSource<unknown>(result, completedAt) : unavailable(completedAt.toISOString(), "Source returned malformed evidence.");
    const prior = previous ? ageSource<unknown>(previous.report[name], completedAt) : null;
    const older = prior?.data != null && candidate.data !== null && evidenceTime(candidate) < evidenceTime(prior);
    const succeeded = candidate.data !== null && !older;
    refresh[name] = { attemptedAt: completedAt.toISOString(), succeeded };
    if (succeeded) Object.assign(report, { [name]: candidate });
    else {
      const limitation = older ? "Source returned older evidence; retaining newer evidence." : "Latest hourly source refresh failed.";
      const fallback = prior?.data != null ? prior : candidate;
      Object.assign(report, { [name]: { ...fallback, limitations: [...new Set([...fallback.limitations, limitation, ...candidate.limitations])] } });
    }
  }
  const snapshot: Snapshot = { ...identity, formatVersion: 1, report, refresh };
  if (!parseSnapshot(snapshot, identity, completedAt) || SOURCE_NAMES.some((name) => !validSource(name, report[name]))) {
    throw new Error("Invalid Software Intelligence report.");
  }
  const result = await storage.write(snapshot, stored?.etag ?? null);
  return { result, failedSources: SOURCE_NAMES.filter((name) => !refresh[name].succeeded).length };
}

export async function refreshCurrentSoftwareIntelligence() {
  const environment = snapshotEnvironment();
  // Same organization selected by read-only-app-context; no user impersonation.
  const { rows } = await getDb().execute<{ id: string }>(sql`select id from organizations where slug = 'two-of-swords-internal'`);
  if (rows.length !== 1) throw new Error("Software Intelligence organization unavailable.");
  return refreshSoftwareIntelligence({ identity: { environment, organizationId: rows[0].id } });
}
