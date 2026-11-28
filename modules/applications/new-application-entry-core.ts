import "server-only";
import { validateApplicationEntryName, type ApplicationStartIntent } from "./new-application-entry";
import type { FullStandardDraftWriteResult } from "./full-standard-draft-write";

export type ApplicationEntryResult = { applicationId: string | null; error: string | null };

/** Compose the existing guarded actions; a partial result always retains identity. */
export async function createApplicationEntryCore(
  input: Pick<ApplicationStartIntent, "operationId" | "name" | "signature">,
  actions: {
    create: (input: { signatureRequired: boolean; startOperationId: string; legalBusinessName: string }) => Promise<FullStandardDraftWriteResult>;
    addSignature: (applicationId: string) => Promise<{ error: string | null }>;
    ensureLink: (applicationId: string) => Promise<{ error: string | null; publicPath: string | null }>;
  },
): Promise<ApplicationEntryResult> {
  const name = validateApplicationEntryName(input?.name);
  if (name.error || typeof input?.signature !== "boolean" || typeof input?.operationId !== "string") {
    return { applicationId: null, error: name.error ?? "Unable to create the Application." };
  }
  let applicationId: string | null = null;
  try {
    const created = await actions.create({
      signatureRequired: false, startOperationId: input.operationId, legalBusinessName: name.value,
    });
    if (!created.applicationId) return created;
    applicationId = created.applicationId;
    if (input.signature && !created.signatureAcquired) {
      const signature = await actions.addSignature(applicationId);
      if (signature.error) return { applicationId, error: signature.error };
    }
    const link = await actions.ensureLink(applicationId);
    if (link.error || !link.publicPath) return { applicationId, error: "Your Application was created. Retry to prepare its merchant link." };
    return { applicationId, error: null };
  } catch {
    return { applicationId, error: applicationId
      ? "Your Application was created. Retry to finish preparing its signature and merchant link."
      : "Creation could not be confirmed. Retry to recover the same Application." };
  }
}
