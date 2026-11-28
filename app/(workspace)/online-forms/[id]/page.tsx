import { notFound } from "next/navigation";

import { OnlineFormDetailManagement } from "@/components/online-forms/online-form-detail-management";
import { getCurrentAppContext } from "@/lib/app-context";
import { getOnlineFormDocumentRequestRowsWithFiles } from "@/modules/online-forms/document-request-rows";
import { getOnlineApplicationFormForOrganization } from "@/modules/online-forms/queries";

type OnlineFormDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function OnlineFormDetailPage({
  params
}: OnlineFormDetailPageProps) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const form = await getOnlineApplicationFormForOrganization({
    appContext,
    onlineFormId: id
  });

  if (!form) {
    notFound();
  }

  const documentRequestRows = await getOnlineFormDocumentRequestRowsWithFiles({
    organizationId: appContext.organization.id,
    onlineApplicationFormId: form.id,
    packetPackage: form.packetPackage,
  });

  return (
    <OnlineFormDetailManagement
      form={form}
      documentRequestRows={documentRequestRows}
    />
  );
}
