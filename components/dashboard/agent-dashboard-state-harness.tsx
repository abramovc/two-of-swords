"use client";

import { useState } from "react";

import { CanonicalDashboard } from "@/components/dashboard/canonical-dashboard";
import {
  AGENT_DASHBOARD_HARNESS_SCENARIOS,
  CHAPTER02_DASHBOARD_HARNESS_SCENARIOS
} from "@/modules/dashboard/agent-dashboard-harness-fixtures";

const scenarios = [...AGENT_DASHBOARD_HARNESS_SCENARIOS, ...CHAPTER02_DASHBOARD_HARNESS_SCENARIOS];

export function AgentDashboardStateHarness() {
  const [selectedId, setSelectedId] = useState(
    scenarios[0].id
  );
  const scenario =
    scenarios.find(
      (candidate) => candidate.id === selectedId
    ) ?? scenarios[0];

  return (
    <div className="min-h-full bg-[#0A1320]">
      <HarnessControls
        scenario={scenario}
        onChange={setSelectedId}
      />
      <CanonicalDashboard key={scenario.id} readModel={scenario.model} />
    </div>
  );
}

function HarnessControls({
  scenario,
  onChange
}: {
  scenario: (typeof scenarios)[number];
  onChange: (id: string) => void;
}) {
  return (
    <div className="sticky top-0 z-30 border-b border-white/10 bg-[#0A1320]/95 px-4 py-3 text-white backdrop-blur sm:px-8">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8FEBC7]">
            Development Agent-state harness
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-white/65">
            {scenario.note}
          </p>
        </div>
        <label className="flex shrink-0 flex-col gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">
          Synthetic state
          <select
            aria-label="Synthetic Agent Dashboard state"
            value={scenario.id}
            onChange={(event) => onChange(event.target.value)}
            className="max-w-full rounded-md border border-white/15 bg-[#111E2C] px-3 py-2 text-[12px] font-medium normal-case tracking-normal text-white outline-none focus-visible:ring-2 focus-visible:ring-[#58CE9E] sm:w-[310px]"
          >
            {scenarios.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
