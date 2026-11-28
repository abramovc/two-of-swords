import * as Sentry from "@sentry/nextjs";

// Fixed synthetic input only. This probes the registered SDK beforeSend hook;
// it must not call the sanitizer directly or substitute a custom transport.
export async function captureSentryPrivacyProbe(runtime: "browser" | "node" | "edge") {
  if (process.env.NEXT_PUBLIC_VERCEL_ENV !== "preview") {
    throw new Error("Sentry privacy QA is unavailable");
  }
  if (!Sentry.getClient()) throw new Error("Sentry SDK is not configured");
  const credential = `10n586-${runtime}-synthetic/credential`;
  const body = `10n586-${runtime}-BODY-CONTENT`;
  const document = `10n586-${runtime}-DOCUMENT-CONTENT`;
  const path = `/forms/packet/${encodeURIComponent(credential)}/documents`;
  const mappingInput = { frames: 0, framesWithDebugId: 0, existingSourceMapImages: 0 };
  const eventId = Sentry.withScope((scope) => {
    scope.addEventProcessor((event) => {
      // The installed SDK applies debug IDs before scope processors, then moves
      // them into debug_meta before beforeSend. Counts distinguish missing SDK
      // mappings from sanitizer loss without exposing any captured field value.
      const frames = event.exception?.values?.flatMap((exception) => exception.stacktrace?.frames ?? []) ?? [];
      mappingInput.frames = frames.length;
      mappingInput.framesWithDebugId = frames.filter((frame) => Boolean(frame.debug_id)).length;
      mappingInput.existingSourceMapImages = event.debug_meta?.images?.filter((image) => image.type === "sourcemap").length ?? 0;
      return {
        ...event,
        environment: "10n586-preview",
        request: {
          method: "POST", data: { body, document },
          headers: { "X-ClErK-ClErK-UrL": `https://synthetic.example${path}` },
        },
        contexts: { ...event.contexts, nextjs: { request_path: path }, input: { body, document } },
        extra: { body, document, credential, encodedCredential: encodeURIComponent(credential) },
        tags: { input: body },
        breadcrumbs: [{ message: body, data: { document } }],
        exception: { values: event.exception?.values?.map((exception) => ({
          ...exception,
          value: `${body} ${document} ${credential}`,
          stacktrace: { frames: exception.stacktrace?.frames?.map((frame) => ({
            ...frame, vars: { body, document, credential },
          })) },
        })) },
      };
    });
    return Sentry.captureException(new Error("10N-586 synthetic privacy probe"));
  });
  const flushed = await Sentry.flush(5000);
  return { eventId, flushed, runtime, mappingInput };
}
