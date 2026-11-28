import type { ErrorEvent } from "@sentry/nextjs";
import { sanitizeRequestRejection } from "./request-rejection";

const REDACTED_MESSAGE = "[public credential URL redacted]";
const protectedRoutePattern =
  /\/forms\/(packet|continue|documents)\/[^/?#\s"'<>]+/i;
const publicFormPattern = /^(?:https?:\/\/[^/]+)?\/forms(?:[/?#]|$)/i;

function decodeRoute(value: string) {
  // SDK surfaces may contain an encoded URL rather than a decoded pathname.
  // Bound decoding; malformed escape sequences must not break error capture.
  for (let pass = 0; pass < 2; pass += 1) {
    try {
      const decoded = decodeURIComponent(value);
      if (decoded === value) break;
      value = decoded;
    } catch {
      break;
    }
  }
  return value;
}

function getProtectedRouteFamily(value: string) {
  return decodeRoute(value).match(protectedRoutePattern)?.[1]?.toLowerCase() ?? null;
}

function redactClerkDevelopmentCredential(value: string) {
  // Clerk carries its Development browser credential in fetch query strings.
  // Retain useful URL context without forwarding that credential to telemetry.
  return value.replace(
    /(^|[?&])(__clerk_db_jwt=)[^&#\s"'<>]*/gi,
    "$1$2[Filtered]",
  );
}

function canonicalizeProtectedUrl(value: string) {
  const family = getProtectedRouteFamily(value);

  return family
    ? `/forms/${family}/:token`
    : redactClerkDevelopmentCredential(value);
}

function redactProtectedMessage(value: string) {
  return getProtectedRouteFamily(value)
    ? REDACTED_MESSAGE
    : redactClerkDevelopmentCredential(value);
}

function isPublicForm(value: string | undefined) {
  return value ? publicFormPattern.test(decodeRoute(value)) : false;
}

function requestPaths(event: ErrorEvent, currentPath?: string) {
  const nextjs = event.contexts?.nextjs;
  return [
    currentPath, event.request?.url, nextjs?.request_path, nextjs?.router_path,
    event.transaction?.replace(/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i, ""),
    ...Object.entries(event.request?.headers ?? {})
      .filter(([name]) => /^x-clerk-clerk-url$/i.test(name))
      .map(([, value]) => value),
  ].filter((value): value is string => typeof value === "string");
}

function codeLocation(value: string | undefined) {
  return value ? canonicalizeProtectedUrl(value).split(/[?#]/)[0] : undefined;
}

function sourceMapLocation(value: string | undefined) {
  const location = codeLocation(value);
  return location && (/\.(?:[cm]?js|jsx|tsx?)$/i.test(location) || location === "(vc/edge/function")
    ? location : undefined;
}

function publicInputEvent(event: ErrorEvent, path: string): ErrorEvent {
  const family = getProtectedRouteFamily(path);
  const route = family ? `/forms/${family}/:token` : "/forms/:slug";
  const message = "Public form request failed";
  const frames = event.exception?.values?.flatMap((exception) => exception.stacktrace?.frames ?? []) ?? [];
  const locations = new Set(frames.flatMap((frame) => [
    sourceMapLocation(frame.filename), sourceMapLocation(frame.abs_path),
  ]).filter((location): location is string => Boolean(location)));
  // The SDK moves injected debug IDs into debug_meta before beforeSend. Keep
  // only source-map associations for retained code locations, not arbitrary
  // debug metadata or attachment/native image payloads.
  const images = event.debug_meta?.images?.flatMap((image) => {
    const codeFile = sourceMapLocation(image.code_file);
    return image.type === "sourcemap" && codeFile && locations.has(codeFile)
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(image.debug_id)
      ? [{ type: "sourcemap" as const, code_file: codeFile, debug_id: image.debug_id }] : [];
  });
  // Public input is not safe just because its field name is unfamiliar. Project
  // the event, as for intake, instead of chasing arbitrary body/SDK field names.
  return {
    type: undefined,
    event_id: event.event_id, timestamp: event.timestamp, level: event.level,
    release: event.release, environment: event.environment, dist: event.dist,
    platform: event.platform,
    debug_meta: images?.length ? { images } : undefined,
    message,
    transaction: route,
    request: {
      url: route,
      method: /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(event.request?.method ?? "")
        ? event.request?.method : undefined,
    },
    exception: event.exception ? { values: event.exception.values?.map((exception) => ({
      type: "Error", value: message,
      stacktrace: exception.stacktrace ? { frames: exception.stacktrace.frames?.map((frame) => ({
        filename: codeLocation(frame.filename),
        abs_path: sourceMapLocation(frame.abs_path),
        function: frame.function ? redactProtectedMessage(frame.function) : undefined,
        lineno: frame.lineno, colno: frame.colno, in_app: frame.in_app,
      })) } : undefined,
    })) } : undefined,
  };
}

export function sanitizeSentryEvent(
  event: ErrorEvent,
  currentPath?: string,
): ErrorEvent {
  const rejection = sanitizeRequestRejection(event);
  if (rejection) return rejection;
  const requestUrl = event.request?.url;
  const paths = requestPaths(event, currentPath);
  if (paths.some(path => /^(?:https?:\/\/[^/]+)?\/api\/v1\/applications(?:\/|[?#]|$)/i.test(decodeRoute(path)))) {
    return {
      type: undefined, event_id: event.event_id, timestamp: event.timestamp, platform: event.platform,
      release: event.release, environment: event.environment, level: event.level,
      message: "Application API operation failed",
      request: { url: "/api/v1/applications/:operation", method: /^(GET|POST)$/.test(event.request?.method ?? "") ? event.request?.method : undefined },
      exception: { values: [{ type: "Error", value: "Application API operation failed" }] },
    };
  }
  if (paths.some(path => /^(?:https?:\/\/[^/]+)?\/(?:(?:api\/)?partner-access|api\/developer-settings|api\/internal\/developer-(?:credentials|eligibility))(?:\/|[?#]|$)/i.test(decodeRoute(path)))) {
    // Credential responses and provider exceptions must never enter telemetry,
    // including client-local state, bearer headers, breadcrumbs or extra data.
    return {
      type: undefined, event_id: event.event_id, timestamp: event.timestamp, platform: event.platform,
      release: event.release, environment: event.environment, level: event.level,
      message: "Partner access operation failed",
      request: { url: "/partner-access/:scope", method: event.request?.method },
      exception: { values: [{ type: "Error", value: "Partner access operation failed" }] },
    };
  }
  // External intake accepts untrusted input before its allowlist can run. An
  // unexpected framework error must not send that body or credentials to Sentry.
  if (paths.some((path) => /^(?:https?:\/\/[^/]+)?\/api\/opportunities\/intake(?:[/?#]|$)/i.test(decodeRoute(path)))) {
    // Keep release correlation and code locations, not arbitrary event payloads
    // (including exception messages, local variables and trace/breadcrumb data).
    return {
      type: undefined,
      event_id: event.event_id, timestamp: event.timestamp, level: event.level,
      release: event.release, environment: event.environment,
      message: "Opportunity intake request failed",
      request: { url: "/api/opportunities/intake", method: /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(event.request?.method ?? "") ? event.request?.method : undefined },
      exception: event.exception ? { values: event.exception.values?.map((exception) => ({
        type: "Error", value: "Opportunity intake request failed",
        stacktrace: exception.stacktrace ? { frames: exception.stacktrace.frames?.map((frame) => ({
          filename: frame.filename, function: frame.function, lineno: frame.lineno, colno: frame.colno,
          in_app: frame.in_app,
        })) } : undefined,
      })) } : undefined,
    };
  }
  const publicPath = paths.find(isPublicForm);
  if (publicPath) return publicInputEvent(event, publicPath);
  const protectedRequest = requestUrl
    ? getProtectedRouteFamily(requestUrl)
    : null;

  if (requestUrl) {
    event.request!.url = canonicalizeProtectedUrl(requestUrl);
  }

  if (protectedRequest) {
    delete event.request!.query_string;
  } else if (typeof event.request?.query_string === "string") {
    event.request.query_string = redactClerkDevelopmentCredential(
      event.request.query_string,
    );
  } else if (Array.isArray(event.request?.query_string)) {
    event.request.query_string = event.request.query_string.map(
      ([key, value]): [string, string] => [
        key,
        key.toLowerCase() === "__clerk_db_jwt" ? "[Filtered]" : value,
      ],
    );
  } else if (event.request?.query_string) {
    for (const key of Object.keys(event.request.query_string)) {
      if (key.toLowerCase() === "__clerk_db_jwt") {
        event.request.query_string[key] = "[Filtered]";
      }
    }
  }

  for (const [key, value] of Object.entries(event.request?.headers ?? {})) {
    if (key.toLowerCase() === "referer" && typeof value === "string") {
      event.request!.headers![key] = canonicalizeProtectedUrl(value);
    }
  }

  if (event.message) {
    event.message = redactProtectedMessage(event.message);
  }

  if (event.logentry?.message) {
    event.logentry.message = redactProtectedMessage(event.logentry.message);
  }

  for (const exception of event.exception?.values ?? []) {
    if (exception.value) {
      exception.value = redactProtectedMessage(exception.value);
    }
  }

  if (event.transaction) {
    event.transaction = canonicalizeProtectedUrl(event.transaction);
  }

  if (typeof event.tags?.url === "string") {
    event.tags.url = canonicalizeProtectedUrl(event.tags.url);
  }

  for (const breadcrumb of event.breadcrumbs ?? []) {
    if (breadcrumb.message) {
      breadcrumb.message = redactProtectedMessage(breadcrumb.message);
    }

    for (const key of ["url", "from", "to"] as const) {
      const value = breadcrumb.data?.[key];

      if (typeof value === "string") {
        breadcrumb.data![key] = canonicalizeProtectedUrl(value);
      }
    }
  }

  if (isPublicForm(currentPath) || isPublicForm(requestUrl)) {
    delete event.user;
  }

  return event;
}
