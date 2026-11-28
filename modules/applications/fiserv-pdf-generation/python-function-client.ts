import "server-only";

import { createHmac } from "node:crypto";

const FISERV_PDF_WRITER_FUNCTION_ROUTE = "/api/fiserv_pdf_writer";

type FiservPythonFunctionEnvironment = {
  FISERV_PDF_WORKER_SIGNING_SECRET?: string;
  VERCEL?: string;
  VERCEL_AUTOMATION_BYPASS_SECRET?: string;
  PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET?: string;
  VERCEL_TARGET_ENV?: string;
  VERCEL_ENV?: string;
  VERCEL_URL?: string;
};

/** Custom sandbox deployments must never inherit the project-default bypass. */
export function selectFiservWorkerBypass(
  environment: FiservPythonFunctionEnvironment,
): { ok: true; secret: string | undefined } | { ok: false } {
  if (environment.VERCEL_TARGET_ENV === "partner-sandbox") {
    const secret = environment.PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET?.trim();
    return secret ? { ok: true, secret } : { ok: false };
  }
  return { ok: true, secret: environment.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() };
}

type FiservPythonFunctionClientDependencies = {
  environment?: FiservPythonFunctionEnvironment;
  fetchImplementation?: typeof fetch;
  now?: () => number;
};

export type FiservPythonFunctionResult =
  | { ok: true; bytes: Buffer }
  | { ok: false; error: string };

export function shouldUseFiservPdfPythonFunction(
  environment: FiservPythonFunctionEnvironment =
    process.env as FiservPythonFunctionEnvironment,
) {
  return environment.VERCEL === "1" || Boolean(environment.VERCEL_ENV);
}

export function signFiservPdfPythonFunctionRequest({
  body,
  timestamp,
  secret,
}: {
  body: string;
  timestamp: string;
  secret: string;
}) {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
}

function getDeployedPdfWriterUrl(environment: FiservPythonFunctionEnvironment) {
  const deploymentHost = environment.VERCEL_URL?.trim();
  if (!deploymentHost) {
    return null;
  }

  return `https://${deploymentHost}${FISERV_PDF_WRITER_FUNCTION_ROUTE}`;
}

function getSafeRemoteWorkerError(status: number, rawBody: string) {
  const trimmed = rawBody.trim().slice(0, 2048);
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (
        typeof parsed.error === "string" &&
        /^[A-Za-z0-9 .:_-]{1,160}$/.test(parsed.error)
      ) {
        return parsed.error;
      }
    } catch {
      // Unexpected HTML or framework errors are intentionally not surfaced.
    }
  }

  if (status === 401 || status === 403) {
    return "PDF writer rejected the authenticated request.";
  }
  if (status === 408 || status === 504) {
    return "PDF writer timed out.";
  }

  return "PDF writer returned an unsuccessful response.";
}

export async function requestFiservPdfPythonFunction({
  body,
  timeoutMs,
  maxRequestBytes,
  maxResponseBytes,
  requirePdfHeader = false,
  responseContentType = "application/pdf",
  dependencies = {},
}: {
  body: string;
  timeoutMs: number;
  maxRequestBytes?: number;
  maxResponseBytes: number;
  requirePdfHeader?: boolean;
  responseContentType?: "application/pdf" | "application/json";
  dependencies?: FiservPythonFunctionClientDependencies;
}): Promise<FiservPythonFunctionResult> {
  if (
    maxRequestBytes !== undefined &&
    Buffer.byteLength(body, "utf8") > maxRequestBytes
  ) {
    return { ok: false, error: "PDF writer request was too large." };
  }

  const environment =
    dependencies.environment ??
    (process.env as FiservPythonFunctionEnvironment);
  const workerUrl = getDeployedPdfWriterUrl(environment);
  if (!workerUrl) {
    return { ok: false, error: "PDF writer route is unavailable." };
  }

  const secret = environment.FISERV_PDF_WORKER_SIGNING_SECRET?.trim();
  if (!secret) {
    return { ok: false, error: "PDF writer signing secret is not configured." };
  }

  const bypass = selectFiservWorkerBypass(environment);
  if (!bypass.ok) {
    return { ok: false, error: "PDF writer sandbox protection is not configured." };
  }

  const timestamp = String(
    Math.floor((dependencies.now?.() ?? Date.now()) / 1000),
  );
  const signature = signFiservPdfPythonFunctionRequest({
    body,
    timestamp,
    secret,
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    "X-Fiserv-Pdf-Signature": signature,
    "X-Fiserv-Pdf-Timestamp": timestamp,
  };
  const bypassSecret = bypass.secret;
  if (bypassSecret) {
    headers["x-vercel-protection-bypass"] = bypassSecret;
  }

  try {
    const fetchImplementation = dependencies.fetchImplementation ?? fetch;
    const response = await fetchImplementation(workerUrl, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        error: getSafeRemoteWorkerError(response.status, await response.text()),
      };
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes(responseContentType)) {
      return { ok: false, error: "PDF writer returned an invalid response type." };
    }

    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > maxResponseBytes) {
      return { ok: false, error: "PDF writer response was too large." };
    }

    const responseBytes = Buffer.from(await response.arrayBuffer());
    if (responseBytes.byteLength === 0) {
      return { ok: false, error: "PDF writer returned an empty response." };
    }
    if (responseBytes.byteLength > maxResponseBytes) {
      return { ok: false, error: "PDF writer response was too large." };
    }
    if (
      requirePdfHeader &&
      !responseBytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
    ) {
      return { ok: false, error: "PDF writer returned an invalid PDF response." };
    }

    return { ok: true, bytes: responseBytes };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return {
        ok: false,
        error: `PDF writer timed out after ${timeoutMs / 1000} seconds.`,
      };
    }

    return { ok: false, error: "PDF writer request failed." };
  } finally {
    clearTimeout(timeout);
  }
}
