import "server-only";

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import {
  requestFiservPdfPythonFunction,
  shouldUseFiservPdfPythonFunction,
} from "@/modules/applications/fiserv-pdf-generation/python-function-client";

const ROOT = process.cwd();
const CODEX_BUNDLED_PYTHON = path.join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3",
);
const PYTHON_TIMEOUT_MS = 20_000;

function getPythonExecutable() {
  const configured = process.env.FISERV_PDF_PYTHON;
  if (configured) {
    return configured;
  }
  if (existsSync(CODEX_BUNDLED_PYTHON)) {
    return CODEX_BUNDLED_PYTHON;
  }
  return "python3";
}

function safePythonError(stderr: string, fallback: string) {
  const trimmed = stderr.trim().slice(0, 2048);
  if (!trimmed) {
    return fallback;
  }

  try {
    const parsed = JSON.parse(trimmed) as { error?: unknown };
    if (
      typeof parsed.error === "string" &&
      /^[A-Za-z0-9 .:_-]{1,180}$/.test(parsed.error)
    ) {
      return parsed.error;
    }
  } catch {
    // Keep helper failures bounded and value-free.
  }

  return fallback;
}

async function runLocalFiservPythonHelper({
  script,
  payload,
  fallbackError,
}: {
  script: string;
  payload: unknown;
  fallbackError: string;
}) {
  const python = getPythonExecutable();
  let child: ChildProcessWithoutNullStreams;

  try {
    child = spawn(python, [path.join(ROOT, script)], {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    return { ok: false as const, error: "Python helper is unavailable." };
  }

  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];

  return new Promise<
    | { ok: true; bytes: Buffer }
    | { ok: false; error: string }
  >((resolve) => {
    let settled = false;
    const finish = (result: { ok: true; bytes: Buffer } | { ok: false; error: string }) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, error: "Python helper timed out." });
    }, PYTHON_TIMEOUT_MS);

    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.once("error", () =>
      finish({ ok: false, error: "Python helper is unavailable." }),
    );
    child.once("close", (exitCode) => {
      if (exitCode === 0) {
        finish({
          ok: true,
          bytes: Buffer.from(Buffer.concat(stdout).toString("ascii"), "base64"),
        });
        return;
      }

      finish({
        ok: false,
        error: safePythonError(Buffer.concat(stderr).toString("utf8"), fallbackError),
      });
    });

    try {
      child.stdin.end(JSON.stringify(payload));
    } catch {
      finish({ ok: false, error: "Python helper could not receive input." });
    }
  });
}

export async function runFiservPythonHelper({
  script,
  payload,
  fallbackError,
  maxRequestBytes,
  maxResponseBytes,
  responseContentType = "application/pdf",
}: {
  script: string;
  payload: unknown;
  fallbackError: string;
  maxRequestBytes: number;
  maxResponseBytes: number;
  responseContentType?: "application/pdf" | "application/json";
}) {
  if (!shouldUseFiservPdfPythonFunction()) {
    return runLocalFiservPythonHelper({ script, payload, fallbackError });
  }

  return requestFiservPdfPythonFunction({
    body: JSON.stringify(payload),
    timeoutMs: PYTHON_TIMEOUT_MS,
    maxRequestBytes,
    maxResponseBytes,
    requirePdfHeader: responseContentType === "application/pdf",
    responseContentType,
  });
}
