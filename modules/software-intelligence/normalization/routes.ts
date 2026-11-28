const STATIC_ROUTE_FAMILIES = new Set([
  "/",
  "/access-pending",
  "/activity",
  "/applications",
  "/applications/new",
  "/dashboard",
  "/dashboard/applications",
  "/dashboard/applications/new",
  "/dashboard/documents",
  "/dashboard/merchants",
  "/dashboard/products/international",
  "/dashboard/residuals",
  "/documents",
  "/login",
  "/merchants",
  "/online-forms",
  "/residuals",
  "/software-intelligence",
  "/sign-in",
  "/sign-up",
]);

const DYNAMIC_ROUTE_FAMILIES: Array<[RegExp, string]> = [
  [/^\/applications\/[^/]+$/, "/applications/:id"],
  [/^\/documents\/[^/]+$/, "/documents/:id"],
  [/^\/merchants\/[^/]+$/, "/merchants/:id"],
  [/^\/online-forms\/[^/]+$/, "/online-forms/:id"],
  [/^\/forms\/packet\/[^/]+\/review\/completed-copy$/, "/forms/packet/:token/review/completed-copy"],
  [/^\/forms\/packet\/[^/]+\/review$/, "/forms/packet/:token/review"],
  [/^\/forms\/packet\/[^/]+$/, "/forms/packet/:token"],
  [/^\/forms\/documents\/[^/]+$/, "/forms/documents/:token"],
  [/^\/forms\/continue\/[^/]+$/, "/forms/continue/:token"],
  [/^\/forms\/packet-v2\/[^/]+$/, "/forms/packet-v2/:slug"],
  [/^\/forms\/[^/]+$/, "/forms/:slug"],
  [/^\/products\/[^/]+$/, "/products/:slug"],
  [/^\/dashboard\/dev-tools\/[^/]+$/, "/dashboard/dev-tools/:tool"],
];

export function normalizeSoftwareIntelligenceRoute(pathname: unknown) {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) {
    return "/(unclassified)";
  }

  const path = pathname.split(/[?#]/, 1)[0] || "/";
  if (STATIC_ROUTE_FAMILIES.has(path)) {
    return path;
  }

  for (const [pattern, family] of DYNAMIC_ROUTE_FAMILIES) {
    if (pattern.test(path)) {
      return family;
    }
  }

  return "/(unclassified)";
}

export function hogqlRouteFamilyExpression(pathname = "properties.$pathname") {
  return `multiIf(
  ${pathname} IN (
    '/', '/access-pending', '/activity', '/applications', '/applications/new', '/dashboard',
    '/dashboard/applications', '/dashboard/applications/new', '/dashboard/documents',
    '/dashboard/merchants', '/dashboard/products/international', '/dashboard/residuals',
    '/documents', '/login', '/merchants', '/online-forms', '/residuals',
    '/sign-in', '/sign-up', '/software-intelligence'
  ), ${pathname},
  match(${pathname}, '^/applications/[^/]+$'), '/applications/:id',
  match(${pathname}, '^/documents/[^/]+$'), '/documents/:id',
  match(${pathname}, '^/merchants/[^/]+$'), '/merchants/:id',
  match(${pathname}, '^/online-forms/[^/]+$'), '/online-forms/:id',
  match(${pathname}, '^/forms/packet/[^/]+/review/completed-copy$'), '/forms/packet/:token/review/completed-copy',
  match(${pathname}, '^/forms/packet/[^/]+/review$'), '/forms/packet/:token/review',
  match(${pathname}, '^/forms/packet/[^/]+$'), '/forms/packet/:token',
  match(${pathname}, '^/forms/documents/[^/]+$'), '/forms/documents/:token',
  match(${pathname}, '^/forms/continue/[^/]+$'), '/forms/continue/:token',
  match(${pathname}, '^/forms/packet-v2/[^/]+$'), '/forms/packet-v2/:slug',
  match(${pathname}, '^/forms/[^/]+$'), '/forms/:slug',
  match(${pathname}, '^/products/[^/]+$'), '/products/:slug',
  match(${pathname}, '^/dashboard/dev-tools/[^/]+$'), '/dashboard/dev-tools/:tool',
  '/(unclassified)'
)`;
}

export const HOGQL_ROUTE_FAMILY_EXPRESSION = hogqlRouteFamilyExpression();

const INTERNAL_USAGE_ROUTE_FAMILIES = new Set([
  "/",
  "/access-pending",
  "/activity",
  "/applications",
  "/applications/:id",
  "/applications/new",
  "/dashboard",
  "/dashboard/applications",
  "/dashboard/applications/new",
  "/dashboard/documents",
  "/dashboard/merchants",
  "/dashboard/products/international",
  "/dashboard/residuals",
  "/documents",
  "/documents/:id",
  "/merchants",
  "/merchants/:id",
  "/online-forms",
  "/online-forms/:id",
  "/products/:slug",
  "/residuals",
  "/software-intelligence",
]);

export function isInternalUsageRoute(route: string) {
  return INTERNAL_USAGE_ROUTE_FAMILIES.has(route);
}
