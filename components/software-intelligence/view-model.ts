import type {
  ExperienceMetricName,
  ExperienceRouteMetric,
  UsageCapability,
  UsageRoute,
} from "@/modules/software-intelligence/contracts";

export const CORE_WEB_VITALS = ["LCP", "INP", "CLS"] as const satisfies readonly ExperienceMetricName[];
export const EXPERIENCE_METRICS = ["FCP", ...CORE_WEB_VITALS] as const satisfies readonly ExperienceMetricName[];

export const EXPERIENCE_FAMILY_NAMES = [
  "Applications",
  "Public Forms & Packets",
  "Documents",
  "Merchants",
  "Workspace & Access",
  "Online Forms Administration",
] as const;

const EXPERIENCE_FAMILIES = [
  {
    name: "Applications",
    routes: [
      "/applications",
      "/applications/new",
      "/applications/:id",
      "/dashboard/applications",
      "/dashboard/applications/new",
    ],
  },
  {
    name: "Public Forms & Packets",
    routes: [
      "/forms/:slug",
      "/forms/packet-v2/:slug",
      "/forms/packet/:token",
      "/forms/packet/:token/review",
      "/forms/packet/:token/review/completed-copy",
      "/forms/documents/:token",
      "/forms/continue/:token",
    ],
  },
  { name: "Documents", routes: ["/documents", "/documents/:id", "/dashboard/documents"] },
  { name: "Merchants", routes: ["/merchants", "/merchants/:id", "/dashboard/merchants"] },
  {
    name: "Workspace & Access",
    routes: [
      "/",
      "/dashboard",
      "/activity",
      "/software-intelligence",
      "/access-pending",
      "/sign-in",
      "/sign-up",
      "/login",
    ],
  },
  { name: "Online Forms Administration", routes: ["/online-forms", "/online-forms/:id"] },
] as const;

type ExperienceFamilyName = (typeof EXPERIENCE_FAMILY_NAMES)[number];

function experienceFamilyName(route: string): ExperienceFamilyName {
  const explicitFamily = EXPERIENCE_FAMILIES.find((family) =>
    family.routes.some((familyRoute) => familyRoute === route),
  );
  return explicitFamily?.name ?? "Workspace & Access";
}

export type ExperienceCell =
  | { kind: "value"; metric: ExperienceRouteMetric }
  | { kind: "insufficient" }
  | { kind: "none" };

export type ExperienceFamily = {
  name: string;
  routes: string[];
  routeMetrics: ExperienceRouteMetric[];
  cells: Record<(typeof CORE_WEB_VITALS)[number], ExperienceCell>;
  supplyingRoutes: Set<string>;
};

function buildExperienceFamily(
  name: string,
  routes: string[],
  metrics: ExperienceRouteMetric[],
): ExperienceFamily {
  const routeMetrics = metrics.filter((metric) => routes.includes(metric.route));
  const supplyingRoutes = new Set<string>();
  const cells = Object.fromEntries(
    CORE_WEB_VITALS.map((metricName) => {
      const candidates = routeMetrics.filter((metric) => metric.metric === metricName);
      const eligible = candidates.filter(
        (metric) => metric.quality !== "insufficient" && metric.currentP75 !== null,
      );
      if (eligible.length > 0) {
        const metric = eligible.reduce((worst, candidate) =>
          (candidate.currentP75 ?? 0) > (worst.currentP75 ?? 0) ? candidate : worst,
        );
        supplyingRoutes.add(metric.route);
        return [metricName, { kind: "value", metric } satisfies ExperienceCell];
      }
      if (candidates.some((metric) => metric.currentSamples > 0 || metric.context30dSamples > 0)) {
        return [metricName, { kind: "insufficient" } satisfies ExperienceCell];
      }
      return [metricName, { kind: "none" } satisfies ExperienceCell];
    }),
  ) as ExperienceFamily["cells"];

  return { name, routes, routeMetrics, cells, supplyingRoutes };
}

export function buildExperienceFamilies(metrics: ExperienceRouteMetric[]) {
  return EXPERIENCE_FAMILIES.map((family) => {
    const observedRoutes = metrics
      .filter((metric) => experienceFamilyName(metric.route) === family.name)
      .map((metric) => metric.route);
    const routes = Array.from(new Set([...family.routes, ...observedRoutes]));
    return buildExperienceFamily(family.name, routes, metrics);
  });
}

export type UsageChild = {
  key: string;
  label: string;
  current: number;
  previous: number;
  identifiedStaff: number | null;
};

export type UsageGroup = {
  name: string;
  coverage: "measured" | "incomplete" | "unmeasured" | "unavailable";
  limitation?: string;
  current: number | null;
  previous: number | null;
  children: UsageChild[];
};

export const INTERNAL_USAGE_FAMILIES = [
  "Applications",
  "Workspace",
  "Documents",
  "Merchants",
  "Online Forms Administration",
] as const;

type InternalUsageFamily = (typeof INTERNAL_USAGE_FAMILIES)[number];

function routeGroup(route: string): InternalUsageFamily {
  if (route.startsWith("/applications") || route.startsWith("/dashboard/applications")) return "Applications";
  if (route.startsWith("/documents") || route === "/dashboard/documents") return "Documents";
  if (route.startsWith("/merchants") || route === "/dashboard/merchants") return "Merchants";
  if (route.startsWith("/online-forms")) return "Online Forms Administration";
  return "Workspace";
}

function capabilityGroup({ event, workflowContext }: UsageCapability): InternalUsageFamily | "Unclassified" {
  if (event.startsWith("assistant_")) return "Workspace";
  if (event === "workflow_completion_link_copied" || event === "workflow_pricing_saved") {
    if (workflowContext === "internal_application") return "Applications";
    if (workflowContext === "online_form") return "Online Forms Administration";
    return "Unclassified";
  }
  if (event.startsWith("workflow_online_form_")) {
    return "Online Forms Administration";
  }
  if (event === "workflow_supporting_document_uploaded") return "Documents";
  if (event.startsWith("workflow_application_") || [
    "workflow_status_changed",
  ].includes(event)) {
    return "Applications";
  }
  return "Unclassified";
}

function groupUsage<T>(
  rows: T[],
  groupName: (row: T) => InternalUsageFamily | "Unclassified",
  child: (row: T) => UsageChild,
  authoritative: boolean,
) {
  const groups = new Map<string, UsageChild[]>(
    INTERNAL_USAGE_FAMILIES.map((name) => [name, []]),
  );
  for (const row of rows) {
    const name = groupName(row);
    groups.set(name, [...(groups.get(name) ?? []), child(row)]);
  }
  return Array.from(groups, ([name, children]): UsageGroup => {
    return {
      name,
      coverage: authoritative ? "measured" : "unavailable",
      current: authoritative ? children.reduce((sum, item) => sum + item.current, 0) : null,
      previous: authoritative ? children.reduce((sum, item) => sum + item.previous, 0) : null,
      children: [...children].sort(
        (left, right) => right.current - left.current || left.label.localeCompare(right.label),
      ),
    };
  });
}

export function buildRouteUsageGroups(rows: UsageRoute[], authoritative = true) {
  return groupUsage(
    rows,
    (row) => routeGroup(row.route),
    (row) => ({
      key: row.route,
      label: row.route,
      current: row.current,
      previous: row.previous,
      identifiedStaff: row.identifiedStaff,
    }),
    authoritative,
  );
}

export function buildCapabilityUsageGroups(rows: UsageCapability[], authoritative = true) {
  return groupUsage(
    rows,
    capabilityGroup,
    (row) => ({
      key: row.event + ":" + (row.workflowContext ?? "unknown"),
      label: row.label,
      current: row.current,
      previous: row.previous,
      identifiedStaff: row.identifiedStaff,
    }),
    authoritative,
  ).map((group): UsageGroup => {
    if (!authoritative) return group;
    if (group.name === "Merchants") return {
      ...group, current: null, previous: null, coverage: "unmeasured",
      limitation: "No approved Merchant capability telemetry exists.",
    };
    if (group.name === "Documents") return {
      ...group, coverage: "incomplete",
    };
    if (group.name === "Unclassified") return {
      ...group,
      limitation: "Approved event occurrences without unambiguous workflow context. Included in the headline, assigned to no capability family.",
    };
    return group;
  });
}

export function usageGroupsReconcile(
  groups: UsageGroup[],
  total: { current: number; previous: number },
) {
  return (
    groups.every(
      (group) =>
        group.coverage === "unmeasured"
          ? group.current === null && group.previous === null && group.children.length === 0
          :
        group.current !== null &&
        group.previous !== null &&
        group.children.reduce((sum, item) => sum + item.current, 0) === group.current &&
        group.children.reduce((sum, item) => sum + item.previous, 0) === group.previous,
    ) &&
    groups.reduce((sum, group) => sum + (group.current ?? 0), 0) === total.current &&
    groups.reduce((sum, group) => sum + (group.previous ?? 0), 0) === total.previous
  );
}
