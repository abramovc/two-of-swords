import { redirect } from "next/navigation";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { readPartners } from "@/modules/partners/queries";
import { Notice } from "@/components/partners/presentation";
export default async function Page() {
  const ctx = await getCurrentAppContext();
  if (ctx.membership.role === "admin") redirect("/partners");
  const rows = await withPartnerDb((db) =>
    readPartners(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      true,
    ),
  );
  if (rows.length === 1) redirect(`/partners/${rows[0].id}`);
  return (
    <Notice
      title="My Economics is not linked"
      body="An Admin can link your verified workspace identity to your Partner record."
      href="/"
      label="Back to workspace"
    />
  );
}
