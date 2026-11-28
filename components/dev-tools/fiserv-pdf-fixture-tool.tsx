"use client";

import { Download, FileText, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState, useTransition } from "react";

import {
  generateFiservPdfFixtureAction,
  setupFiservProtectedValueFixtureAction,
} from "@/app/dashboard/dev-tools/fiserv-pdf/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  FiservPdfGenerationReport,
  FiservPdfGenerationResult,
} from "@/modules/applications/fiserv-pdf-generation";
import type { FiservPdfFixtureScenarioOption } from "@/modules/applications/fiserv-pdf-fixtures";
import type { FiservPdfTemplateIdentity } from "@/modules/applications/fiserv-pdf-mapping";

type GenerateResult = Awaited<ReturnType<typeof generateFiservPdfFixtureAction>>;
type ProtectedValueFixtureSetupResult = Awaited<
  ReturnType<typeof setupFiservProtectedValueFixtureAction>
>;
type ProtectedValueFixtureStatus = ProtectedValueFixtureSetupResult["status"];

type Props = {
  initialProtectedValueFixtureStatus: ProtectedValueFixtureStatus;
  scenarios: readonly FiservPdfFixtureScenarioOption[];
  templateIdentity: FiservPdfTemplateIdentity;
};

const RESULT_LABELS: Record<FiservPdfGenerationResult, string> = {
  filled: "Filled",
  filled_low_confidence: "Filled low confidence",
  missing_source_value: "Missing source",
  target_missing: "Target missing",
  source_missing: "Source missing",
  product_decision_required: "Product decision",
  future_implementation_required: "Future owned",
  intentionally_unmapped: "Intentionally unmapped",
  unsupported: "Unsupported",
  transform_failed: "Transform failed",
  target_not_found: "Target not found",
  validation_failed: "Validation failed",
  excluded: "Excluded",
  warning: "Warning",
  blocking_failure: "Blocking failure",
};

function bytesFromBase64(base64: string) {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function getResultBadgeVariant(result: FiservPdfGenerationResult) {
  if (result === "filled" || result === "filled_low_confidence") {
    return "secondary" as const;
  }
  if (result === "blocking_failure" || result === "transform_failed") {
    return "destructive" as const;
  }
  return "outline" as const;
}

export function FiservPdfFixtureTool({
  initialProtectedValueFixtureStatus,
  scenarios,
  templateIdentity,
}: Props) {
  const [selectedScenarioId, setSelectedScenarioId] = useState(
    scenarios[0]?.id ?? "",
  );
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [sectionFilter, setSectionFilter] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [flagFilter, setFlagFilter] = useState("all");
  const [protectedFixtureStatus, setProtectedFixtureStatus] = useState(
    initialProtectedValueFixtureStatus,
  );
  const [protectedFixtureMessage, setProtectedFixtureMessage] = useState<
    string | null
  >(null);
  const [isPending, startTransition] = useTransition();
  const [isProtectedFixturePending, startProtectedFixtureTransition] =
    useTransition();

  const selectedScenario = scenarios.find(
    (scenario) => scenario.id === selectedScenarioId,
  );

  useEffect(() => {
    if (!result?.pdfBase64) {
      setPdfUrl(null);
      return undefined;
    }

    const bytes = bytesFromBase64(result.pdfBase64);
    const nextUrl = URL.createObjectURL(
      new Blob([bytes], { type: "application/pdf" }),
    );
    setPdfUrl(nextUrl);

    return () => URL.revokeObjectURL(nextUrl);
  }, [result?.pdfBase64]);

  function generate() {
    setError(null);
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await generateFiservPdfFixtureAction(selectedScenarioId));
      } catch (actionError) {
        setError(
          actionError instanceof Error
            ? actionError.message
            : "Fixture generation failed.",
        );
      }
    });
  }

  function setupProtectedValueFixture() {
    setProtectedFixtureMessage(null);
    startProtectedFixtureTransition(async () => {
      try {
        const setupResult = await setupFiservProtectedValueFixtureAction();

        setProtectedFixtureStatus(setupResult.status);
        setProtectedFixtureMessage(setupResult.message);
      } catch (actionError) {
        setProtectedFixtureMessage(
          actionError instanceof Error
            ? actionError.message
            : "Fixture setup failed.",
        );
      }
    });
  }

  const report: FiservPdfGenerationReport | null = result?.report ?? null;

  const filteredRows = useMemo(() => {
    const rows = report?.rows ?? [];
    return rows.filter((row) => {
      if (sectionFilter !== "all" && row.section !== sectionFilter) {
        return false;
      }
      if (resultFilter !== "all" && row.result !== resultFilter) {
        return false;
      }
      if (flagFilter === "protected" && row.sensitivity !== "protected") {
        return false;
      }
      if (flagFilter === "pricing" && row.section !== "pricing") {
        return false;
      }
      if (
        flagFilter === "low_confidence" &&
        row.confidence === "high" &&
        row.result !== "filled_low_confidence"
      ) {
        return false;
      }
      if (
        flagFilter === "failures_warnings" &&
        !row.warning &&
        !row.error &&
        row.result !== "blocking_failure"
      ) {
        return false;
      }
      return true;
    });
  }, [flagFilter, report?.rows, resultFilter, sectionFilter]);

  const resultOptions = useMemo(() => {
    return Array.from(new Set((report?.rows ?? []).map((row) => row.result)));
  }, [report?.rows]);

  const downloadHref =
    result?.pdfBase64 && report?.success
      ? `/dashboard/dev-tools/fiserv-pdf/download?scenarioId=${encodeURIComponent(result.scenarioId)}`
      : null;

  return (
    <main className="flex min-h-screen flex-col gap-6 bg-[#F7F8FA] p-6 text-[#17202E]">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#667085]">
              Internal synthetic tool
            </p>
            <h1 className="mt-2 text-2xl font-semibold">
              Fiserv PDF fixture verification
            </h1>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="outline">{templateIdentity.templateId}</Badge>
            <Badge variant="outline">{templateIdentity.templateVersion}</Badge>
            <Badge variant="outline">
              SHA {templateIdentity.sha256.slice(0, 12)}
            </Badge>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="rounded-lg border bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  Synthetic protected-value QA fixture
                </h2>
                <p className="mt-1 text-sm text-[#667085]">
                  Development only. Uses synthetic data.
                </p>
              </div>
              <Badge
                variant={
                  protectedFixtureStatus.draftReady ? "secondary" : "outline"
                }
              >
                {protectedFixtureStatus.draftReady ? "Draft ready" : "Not ready"}
              </Badge>
            </div>

            <div className="mt-4 grid gap-2 text-sm">
              <FixtureStatusRow
                label="Runtime"
                value={protectedFixtureStatus.environment.runtime.replace(
                  /_/g,
                  " ",
                )}
              />
              <FixtureStatusRow
                label="Fixture flag"
                value={protectedFixtureStatus.environment.fixtureFlag}
              />
              <FixtureStatusRow
                label="Neon"
                value={protectedFixtureStatus.environment.neonDevelopment}
              />
              <FixtureStatusRow
                label="Sensitive config"
                value={protectedFixtureStatus.environment.sensitiveConfig}
              />
              <FixtureStatusRow
                label="Bank"
                value={
                  protectedFixtureStatus.protectedPrerequisites?.bank ??
                  "missing"
                }
              />
              <FixtureStatusRow
                label="DOB"
                value={
                  protectedFixtureStatus.protectedPrerequisites?.dob ??
                  "missing"
                }
              />
              <FixtureStatusRow
                label="SSN"
                value={
                  protectedFixtureStatus.protectedPrerequisites?.ssn ??
                  "missing"
                }
              />
            </div>

            {protectedFixtureStatus.fixture.applicationPath ? (
              <a
                className="mt-3 block break-all text-sm font-medium text-[#0F766E] hover:underline"
                href={protectedFixtureStatus.fixture.applicationPath}
              >
                Fixture Application {protectedFixtureStatus.fixture.applicationId}
              </a>
            ) : null}

            <p className="mt-3 text-sm text-[#667085]">
              {protectedFixtureMessage ?? protectedFixtureStatus.message}
            </p>

            {protectedFixtureStatus.protectedPrerequisites?.issues.length ? (
              <ul className="mt-3 space-y-1 text-sm text-[#8A4B0F]">
                {protectedFixtureStatus.protectedPrerequisites.issues.map(
                  (issue) => (
                    <li key={`${issue.code}:${issue.field}`}>
                      {issue.code}: {issue.message}
                    </li>
                  ),
                )}
              </ul>
            ) : null}

            <Button
              className="mt-4 w-full"
              disabled={
                isProtectedFixturePending ||
                !protectedFixtureStatus.setupAllowed
              }
              onClick={setupProtectedValueFixture}
              type="button"
              variant="outline"
            >
              {isProtectedFixturePending ? (
                <RefreshCw aria-hidden="true" className="animate-spin" />
              ) : (
                <FileText aria-hidden="true" />
              )}
              {protectedFixtureStatus.fixture.exists
                ? "Refresh fixture"
                : "Create fixture"}
            </Button>
          </div>

          <div className="rounded-lg border bg-white p-4 shadow-sm">
          <label className="text-sm font-medium" htmlFor="scenario">
            Fixture scenario
          </label>
          <select
            className="mt-2 h-10 w-full rounded-md border bg-white px-3 text-sm"
            id="scenario"
            onChange={(event) => {
              setSelectedScenarioId(event.target.value);
              setResult(null);
              setError(null);
            }}
            value={selectedScenarioId}
          >
            {scenarios.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenario.label}
              </option>
            ))}
          </select>

          {selectedScenario ? (
            <div className="mt-4 space-y-2 text-sm text-[#475467]">
              <p>{selectedScenario.description}</p>
              <p>
                Mode:{" "}
                <span className="font-medium text-[#17202E]">
                  {selectedScenario.mode.replace(/_/g, " ")}
                </span>
              </p>
              <p>
                Expected:{" "}
                <span className="font-medium text-[#17202E]">
                  {selectedScenario.expectedResult.replace(/_/g, " ")}
                </span>
              </p>
            </div>
          ) : null}

          <Button
            className="mt-5 w-full"
            disabled={!selectedScenarioId || isPending}
            onClick={generate}
            type="button"
          >
            {isPending ? (
              <RefreshCw aria-hidden="true" className="animate-spin" />
            ) : (
              <FileText aria-hidden="true" />
            )}
            Generate PDF
          </Button>

          {downloadHref ? (
            <Button asChild className="mt-3 w-full" variant="outline">
              <a href={downloadHref}>
                <Download aria-hidden="true" />
                Download PDF
              </a>
            </Button>
          ) : null}
          </div>
        </div>

        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Generation result</h2>
            {report ? (
              <Badge variant={report.success ? "secondary" : "destructive"}>
                {report.success ? "PDF produced" : "Blocked"}
              </Badge>
            ) : null}
          </div>

          {error ? (
            <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </div>
          ) : null}

          {report ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Metric label="Filled" value={report.summary.filled} />
              <Metric
                label="Low confidence"
                value={report.summary.filledLowConfidence}
              />
              <Metric label="Warnings" value={report.summary.warnings} />
              <Metric
                label="Blocking"
                value={report.summary.blockingFailures}
              />
              <Metric label="Protected" value={report.summary.protectedEntries} />
            </div>
          ) : (
            <div className="mt-4 rounded-md border border-dashed p-6 text-sm text-[#667085]">
              Generate a scenario to preview the PDF and mapping report.
            </div>
          )}

          {pdfUrl ? (
            <iframe
              className="mt-4 h-[620px] w-full rounded-md border"
              src={pdfUrl}
              title="Generated Fiserv fixture PDF preview"
            />
          ) : report ? (
            <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              No PDF preview was produced because this scenario has a blocking
              failure.
            </div>
          ) : null}
        </div>
      </section>

      {report ? (
        <section className="rounded-lg border bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-lg font-semibold">Mapping report</h2>
            <div className="flex flex-wrap gap-2">
              <select
                className="h-9 rounded-md border bg-white px-2 text-sm"
                onChange={(event) => setSectionFilter(event.target.value)}
                value={sectionFilter}
              >
                <option value="all">All sections</option>
                <option value="business">Business</option>
                <option value="owner">Owner</option>
                <option value="processing">Processing</option>
                <option value="bank">Bank</option>
                <option value="pricing">Pricing</option>
                <option value="signature">Signature</option>
                <option value="artifact">Artifact</option>
              </select>
              <select
                className="h-9 rounded-md border bg-white px-2 text-sm"
                onChange={(event) => setResultFilter(event.target.value)}
                value={resultFilter}
              >
                <option value="all">All results</option>
                {resultOptions.map((option) => (
                  <option key={option} value={option}>
                    {RESULT_LABELS[option]}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border bg-white px-2 text-sm"
                onChange={(event) => setFlagFilter(event.target.value)}
                value={flagFilter}
              >
                <option value="all">All flags</option>
                <option value="protected">Protected</option>
                <option value="pricing">Pricing</option>
                <option value="low_confidence">Low confidence</option>
                <option value="failures_warnings">Failures/warnings</option>
              </select>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="min-w-[1180px] w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b bg-[#F9FAFB] text-xs uppercase text-[#667085]">
                  <th className="px-3 py-2">Field</th>
                  <th className="px-3 py-2">Section</th>
                  <th className="px-3 py-2">Result</th>
                  <th className="px-3 py-2">Contract</th>
                  <th className="px-3 py-2">Target</th>
                  <th className="px-3 py-2">Transform</th>
                  <th className="px-3 py-2">Safe value</th>
                  <th className="px-3 py-2">Warning/error</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr
                    className="border-b align-top last:border-b-0"
                    key={`${row.canonicalKey}:${row.pdfTargetName ?? "none"}`}
                  >
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#17202E]">
                        {row.label}
                      </div>
                      <div className="mt-1 font-mono text-xs text-[#667085]">
                        {row.canonicalKey}
                      </div>
                    </td>
                    <td className="px-3 py-3 capitalize">{row.section}</td>
                    <td className="px-3 py-3">
                      <Badge variant={getResultBadgeVariant(row.result)}>
                        {RESULT_LABELS[row.result]}
                      </Badge>
                    </td>
                    <td className="px-3 py-3">
                      <div>{row.contractStatus}</div>
                      <div className="text-xs text-[#667085]">
                        {row.confidence}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">
                      {row.pdfTargetName ?? "none"}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">
                      {row.transform}
                    </td>
                    <td className="px-3 py-3 text-[#475467]">
                      {row.safeValueSummary ?? (row.sourcePresent ? "present" : "missing")}
                    </td>
                    <td className="px-3 py-3 text-[#475467]">
                      {row.error ?? row.warning ?? ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border bg-[#F9FAFB] p-3">
      <div className="text-xs font-medium uppercase text-[#667085]">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

function FixtureStatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border bg-[#F9FAFB] px-3 py-2">
      <span className="text-[#667085]">{label}</span>
      <span className="font-medium capitalize text-[#17202E]">
        {value.replace(/_/g, " ")}
      </span>
    </div>
  );
}
