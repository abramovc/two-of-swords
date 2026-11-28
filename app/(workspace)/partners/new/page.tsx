import { withPartnerDb } from "@/modules/partners/database";
import { getCurrentAppContext } from "@/lib/app-context";
import { PartnerCreate } from "@/components/partners/partner-create";
import { Notice } from "@/components/partners/presentation";
export default async function Page() {
  const ctx = await getCurrentAppContext();
  return ctx.membership.role === "admin" ? (
    <PartnerCreate
      month={await withPartnerDb(
        async (db) =>
          (
            await db.query<{ month: string }>(
              "select date_trunc('month',current_date)::date::text as month",
            )
          ).rows[0].month,
      )}
    />
  ) : (
    <Notice
      title="Partner creation is available to Admins"
      body="You can view your own economics and agreements."
      href="/partners/me"
      label="Open My Economics"
    />
  );
}
