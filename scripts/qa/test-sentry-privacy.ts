import assert from "node:assert/strict";

import type { ErrorEvent } from "@sentry/nextjs";
import { createEnvelope, serializeEnvelope } from "@sentry/core";

import { sanitizeSentryEvent } from "../../modules/observability/sentry-privacy";
import { isSentryPrivacyQaEnabled } from "./sentry-586/gate";

for (const build of ["preview", "production", "development", ""]) {
  for (const runtime of ["preview", "production", "development", ""]) {
    for (const branch of ["codex/10n-586-sentry-privacy", "main", "other", ""]) {
      assert.equal(isSentryPrivacyQaEnabled(build, runtime, branch),
        build === "preview" && runtime === "preview" && branch === "codex/10n-586-sentry-privacy");
    }
  }
}

const credential = "synthetic/credential+10n-586";
const bodyMarker = "BODY_CONTENT_10N586";
const documentMarker = "DOCUMENT_CONTENT_10N586";
const staffUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "staff@company.example",
};
const encoded = encodeURIComponent(credential);
const doubleEncoded = encodeURIComponent(encoded);

function assertNoSensitiveContent(event: ErrorEvent) {
  const envelope = serializeEnvelope(createEnvelope(
    { event_id: event.event_id }, [[{ type: "event" }, event]],
  ));
  const serialized = typeof envelope === "string" ? envelope : new TextDecoder().decode(envelope);
  for (const marker of [credential, encoded, doubleEncoded, bodyMarker, documentMarker, staffUser.email]) {
    assert.equal(serialized.includes(marker), false, `Unexpected sensitive marker: ${marker}`);
  }
}

for (const family of ["packet", "continue", "documents"] as const) {
  for (const token of [credential, encoded, doubleEncoded]) {
    const path = `/forms/${family}/${token}/documents?private=${bodyMarker}`;
    // captureRequestError supplies nextjs.request_path, not request.url. Clerk
    // adds x-clerk-clerk-url; neither surface may depend on request.url existing.
    const sources: { event: Partial<ErrorEvent>; currentPath?: string }[] = [
      { event: { request: { url: `https://public.example${path}` } } },
      { event: { contexts: { nextjs: { request_path: path } } } },
      { event: { contexts: { nextjs: { request_path: encodeURIComponent(path) } } } },
      { event: { contexts: { nextjs: { router_path: `/forms/${family}/[token]/documents` } } } },
      { event: { request: { headers: { "X-ClErK-ClErK-UrL": `https://public.example${path}` } } } },
      { event: { transaction: `POST ${path}` } },
      { event: {}, currentPath: path },
    ];
    for (const source of sources) {
      const event: ErrorEvent = {
        type: undefined, event_id: "11111111111141118111111111111111",
        release: "10n586-exact-sha", environment: "preview", level: "error",
        timestamp: 1780000000, platform: "javascript",
        ...source.event,
        request: {
          ...source.event.request, method: "POST",
          data: { multipart: bodyMarker, file: documentMarker },
          query_string: { private: credential },
          headers: { ...source.event.request?.headers, Authorization: credential },
          cookies: { session: credential },
        },
        message: bodyMarker, logentry: { message: documentMarker, params: [credential] },
        extra: { input: bodyMarker, nested: { document: documentMarker } },
        contexts: {
          ...source.event.contexts,
          arbitrary: { body: bodyMarker, file: documentMarker },
          trace: { trace_id: "11111111111141118111111111111111", span_id: "1111111111111111", data: { body: bodyMarker } },
        },
        tags: { arbitrary: documentMarker, url: path },
        fingerprint: [bodyMarker], server_name: documentMarker,
        breadcrumbs: [{ message: bodyMarker, data: { url: path, file: documentMarker } }],
        user: staffUser,
        exception: { values: [{
          type: bodyMarker, value: documentMarker, mechanism: { type: "synthetic", data: { body: bodyMarker } },
          stacktrace: { frames: [{
            filename: `app/forms/upload.ts?private=${encoded}`, function: "uploadDocument",
            lineno: 42, colno: 7, in_app: true,
            vars: { body: bodyMarker, file: documentMarker },
            context_line: bodyMarker, pre_context: [documentMarker], post_context: [credential],
          }] },
        }] },
      };
      const result = sanitizeSentryEvent(event, source.currentPath);
      assertNoSensitiveContent(result);
      assert.equal(result.request?.url, `/forms/${family}/:token`);
      assert.equal(result.transaction, `/forms/${family}/:token`);
      assert.equal(result.request?.method, "POST");
      assert.equal(result.release, event.release);
      assert.equal(result.event_id, event.event_id);
      assert.equal(result.environment, "preview");
      assert.equal(result.message, "Public form request failed");
      assert.deepEqual(result.exception?.values?.[0].stacktrace?.frames, [{
        filename: "app/forms/upload.ts", abs_path: undefined, function: "uploadDocument", lineno: 42, colno: 7, in_app: true,
      }]);
      assert.deepEqual(sanitizeSentryEvent(result), result, "Projection is idempotent");
    }
  }
}

// Keep the exact SDK source-map association while denying unrelated images,
// native debug payloads, arbitrary image fields and credential query strings.
const debugId = "12345678-1234-4123-8123-123456789abc";
const bundle = "https://preview.example/_next/static/chunks/app-10n586.js";
const mappedEvent: ErrorEvent = {
  type: undefined, request: { url: `/forms/packet/${encoded}` },
  exception: { values: [{ stacktrace: { frames: [{
    filename: "app-10n586.js", abs_path: `${bundle}?credential=${encoded}`,
    lineno: 5, colno: 10, vars: { body: bodyMarker },
  }] } }] },
  debug_meta: { images: [
    { type: "sourcemap", code_file: `${bundle}?credential=${encoded}`, debug_id: debugId, document: documentMarker },
    { type: "sourcemap", code_file: "app-10n586.js", debug_id: bodyMarker },
    { type: "sourcemap", code_file: `${documentMarker}.js`, debug_id: debugId },
    { type: "wasm", code_file: bundle, debug_id: debugId, debug_file: bodyMarker },
  ] } as ErrorEvent["debug_meta"],
};
const mapped = sanitizeSentryEvent(mappedEvent);
assertNoSensitiveContent(mapped);
assert.deepEqual(mapped.debug_meta, { images: [{ type: "sourcemap", code_file: bundle, debug_id: debugId }] });
assert.equal(mapped.exception?.values?.[0].stacktrace?.frames?.[0].abs_path, bundle);
assert.deepEqual(sanitizeSentryEvent(mapped), mapped);
for (const location of ["app:///_next/server/chunks/4437.js", "(vc/edge/function"]) {
  const mappedRuntime = sanitizeSentryEvent({
    type: undefined, request: { url: `/forms/packet/${encoded}` },
    exception: { values: [{ stacktrace: { frames: [{ filename: location, abs_path: location, lineno: 121, colno: 3954 }] } }] },
    debug_meta: { images: [{ type: "sourcemap", code_file: location, debug_id: debugId }] },
  });
  assert.deepEqual(mappedRuntime.debug_meta, { images: [{ type: "sourcemap", code_file: location, debug_id: debugId }] });
  assert.equal(mappedRuntime.exception?.values?.[0].stacktrace?.frames?.[0].abs_path, location);
}

const browserPublicEvent = sanitizeSentryEvent({
  type: undefined, message: bodyMarker, user: staffUser, extra: { file: documentMarker },
}, "/forms/public-form");
assertNoSensitiveContent(browserPublicEvent);
assert.equal(browserPublicEvent.request?.url, "/forms/:slug");

// The intake projection retains its fixed message, observed method and code
// locations, also when the SDK exposes the route only in framework context.
for (const event of [
  { request: { url: "/api/opportunities/intake", method: "POST" } },
  { request: { method: "POST" }, contexts: { nextjs: { request_path: "/api/opportunities/intake" } } },
]) {
  const result = sanitizeSentryEvent({
    type: undefined, ...event, message: bodyMarker, extra: { file: documentMarker },
    exception: { values: [{ value: credential, stacktrace: { frames: [{ filename: "route.ts", lineno: 10, vars: { body: bodyMarker } }] } }] },
  });
  assertNoSensitiveContent(result);
  assert.equal(result.message, "Opportunity intake request failed");
  assert.deepEqual(result.request, { url: "/api/opportunities/intake", method: "POST" });
  assert.equal(result.exception?.values?.[0].stacktrace?.frames?.[0].filename, "route.ts");
}

const ordinaryEvent: ErrorEvent = {
  type: undefined,
  request: {
    url: "https://app.example/applications/123?tab=review",
    query_string: "tab=review",
    headers: { referer: "https://app.example/dashboard" },
  },
  message: "Ordinary authenticated error",
  transaction: "/applications/[id]",
  tags: { url: "/applications/123" },
  breadcrumbs: [{ data: { to: "/applications/123" } }],
  user: staffUser,
};
const ordinarySnapshot = JSON.stringify(ordinaryEvent);
sanitizeSentryEvent(ordinaryEvent, "/applications/123");
assert.equal(JSON.stringify(ordinaryEvent), ordinarySnapshot);

// A staff error may refer to a public link without being public input. Keep
// staff diagnostics/identity while retaining credential redaction on known URLs.
const staffLinkEvent = sanitizeSentryEvent({
  type: undefined, request: { url: "/applications", headers: { Referer: `/forms/packet/${encoded}` } },
  message: `/forms/documents/${encoded}`,
  logentry: { message: `/forms/continue/${encoded}` },
  exception: { values: [{ value: `/forms/packet/${encoded}` }] },
  tags: { url: `/forms/packet/${encoded}`, safe: "unchanged" },
  breadcrumbs: [{ message: `/forms/continue/${encoded}`, data: { url: `/forms/documents/${encoded}`, from: `/forms/packet/${encoded}`, to: `/forms/continue/${encoded}`, method: "GET" } }],
  user: staffUser,
}, "/applications");
assert.deepEqual(staffLinkEvent.user, staffUser);
assert.equal(staffLinkEvent.request?.headers?.Referer, "/forms/packet/:token");
assert.equal(staffLinkEvent.message, "[public credential URL redacted]");
assert.equal(staffLinkEvent.tags?.safe, "unchanged");
assert.equal(staffLinkEvent.breadcrumbs?.[0].data?.method, "GET");
assert.equal(JSON.stringify(staffLinkEvent).includes(encoded), false);

const clerkCredential = "synthetic-clerk-development-credential";
const clerkUrl = `https://clerk.example/v1/client?__clerk_db_jwt=${clerkCredential}&api_version=1`;
const safeClerkUrl = "https://clerk.example/v1/client?__clerk_db_jwt=[Filtered]&api_version=1";
const clerkQueries: NonNullable<NonNullable<ErrorEvent["request"]>["query_string"]>[] = [
  `__clerk_db_jwt=${clerkCredential}&safe=1&__clerk_db_jwt=${clerkCredential}`,
  { __clerk_db_jwt: clerkCredential, safe: "1" },
  [["__clerk_db_jwt", clerkCredential], ["safe", "1"]],
];
for (const query_string of clerkQueries) {
  const clerkEvent: ErrorEvent = {
    type: undefined,
    request: { url: clerkUrl, query_string, headers: { Referer: clerkUrl } },
    message: `Failed to fetch ${clerkUrl}`,
    logentry: { message: clerkUrl },
    exception: { values: [{ type: "Error", value: clerkUrl }] },
    transaction: clerkUrl,
    tags: { url: clerkUrl },
    breadcrumbs: [{
      message: clerkUrl,
      data: { url: clerkUrl, from: clerkUrl, to: clerkUrl, method: "GET" },
    }],
    user: staffUser,
  };
  sanitizeSentryEvent(clerkEvent, "/applications");
  assert.equal(JSON.stringify(clerkEvent).includes(clerkCredential), false);
  assert.equal(clerkEvent.request?.url, safeClerkUrl);
  assert.equal(clerkEvent.request?.headers?.Referer, safeClerkUrl);
  assert.deepEqual(clerkEvent.request?.query_string,
    typeof query_string === "string"
      ? "__clerk_db_jwt=[Filtered]&safe=1&__clerk_db_jwt=[Filtered]"
      : Array.isArray(query_string)
      ? [["__clerk_db_jwt", "[Filtered]"], ["safe", "1"]]
      : { __clerk_db_jwt: "[Filtered]", safe: "1" });
  assert.equal(clerkEvent.breadcrumbs?.[0]?.data?.url, safeClerkUrl);
  assert.equal(clerkEvent.breadcrumbs?.[0]?.data?.method, "GET");
  assert.deepEqual(clerkEvent.user, staffUser);
  const sanitizedSnapshot = JSON.stringify(clerkEvent);
  sanitizeSentryEvent(clerkEvent, "/applications");
  assert.equal(JSON.stringify(clerkEvent), sanitizedSnapshot);
}

console.log(
  "Sentry privacy QA passed (SDK public-request surfaces, whole-envelope minimization, intake, ordinary events and Clerk Development credentials).",
);
