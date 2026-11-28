/** Explicit document contract, independent of field version and runtime sessions. */
export const APPLICATION_DOCUMENT_OWNERSHIP_VERSION = 1;

export function applicationOwnsDocumentRequests(draft: unknown): boolean {
  return Boolean(draft && typeof draft === "object" &&
    "documentRequestOwnershipVersion" in draft &&
    draft.documentRequestOwnershipVersion === APPLICATION_DOCUMENT_OWNERSHIP_VERSION);
}
