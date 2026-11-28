import * as Sentry from "@sentry/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";

import { evaluateClerkRecentFirstFactor } from "@/lib/auth/recent-first-factor";
import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import {
  revealApplicationSensitiveData,
  SensitiveDataRevealServiceUnavailableError,
} from "@/modules/applications/sensitive-data-reveal";
import {
  SENSITIVE_DATA_REVEAL_REQUEST_HEADER,
  type SensitiveDataRevealFailure,
  type SensitiveDataRevealResponse,
} from "@/modules/applications/sensitive-data-reveal-contract";
import {
  getSensitiveDataRevealFailureStatus,
  hasEmptySensitiveDataRevealJsonBody,
  hasValidSensitiveDataRevealOrigin,
  SENSITIVE_DATA_REVEAL_RESPONSE_HEADERS,
} from "@/modules/applications/sensitive-data-reveal-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SensitiveDataRevealRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function jsonResponse(
  body: SensitiveDataRevealResponse,
  status = body.ok ? 200 : getSensitiveDataRevealFailureStatus(body.code),
) {
  return Response.json(body, {
    headers: SENSITIVE_DATA_REVEAL_RESPONSE_HEADERS,
    status,
  });
}

function invalidRequest() {
  return jsonResponse({ ok: false, code: "invalid_request" });
}

export async function POST(
  request: Request,
  { params }: SensitiveDataRevealRouteContext,
) {
  if (
    !hasValidSensitiveDataRevealOrigin(request) ||
    request.headers.get(SENSITIVE_DATA_REVEAL_REQUEST_HEADER) !== "1" ||
    !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")
  ) {
    return invalidRequest();
  }

  const body = await request.json().catch(() => null);
  if (!hasEmptySensitiveDataRevealJsonBody(body)) {
    return invalidRequest();
  }

  const { id: applicationId } = await params;
  if (!applicationId) {
    return invalidRequest();
  }

  try {
    const authState = await auth();
    if (!authState.isAuthenticated) {
      return jsonResponse({ ok: false, code: "not_authenticated" });
    }

    const clerkUser = await currentUser();
    if (!clerkUser) {
      return jsonResponse({ ok: false, code: "not_authenticated" });
    }

    const appContext = await getReadOnlyCurrentAppContext();
    if (!appContext) {
      return jsonResponse({ ok: false, code: "not_authorized" });
    }

    const freshness = evaluateClerkRecentFirstFactor({
      factorVerificationAge: authState.factorVerificationAge,
      isAuthenticated: authState.isAuthenticated,
    });
    const result = await revealApplicationSensitiveData({
      applicationId,
      actor: {
        organizationId: appContext.organization.id,
        userId: appContext.user.id,
        membershipId: appContext.membership.id,
        expectedEmail: appContext.user.email,
      },
      freshness,
    });

    return jsonResponse(result);
  } catch {
    Sentry.captureException(new SensitiveDataRevealServiceUnavailableError());
    const failure: SensitiveDataRevealFailure = {
      ok: false,
      code: "service_unavailable",
    };
    return jsonResponse(failure);
  }
}
