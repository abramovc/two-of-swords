import { auth } from "@clerk/nextjs/server";
import { readMyResidualOverview } from "@/modules/residuals/published-queries";
import { ResidualStandardStatement } from "@/components/residuals/residual-standard-statement";
import { ListPageHeader } from "@/components/partners/pinned/list-page-header";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { readAdminOverview } from "@/modules/residuals/overview-queries";
import { ResidualMonthsPage } from "@/components/residuals/residual-months-page";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function ResidualsPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string }>;
}) {
  const ctx = await getCurrentAppContext();
  if (ctx.membership.role !== "admin") {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) notFound();
    const result = await withPartnerDb((db) =>
      readMyResidualOverview(db, {
        organizationId: ctx.organization.id,
        userId: ctx.user.id,
        clerkUserId,
      }),
    );
    return (
      <div className="@container/workspace min-h-full bg-white">
        <ListPageHeader
          title="Residuals"
          helper="Your published earnings for the last 6 months."
        />
        <div className="px-4 pb-8 sm:px-5">
          {result.ok ? (
            <ResidualStandardStatement months={result.value} />
          ) : (
            <p
              role="status"
              className="border-y border-[#E3E8EE] px-3 py-6 text-[14px] text-[#66727F]"
            >
              Published earnings are unavailable. Try again later.
            </p>
          )}
        </div>
      </div>
    );
  }
  const data = await withPartnerDb((db) =>
    readAdminOverview(db, {
      organizationId: ctx.organization.id,
      userId: ctx.user.id,
    }),
  );
  if (!data) notFound();
  return (
    <ResidualMonthsPage
      rows={data.rows}
      months={data.months}
      currentMonth={data.currentMonth}
      startOpen={(await searchParams).start === "1"}
    />
  );
}
