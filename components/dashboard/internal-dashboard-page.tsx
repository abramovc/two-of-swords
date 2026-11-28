import { PostHogStaffIdentity } from "@/components/auth/posthog-staff-identity";
import { SentryStaffIdentity } from "@/components/auth/sentry-staff-identity";
import { CanonicalDashboard } from "@/components/dashboard/canonical-dashboard";
import { getCurrentAppContext } from "@/lib/app-context";
import { getCanonicalDashboardReadModel } from "@/modules/dashboard/canonical-dashboard-read-model.server";

export default async function CanonicalDashboardPage() {
  const appContext = await getCurrentAppContext();
  const readModel = await getCanonicalDashboardReadModel(appContext);

  return (
    <>
      <PostHogStaffIdentity
        id={appContext.user.id}
        email={appContext.user.email}
      />
      <SentryStaffIdentity
        id={appContext.user.id}
        email={appContext.user.email}
      />
      <CanonicalDashboard readModel={readModel} />
    </>
  );
}
