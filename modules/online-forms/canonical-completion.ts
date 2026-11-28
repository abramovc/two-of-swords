/** Persisted completion authority; historical provenance and sessions grant none. */
export function isCanonicalPacketCompletion({
  applicationDraftData,
  setupSnapshot,
}: {
  applicationDraftData?: unknown;
  setupSnapshot?: unknown;
}) {
  if (
    !applicationDraftData ||
    typeof applicationDraftData !== "object" ||
    Array.isArray(applicationDraftData) ||
    (applicationDraftData as Record<string, unknown>).fiservApplicationFieldContractVersion !== 3 ||
    !setupSnapshot ||
    typeof setupSnapshot !== "object" ||
    Array.isArray(setupSnapshot)
  )
    return false;
  const setup = setupSnapshot as Record<string, unknown>;
  const source = setup.sourceMetadata as Record<string, unknown> | undefined;
  const ownership = (applicationDraftData as Record<string, unknown>)
    .documentRequestOwnershipVersion;
  return (
    setup.sourceType === "individual_packet" &&
    setup.packetPackage === "fiserv" &&
    setup.processorTarget === "fiserv" &&
    setup.fiservApplicationFieldContractVersion === 3 &&
    (ownership === undefined || ownership === 1) &&
    source?.mode === "individual_packet" &&
    (source.createdFrom === "applications_detail" ||
      setup.applicationAccessContractVersion === 1) &&
    (setup.signatureRequired === true || setup.signatureRequired === false)
  );
}
