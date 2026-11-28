"use client";
// Port of accepted UI 0c448e4, residual-months-page.tsx. Role is resolved on the server.
import { useState } from "react";
import { ResidualStartDialog } from "./residual-start-dialog";
import { ResidualStatement } from "./residual-statement";
import { ListPageHeader } from "@/components/partners/pinned/list-page-header";
import { primaryButton } from "@/components/partners/pinned/term-controls";
import type { MonthSummary } from "@/modules/residuals/intake-contracts";
import type { AdminOverviewMonth } from "@/modules/residuals/overview-contracts";
// Existing Files-tab formatter remains owned by 974.
export const money = (value: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    Number(value),
  );
export function ResidualMonthsPage({
  rows,
  currentMonth,
  months,
  startOpen = false,
}: {
  rows: MonthSummary[];
  currentMonth: string;
  months: AdminOverviewMonth[];
  startOpen?: boolean;
}) {
  const [starting, setStarting] = useState(startOpen);
  return (
    <div className="@container/workspace min-h-full bg-white">
      <ListPageHeader
        title="Residuals"
        helper="Revenue, Partner earnings and profit for the last 6 months."
        action={
          <button
            type="button"
            className={primaryButton}
            onClick={() => setStarting(true)}
          >
            Start month
          </button>
        }
      />
      <div className="px-4 pb-8 sm:px-5">
        <ResidualStatement months={months} />
      </div>
      <ResidualStartDialog
        open={starting}
        onOpenChange={setStarting}
        rows={rows}
        currentMonth={currentMonth}
      />
    </div>
  );
}
