import { listEligibleApplicationAssignees } from "@/modules/applications/responsibility";
import { getDb } from "@/db/client";
import { getCurrentAppContext } from "@/lib/app-context";
import { listMerchantRowsForAppContext } from "@/modules/merchants/queries";

import { MerchantsListClient } from "./merchants-list-client";

export default async function MerchantsPage() {
  const appContext = await getCurrentAppContext();
  const merchants = await listMerchantRowsForAppContext(appContext);

  const people = (await listEligibleApplicationAssignees(getDb(), { organizationId: appContext.organization.id, userId: appContext.user.id }))
    .map(person => ({ userId: person.userId, name: person.name?.trim() || person.email }));
  return <MerchantsListClient rows={merchants} currentUserId={appContext.user.id} people={people} />;
}
