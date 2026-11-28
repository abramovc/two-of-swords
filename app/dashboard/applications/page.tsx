import { captureException } from "@sentry/nextjs";
import { operationalDayKey } from "@/lib/datetime";
import { ApplicationsOperationalQueue } from "@/app/dashboard/applications/applications-operational-queue";
import { getDb } from "@/db/client";
import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";
import { listApplicationsForOrganization } from "@/modules/applications/queries";
import {
  getApplicationResponsibilityCapabilities,
  listEligibleApplicationAssignees,
} from "@/modules/applications/responsibility";
import { getSafeMerchantPromotionProfile } from "@/modules/applications/application-promotion-profile";

export default async function ApplicationsPage() {
  const appContext = await getCurrentAppContext();
  const canAdministerApplications = isAdmin(appContext);
  const actor = {
    organizationId: appContext.organization.id,
    userId: appContext.user.id,
  };
  let loadError = false;
  const [applications, eligibleAssignees] = await Promise.all([
    listApplicationsForOrganization(appContext),
    canAdministerApplications
      ? listEligibleApplicationAssignees(getDb(), actor)
      : Promise.resolve([]),
  ]).catch((error) => {
    captureException(error);
    loadError = true;
    return [[], []] as const;
  });
  const applicationsWithCapabilities = applications.map((application) => {
    const promotionProfile = getSafeMerchantPromotionProfile({
      draftData: application.draftData ?? {},
      autosaveData: application.publicSubmissionAutosaveData ?? null,
    });

    return {
      ...application,
      promotionMerchantName:
        promotionProfile.legalName || promotionProfile.dbaName || null,
      promotionHasLegalName: Boolean(promotionProfile.legalName),
      responsibilityCapabilities: getApplicationResponsibilityCapabilities({
        actor: {
          userId: appContext.user.id,
          role: appContext.membership.role,
        },
        application,
      }),
    };
  });

  return (
    <ApplicationsOperationalQueue
      applications={applicationsWithCapabilities}
      loadError={loadError}
      today={operationalDayKey(new Date())}
      canArchiveApplications={canAdministerApplications}
      organizationId={appContext.organization.id}
      currentUserId={appContext.user.id}
      currentUserRole={appContext.membership.role}
      eligibleAssignees={[...eligibleAssignees]}
    />
  );
}
