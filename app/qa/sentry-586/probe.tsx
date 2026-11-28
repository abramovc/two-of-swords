"use client";

import { useState } from "react";
import { captureSentryPrivacyProbe } from "@/scripts/qa/sentry-586/capture";

export function PrivacyProbe({ sha }: { sha: string }) {
  const [results, setResults] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function capture(runtime: "browser" | "node" | "edge") {
    setBusy(true);
    try {
      const result = runtime === "browser"
        ? await captureSentryPrivacyProbe(runtime)
        : await fetch(`/qa/sentry-586/${runtime}`, { method: "POST" }).then(async (response) => {
          if (!response.ok) throw new Error(`Probe returned ${response.status}`);
          return response.json();
        });
      setResults((previous) => [...previous, JSON.stringify(result)]);
    } catch (error) {
      setResults((previous) => [...previous, error instanceof Error ? error.message : "Probe failed"]);
    } finally {
      setBusy(false);
    }
  }
  return <main style={{ padding: 24 }}>
    <h1>Sentry privacy Preview QA</h1>
    <p>Commit: {sha}</p>
    <p>Captures fixed synthetic inputs through the configured SDK. Received events require independent inspection.</p>
    {(["browser", "node", "edge"] as const).map((runtime) => <button
      key={runtime} disabled={busy} onClick={() => void capture(runtime)}
      style={{ marginRight: 16, padding: 8 }}
    >Capture {runtime}</button>)}
    <pre aria-live="polite">{results.join("\n")}</pre>
  </main>;
}
