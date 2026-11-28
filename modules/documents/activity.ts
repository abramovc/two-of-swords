import type { DocumentRequestRound, PublicSubmissionDocument } from "@/db/schema";

type RoundMilestones = Pick<DocumentRequestRound, "id" | "activatedAt" | "submittedAt">;
type UploadReceipt = Pick<PublicSubmissionDocument, "id" | "uploadedAt" | "uploadedByType">;

type DocumentActivityOccurrence = {
  id: string;
  label: string;
  occurredAt: Date;
  tone: "blue" | "green";
};

// Inputs are already authorized/scoped by the Document workspace query. Mutable
// request metadata and current round status are deliberately not history inputs.
export function projectDocumentActivity({
  rounds,
  uploads
}: {
  rounds: RoundMilestones[];
  uploads: UploadReceipt[];
}): DocumentActivityOccurrence[] {
  const events: DocumentActivityOccurrence[] = [];

  for (const round of rounds) {
    if (round.activatedAt) {
      events.push({
        id: `request-round-${round.id}-activated`,
        label: "Document request round activated",
        occurredAt: round.activatedAt,
        tone: "blue"
      });
    }
    if (round.submittedAt) {
      events.push({
        id: `request-round-${round.id}-submitted`,
        label: "Requested documents submitted by merchant",
        occurredAt: round.submittedAt,
        tone: "green"
      });
    }
  }

  for (const upload of uploads) {
    events.push({
      id: `upload-${upload.id}`,
      label:
        upload.uploadedByType === "internal_user"
          ? "Internal upload received"
          : upload.uploadedByType === "merchant"
            ? "Merchant upload received"
            : "Upload received",
      occurredAt: upload.uploadedAt,
      tone: "blue"
    });
  }

  return events
    .sort((a, b) =>
      b.occurredAt.getTime() - a.occurredAt.getTime() ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )
    .slice(0, 8);
}
