import { getCurrentAppContext } from "@/lib/app-context";
import { listDocumentCollectionRowsForAppContext } from "@/modules/documents/queries";

import { DocumentsListClient } from "./documents-list-client";

export default async function DocumentsPage() {
  const appContext = await getCurrentAppContext();
  const rows = await listDocumentCollectionRowsForAppContext(appContext);

  return <DocumentsListClient rows={rows} />;
}
