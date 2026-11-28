import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { isSandboxWorkspace, permitsSandboxRequest } from "@/lib/sandbox-workspace";
import { inspectActionBody } from "@/modules/security/action-body";
import { requestRejectionEvent } from "@/modules/observability/request-rejection";
import type { RequestRejection } from "@/modules/observability/request-rejection";

import { getClerkSignInPathWithReturnTarget } from "@/lib/auth-redirects";

const isProtectedRoute = createRouteMatcher([
  "/",
  "/dashboard(.*)",
  "/activity(.*)",
  "/notifications(.*)",
  "/software-intelligence(.*)",
  "/settings/developer(.*)",
  "/developers(.*)",
  "/applications(.*)",
  "/opportunities(.*)",
  "/documents(.*)",
  "/online-forms(.*)",
  "/merchants(.*)",
  "/residuals(.*)",
  "/products(.*)"
]);

function getLegacyDashboardRedirectPath(pathname: string) {
  if (pathname === "/dashboard/applications") {
    return "/applications";
  }

  if (pathname.startsWith("/dashboard/applications/")) {
    return pathname.replace("/dashboard/applications", "/applications");
  }

  if (pathname === "/dashboard/merchants") {
    return "/merchants";
  }

  if (pathname === "/dashboard/residuals") {
    return "/residuals";
  }

  if (pathname === "/dashboard/products/international") {
    return "/products/international";
  }

  if (pathname.startsWith("/dashboard/products/")) {
    return pathname.replace("/dashboard/products", "/products");
  }

  return null;
}

function getSignInUrlWithReturnTarget(req: Request) {
  const signInUrl = new URL(
    getClerkSignInPathWithReturnTarget(new URL(req.url)),
    req.url
  );

  return signInUrl.toString();
}

function isDocumentNavigationRequest(req: Request) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return false;
  }

  const destination = req.headers.get("sec-fetch-dest");

  return (
    destination === "document" ||
    destination === "iframe" ||
    req.headers.get("accept")?.includes("text/html") === true
  );
}

function reportRequestRejection(request: NextRequest, event: NextFetchEvent, reason: RequestRejection) {
  const rejection = requestRejectionEvent(reason, request.nextUrl.pathname, request.method);
  console.warn("Public request rejected", rejection.tags);
  Sentry.captureEvent(rejection);
  event.waitUntil(Sentry.flush(2000));
}

const authenticate = clerkMiddleware(async (auth, req, event) => {
  if (isSandboxWorkspace() && !permitsSandboxRequest(req.nextUrl.pathname, req.method, req.headers.has("next-action"))) {
    return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (
    req.method === "POST" &&
    (req.nextUrl.pathname === "/" || req.nextUrl.pathname === "/index") &&
    req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("multipart/form-data")
  ) {
    return new NextResponse(null, {
      status: 405,
      headers: {
        Allow: "GET, HEAD"
      }
    });
  }

  const legacyRedirectPath = isSandboxWorkspace() && /^\/dashboard\/?$/.test(req.nextUrl.pathname)
    ? "/"
    : getLegacyDashboardRedirectPath(req.nextUrl.pathname);

  if (legacyRedirectPath) {
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = legacyRedirectPath;

    return NextResponse.redirect(redirectUrl);
  }

  if (isProtectedRoute(req)) {
    // Clerk's action classification also requires next-url. A fetch action
    // without it can become a not-found rewrite that Next forwards back here.
    // Use the same Clerk session authority to end that signed-out request before
    // forwarding. Public actions and signed-in authorization stay unchanged.
    if (req.method === "POST" && req.headers.has("next-action") && !(await auth()).isAuthenticated) {
      reportRequestRejection(req, event, "action-unauthenticated");
      return new NextResponse(null, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    if (isDocumentNavigationRequest(req)) {
      await auth.protect({
        unauthenticatedUrl: getSignInUrlWithReturnTarget(req)
      });
    } else {
      await auth.protect();
    }
  }
});

function isAuthenticatedCronRequest(request: NextRequest) {
  if (request.method !== "GET" || ![
    "/api/cron/opportunities",
    "/api/cron/software-intelligence",
  ].includes(request.nextUrl.pathname)) return false;

  const secret = process.env.CRON_SECRET;
  // Match the handlers exactly: trim only for the nonblank check, not equality.
  return Boolean(secret?.trim()) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  const reason = await inspectActionBody(request);
  if (reason) {
    reportRequestRejection(request, event, reason);
    return new NextResponse(null, {
      status: reason === "action-size" ? 413 : 400,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const response = await authenticate(request, event);
  // Observe only Clerk's fixed result category, never credentials/messages.
  // Do not change the provider's signed-out/handshake response or auth authority.
  if (response?.headers.get("x-clerk-auth-reason")?.split(",").some(value => value.trim() === "token-invalid")
    && !isAuthenticatedCronRequest(request)) {
    reportRequestRejection(request, event, "auth-token-invalid");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
    // Dynamic page segments may look like filenames. Fetch actions must not
    // bypass their transport guard through the ordinary static-asset exclusion.
    { source: "/:path*", has: [{ type: "header", key: "next-action" }] },
  ]
};
