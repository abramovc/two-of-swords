export type SoftwareIntelligenceAvailability =
  | "complete"
  | "partial"
  | "unavailable";

export type SoftwareIntelligenceFreshness = "fresh" | "stale" | "unknown";
export type SoftwareIntelligenceOutcome = "data" | "zero" | "unknown";

/** PostHog calculation time is distinct from retrieval and latest event time. */
export type PostHogCalculation = {
  calculatedAt: string;
  isCached: boolean;
  cacheTargetAge: string | null;
  nextAllowedClientRefresh: string | null;
};

export type SoftwareIntelligenceSourceResult<T> = {
  data: T | null;
  availability: SoftwareIntelligenceAvailability;
  freshness: SoftwareIntelligenceFreshness;
  outcome: SoftwareIntelligenceOutcome;
  asOf: string | null;
  fetchedAt: string;
  limitations: string[];
  refreshFailed?: boolean;
  calculation?: PostHogCalculation;
};

export type ExperienceMetricName = "LCP" | "INP" | "CLS" | "FCP";
export type ExperienceMetricQuality = "complete" | "partial" | "insufficient";

export type ExperienceRouteMetric = {
  route: string;
  metric: ExperienceMetricName;
  currentP75: number | null;
  previousP75: number | null;
  currentP90: number | null;
  currentSamples: number;
  previousSamples: number;
  context30dP75: number | null;
  context30dSamples: number;
  quality: ExperienceMetricQuality;
  limitation: string | null;
};

export type SoftwareIntelligenceExperience = {
  source: "posthog";
  environment: "production";
  host: string;
  comparisonWindow: "current_7d_vs_previous_7d";
  contextWindow: "30d";
  minimumSamples: 10;
  metrics: ExperienceRouteMetric[];
};

export type UsageCount = {
  current: number;
  previous: number;
};

export type UsageRoute = UsageCount & {
  route: string;
  identifiedStaff: number | null;
};

export type UsageCapability = UsageCount & {
  event: string;
  label: string;
  // Bounded context resolved from captured workflow_area or an unambiguous route.
  workflowContext?: "internal_application" | "online_form" | null;
  identifiedStaff: number | null;
};

export type SoftwareIntelligenceUsage = {
  source: "posthog";
  environment: "production";
  host: string;
  comparisonWindow: "current_30d_vs_previous_30d";
  authenticatedRoutePageviews: UsageCount;
  approvedCapabilityEvents: UsageCount;
  identifiedRouteStaff: number | null;
  identifiedCapabilityStaff: number | null;
  identifiedCountsAreLowerBounds: true;
  routes: UsageRoute[];
  capabilities: UsageCapability[];
};

type UsageIdentity = "source" | "environment" | "host" | "comparisonWindow" | "identifiedCountsAreLowerBounds";
export type SoftwareIntelligenceUsageWhere = Pick<SoftwareIntelligenceUsage,
  UsageIdentity | "authenticatedRoutePageviews" | "identifiedRouteStaff" | "routes">;
export type SoftwareIntelligenceUsageCapabilities = Pick<SoftwareIntelligenceUsage,
  UsageIdentity | "approvedCapabilityEvents" | "identifiedCapabilityStaff" | "capabilities">;

export type JourneyStage = {
  key: string;
  label: string;
  current: number;
  previous: number;
};

export type JourneyResidual = {
  key: string;
  label: string;
  current: number;
  previous: number;
};

export type JourneyEvidence = {
  id: string;
  residualKey: string;
  applicationId: string | null;
  label: string;
  status: string;
  occurredAt: string;
  initiatedBy: string | null;
  destination: string | null;
};

export type RecordedJourneyFamily = {
  key: "applications" | "online_forms" | "document_requests" | "signing";
  label: string;
  cohortWindow: "30d";
  stages: JourneyStage[];
  residuals: JourneyResidual[];
  fallout: JourneyResidual[];
  evidence: JourneyEvidence[];
  evidenceLimit: number;
  evidenceTruncated: boolean;
};

export type SoftwareIntelligenceJourneys = {
  source: "runtime";
  environment: "production";
  unit: "durable_records";
  families: RecordedJourneyFamily[];
};

export type ReliabilityIssueState =
  | "new"
  | "ongoing"
  | "regressed"
  | "escalating";

export type ReliabilityIssue = {
  id: string;
  title: string;
  state: ReliabilityIssueState;
  status: string;
  substatus: string | null;
  firstSeen: string;
  lastSeen: string;
  currentOccurrences: number | null;
  previousOccurrences: number | null;
  affectedUsers: number | null;
  affectedUsersAreLowerBound: true;
  surface: string | null;
  providerUrl: string | null;
};

export type SoftwareIntelligenceReliability = {
  source: "sentry";
  environment: "vercel-production";
  window: "14d_split_7d";
  issueLimit: number;
  issues: ReliabilityIssue[];
};

export type ProductionDeploymentState =
  | "READY"
  | "BUILDING"
  | "ERROR"
  | "CANCELED"
  | "QUEUED"
  | "INITIALIZING"
  | "UNKNOWN";

export type ProductionDeployment = {
  deploymentId: string;
  state: ProductionDeploymentState;
  createdAt: string;
  buildingAt: string | null;
  readyAt: string | null;
  durationSeconds: number | null;
  gitSha: string | null;
  shortSha: string | null;
  branch: string | null;
  title: string;
  deploymentUrl: string;
  inspectorUrl: string | null;
  current: boolean;
  redeployCount: number;
};

export type ProductionCadenceDay = {
  date: string;
  deployments: number;
  ready: number;
  failed: number;
};

export type SoftwareIntelligenceProductionChanges = {
  source: "vercel";
  environment: "production";
  window: "30d";
  projectId: string;
  deployments: ProductionDeployment[];
  cadence: ProductionCadenceDay[];
  deploymentCount: number;
  readyCount: number;
  failedCount: number;
  currentDeploymentId: string | null;
};

export type SoftwareIntelligenceReadModel = {
  generatedAt: string;
  reportLimitation?: string;
  experience: SoftwareIntelligenceSourceResult<SoftwareIntelligenceExperience>;
  usageWhere: SoftwareIntelligenceSourceResult<SoftwareIntelligenceUsageWhere>;
  usageCapabilities: SoftwareIntelligenceSourceResult<SoftwareIntelligenceUsageCapabilities>;
  journeys: SoftwareIntelligenceSourceResult<SoftwareIntelligenceJourneys>;
  reliability: SoftwareIntelligenceSourceResult<SoftwareIntelligenceReliability>;
  productionChanges: SoftwareIntelligenceSourceResult<SoftwareIntelligenceProductionChanges>;
};
