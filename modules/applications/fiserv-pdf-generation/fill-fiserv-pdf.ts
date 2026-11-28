import "server-only";

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import {
  FISERV_PDF_MAPPING_ENTRIES,
  FISERV_PDF_TEMPLATE_IDENTITY,
  validateFiservPdfInventoryContractTargets,
  type FiservPdfInventory,
  type FiservPdfMappingEntry,
  type FiservPdfTarget,
} from "@/modules/applications/fiserv-pdf-mapping";

import {
  summarizeFiservPdfValue,
  transformFiservPdfValue,
} from "./transforms";
import {
  requestFiservPdfPythonFunction,
  shouldUseFiservPdfPythonFunction,
} from "./python-function-client";
import type {
  FiservPdfCanonicalValue,
  FiservPdfGenerationInput,
  FiservPdfGenerationOutput,
  FiservPdfGenerationReport,
  FiservPdfGenerationResult,
  FiservPdfReportRow,
  FiservPdfReportSummary,
} from "./types";

const MAPPING_ENTRIES: readonly FiservPdfMappingEntry[] =
  FISERV_PDF_MAPPING_ENTRIES;

const ROOT = process.cwd();
const CANONICAL_PDF_PATH = path.join(
  ROOT,
  "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf",
);
const INVENTORY_PATH = path.join(
  ROOT,
  "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
);
const PYTHON_WORKER_PATH = path.join(ROOT, "scripts/fiserv-pdf/fill-template.py");
const CODEX_BUNDLED_PYTHON = path.join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3",
);
const PYPDF_WORKER_TIMEOUT_MS = 15_000;
const MAX_FISERV_PDF_WRITER_RESPONSE_BYTES = 4_000_000;
const AFFIRMATIVE_BUTTON_VALUES = new Set(["true", "yes", "y", "on", "checked", "1"]);
const NEGATIVE_BUTTON_VALUES = new Set([
  "false",
  "no",
  "n",
  "off",
  "unchecked",
  "0",
]);

type FillFieldPayload =
  | { kind: "text"; value: string }
  | { kind: "checkbox"; checked: boolean };

type PypdfWorkerResult =
  | { ok: true; pdfBytes: Uint8Array }
  | { ok: false; error: string };

type PdfWriterFunctionPayload = {
  schemaVersion: "fiserv-pdf-writer:v2";
  templateId: string;
  templateVersion: string;
  fields: Record<string, FillFieldPayload>;
  page1BusinessEmail: string;
};

type PreparedFill = {
  rows: FiservPdfReportRow[];
  fields: Record<string, FillFieldPayload>;
  page1BusinessEmail: string;
  hasBlockingFailure: boolean;
};

function sha256(bytes: Buffer | Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function hasCanonicalValue(value: FiservPdfCanonicalValue) {
  return value !== null && value !== undefined && String(value).trim().length > 0;
}

function readInventory(): Promise<FiservPdfInventory> {
  return readFile(INVENTORY_PATH, "utf8").then((raw) => JSON.parse(raw));
}

function getInventoryFieldKinds(inventory: FiservPdfInventory) {
  return new Map(inventory.fields.map((field) => [field.fullName, field.fieldKind]));
}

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

function isBlockingRequirement(entry: FiservPdfMappingEntry) {
  return entry.requirement === "required" && entry.status === "mapped";
}

function getNamedAcroFormTargets(entry: FiservPdfMappingEntry) {
  return (entry.targets ?? []).filter(
    (target) => target.behavior === "named_acroform_field",
  );
}

function rowForEntry({
  entry,
  target,
  sourcePresent,
  result,
  filled = false,
  safeValueSummary = null,
  warning = null,
  error = null,
}: {
  entry: FiservPdfMappingEntry;
  target?: FiservPdfTarget;
  sourcePresent: boolean;
  result: FiservPdfGenerationResult;
  filled?: boolean;
  safeValueSummary?: string | null;
  warning?: string | null;
  error?: string | null;
}): FiservPdfReportRow {
  return {
    canonicalKey: entry.canonicalKey,
    label: entry.label,
    section: entry.section,
    sensitivity: entry.sensitivity,
    requirement: entry.requirement,
    sourcePresent,
    contractStatus: entry.status,
    confidence: entry.confidence,
    pdfTargetName: target?.fieldName ?? null,
    pdfTargetType: target?.fieldType ?? null,
    transform: entry.transform,
    result,
    filled,
    safeValueSummary,
    warning,
    error,
    downstreamOwner: entry.downstreamOwner ?? null,
    relatedGapIssue: entry.gap?.issue ?? null,
  };
}

function workerFailureRow(error: string): FiservPdfReportRow {
  return {
    canonicalKey: "template.pdfWorker",
    label: "PDF fill worker",
    section: "artifact",
    sensitivity: "artifact_metadata",
    requirement: "required",
    sourcePresent: true,
    contractStatus: "future_implementation_required",
    confidence: "high",
    pdfTargetName: null,
    pdfTargetType: null,
    transform: "metadata_only",
    result: "blocking_failure",
    filled: false,
    safeValueSummary: null,
    warning: null,
    error,
    downstreamOwner: null,
    relatedGapIssue: null,
  };
}

function shouldAttemptFill(
  entry: FiservPdfMappingEntry,
  input: FiservPdfGenerationInput,
) {
  if (entry.section === "signature" || entry.section === "artifact") {
    return false;
  }
  if (entry.status === "mapped" || entry.status === "mapped_low_confidence") {
    return true;
  }
  if (entry.status === "source_missing") {
    return true;
  }
  if (
    entry.status === "future_implementation_required" &&
    entry.sensitivity === "protected" &&
    (input.generationMode !== "application_draft" ||
      entry.downstreamOwner === "10N-332")
  ) {
    return true;
  }
  return false;
}

function prepareFillFields(
  input: FiservPdfGenerationInput,
  inventory: FiservPdfInventory,
): PreparedFill {
  const fieldsByName = getInventoryFieldKinds(inventory);
  const rows: FiservPdfReportRow[] = [];
  const fields: Record<string, FillFieldPayload> = {};
  const ownersByDestination = new Map<string, string>();
  let hasBlockingFailure = false;

  for (const entry of MAPPING_ENTRIES) {
    const value = input.valuesByCanonicalKey[entry.canonicalKey];
    const sourcePresent = hasCanonicalValue(value);
    const targets = getNamedAcroFormTargets(entry);
    const firstTarget = targets[0];

    if (entry.transform === "metadata_only") {
      rows.push(
        rowForEntry({
          entry,
          target: firstTarget,
          sourcePresent,
          result:
            entry.status === "intentionally_unmapped"
              ? "intentionally_unmapped"
              : entry.status === "future_implementation_required"
                ? "future_implementation_required"
                : "excluded",
          warning: entry.notes ?? null,
        }),
      );
      continue;
    }

    if (!shouldAttemptFill(entry, input)) {
      const statusResult =
        entry.status === "target_missing"
          ? "target_missing"
          : entry.status === "intentionally_unmapped"
            ? "intentionally_unmapped"
          : entry.status === "product_decision_required"
            ? "product_decision_required"
            : entry.status === "future_implementation_required"
              ? "future_implementation_required"
              : entry.status === "unsupported"
                ? "unsupported"
                : "excluded";
      rows.push(
        rowForEntry({
          entry,
          target: firstTarget,
          sourcePresent,
          result: statusResult,
          warning: entry.gap?.summary ?? entry.notes ?? null,
        }),
      );
      continue;
    }

    if (!sourcePresent) {
      if (isBlockingRequirement(entry)) {
        hasBlockingFailure = true;
      }
      rows.push(
        rowForEntry({
          entry,
          target: firstTarget,
          sourcePresent,
          result: isBlockingRequirement(entry)
            ? "blocking_failure"
            : "missing_source_value",
          error: isBlockingRequirement(entry)
            ? "Required fixture value is missing."
            : null,
          warning: isBlockingRequirement(entry) ? null : "Fixture value is missing.",
        }),
      );
      continue;
    }

    if (targets.length === 0) {
      rows.push(
        rowForEntry({
          entry,
          sourcePresent,
          result: "target_missing",
          warning: entry.gap?.summary ?? "No named AcroForm target is available.",
        }),
      );
      continue;
    }

    let transformedValue: string;
    try {
      transformedValue = transformFiservPdfValue(entry.transform, value);
    } catch (error) {
      if (isBlockingRequirement(entry)) {
        hasBlockingFailure = true;
      }
      rows.push(
        rowForEntry({
          entry,
          target: firstTarget,
          sourcePresent,
          result: isBlockingRequirement(entry)
            ? "blocking_failure"
            : "transform_failed",
          error:
            error instanceof Error ? error.message : "Transform failed.",
        }),
      );
      continue;
    }

    let filledAnyTarget = false;
    for (const target of targets) {
      const targetValue = target.literalValue ?? transformedValue;
      const actualKind = fieldsByName.get(target.fieldName);
      if (!actualKind) {
        if (isBlockingRequirement(entry)) {
          hasBlockingFailure = true;
        }
        rows.push(
          rowForEntry({
            entry,
            target,
            sourcePresent,
            result: isBlockingRequirement(entry)
              ? "blocking_failure"
              : "target_not_found",
            error: "Named PDF target was not found in the canonical inventory.",
          }),
        );
        continue;
      }

      const existingOwner = ownersByDestination.get(target.fieldName);
      if (existingOwner && existingOwner !== entry.canonicalKey) {
        hasBlockingFailure = true;
        rows.push(
          rowForEntry({
            entry,
            target,
            sourcePresent,
            result: "blocking_failure",
            error: `PDF destination already belongs to ${existingOwner}.`,
          }),
        );
        continue;
      }

      if (
        entry.section === "pricing" &&
        (actualKind === "checkbox" ||
          actualKind === "radio" ||
          actualKind === "push_button")
      ) {
        hasBlockingFailure = true;
        rows.push(
          rowForEntry({
            entry,
            target,
            sourcePresent,
            result: "blocking_failure",
            error: "Numeric pricing values may not target PDF button fields.",
          }),
        );
        continue;
      }

      ownersByDestination.set(target.fieldName, entry.canonicalKey);

      if (actualKind === "checkbox" || actualKind === "radio") {
        fields[target.fieldName] = {
          kind: "checkbox",
          checked: coercePdfButtonChecked(entry, value, targetValue),
        };
      } else {
        fields[target.fieldName] = { kind: "text", value: targetValue };
      }
      filledAnyTarget = true;
    }

    rows.push(
      rowForEntry({
        entry,
        target: firstTarget,
        sourcePresent,
        result:
          entry.status === "source_missing"
            ? "source_missing"
            : entry.status === "future_implementation_required"
              ? "future_implementation_required"
              : entry.status === "mapped_low_confidence" ||
                  entry.confidence !== "high"
                ? "filled_low_confidence"
                : "filled",
        filled: filledAnyTarget,
        safeValueSummary: summarizeFiservPdfValue(
          value,
          entry.sensitivity,
          input.generationMode,
        ),
        warning:
          entry.status === "source_missing"
            ? "Synthetic fixture value supplied for a current source gap."
            : entry.status === "future_implementation_required"
              ? input.generationMode === "application_draft"
                ? "Protected value supplied through the Application PDF accessor."
                : "Synthetic protected fixture value supplied; production access remains 10N-332."
              : entry.status === "mapped_low_confidence" ||
                  entry.confidence !== "high"
                ? "Low-confidence contract mapping filled for verification."
                : null,
      }),
    );
  }

  const businessEmailValue = input.valuesByCanonicalKey["business.email"];
  let page1BusinessEmail = "";
  if (hasCanonicalValue(businessEmailValue)) {
    try {
      page1BusinessEmail = transformFiservPdfValue("text", businessEmailValue);
    } catch {
      hasBlockingFailure = true;
    }
  }

  return { rows, fields, page1BusinessEmail, hasBlockingFailure };
}

function coercePdfButtonChecked(
  entry: FiservPdfMappingEntry,
  value: FiservPdfCanonicalValue,
  transformedValue: string,
) {
  if (typeof value === "boolean") {
    return value;
  }

  if (value === null || value === undefined) {
    return false;
  }

  const normalizedValue = String(value).trim().toLowerCase();
  if (!normalizedValue) {
    return false;
  }

  if (AFFIRMATIVE_BUTTON_VALUES.has(normalizedValue)) {
    return true;
  }

  if (NEGATIVE_BUTTON_VALUES.has(normalizedValue)) {
    return false;
  }

  if (
    entry.section === "pricing" &&
    entry.pricingBehavior === "low_confidence_named_pdf_field"
  ) {
    return transformedValue.trim().length > 0;
  }

  return false;
}

function summarizeReport(rows: readonly FiservPdfReportRow[]): FiservPdfReportSummary {
  return {
    totalEntriesConsidered: rows.length,
    filled: rows.filter(
      (row) => row.filled && row.result !== "filled_low_confidence",
    ).length,
    filledLowConfidence: rows.filter((row) => row.result === "filled_low_confidence").length,
    warnings: rows.filter((row) => row.warning).length,
    blockingFailures: rows.filter((row) => row.result === "blocking_failure").length,
    missingSource: rows.filter((row) => row.result === "missing_source_value").length,
    missingTarget: rows.filter((row) => row.result === "target_missing").length,
    transformFailures: rows.filter((row) => row.result === "transform_failed").length,
    protectedEntries: rows.filter((row) => row.sensitivity === "protected").length,
    pricingEntries: rows.filter((row) => row.section === "pricing").length,
  };
}

function makeReport(
  input: FiservPdfGenerationInput,
  rows: readonly FiservPdfReportRow[],
  success: boolean,
  partial: boolean,
): FiservPdfGenerationReport {
  return {
    scenarioId: input.scenarioId,
    generationMode: input.generationMode,
    success,
    partial,
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    templateSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
    inventoryFingerprint: FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
    rows,
    summary: summarizeReport(rows),
  };
}

function exactPercentTotal(
  input: FiservPdfGenerationInput,
  keys: readonly string[],
) {
  let total = BigInt(0);
  for (const key of keys) {
    const raw = String(input.valuesByCanonicalKey[key] ?? "0").trim();
    if (!/^\d+$/.test(raw)) {
      return null;
    }
    total += BigInt(raw);
  }
  return total;
}

function validateTransactionMix(input: FiservPdfGenerationInput) {
  const row1 = exactPercentTotal(input, [
    "processing.transactionMethod.swiped",
    "processing.transactionMethod.keyed",
  ]);
  const row2 = exactPercentTotal(input, [
    "processing.transactionMethod.pos",
    "processing.transactionMethod.mail",
    "processing.transactionMethod.phone",
    "processing.transactionMethod.internet",
  ]);

  return row1 === BigInt(100) && row2 === BigInt(100);
}

function getSafeWorkerExitError(stderr: string) {
  const trimmed = stderr.trim();
  if (!trimmed) {
    return "PDF fill worker exited unsuccessfully.";
  }

  try {
    const parsed = JSON.parse(trimmed) as { error?: unknown };
    if (typeof parsed.error === "string") {
      if (/^Missing Python dependency: [a-zA-Z0-9_.-]+$/.test(parsed.error)) {
        return parsed.error;
      }
      if (/^PDF fill failed: [A-Za-z0-9_]+$/.test(parsed.error)) {
        return parsed.error;
      }
    }
  } catch {
    // The worker should emit a small JSON error, but Python import failures can
    // still produce a traceback before the worker starts. Keep the UI message safe.
  }

  const missingDependencyMatch = trimmed.match(
    /ModuleNotFoundError: No module named ['"]([^'"]+)['"]/,
  );
  if (missingDependencyMatch?.[1]) {
    return `Missing Python dependency: ${missingDependencyMatch[1]}`;
  }

  return "PDF fill worker exited unsuccessfully.";
}

async function runPypdfWorker(
  fields: Record<string, FillFieldPayload>,
  page1BusinessEmail: string,
): Promise<PypdfWorkerResult> {
  const python = getPythonExecutable();
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(python, [PYTHON_WORKER_PATH], {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    return { ok: false, error: "PDF fill worker executable is unavailable." };
  }

  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];

  return new Promise<PypdfWorkerResult>((resolve) => {
    let settled = false;

    const onStdout = (chunk: Buffer) => stdout.push(chunk);
    const onStderr = (chunk: Buffer) => stderr.push(chunk);
    const finish = (result: PypdfWorkerResult) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      child.stdout.off("data", onStdout);
      child.stderr.off("data", onStderr);
      child.off("error", onError);
      child.off("close", onClose);
      child.stdin.off("error", onStdinError);
      resolve(result);
    };
    const onError = () =>
      finish({ ok: false, error: "PDF fill worker executable is unavailable." });
    const onStdinError = () =>
      finish({ ok: false, error: "PDF fill worker could not receive input." });
    const onClose = (exitCode: number | null) => {
      if (exitCode === 0) {
        finish({
          ok: true,
          pdfBytes: Uint8Array.from(
            Buffer.from(Buffer.concat(stdout).toString("ascii"), "base64"),
          ),
        });
        return;
      }

      finish({
        ok: false,
        error: getSafeWorkerExitError(Buffer.concat(stderr).toString("utf8")),
      });
    };
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish({
        ok: false,
        error: `PDF fill worker timed out after ${PYPDF_WORKER_TIMEOUT_MS / 1000} seconds.`,
      });
    }, PYPDF_WORKER_TIMEOUT_MS);

    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.once("error", onError);
    child.once("close", onClose);
    child.stdin.once("error", onStdinError);

    try {
      child.stdin.end(
        JSON.stringify({
          schemaVersion: "fiserv-pdf-writer:v2",
          templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
          templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
          fields,
          page1BusinessEmail,
        }),
      );
    } catch {
      finish({ ok: false, error: "PDF fill worker could not receive input." });
    }
  });
}

async function runVercelPythonPdfWriter(
  fields: Record<string, FillFieldPayload>,
  page1BusinessEmail: string,
): Promise<PypdfWorkerResult> {
  const payload: PdfWriterFunctionPayload = {
    schemaVersion: "fiserv-pdf-writer:v2",
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    fields,
    page1BusinessEmail,
  };
  const body = JSON.stringify(payload);
  const result = await requestFiservPdfPythonFunction({
    body,
    timeoutMs: PYPDF_WORKER_TIMEOUT_MS,
    maxResponseBytes: MAX_FISERV_PDF_WRITER_RESPONSE_BYTES,
  });
  if (!result.ok) {
    return result;
  }

  return { ok: true, pdfBytes: Uint8Array.from(result.bytes) };
}

async function runPdfWriter(
  fields: Record<string, FillFieldPayload>,
  page1BusinessEmail: string,
): Promise<PypdfWorkerResult> {
  if (shouldUseFiservPdfPythonFunction()) {
    return runVercelPythonPdfWriter(fields, page1BusinessEmail);
  }

  return runPypdfWorker(fields, page1BusinessEmail);
}

function makeFilename(input: FiservPdfGenerationInput) {
  return `fiserv-${input.scenarioId}-${FISERV_PDF_TEMPLATE_IDENTITY.templateVersion}.pdf`;
}

export async function generateFiservPdfFromCanonicalValues(
  input: FiservPdfGenerationInput,
): Promise<FiservPdfGenerationOutput> {
  if (
    input.templateId !== FISERV_PDF_TEMPLATE_IDENTITY.templateId ||
    input.templateVersion !== FISERV_PDF_TEMPLATE_IDENTITY.templateVersion
  ) {
    const row: FiservPdfReportRow = {
      canonicalKey: "template.identity",
      label: "Template identity",
      section: "artifact",
      sensitivity: "artifact_metadata",
      requirement: "required",
      sourcePresent: true,
      contractStatus: "future_implementation_required",
      confidence: "high",
      pdfTargetName: null,
      pdfTargetType: null,
      transform: "metadata_only",
      result: "blocking_failure",
      filled: false,
      safeValueSummary: null,
      warning: null,
      error: "Template ID or version did not match the approved contract.",
      downstreamOwner: null,
      relatedGapIssue: null,
    };
    return {
      report: makeReport(input, [row], false, false),
      pdfBytes: null,
      filename: null,
    };
  }

  const [pdfBytes, inventory] = await Promise.all([
    readFile(CANONICAL_PDF_PATH).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    }),
    readInventory(),
  ]);
  const actualSha = pdfBytes ? sha256(pdfBytes) : null;
  const validation = validateFiservPdfInventoryContractTargets(inventory);
  const validationRows: FiservPdfReportRow[] = [];

  if (!validateTransactionMix(input)) {
    const row: FiservPdfReportRow = {
      canonicalKey: "processing.transactionMethod.totalEquals100",
      label: "Transaction-method total equals 100 percent",
      section: "processing",
      sensitivity: "non_sensitive",
      requirement: "required",
      sourcePresent: true,
      contractStatus: "intentionally_unmapped",
      confidence: "high",
      pdfTargetName: null,
      pdfTargetType: null,
      transform: "metadata_only",
      result: "blocking_failure",
      filled: false,
      safeValueSummary: null,
      warning: null,
      error: "Transaction method percentages must total 100.",
      downstreamOwner: null,
      relatedGapIssue: null,
    };
    return {
      report: makeReport(input, [row], false, false),
      pdfBytes: null,
      filename: null,
    };
  }

  if (
    actualSha !== FISERV_PDF_TEMPLATE_IDENTITY.sha256 ||
    inventory.canonicalInventoryFingerprint !==
      FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint ||
    validation.missingNamedTargets.length > 0 ||
    validation.incompatibleTargetTypes.length > 0 ||
    validation.duplicateDestinationOwners.length > 0
  ) {
    validationRows.push({
      canonicalKey: "template.validation",
      label: "Template validation",
      section: "artifact",
      sensitivity: "artifact_metadata",
      requirement: "required",
      sourcePresent: true,
      contractStatus: "future_implementation_required",
      confidence: "high",
      pdfTargetName: null,
      pdfTargetType: null,
      transform: "metadata_only",
      result: "blocking_failure",
      filled: false,
      safeValueSummary: null,
      warning: null,
      error: pdfBytes
        ? "Template checksum, fingerprint, or target validation failed."
        : "Required processor template is not installed.",
      downstreamOwner: null,
      relatedGapIssue: null,
    });
    return {
      report: makeReport(input, validationRows, false, false),
      pdfBytes: null,
      filename: null,
    };
  }

  const prepared = prepareFillFields(input, inventory);
  const success = !prepared.hasBlockingFailure;
  const report = makeReport(input, prepared.rows, success, !success);

  if (!success) {
    return {
      report,
      pdfBytes: null,
      filename: null,
    };
  }

  const workerResult = await runPdfWriter(
    prepared.fields,
    prepared.page1BusinessEmail,
  );

  if (!workerResult.ok) {
    return {
      report: makeReport(
        input,
        [...prepared.rows, workerFailureRow(workerResult.error)],
        false,
        false,
      ),
      pdfBytes: null,
      filename: null,
    };
  }

  return {
    report,
    pdfBytes: workerResult.pdfBytes,
    filename: makeFilename(input),
  };
}
