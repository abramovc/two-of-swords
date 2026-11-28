import {
  FilePlus2,
  FileText,
  Send,
  StickyNote,
  type LucideIcon
} from "lucide-react";

import type { WorkspaceActivitySourceType } from "@/modules/activity/read-model";

export function cn(
  ...classes: Array<string | boolean | null | undefined>
) {
  return classes.filter(Boolean).join(" ");
}

const CATEGORY_ICONS: Record<WorkspaceActivitySourceType, LucideIcon> = {
  opportunity_created: FilePlus2,
  opportunity_enrichment_settled: FileText,
  application_created: FilePlus2,
  application_promoted: Send,
  application_submitted: Send,
  document_request_activated: FileText,
  note_added: StickyNote,
  notification_failed: Send,
  requested_documents_submitted: FileText,
  user_invited: Send,
  user_joined: FilePlus2
};

export function CategoryGlyph({
  className,
  sourceType
}: {
  className?: string;
  sourceType: WorkspaceActivitySourceType;
}) {
  const Icon = CATEGORY_ICONS[sourceType];

  return (
    <Icon
      aria-hidden
      className={cn("shrink-0", className)}
      strokeWidth={1.75}
    />
  );
}
