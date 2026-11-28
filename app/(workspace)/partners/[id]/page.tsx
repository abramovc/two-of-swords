import { auth } from "@clerk/nextjs/server";
import { readPublishedPartner } from "@/modules/residuals/published-queries";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { readPartner } from "@/modules/partners/queries";
import { PartnerDetailPage } from "@/components/partners/partner-detail";
import { Notice } from "@/components/partners/presentation";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await getCurrentAppContext();
  const { id } = await params;
  const query = await searchParams;
  const detail = await withPartnerDb((db) =>
    readPartner(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      id,
    ),
  );
  const { userId: clerkUserId } = await auth();
  const earnings =
    clerkUserId && detail
      ? await withPartnerDb((db) =>
          readPublishedPartner(
            db,
            {
              organizationId: ctx.organization.id,
              userId: ctx.user.id,
              clerkUserId,
            },
            id,
          ),
        )
      : null;
  return detail && earnings && (earnings.ok || earnings.error !== "denied") ? (
    <PartnerDetailPage
      detail={detail}
      initialTab={query.tab}
      earnings={earnings}
    />
  ) : (
    <Notice
      title="Partner unavailable"
      body="This Partner does not exist or you do not have access."
      href={ctx.membership.role === "admin" ? "/partners" : "/partners/me"}
      label={
        ctx.membership.role === "admin"
          ? "Back to Partners"
          : "Open My Economics"
      }
    />
  );
}
