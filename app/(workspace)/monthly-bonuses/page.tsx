import { getBonusContext } from "@/modules/bonuses/context";
import { MonthlyBonusesModal } from "@/components/bonuses/monthly-bonuses-modal";
import { AccessNotice } from "@/components/partners/pinned/page-shell";
export default async function MonthlyBonusesPage() {
  const { ctx, actor } = await getBonusContext();
  if (ctx.membership.role !== "admin") return <AccessNotice eyebrow="Monthly bonuses" title="Monthly bonuses is available to Admins" body="Only authorized Admins can manage monthly bonuses." href="/" cta="Back to Dashboard" />;
  return <MonthlyBonusesModal recoveryScope={`${actor.organizationId}:${actor.userId}:${actor.clerkUserId}`} />;
}
