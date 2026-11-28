import { OnlineFormsManagement } from "@/components/online-forms/online-forms-management";
import { isAdmin } from "@/lib/visibility";
import { getCurrentAppContext } from "@/lib/app-context";
import { listOnlineApplicationFormsForOrganization } from "@/modules/online-forms/queries";

export default async function OnlineFormsPage() {
  const appContext = await getCurrentAppContext();
  const onlineForms = await listOnlineApplicationFormsForOrganization(
    appContext,
  );

  return <OnlineFormsManagement forms={onlineForms} canArchive={isAdmin(appContext)} />;
}
