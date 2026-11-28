import "server-only";

import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { isAdmin } from "@/lib/visibility";
import { HOUR_MS, parseSnapshot, unavailableReport, type SnapshotIdentity } from "./snapshot";
import { snapshotEnvironment, snapshotStorage, type SnapshotStorage } from "./snapshot-storage.server";

export class SoftwareIntelligenceAuthorizationError extends Error {
  constructor() {
    super("Software Intelligence is available to active Admins only.");
    this.name = "SoftwareIntelligenceAuthorizationError";
  }
}

export function createSoftwareIntelligenceReadModelLoader({
  getContext, storage = snapshotStorage, environment = snapshotEnvironment, now = () => new Date(),
}: {
  getContext: typeof getReadOnlyCurrentAppContext;
  storage?: Pick<SnapshotStorage, "read">;
  environment?: () => SnapshotIdentity["environment"];
  now?: () => Date;
}) {
  return async function loadSoftwareIntelligenceReadModel() {
    const context = await getContext();
    if (!context || context.membership.status !== "active"
      || !isAdmin({ ...context, membership: { ...context.membership, status: "active" } })) {
      throw new SoftwareIntelligenceAuthorizationError();
    }
    // Authorization dominates even environment/credential resolution and Blob I/O.
    // This module has no collector imports or refresh fallback.
    try {
      const identity = { environment: environment(), organizationId: context.organization.id };
      const stored = await storage.read(identity);
      const readAt = now();
      if (!stored) return unavailableReport(readAt, "The hourly report has not been generated yet.");
      const snapshot = parseSnapshot(stored.value, identity, readAt);
      if (!snapshot) return unavailableReport(readAt, "The hourly report is malformed or incompatible.");
      if (readAt.getTime() - Date.parse(snapshot.report.generatedAt) >= HOUR_MS) {
        snapshot.report.reportLimitation = "The hourly refresh is overdue. Each source shows its remaining eligible evidence.";
      }
      return snapshot.report;
    } catch {
      return unavailableReport(now(), "The hourly report could not be read.");
    }
  };
}

export const getSoftwareIntelligenceReadModel = createSoftwareIntelligenceReadModelLoader({
  getContext: getReadOnlyCurrentAppContext,
});
